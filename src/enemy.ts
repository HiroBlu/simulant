import { Vector3 } from "three";
import { Behaviour, NEAREST, wrap, type Sight, type Wish } from "./behaviours/behaviour.ts";
import { Climb } from "./behaviours/climb.ts";
import { Cloak } from "./behaviours/cloak.ts";
import { Dash } from "./behaviours/dash.ts";
import { Dodge } from "./behaviours/dodge.ts";
import { behavioursOf } from "./behaviours/index.ts";
import { Jump } from "./behaviours/jump.ts";
import { Mortar } from "./behaviours/mortar.ts";
import { Phases } from "./behaviours/phases.ts";
import { Rail } from "./behaviours/rail.ts";
import { Shield } from "./behaviours/shield.ts";
import { SideGuns, type Extra } from "./behaviours/sideGuns.ts";
import { Slash } from "./behaviours/slash.ts";
import { Prowl } from "./behaviours/prowl.ts";
import { Pulse } from "./behaviours/pulse.ts";
import { Visor } from "./behaviours/visor.ts";
import type { Box } from "./map.ts";
import { Body, type Vec } from "./body.ts";
import { SHOCK, type EnemyKind } from "./config.ts";
import type { Game } from "./game.ts";
import { BUILT, ENEMIES, SHELLS, VISORS, type BuiltPart, type EnemyDef, type WeaponName } from "./models.ts";
import { raySlab } from "./slabhit.mjs";
import { SHIELD_JOINT } from "./hexShield.ts";
import { limbAt, makeup, PLATING, type Makeup } from "./plating.ts";
import { Rig } from "./rig.ts";
import { canSee, rayBox, sub, unit, type Walls } from "./ray.ts";

/** The visor is the small pane of energy over the cameras. */
export type Zone = "head" | "body" | "shield" | "visor";
/** What a shot met. `part` is missing for shields. */
export interface Hit { distance: number; zone: Zone; part?: BuiltPart }
/** The part that was hit, or a blast all around it. Without either, only its health counts. */
export type Struck = BuiltPart | "blast";

export type State = "arrive" | "move" | "windup" | "fire" | "recover" | "slash" | "leave" | "stunned" | "spray" | "cloak" | "rest" | "dying";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** Seconds to teleport to somewhere else in a fight. */
const REAPPEAR = 1.1, VANISH = 0.6;
/** Shares of the time to teleport in: until the curtain is open, and until the body is there and wakes up. */
const OPEN = 0.2, SOLID = 0.75;

/** How far around a part a shot may pass and still be worth an exact test, in metres. */
const ROUGH = 0.16;
/** A box around everything that hangs from each joint, and how far from its feet any of it is, so that a shot only has to be tested against what it comes close to. */
interface Reach { boxes: Map<string | undefined, Box>; far: number }
const reaches = new WeakMap<BuiltPart[], Reach>();
function reach(parts: BuiltPart[]): Reach {
  let all = reaches.get(parts);
  if (all) return all;
  reaches.set(parts, (all = { boxes: new Map(), far: 0 }));
  for (const { bone, bounds: b } of parts) {
    const a = all.boxes.get(bone);
    all.far = Math.max(all.far, Math.hypot(Math.max(-b.minX, b.maxX), Math.max(-b.minY, b.maxY), Math.max(-b.minZ, b.maxZ)));
    all.boxes.set(bone, a ? { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), minZ: Math.min(a.minZ, b.minZ), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY), maxZ: Math.max(a.maxZ, b.maxZ) } : { ...b });
  }
  return all;
}

/**
 * An enemy: its body, its health, and the turn that each of its behaviours gets in every step.
 * What it can do is up to those, in behaviours/, and its file names which it has.
 */
export class Enemy extends Body {
  readonly kind: EnemyKind;
  readonly def: EnemyDef;
  /** Whose colours it wears. */
  faction: string;
  readonly behaviours: readonly Behaviour<unknown>[];
  /** Jumping between heights, for the behaviours that need it. */
  readonly jump = new Jump(this);
  /** Aims and fires beams, for its guns. */
  readonly rail = new Rail(this);
  /** The pose that shots, muzzles and the picture share. */
  readonly rig: Rig;
  readonly walls: Walls;
  readonly dice: () => number;

  hp: number;
  headHp: number;
  /** The head is gone, so it drops its tactics and rushes. */
  molted = false;
  /** Parts that are gone: plates, limbs and the head. */
  readonly lost = new Set<BuiltPart>();
  /** What came off in the last hit, for the game to drop on the floor. */
  fallen: { parts: BuiltPart[]; limb: boolean }[] = [];
  /** How many arms and legs it has lost. */
  arms = 0;
  legs = 0;
  private made: Makeup;
  /** What its plates and limbs have taken so far. */
  private worn = new Map<string, number>();
  /** 0 faces +z. */
  yaw = 0;
  state: State = "arrive";
  /** Seconds spent in the current state. */
  time = 0;
  /** Seconds since it appeared, which turns the spinning parts. */
  age = 0;
  /** Distance walked, which drives the leg swing. */
  stride = 0;
  /** Seconds left in which a hit shows a cloaked one, and upsets its tentacles. */
  flash = 0;
  sees = false;
  /** Seconds left in which nothing hurts it, and in which it can do nothing. */
  invulnerable = 0;
  shocked = 0;
  /** Seconds until it can attack again. */
  cooldown: number;
  /** Seconds left of walking backwards. */
  backOff = 0;
  /** The side it steps to, 1 or -1. */
  strafe: number;
  sinceDamage = 0;
  sinceSeen = 0;
  /** Radians the gun points down. */
  gunPitch = 0;
  private sinceBlink = 0;
  private lookTimer = 0;
  private untilShock = 0;
  /** Seconds it takes to teleport in, and where to. */
  private appear: number;
  destination: Vec | null = null;
  /** 0 to 1: how long the player has let this area last. */
  private hurry = 0;
  private wait = 1;

  constructor(kind: EnemyKind, walls: Walls, at: Vec, random: () => number, ground?: (x: number, z: number) => number) {
    const def = ENEMIES[kind];
    super(walls, at, { halfWidth: def.halfWidth, height: def.height, stepHeight: 0.4, gravity: def.fly ? 0 : 22 }, def.fly ? undefined : ground);
    this.kind = kind;
    this.def = def;
    this.faction = def.faction;
    this.made = makeup(kind);
    const trunk = BUILT[kind].find((p) => p.from === "chest" || p.from === "body" || p.from === "column")!;
    this.chest = { bone: trunk?.bone, pos: trunk?.pos ?? [0, def.height / 2, 0] };
    this.rig = new Rig(def.rig, def.clips);
    this.dice = random;
    this.walls = walls;
    this.hp = def.hp;
    this.headHp = def.headHp;
    this.appear = def.appears.time;
    this.behaviours = behavioursOf(this, def);
    // The first attack of each weapon comes after a different wait.
    this.find(SideGuns)?.ready(random);
    this.cooldown = 0.4 + random() * (def.attack?.cooldown ?? 0);
    this.find(Mortar)?.ready(random);
    this.strafe = random() < 0.5 ? -1 : 1;
    this.lookTimer = random() * 0.1;
  }

  /** One of its behaviours, if it has it. */
  find<B extends Behaviour<any>>(of: new (e: Enemy, d: any) => B): B | undefined {
    for (const b of this.behaviours) if (b instanceof of) return b;
  }

  // ---------- What the picture, the sound and the rules of the game see ----------

  /** 0 while hidden, 1 when fully present. */
  get presence() {
    if (this.state === "arrive") return clamp((this.time / this.appear - OPEN) / (SOLID - OPEN));
    if (this.state === "leave") return Math.max(0, 1 - this.time / VANISH);
    return 1;
  }

  /** Without its head it only rushes at the player. */
  get wild() { return this.molted; }
  /** Whether the limb with this joint is still on. */
  holds(bone: string) {
    const l = this.arms ? this.made.limbs.get(limbAt(this.kind, bone)) : undefined;
    return !l || !this.lost.has(l.parts[0]);
  }
  /** It had guns, and all of them are gone with its arms. Then it walks up to the player and strikes. */
  get unarmed() {
    const { attack, muzzleBones, extras, mortar } = this.def;
    return this.arms > 0 && !!attack && ![...muzzleBones, ...(extras ?? []).flatMap((x) => x.bones), ...(mortar?.bones ?? [])].some((b) => this.holds(b));
  }
  /** Where smoke comes out of it: the middle of its trunk. */
  readonly chest: { bone: string | undefined; pos: [number, number, number] };
  /** Without a leg it drags itself along. */
  get crawls() { return this.legs > 0; }
  /** Its main gun is gone with its arm, though it may have others. */
  get gunless() { return this.arms > 0 && !!this.def.attack && !this.def.muzzleBones.some((b) => this.holds(b)); }
  /** Too broken to sneak, climb or jump. Hiding is only good for a shot of the main gun, so without that one it stops. */
  get crippled() { return this.wild || this.crawls || this.unarmed || (!!this.def.cloak && this.gunless); }
  /** The side it leans to because legs are missing there: 1, -1, or 0. */
  get limps() {
    let side = 0;
    if (this.crawls) for (const [name, l] of this.made.limbs) if (l.what === "leg" && this.lost.has(l.parts[0])) side += name.endsWith(".R") ? 1 : -1;
    return Math.sign(side);
  }

  /** There, but not awake yet. */
  get asleep() { return this.state === "arrive" && this.presence < 1; }

  /** The curtain it comes or goes through: how far it is open, and how far it has folded away again. */
  get passage(): { open: number; close: number } | null {
    if (this.unseen) return null;
    if (this.state === "arrive") return { open: clamp(this.time / this.appear / OPEN), close: clamp((this.time / this.appear - 0.7) / 0.3) };
    if (this.state === "leave") return { open: clamp(this.time / VANISH / 0.3), close: clamp((this.time / VANISH - 0.6) / 0.4) };
    return null;
  }

  /** It comes and goes under its cloak: only the sound tells. */
  get unseen() { return !!this.veil?.arrives && !this.crippled; }

  /** Seconds until it is there and wakes up. */
  get arrivesIn() { return Math.max(0, SOLID * this.appear - this.time); }

  /** Height of the slow up and down of floating enemies. */
  get lift() {
    const { bob } = this.def;
    return bob ? Math.sin((this.age * 2 * Math.PI) / bob.period) * bob.height : 0;
  }

  /** What the raised shield can still take, or 0 while it is down. */
  get shield() { return this.find(Shield)?.left ?? 0; }
  set shield(left) { const s = this.find(Shield); if (s) s.left = left; }
  /** Seconds the shield has been going up, or 0. */
  get raising() { return this.find(Shield)?.raising ?? 0; }
  /** Where the shield was last struck. */
  get struck() { return this.find(Shield)?.struck ?? null; }
  set struck(at) { const s = this.find(Shield); if (s) s.struck = at; }
  /** 0 in plain sight, 1 when fully cloaked. */
  get cloaked() { return (this.find(Cloak) ?? this.find(Prowl))?.much ?? 0; }
  set cloaked(much) { const c = this.find(Cloak) ?? this.find(Prowl); if (c) c.much = much; }
  /** How well its cloak hides it, if it has one. */
  get veil() { return this.def.cloak ?? this.def.prowl; }
  /** Seconds left before a mortar leaves the raised arm, or 0. */
  get lobbing() { return this.find(Mortar)?.left ?? 0; }
  /** The wave it gathers to stun whoever is close: how far along it is, from 0 to 1, or null. */
  get gatheringPulse() { return this.find(Pulse)?.now ?? null; }
  /** Rushing at the player behind its shield. */
  get bashing() { const d = this.find(Dash); return !!d?.d.bash && !!d.lunge; }
  /** Where a beam is pointing while it aims, the gun it comes from, and whether it is about to fire. */
  get aim() { return this.rail.aim; }
  get aimFrom() { return this.rail.from; }
  get locked() { return this.rail.locked; }
  /** 0 when idle, 1 when this extra weapon is about to fire or firing. */
  charge(name: Extra["name"]) { return this.find(SideGuns)?.charge(name) ?? 0; }
  /** 0 to 1: how much electricity runs over its two arms, before and right after a sting. */
  get sting() { return this.find(Slash)?.sting ?? 0; }
  /** How the rig has to turn the body to lie on a wall. */
  get surface() { return this.find(Climb)?.surface; }

  /** 0 to 1 while it crouches before a jump or a rush. */
  get coiled() {
    const dash = this.find(Dash), jump = this.jump.now;
    if (dash?.lunge) return clamp(1 - dash.lunge.wait / dash.d.warn);
    return jump && !jump.flying ? 1 - jump.wait / jump.crouch : 0;
  }

  /** Gathering for a rush at the player, which its blades warn of. */
  get gathering() {
    const dash = this.find(Dash), jump = this.jump.now;
    return !!dash && ((!!dash.lunge && dash.lunge.wait > 0) || (!!jump && !jump.flying));
  }

  /** A spider running at the player. */
  get charging() { return !!this.def.leap && this.cloaked < 0.5 && this.state === "move" && this.shocked <= 0 && this.grounded && Math.hypot(this.vel.x, this.vel.z) > 2; }

  /** How many phases of a boss fight are over. */
  get phase() { return this.find(Phases)?.over ?? 0; }
  set phase(over) { const p = this.find(Phases); if (p) p.over = over; }
  /** What the current phase adds. */
  get rules() { return this.find(Phases)?.rules; }

  /** Shorter pauses late in a boss fight, and when the player takes too long. */
  get pace() { return (this.rules?.cooldownScale ?? 1) * this.wait * (1 - 0.4 * this.hurry); }
  /** Its speed on foot, in metres a second. */
  get walk() { return this.def.walk * (1 + 0.2 * this.hurry) * (this.crawls ? (this.def.rig.kind === "biped" ? PLATING.crawl.two : PLATING.crawl.four) : 1); }

  toWorld(p: [number, number, number]): Vec {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return { x: this.pos.x + p[0] * c + p[2] * s, y: this.pos.y + this.lift + p[1], z: this.pos.z - p[0] * s + p[2] * c };
  }

  /** Where a point of the design is in the world, moved with the joint it hangs from. */
  pointOn(bone: string | undefined, p: [number, number, number]): Vec {
    return this.toWorld(this.rig.place(bone, p));
  }

  /** How far up it reaches now. One that crawls is flat on the floor. */
  get tall() { return this.height * (this.crawls && this.def.rig.kind === "biped" ? 0.42 : 1); }

  middle(): Vec { return { x: this.pos.x, y: this.pos.y + this.tall / 2, z: this.pos.z }; }

  /** Where it looks from, as a share of its height. */
  private eye(share: number): Vec {
    if (this.crawls && this.def.rig.kind === "biped") share *= 0.35;
    return this.find(Climb)?.eye(share) ?? { ...this.pos, y: this.pos.y + this.height * share };
  }

  // ---------- Being hit ----------

  /** Closest hit on this enemy along a ray. */
  hit(o: Vec, d: Vec): Hit | null {
    if (this.presence < 1 || this.state === "dying") return null;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const x = o.x - this.pos.x, z = o.z - this.pos.z;
    const lo = { x: x * c - z * s, y: o.y - this.pos.y - this.lift, z: x * s + z * c };
    const ld = { x: d.x * c - d.z * s, y: d.y, z: d.x * s + d.z * c };
    // Shots are tested against the unposed shapes, so the shot is moved instead: once for each joint.
    const moved = new Map<string | undefined, { o: Vector3; d: Vector3 }>();
    const against = (bone: string | undefined) => {
      let r = moved.get(bone);
      if (r) return r;
      r = { o: new Vector3(lo.x, lo.y, lo.z), d: new Vector3(ld.x, ld.y, ld.z) };
      const back = this.rig.inverse(bone);
      if (back) {
        r.o.applyMatrix4(back);
        r.d.transformDirection(back);
      }
      moved.set(bone, r);
      return r;
    };
    let best: Hit | null = null, armor: Hit | null = null;
    const wall = this.shieldHit(lo, ld, against);
    // Through the front of a held shield nothing can be hit, not even a gun that sticks out of it.
    if (wall < Infinity && (this.def.hex!.pane || this.def.hex!.arc) && against(SHIELD_JOINT).d.z < 0) return { distance: wall, zone: "shield" };
    let gun = Infinity, gunPart: BuiltPart | undefined;
    const { plateOf, limbOf } = this.made;
    const around = reach(BUILT[this.kind]), along = -(lo.x * ld.x + lo.y * ld.y + lo.z * ld.z), far = around.far * 1.4 + 1;
    // It goes by too far away, however the body bends.
    if (Math.hypot(lo.x + ld.x * along, lo.y + ld.y * along, lo.z + ld.z * along) > far) return wall < Infinity ? { distance: wall, zone: "shield" } : null;
    const near = new Map<string | undefined, boolean>();
    for (const p of BUILT[this.kind]) {
      if (p.ghost || this.lost.has(p) || (this.molted && (p.zone === "head" || p.molt === "remove"))) continue;
      let close = near.get(p.bone);
      if (close === undefined) near.set(p.bone, (close = rayBox(against(p.bone).o, against(p.bone).d, around.boxes.get(p.bone)!, ROUGH) < Infinity));
      if (!close) continue;
      const ray = against(p.bone);
      if (p.shape === "slab" && rayBox(ray.o, ray.d, p.bounds, ROUGH) === Infinity) continue;
      // Limbs are thin, so hits are tested against slightly fatter shapes.
      // A spider's legs lie at an angle, so a box around them would fill the empty air between them.
      const limb = (this.def.rig.kind === "spider" || this.def.rig.kind === "climber") && p.zone !== "head";
      const distance = p.shape === "slab" && (p.zone === "head" || limb || p.plate) ? this.slabHit(p, ray.o, ray.d, limb ? 0.05 : 0.03) : rayBox(ray.o, ray.d, p.bounds, 0.08);
      if (p.aim) {
        if (distance < gun) [gun, gunPart] = [distance, p];
        continue;
      }
      const zone = p.zone === "head" ? "head" : "body";
      if (distance < (best?.distance ?? Infinity)) best = { distance, zone, part: p };
      if (distance < (armor?.distance ?? Infinity) && plateOf.has(p)) armor = { distance, zone, part: p };
    }
    // A gun that swings about never covers the head.
    if (gun < (best?.distance ?? Infinity) && best?.zone !== "head") best = { distance: gun, zone: "body", part: gunPart };
    // The bones are tested as boxes that stick out of the plates around them, so a plate right behind one was hit first.
    else if (best?.part && armor && !plateOf.has(best.part) && armor.zone === best.zone && limbOf.get(armor.part!) === limbOf.get(best.part) && armor.distance < best.distance + 0.07 * this.height) best.part = armor.part;
    // The visor only covers the head behind it, and only from the front. A gun held up before it is hit as usual.
    if (best?.zone === "head" && this.find(Visor)?.up) {
      const ray = against("head"), pane = VISORS[this.kind]!.hit(ray.o, ray.d);
      // The peak of the head may reach out over it. A shot from the front that would pass it is stopped all the same.
      if (pane < best.distance || (pane < Infinity && ray.d.z < 0)) best = { distance: pane, zone: "visor" };
    }
    return wall < (best?.distance ?? Infinity) ? { distance: wall, zone: "shield" } : best;
  }

  /** Heads are slanted, so they are tested against their exact shape. */
  private slabHit(p: BuiltPart, o: Vec, d: Vec, extra: number) {
    return raySlab(new Vector3(o.x, o.y, o.z).applyMatrix4(p.toLocal), new Vector3(d.x, d.y, d.z).transformDirection(p.toLocal), p, extra, p.side < 0);
  }

  /** Distance to the raised shield, or Infinity. */
  private shieldHit(o: Vec, d: Vec, against: (bone: string | undefined) => { o: Vec; d: Vec }) {
    if (this.shield <= 0) return Infinity;
    return Math.min(...SHELLS[this.kind].map((s) => {
      if (s.fromPhase > this.phase + 1) return Infinity;
      if (s.bone) return s.hit(against(s.bone).o, against(s.bone).d);
      const a = -s.spin * this.age, sa = Math.sin(a), ca = Math.cos(a);
      const turned = (v: Vec) => ({ x: v.x * ca + v.z * sa, y: v.y, z: v.z * ca - v.x * sa });
      return s.spin ? s.hit(turned(o), turned(d)) : s.hit(o, d);
    }));
  }

  /** Whether the raised shield is between it and a blast at this point. A held shield leaves the sides and the back open. */
  covers(p: Vec): boolean { return this.find(Shield)?.covers(p) ?? false; }

  /** A shot went by, or hit it from `from`. Those that can dart aside may do so, and then this is true. */
  nearMiss(o: Vec, d: Vec, reach: number): boolean { return this.find(Dodge)?.nearMiss(o, d, reach) ?? false; }
  flinch(from: Vec, random: () => number): boolean { return this.find(Dodge)?.flinch(from, random) ?? false; }

  /** Returns true if this killed it. */
  damage(amount: number, zone: Zone, on?: Struck, at?: Vec): boolean {
    if (this.state === "dying" || this.invulnerable > 0) return false;
    this.flash = 0.07;
    this.sinceDamage = 0;
    this.rig.jolt((amount / this.def.hp) * (zone === "body" ? 2.2 : 3.2));
    for (const b of this.behaviours) b.noticed();
    if (zone === "visor") {
      this.find(Visor)!.take(amount);
      return false;
    }
    if (zone === "shield") {
      this.find(Shield)?.take(amount);
      return false;
    }
    // A hit on the head is critical, and enough of them take it off. Without its head, every hit does as much.
    const onHead = zone === "head" && !this.molted, phases = this.find(Phases), open = phases?.headOpen ?? true, broken = on ? this.wear(amount, on, !this.def.stand, at) : null;
    this.hp -= (broken?.through ?? amount) * (onHead ? this.def.mult.head : this.molted ? this.def.mult.headless : this.def.mult.body);
    if (phases?.crossed()) return false;
    if (onHead && open && this.hp > 0) {
      this.headHp -= amount;
      if (this.headHp <= 0) this.molt();
    }
    if (broken?.limb && this.hp > 0) this.sever(broken.limb);
    return this.hp <= 0;
  }

  /** Stops it for a while. Bosses shake it off sooner. Returns the seconds it lasts, or 0 if it had no effect. `from` is where it came from. */
  shock(seconds: number, from?: Vec): number {
    if ((from ? this.covers(from) : this.shield > 0) || this.presence < 1 || this.state === "dying" || this.invulnerable > 0) return 0;
    if (this.def.phases) {
      if (this.untilShock > 0) return 0;
      this.untilShock = SHOCK.bossRest;
      seconds *= SHOCK.bossShare;
    }
    for (const b of this.behaviours) b.noticed();
    this.electric = true;
    return this.halt(seconds);
  }

  /** What stopped it was a grenade or a blast of the arm, so sparks crawl over it. */
  electric = false;

  /** Whatever it was doing is lost. */
  halt(seconds: number): number {
    this.shocked = Math.max(this.shocked, seconds);
    this.jump.now = null;
    this.stopWeapons();
    for (const b of this.behaviours) b.interrupt();
    this.cooldown = Math.max(this.cooldown, 0.4);
    // What it was about to do is lost. A boss without its shield stays stunned.
    if (["windup", "fire", "recover", "slash", "cloak"].includes(this.state)) this.enter("move");
    return seconds;
  }

  /** Wears down what a shot meets. Returns how much of it gets through to the robot, and a limb that has taken all it can. */
  private wear(amount: number, on: Struck, open: boolean, at?: Vec): { through: number; limb: string | null } {
    const { plates, plateOf, limbOf, limbs, bare } = this.made, { damp, blast } = PLATING;
    let limb: string | null = null;
    const take = (key: string, hp: number, much: number) => {
      const left = hp - (this.worn.get(key) ?? 0);
      this.worn.set(key, hp - left + much);
      return Math.min(much, Math.max(0, left));
    };
    const strain = (name: string, much: number) => {
      const l = limbs.get(name);
      if (!l || !open || this.lost.has(l.parts[0])) return;
      if (take(name, l.hp, much) < much || this.worn.get(name)! >= l.hp) limb = name;
    };
    const chip = (key: string, much: number) => {
      const plate = plates.get(key)!, stopped = take("+" + key, plate.hp, much);
      if (this.worn.get("+" + key)! >= plate.hp) this.shed(plate.parts, false);
      return stopped;
    };
    if (on !== "blast") {
      const key = plateOf.get(on), through = key ? amount - chip(key, amount) * (on.zone === "head" ? 0 : damp) : bare.has(on) ? amount * PLATING.bare : amount;
      strain(limbOf.get(on)!, through);
      return { through, limb };
    }
    const left = [...plates].filter(([, p]) => !this.lost.has(p.parts[0])), share = left.length / (plates.size || 1);
    if (at) {
      const far = (p: BuiltPart) => { const q = this.pointOn(p.bone, p.pos); return Math.hypot(q.x - at.x, q.y - at.y, q.z - at.z); };
      for (const [key] of left.map(([key, p]) => [key, far(p.parts[0])] as const).sort((a, b) => a[1] - b[1]).slice(0, blast.plates)) chip(key, amount * blast.plate);
      const near = [...limbs].filter(([, l]) => !this.lost.has(l.parts[0])).map(([name, l]) => [name, Math.min(...l.parts.map(far))] as const).sort((a, b) => a[1] - b[1])[0];
      if (near) strain(near[0], amount * blast.limb);
    }
    return { through: amount * (1 - damp * share + (PLATING.bare - 1) * (1 - share)), limb };
  }

  /** The arm that carries its shield is still on. */
  get holdsShield() { return !this.def.hex?.pane || this.holds("upFore.L"); }

  /** These parts are gone from the body. */
  private shed(parts: BuiltPart[], limb: boolean) {
    const now = parts.filter((p) => !this.lost.has(p));
    for (const p of now) this.lost.add(p);
    if (now.length) this.fallen.push({ parts: now.filter((p) => (p.phase ?? 1) <= this.phase + 1), limb });
  }

  /** A limb comes off. With an arm goes the weapon on it, without a leg it crawls, and without a rotor it falls out of the sky. */
  sever(name: string) {
    const l = this.made.limbs.get(name)!;
    this.shed(l.parts, true);
    if (l.what === "rotor") {
      this.hp = 0;
      return;
    }
    if (l.what === "arm") this.arms++;
    else this.legs++;
    this.stopWeapons();
    if (this.crawls || !this.holdsShield) this.find(Shield)?.lose();
    this.halt(l.what === "arm" ? 0.3 : 0.6);
  }

  private molt() {
    this.molted = true;
    this.shed(BUILT[this.kind].filter((p) => p.zone === "head" || p.molt), true);
    this.stopWeapons();
    this.cooldown = 0.5;
    this.find(Shield)?.lose();
    this.enter(this.def.stand ? "stunned" : "move");
  }

  /** Dead, but glowing for a moment before it explodes. */
  startDying() {
    this.find(Shield)?.lose();
    this.stopWeapons();
    this.enter("dying");
  }

  stopWeapons() {
    this.rail.drop();
    for (const b of this.behaviours) b.disarm();
  }

  // ---------- Each step ----------

  enter(state: State) {
    this.state = state;
    this.time = 0;
  }

  update(dt: number, game: Game) {
    this.hurry = game.pressure;
    this.wait = game.rules.wait;
    this.act(dt, game);
    this.rig.update(dt, this, game.prey());
  }

  private act(dt: number, game: Game) {
    this.stepped = 0;
    this.time += dt;
    this.age += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.cooldown -= dt;
    this.sinceBlink += dt;
    this.sinceDamage += dt;
    if (this.state === "dying") {
      if (this.time >= this.def.blast!.fuse) game.explode(this);
      return;
    }
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    for (const b of this.behaviours) b.before(dt, game);
    this.untilShock -= dt;
    if (this.shocked > 0) return this.hang(dt);

    const target = game.prey(), to = sub(target, this.eye(0.7)), s: Sight = { game, target, to, flat: Math.hypot(to.x, to.z) };
    this.lookTimer -= dt;
    if (this.lookTimer <= 0) {
      this.lookTimer = 0.1;
      this.sees = canSee(this.eye(0.8), target, this.walls);
    }
    this.pointGun(dt, target);
    this.sinceSeen = this.sees ? 0 : this.sinceSeen + dt;

    if (game.peace) return this.idle(dt, s);
    this.backOff -= dt;
    for (const b of this.behaviours) b.tick(dt);
    if (this.jump.now) return this.jump.step(dt, s);
    for (const b of this.behaviours) if (b.takes(dt, s)) return;
    this.beside(dt, s);

    const wish = this.think(dt, s);
    // Keep a little space from each other.
    if (this.state === "move" && !this.def.cloak) for (const e of game.enemies) {
      if (e === this) continue;
      const dx = this.pos.x - e.pos.x, dz = this.pos.z - e.pos.z, d = Math.hypot(dx, dz);
      const room = this.halfWidth + e.halfWidth + (this.def.leap && e.def.leap ? 1.2 : 0.5); // a spider's legs reach further than its body
      if (d < room && d > 0.01 && Math.abs(this.pos.y - e.pos.y) < 2) {
        wish.x += (dx / d) * 3;
        wish.z += (dz / d) * 3;
      }
    }
    if (!this.behaviours.some((b) => b.propel(dt, wish))) {
      const k = 1 - Math.exp(-(this.grounded ? this.def.grip : 2) * dt);
      this.vel.x += (wish.x - this.vel.x) * k;
      this.vel.z += (wish.z - this.vel.z) * k;
    }
    for (const b of this.behaviours) b.brake(s);
    this.advance(dt);
  }

  /** What it does in its current state. Returns where it wants to go. */
  private think(dt: number, s: Sight): Wish {
    const { game, to } = s, still = { x: 0, z: 0 };
    if (this.state === "arrive") {
      this.comeIn(dt, s);
      if (this.arrived) {
        this.enter("move");
        for (const b of this.behaviours) b.arrived(game);
        if (this.def.leap && !this.unseen) game.emit({ type: "charge", at: { ...this.pos }, kind: this.kind });
      }
      return still;
    }
    if (this.state === "leave") {
      this.vanish(game);
      return still;
    }
    for (const b of this.behaviours) b.react(dt, s);
    if (!this.find(Slash)?.committed) this.turnTo(Math.atan2(to.x, to.z), dt);
    if (this.state !== "move") {
      const wish = this.behaviours.find((b) => b.states.includes(this.state))?.during(dt, s) ?? still, share = this.def.attack?.walks;
      if (!share || !["windup", "fire", "recover"].includes(this.state)) return wish;
      const on = this.manoeuvre(dt, s);
      return { x: on.x * share, z: on.z * share };
    }
    const wish = this.manoeuvre(dt, s);
    if (!this.find(Climb)?.wall) this.consider(s); // it may have grabbed a wall just now
    return wish;
  }

  /** What goes on whatever else it does. */
  beside(dt: number, s: Sight) { for (const b of this.behaviours) b.beside(dt, s); }

  /** Attacks from where it is, without walking. */
  fight(dt: number, s: Sight) {
    if (this.state === "move") this.consider(s);
    else this.behaviours.find((b) => b.states.includes(this.state))?.during(dt, s);
  }

  /** Stands and looks at the player, for a closer look in a test map. */
  private idle(dt: number, s: Sight) {
    this.sees = false;
    this.vel.x = this.vel.z = 0;
    this.jump.now = null;
    for (const b of this.behaviours) b.calm();
    if (this.state === "arrive") {
      this.comeIn(dt, s);
      if (this.arrived) this.enter("move");
      return;
    }
    if (this.state !== "move") this.enter("move");
    this.find(Climb)?.settle(dt);
    this.turnTo(Math.atan2(s.to.x, s.to.z), dt);
    this.move(dt);
  }

  get arrived() { return this.time >= this.appear; }

  /** Faces the player while its body is made, and says when it wakes up. */
  comeIn(dt: number, { game, to }: Sight) {
    this.yaw = Math.atan2(to.x, to.z);
    const wakes = SOLID * this.appear;
    if (!this.unseen && this.time >= wakes && this.time - dt < wakes) game.emit({ type: "awake", at: { ...this.pos }, kind: this.kind, height: this.height });
  }

  /** Shocked: no thinking, only sliding to a halt and falling. */
  private hang(dt: number) {
    this.shocked = Math.max(0, this.shocked - dt);
    if (!this.shocked) this.electric = false;
    this.time -= dt; // the current state waits
    const k = Math.exp(-6 * dt);
    if (this.def.stand) return;
    for (const b of this.behaviours) b.hang(dt);
    this.vel.x *= k;
    this.vel.z *= k;
    this.move(dt);
  }

  // ---------- Moving ----------

  /** Moves, and counts the steps for the legs. */
  advance(dt: number) {
    const before = { ...this.pos };
    this.move(dt);
    this.stride += Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
  }

  /** Brakes a runner a leg's length from the player, however fast it comes in, and backs it off if it is nearer. */
  keepOff({ game, to, flat }: Sight) {
    if (flat <= 0.01 || Math.abs(to.y) >= 1.2) return;
    const most = Math.max((flat - NEAREST) * 20, game.onFloor(this.pos.y) ? -4 : 0), toward = (this.vel.x * to.x + this.vel.z * to.z) / flat;
    if (toward <= most) return;
    this.vel.x += ((most - toward) * to.x) / flat;
    this.vel.z += ((most - toward) * to.z) / flat;
  }

  turnTo(yaw: number, dt: number) {
    const diff = wrap(yaw - this.yaw), pane = this.shield > 0 ? this.def.hex!.pane ?? this.def.hex!.arc : undefined;
    // Behind a held shield it turns slowly, so you can get around it.
    const max = (pane ? pane.turn : this.def.turn * (this.crawls ? 0.6 : this.wild ? 2 : 1)) * dt;
    this.yaw += Math.max(-max, Math.min(max, diff));
  }

  back({ to, flat }: Sight): Wish { return { x: (-to.x / (flat || 1)) * this.walk, z: (-to.z / (flat || 1)) * this.walk }; }

  /** Where it wants to go. Without its head it only rushes at the player. */
  private manoeuvre(dt: number, s: Sight): Wish {
    if (this.wild && !this.def.fly) return this.walkTowards(s, this.def.brokenSpeed * (1 + 0.2 * this.hurry) * (this.crawls ? PLATING.crawl.rush : 1), 1.1);
    // A stalker without its rail gun runs after the player, and fires and strikes with what it has left.
    if (this.def.cloak?.always && this.gunless && !this.crawls) return this.walkTowards(s, this.def.cloak.speed, 1.4);
    if (this.crawls || (this.unarmed && !this.def.fly)) return this.walkTowards(s, this.walk, 1.4);
    for (const b of this.behaviours) {
      const wish = b.wish(dt, s);
      if (wish) return wish;
    }
    const { game, to, flat } = s, above = game.player.pos.y - this.pos.y;
    // Under a block the player stands on it sees nothing, so it steps back until it does.
    if (above > 1.2 && !this.sees && flat < 4 + above * 2.5) this.backOff = 0.7;
    if (this.backOff > 0) return this.back(s);
    // Close in until it has a clear shot at mid range, then sidestep. Behind its shield a knight comes near enough to rush at the player.
    const enough = this.def.dash?.bash && this.shield > 0 ? 6 : 13 - 5 * this.hurry;
    if (this.sees && flat < enough) {
      this.strafe = Math.floor(this.stride / 5) % 2 ? -Math.abs(this.strafe) : Math.abs(this.strafe);
      const v = (this.strafe * this.walk * 0.6) / (flat || 1);
      return { x: to.z * v, z: -to.x * v };
    }
    return this.walkTowards(s, this.walk, 2);
  }

  walkTowards({ game, to, flat }: Sight, speed: number, stop: number): Wish {
    if (flat < stop) return { x: 0, z: 0 };
    let dir = { x: to.x / flat, z: to.z / flat };
    // On the floor follow the route around cover. Higher up, walk straight and drop down.
    const near = flat < 4 && this.sees;
    if (game.onFloor(this.pos.y) && !near) dir = game.route(this.halfWidth, this.pos.x, this.pos.z) ?? { x: 0, z: 0 };
    return { x: dir.x * speed, z: dir.z * speed };
  }

  /** Decides whether to attack or teleport. */
  private consider(s: Sight) {
    for (const b of this.behaviours) if (b.decide(s)) return;
    if (this.def.stand) return;
    // Teleport when it has no way to reach the player.
    const { game } = s, { fly, cloak } = this.def, sly = !!cloak && !this.crippled;
    if (this.sinceSeen <= (sly ? 14 : 6) && !(this.wild && !fly && this.sinceBlink > 7 && this.time > 7)) return;
    const top = sly && !cloak!.wait ? this.jump.tops(game, [0, Infinity])[0] : undefined;
    const spot = top ?? game.spotNearPlayer(this, fly ? fly.orbit as [number, number] : sly ? [14, 30] : [5, 11]);
    if (!spot) {
      this.sinceBlink = this.sinceSeen = 0;
      return;
    }
    this.leaveFor(spot, game);
  }

  /** Starts to teleport. */
  leaveFor(spot: Vec, game: Game) {
    this.destination = spot;
    game.emit({ type: "blink", at: { ...this.pos }, height: this.height, kind: this.kind });
    this.enter("leave");
  }

  /** While it is leaving. Then it comes back where it wanted to go. */
  vanish(game: Game) {
    if (this.time < VANISH) return;
    this.teleport(this.destination!);
    this.sinceBlink = this.sinceSeen = 0;
    this.appear = REAPPEAR;
    this.enter("arrive");
    game.emit({ type: "teleport", at: { ...this.pos }, kind: this.kind, time: this.arrivesIn });
  }

  // ---------- Its guns ----------

  /** The tip of a gun, counting through the guns that take turns. */
  muzzle(n = 0): Vec {
    const { muzzles, muzzleBones } = this.def, i = this.turn(n, muzzleBones);
    return this.pointOn(muzzleBones[i], this.aimed(muzzles[i]));
  }

  /** Which gun is next of those that are still on. */
  turn(n: number, bones: string[]): number {
    const left = this.arms ? bones.map((_, i) => i).filter((i) => this.holds(bones[i])) : [];
    return left.length ? left[n % left.length] : n % bones.length;
  }

  /** Throws a gun back after its shot. */
  kick(n: number, strength: number) {
    const { muzzleBones } = this.def;
    this.rig.recoil(muzzleBones[this.turn(n, muzzleBones)], strength);
  }

  fireBolt(game: Game, from: Vec, at: Vec, { speed, damage, spread, splash, homing, weapon, near }: { speed: number; damage: number; spread: number; splash: number; homing: number; weapon: WeaponName; near?: number }) {
    const d = unit(sub(at, from));
    d.x += (game.random() - 0.5) * spread;
    d.y += (game.random() - 0.5) * spread;
    d.z += (game.random() - 0.5) * spread;
    game.launch(this.kind, from, d, speed, damage, splash, homing, weapon, near);
  }

  /** Where a point on the gun is after the gun has pitched. */
  private aimed(p: [number, number, number]): [number, number, number] {
    const pivot = this.def.gunAim?.pivot;
    if (!pivot) return p;
    const s = Math.sin(this.gunPitch), c = Math.cos(this.gunPitch), y = p[1] - pivot[1], z = p[2] - pivot[2];
    return [p[0], pivot[1] + y * c - z * s, pivot[2] + y * s + z * c];
  }

  private pointGun(dt: number, target: Vec) {
    const a = this.def.gunAim;
    if (!a) return;
    const from = this.toWorld(a.pivot), max = (a.maxPitch * Math.PI) / 180;
    const wish = Math.max(-max, Math.min(max, Math.atan2(from.y - target.y, Math.hypot(target.x - from.x, target.z - from.z))));
    this.gunPitch += (wish - this.gunPitch) * (1 - Math.exp(-12 * dt));
  }
}
