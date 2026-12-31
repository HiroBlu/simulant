import { Vector3 } from "three";
import type { Box, Climb } from "./map.ts";
import { Body, type Vec } from "./body.ts";
import { SHOCK, type EnemyKind } from "./config.ts";
import type { Game } from "./game.ts";
import type { FlowField } from "./nav.ts";
import { BUILT, ENEMIES, SHELLS, type BuiltPart, type EnemyDef, type Extra, type WeaponName } from "./models.ts";
import { raySlab } from "./slabhit.mjs";
import { SHIELD_JOINT } from "./hexShield.ts";
import { Rig } from "./rig.ts";
import { wardStops } from "./abilities/dome.ts";
import { along, canSee, castWalls, length, rayBox, sub, unit } from "./ray.ts";

export type Zone = "head" | "body" | "shield";
/** How near a runner comes to the player, in metres. Closer than this its body fills the view. */
const NEAREST = 1.8;
/** For this long before a blow it no longer turns after the player. */
const COMMIT = 0.15;
/** A climber takes this long to lie onto a wall. */
const LEAN = 0.3;
/** Places nearer to the middle of the player's view than this are in plain sight. */
const VIEW = 0.5;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const STING = 0.4; // seconds the arms of a spider keep sparking after a sting

type State = "arrive" | "move" | "windup" | "fire" | "recover" | "slash" | "leave" | "stunned" | "spray" | "cloak" | "rest" | "dying";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** Seconds to teleport in. Bosses take their time, and one that only moves elsewhere is quicker. */
const APPEAR: Partial<Record<EnemyKind, number>> = { giant: 2.4, torus: 3.2 }, APPEAR_REST = 1.6, REAPPEAR = 1.1, VANISH = 0.6;
/** Shares of that time: until the curtain is open, and until the body is there and wakes up. */
const OPEN = 0.2, SOLID = 0.75;

export class Enemy extends Body {
  readonly kind: EnemyKind;
  readonly def: EnemyDef;
  hp: number;
  headHp: number;
  /** What the raised shield can still take, or 0 while it is down. */
  shield = 0;
  /** Seconds the shield has been going up, or 0. */
  raising = 0;
  /** Seconds until the shield can be raised again. */
  private shieldWait = 0;
  /** The health it had when it last lost its shield. */
  private shieldedAt: number;
  /** Where the shield was last struck, for the picture. */
  struck: { at: Vec; age: number } | null = null;
  /** The head is gone, so it drops its tactics and rushes. */
  molted = false;
  /** 0 faces +z. */
  yaw = 0;
  state: State = "arrive";
  private appear: number;
  /** Seconds spent in the current state. */
  time = 0;
  /** Distance walked, which drives the leg swing. */
  stride = 0;
  /** Seconds left of the hit flash. */
  flash = 0;
  /** Where a beam is pointing while it aims. */
  aim: Vec | null = null;
  /** The gun that beam comes from. */
  aimFrom: Vec | null = null;
  /** The beam no longer follows perfectly and is about to fire. */
  locked = false;
  /** What the beam is pointed at, which trails behind a fast player. */
  private aimPoint: Vec | null = null;
  private arming: { x: Extra; wait: number; time: number; shots: number }[];
  sees = false;
  /** Seconds since it appeared, which turns the spinning parts. */
  age = 0;
  /** 0 in plain sight, 1 when fully cloaked. */
  cloaked = 0;
  /** Seconds left before a mortar leaves the raised arm, or 0. */
  lobbing = 0;
  /** How many phases of a boss fight are over. */
  phase = 0;
  /** Seconds left in which nothing hurts it. */
  invulnerable = 0;
  /** Turning beams. Before `time` reaches the warning they only show where they will start. */
  sweeping: { time: number; angle: number; turn: 1 | -1; sinceHit: number } | null = null;
  /** Seconds left in which it can do nothing. */
  shocked = 0;
  /** Time its arms still spark after they stung the player. */
  private stinging = 0;
  /** Time until a robot that also shoots can strike again, and whether its swing has begun. */
  private untilSlash = 0;
  private swung = false;
  /** The pose that shots, muzzles and the picture share. */
  readonly rig: Rig;
  private untilShock = 0;
  private phaseChanged = false;
  /** 0 to 1: how long the player has let this area last. */
  private hurry = 0;
  private wait = 1;
  private untilSweep = 5;
  private untilLob: number;
  private lobs = 0;
  private untilHum = 0;
  private revealed = 0;
  /** Seconds a lurker still waits behind cover, or null when it is not going to hide. */
  private hiding: number | null = null;
  /** Where it shot from last, so the next shot comes from elsewhere. */
  private firedAt: Vec = { x: 0, y: -99, z: 0 };
  /** The wall a climber is on: how far along it and how high it goes, how high it is now, and whether it is on its way down. */
  private wall: { face: Climb; along: number; top: number; up: number; leaving: boolean } | null = null;
  /** The wall it walks to. */
  private next: { face: Climb; along: number; top: number } | null = null;
  /** Until a spider next looks for a wall, how long it has been waiting on one, and when it gives up on getting to one. */
  private untilClimb = 0;
  private waited = 0;
  private lateAt = 0;
  /** Running back to a wall after a hit. */
  private fleeing = false;
  /** How far over it lies onto the wall, and which way it faces there. */
  private lean = 0;
  private heading = 0;
  private spent = 0;
  private walkTo: { goal: Vec; field: FlowField | null } | null = null;
  /** Where a flyer is heading, relative to the player. */
  private orbit: Vec | null = null;
  private untilTurn = 0;
  private dodging = 0;
  private dodge = { x: 0, z: 0 };
  private untilDodge = 0;
  /** A spider's rush: the wait before it, then the way it goes and how long for. */
  private lunge: { wait: number; x: number; z: number; time: number } | null = null;
  private untilLunge = 1.5;
  private cooldown: number;
  private sinceDamage = 0;
  private sinceSeen = 0;
  private sinceBlink = 0;
  private lookTimer = 0;
  private shots = 0;
  /** Single shots fired, which take turns between the guns. */
  private volleys = 0;
  /** Radians the gun points down. */
  gunPitch = 0;
  private strafe: number;
  private walls: Box[];
  private destination: Vec | null = null;
  /** A jump to another height: first it crouches for `wait` seconds, then it flies. */
  private jump: { goal: Vec; crouch: number; wait: number; vel: Vec; flying: boolean } | null = null;
  private untilJump = 0;
  /** Seconds left of walking backwards. */
  private backOff = 0;

  private dice: () => number;

  constructor(kind: EnemyKind, walls: Box[], at: Vec, random: () => number) {
    const def = ENEMIES[kind];
    super(walls, at, { halfWidth: def.halfWidth, height: def.height, stepHeight: 0.4, gravity: def.fly ? 0 : 22 });
    this.kind = kind;
    this.def = def;
    this.rig = new Rig(def.rig);
    this.dice = random;
    this.walls = walls;
    this.hp = def.hp;
    this.shieldedAt = def.hp;
    this.appear = APPEAR[kind] ?? APPEAR_REST;
    this.headHp = def.headHp;
    this.arming = def.extras.map((x) => ({ x, wait: x.cooldown * (0.3 + random() * 0.6), time: -1, shots: 0 }));
    this.cooldown = 0.4 + random() * def.attack.cooldown;
    this.untilLob = def.mortar ? def.mortar.cooldown * (0.4 + random() * 0.6) : Infinity;
    this.strafe = random() < 0.5 ? -1 : 1;
    this.lookTimer = random() * 0.1;
  }

  /** 0 while hidden, 1 when fully present. */
  get presence() {
    if (this.state === "arrive") return clamp((this.time / this.appear - OPEN) / (SOLID - OPEN));
    if (this.state === "leave") return Math.max(0, 1 - this.time / VANISH);
    return 1;
  }

  /** There, but not awake yet. */
  get asleep() { return this.state === "arrive" && this.presence < 1; }

  /** The curtain it comes or goes through: how far it is open, and how far it has folded away again. */
  get passage(): { open: number; close: number } | null {
    if (this.state === "arrive") return { open: clamp(this.time / this.appear / OPEN), close: clamp((this.time / this.appear - 0.7) / 0.3) };
    if (this.state === "leave") return { open: clamp(this.time / VANISH / 0.3), close: clamp((this.time / VANISH - 0.6) / 0.4) };
    return null;
  }

  /** Seconds until it is there and wakes up. */
  get arrivesIn() { return Math.max(0, SOLID * this.appear - this.time); }

  /** Height of the slow up and down of floating enemies. */
  get lift() {
    const { bob } = this.def;
    return bob ? Math.sin((this.age * 2 * Math.PI) / bob.period) * bob.height : 0;
  }

  /** What the current phase of a boss fight adds. */
  private get rules() { return this.def.phases[this.phase - 1]; }

  /** A boss's head can only be shot off late in the fight. */
  private get headOpen() { return !!this.rules?.headBreakable || !this.def.phases.some((p) => p.headBreakable); }

  /** Shorter pauses late in a boss fight, and when the player takes too long. */
  private get pace() { return (this.rules?.cooldownScale ?? 1) * this.wait * (1 - 0.4 * this.hurry); }

  /** The same as `shield`, under the name the sounds use. */
  get hex() { return this.shield; }

  /** 0 when idle, 1 when this extra weapon is about to fire or firing. */
  charge(name: Extra["name"]) {
    const a = this.arming.find((a) => a.x.name === name);
    return !a || a.time < 0 ? 0 : Math.min(1, a.time / a.x.windup);
  }

  /** 0 to 1 while it crouches before a jump. */
  get coiled() {
    if (this.lunge) return Math.max(0, Math.min(1, 1 - this.lunge.wait / this.def.dash!.warn));
    return this.jump && !this.jump.flying ? 1 - this.jump.wait / this.jump.crouch : 0;
  }

  /** Gathering for a rush at the player, which its blades warn of. */
  get gathering() { return (!!this.lunge && this.lunge.wait > 0) || (!!this.def.dash && !!this.jump && !this.jump.flying); }

  /** A spider running at the player. */
  get charging() { return !!this.def.leap && this.state === "move" && this.shocked <= 0 && this.grounded && Math.hypot(this.vel.x, this.vel.z) > 2; }

  toWorld(p: [number, number, number]): Vec {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return { x: this.pos.x + p[0] * c + p[2] * s, y: this.pos.y + this.lift + p[1], z: this.pos.z - p[0] * s + p[2] * c };
  }

  /** Where a point of the design is in the world, moved with the joint it hangs from. */
  pointOn(bone: string | undefined, p: [number, number, number]): Vec {
    return this.toWorld(this.rig.place(bone, p));
  }

  /** Closest hit on this enemy along a ray. */
  hit(o: Vec, d: Vec): { distance: number; zone: Zone } | null {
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
    let best: { distance: number; zone: Zone } | null = null;
    const wall = this.shieldHit(lo, ld, against);
    // Through the front of a held shield nothing can be hit, not even a gun that sticks out of it.
    if (wall < Infinity && this.def.hex!.pane && against(SHIELD_JOINT).d.z < 0) return { distance: wall, zone: "shield" };
    let gun = Infinity;
    for (const p of BUILT[this.kind]) {
      if (this.molted && (p.zone === "head" || p.molt === "remove")) continue;
      // Limbs are thin, so hits are tested against slightly fatter shapes.
      const ray = against(p.bone);
      // A spider's legs lie at an angle, so a box around them would fill the empty air between them.
      const limb = (this.def.rig.kind === "spider" || this.def.rig.kind === "climber") && p.zone !== "head";
      const distance = p.shape === "slab" && (p.zone === "head" || limb) ? this.slabHit(p, ray.o, ray.d, limb ? 0.05 : 0.03) : rayBox(ray.o, ray.d, p.bounds, 0.08);
      if (p.aim) gun = Math.min(gun, distance);
      else if (distance < (best?.distance ?? Infinity)) best = { distance, zone: p.zone === "head" ? "head" : "body" };
    }
    // A gun that swings about never covers the head.
    if (gun < (best?.distance ?? Infinity) && best?.zone !== "head") best = { distance: gun, zone: "body" };
    return wall < (best?.distance ?? Infinity) ? { distance: wall, zone: "shield" } : best;
  }

  /** Heads are slanted, so they are tested against their exact shape. */
  private slabHit(p: BuiltPart, o: Vec, d: Vec, extra: number) {
    return raySlab(new Vector3(o.x, o.y, o.z).applyMatrix4(p.toLocal), new Vector3(d.x, d.y, d.z).transformDirection(p.toLocal), p, extra, p.side < 0);
  }

  /** Returns true if this killed it. */
  damage(amount: number, zone: Zone): boolean {
    if (this.state === "dying" || this.invulnerable > 0) return false;
    this.flash = 0.07;
    this.sinceDamage = 0;
    this.rig.jolt((amount / this.def.hp) * (zone === "body" ? 2.2 : 3.2));
    if (this.def.cloak) this.reveal();
    if (zone === "shield") {
      this.shield = Math.max(0, this.shield - amount);
      if (this.shield === 0) this.breakShield();
      return false;
    }
    // A hit on the head is critical, and enough of them take it off. Without its head, every hit does as much.
    const onHead = zone === "head" && !this.molted;
    this.hp -= amount * (onHead ? this.def.headMult : this.molted ? this.def.headlessMult : this.def.bodyMult);
    // A burst of damage can't skip a phase.
    const next = this.def.phases[this.phase];
    if (next && this.hp <= this.def.hp * next.at) {
      this.hp = this.def.hp * next.at;
      this.phase++;
      this.phaseChanged = true;
      this.invulnerable = next.invulnerableFor;
      return false;
    }
    if (onHead && this.headOpen && this.hp > 0) {
      this.headHp -= amount;
      if (this.headHp <= 0) this.molt();
    }
    return this.hp <= 0;
  }

  /** Stops it for a while. Bosses shake it off sooner. Returns the seconds it lasts, or 0 if it had no effect. `from` is where it came from. */
  shock(seconds: number, from?: Vec): number {
    if ((from ? this.covers(from) : this.shield > 0) || this.presence < 1 || this.state === "dying" || this.invulnerable > 0) return 0;
    if (this.def.phases.length) {
      if (this.untilShock > 0) return 0;
      this.untilShock = SHOCK.bossRest;
      seconds *= SHOCK.bossShare;
    }
    if (this.def.cloak) this.reveal();
    return this.halt(seconds);
  }

  /** Whatever it was doing is lost. */
  private halt(seconds: number): number {
    this.shocked = Math.max(this.shocked, seconds);
    this.jump = this.lunge = null;
    if (this.def.leap) this.next = null;
    this.untilLunge = Math.max(this.untilLunge, 1.5);
    this.stopWeapons();
    this.lobbing = this.dodging = 0;
    this.untilLob = Math.max(this.untilLob, 1);
    if (this.raising) this.shieldWait = Math.max(this.shieldWait, 1);
    this.raising = 0;
    this.cooldown = Math.max(this.cooldown, 0.4);
    // What it was about to do is lost. A boss without its shield stays stunned.
    if (["windup", "fire", "recover", "slash", "cloak"].includes(this.state)) this.enter("move");
    return seconds;
  }

  private molt() {
    this.molted = true;
    this.stopWeapons();
    this.cooldown = 0.5;
    this.shield = this.raising = this.lobbing = 0;
    this.enter(this.def.fixed ? "stunned" : "move");
  }

  /** Dead, but glowing for a moment before it explodes. */
  startDying() {
    this.shield = this.raising = this.lobbing = 0;
    this.stopWeapons();
    this.enter("dying");
  }

  private stopWeapons() {
    this.sweeping = null;
    this.dropRail();
    for (const a of this.arming) {
      if (a.time >= 0) a.wait = Math.max(a.wait, 1.5);
      a.time = -1;
    }
  }

  // ---------- The shield it raises ----------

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
  covers(p: Vec): boolean {
    if (this.shield <= 0) return false;
    if (!this.def.hex!.pane) return true;
    const x = p.x - this.pos.x, z = p.z - this.pos.z;
    return x * Math.sin(this.yaw) + z * Math.cos(this.yaw) > 0.25 * Math.hypot(x, z);
  }

  private breakShield() {
    const h = this.def.hex!;
    this.shieldWait = h.recharge;
    this.shieldedAt = this.hp;
    if (!this.def.fixed) this.halt(h.stagger);
    else {
      this.stopWeapons();
      this.lobbing = 0;
      this.enter("stunned");
    }
  }

  private guard(dt: number, game: Game) {
    const h = this.def.hex;
    if (this.struck) this.struck.age += dt;
    if (!h) return;
    const at = { ...this.pos };
    // Once up, it stays up until it is broken.
    if (this.shield > 0) return;
    if (this.shocked > 0 || this.molted || this.presence < 1 || this.state === "arrive") return;
    if (this.raising > 0) {
      this.raising += dt;
      if (this.raising < h.raise) return;
      this.raising = 0;
      this.shield = this.def.shieldHp;
      this.struck = null;
      return;
    }
    if (this.shieldWait > 0) {
      this.shieldWait -= dt;
      if (this.shieldWait <= 0) game.emit({ type: "hexReady", at });
      return;
    }
    if (this.state === "stunned" || this.cloaked > 0 || this.state === "cloak") return;
    // It takes a good deal of damage since the last one before it raises another.
    if (this.shieldedAt - this.hp < this.def.hp * h.hurt) return;
    this.raising = dt;
    game.emit({ type: "hexUp", at, kind: this.kind });
  }

  private enter(state: State) {
    this.state = state;
    this.time = 0;
  }

  update(dt: number, game: Game) {
    this.hurry = game.pressure;
    this.wait = game.rules.wait;
    this.act(dt, game);
    this.rig.update(dt, this, game.playerChest());
  }

  /** Stands and looks at the player, for a closer look in a test map. */
  private idle(dt: number, game: Game, to: Vec) {
    this.sees = false;
    this.vel.x = this.vel.z = 0;
    this.jump = this.lunge = this.wall = null;
    if (this.state === "arrive") {
      this.comeIn(dt, game, to);
      if (this.time >= this.appear) this.enter("move");
      return;
    }
    if (this.state !== "move") this.enter("move");
    this.settle(dt);
    this.turnTo(Math.atan2(to.x, to.z), dt);
    this.move(dt);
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
    if (this.phaseChanged) {
      this.phaseChanged = false;
      if (this.rules!.shieldRefills && !this.molted) {
        this.shield = this.def.shieldHp;
        this.raising = 0;
        this.struck = null;
        game.emit({ type: "hexUp", at: { ...this.pos }, kind: this.kind });
        if (this.state === "stunned") this.enter("move");
      }
      game.nextPhase(this, this.rules!);
    }
    this.fade(dt, game);
    this.guard(dt, game);
    this.untilShock -= dt;
    if (this.shocked > 0) return this.hang(dt);
    const target = game.playerChest();
    const to = sub(target, this.eye(0.7));
    const flat = Math.hypot(to.x, to.z);

    this.lookTimer -= dt;
    if (this.lookTimer <= 0) {
      this.lookTimer = 0.1;
      this.sees = canSee(this.eye(0.8), target, this.walls);
    }
    this.pointGun(dt, target);
    this.sinceSeen = this.sees ? 0 : this.sinceSeen + dt;

    if (game.peace) return this.idle(dt, game, to);
    if (this.def.fixed) return this.hold(dt, game, target, to);
    this.untilJump -= dt;
    this.backOff -= dt;
    this.untilLunge -= dt;
    this.untilClimb -= dt;
    if (this.jump) return this.fly(dt, game, to);
    if (this.lunge) return this.dash(dt, game, to, flat);
    if (this.wall) return this.cling(dt, game, target, to);
    this.settle(dt);
    this.throwMortar(dt, game, length(to));
    this.useExtras(dt, game, target, length(to));

    let wishX = 0, wishZ = 0;
    if (this.state === "arrive") {
      this.comeIn(dt, game, to);
      if (this.time >= this.appear) {
        this.enter("move");
        if (this.def.leap) game.emit({ type: "charge", at: { ...this.pos }, kind: this.kind });
      }
    } else if (this.state === "leave") {
      if (this.time >= VANISH) {
        this.teleport(this.destination!);
        this.sinceBlink = this.sinceSeen = 0;
        this.appear = REAPPEAR;
        this.enter("arrive");
        game.emit({ type: "teleport", at: { ...this.pos }, kind: this.kind, time: this.arrivesIn });
      }
    } else {
      this.wishY = 0;
      this.untilSlash -= dt;
      this.slashIfClose(game, to, flat);
      // The end of a blow is aimed: whoever gets out of its way is safe.
      if (!(this.state === "slash" && this.def.slash!.weapon && this.time > this.def.slash!.windup - COMMIT)) this.turnTo(Math.atan2(to.x, to.z), dt);
      if (this.state === "move") {
        const wish = this.molted ? this.rush(game, to, flat) : this.def.fly ? this.flyWish(dt, game) : this.manoeuvre(game, to, flat);
        wishX = wish.x;
        wishZ = wish.z;
        if (!this.wall) this.consider(game, to, flat); // it may have grabbed a wall just now
      } else if (this.state === "cloak") {
        const wish = this.relocate(dt, game);
        wishX = wish.x;
        wishZ = wish.z;
      } else if (this.state === "slash") {
        // Runners keep coming while they swing, so stepping back is not enough.
        if (this.def.leap && flat > 1.8) {
          const v = (this.def.walk * 0.85) / flat;
          wishX = to.x * v;
          wishZ = to.z * v;
        }
        const step = this.def.slash!.step;
        if (step && flat > this.def.slash!.range * 0.7 && this.time < this.def.slash!.windup) {
          wishX = (to.x / flat) * step;
          wishZ = (to.z / flat) * step;
        }
        this.slash(game, flat, to);
      }
      else this.shoot(dt, game, target);
    }

    // Keep a little space from each other.
    for (const e of game.enemies) {
      if (e === this) continue;
      const dx = this.pos.x - e.pos.x, dz = this.pos.z - e.pos.z, d = Math.hypot(dx, dz);
      const room = this.halfWidth + e.halfWidth + (this.kind === "rusher" && e.kind === "rusher" ? 1.2 : 0.5); // a spider's legs reach further than its body
      if (d < room && d > 0.01 && Math.abs(this.pos.y - e.pos.y) < 2 && this.state === "move" && !this.def.cloak) {
        wishX += (dx / d) * 3;
        wishZ += (dz / d) * 3;
      }
    }

    if (this.def.fly || this.def.dodge) this.untilDodge -= dt;
    if (this.def.fly) this.steer(dt, wishX, wishZ);
    else if (this.sidestep(dt)) wishX = wishZ = 0;
    const k = this.def.fly || this.dodging > 0 ? 0 : 1 - Math.exp(-(this.grounded ? 10 : 2) * dt);
    this.vel.x += (wishX - this.vel.x) * k;
    this.vel.z += (wishZ - this.vel.z) * k;
    if (this.def.leap && this.grounded && flat > 0.01 && Math.abs(to.y) < 1.2) this.keepOff(game, to, flat);
    const before = { ...this.pos };
    this.move(dt);
    this.stride += Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
  }

  /** Brakes a runner a leg's length from the player, however fast it comes in, and backs it off if it is nearer. */
  private keepOff(game: Game, to: Vec, flat: number) {
    const most = Math.max((flat - NEAREST) * 20, game.onFloor(this.pos.y) ? -4 : 0), toward = (this.vel.x * to.x + this.vel.z * to.z) / flat;
    if (toward <= most) return;
    this.vel.x += ((most - toward) * to.x) / flat;
    this.vel.z += ((most - toward) * to.z) / flat;
  }

  /** Faces the player while its body is made, and says when it wakes up. */
  private comeIn(dt: number, game: Game, to: Vec) {
    this.yaw = Math.atan2(to.x, to.z);
    const wakes = SOLID * this.appear;
    if (this.time >= wakes && this.time - dt < wakes) game.emit({ type: "awake", at: { ...this.pos }, kind: this.kind, height: this.height });
  }

  /** Shocked: no thinking, only sliding to a halt and falling. */
  private hang(dt: number) {
    this.shocked = Math.max(0, this.shocked - dt);
    this.stinging = Math.max(0, this.stinging - dt);
    this.time -= dt; // the current state waits
    this.letGo();
    this.settle(dt);
    if (this.def.fixed) return;
    const k = Math.exp(-6 * dt);
    this.vel.x *= k;
    this.vel.z *= k;
    if (this.def.fly) this.vel.y = 0;
    this.move(dt);
  }

  /** Everything an enemy that never moves can do. */
  private hold(dt: number, game: Game, target: Vec, to: Vec) {
    const { spray, hex } = this.def;
    if (this.state === "arrive") {
      this.comeIn(dt, game, to);
      if (this.time >= this.appear) this.enter("move");
      return;
    }
    if (this.state === "stunned") {
      this.sweeping = null;
      this.lobbing = 0;
      if (this.time < (this.molted ? 0.5 : hex!.stagger)) return;
      this.shots = 0;
      return this.enter(this.molted ? "spray" : "move");
    }
    if (this.state === "spray") {
      // Without eyes it fires at the last thing it heard.
      const heard = game.noise ?? target, muzzle = this.muzzle(this.shots);
      this.turnTo(Math.atan2(heard.x - this.pos.x, heard.z - this.pos.z), dt);
      if (this.time >= this.shots * spray!.spacing) {
        this.kick(this.shots++, 0.7);
        this.fireBolt(game, muzzle, heard, spray!.speed, spray!.damage, 0.16);
      }
      if (this.time >= spray!.duration) this.enter("rest");
      return;
    }
    if (this.state === "rest") {
      this.shots = 0;
      if (this.time >= spray!.rest) this.enter("spray");
      return;
    }
    this.turnTo(Math.atan2(to.x, to.z), dt);
    this.sweep(dt, game, to);
    // The guns wait while the beams turn.
    if (this.sweeping) return this.stopExtras();
    this.throwMortar(dt, game, length(to));
    this.useExtras(dt, game, target, length(to));
    if (this.state === "move") this.consider(game, to, 0);
    else this.shoot(dt, game, target);
  }

  // ---------- Turning beams ----------

  /** Where the beams start and end now. */
  beams(): { from: Vec; to: Vec }[] {
    const s = this.def.sweep, w = this.sweeping;
    if (!s || !w) return [];
    const from = { x: this.pos.x + s.from[0], y: this.pos.y + s.from[1], z: this.pos.z + s.from[2] };
    return Array.from({ length: s.arms }, (_, i) => {
      const a = w.angle + (i * 2 * Math.PI) / s.arms, d = { x: Math.sin(a), y: 0, z: Math.cos(a) };
      return { from, to: along(from, d, castWalls(from, d, s.reach, this.walls)) };
    });
  }

  private sweep(dt: number, game: Game, to: Vec) {
    const s = this.def.sweep;
    if (!s || !this.rules?.sweeps) return;
    if (!this.sweeping) {
      this.untilSweep -= dt;
      if (this.untilSweep > 0 || this.state !== "move" || this.lobbing > 0) return;
      // Starts at right angles to the player, so there is time to see which way it turns.
      this.sweeping = { time: 0, angle: Math.atan2(to.x, to.z) + Math.PI / 2, turn: game.random() < 0.5 ? 1 : -1, sinceHit: Infinity };
      game.emit({ type: "sweep", at: { ...this.pos }, warning: s.warning, duration: s.duration });
    }
    const w = this.sweeping, before = w.time - s.warning;
    w.time += dt;
    w.sinceHit += dt;
    if (before < 0) return;
    if (before >= s.duration) {
      this.sweeping = null;
      this.untilSweep = s.cooldown * this.pace;
      return;
    }
    const back = this.phase + 1 >= s.reversesFrom && before > s.duration / 2;
    w.angle += ((back ? -w.turn : w.turn) * s.turnDeg * Math.PI * dt) / 180 / s.duration;
    if (w.sinceHit < s.hitsOncePer) return;
    const box = game.playerBox();
    for (const { from, to } of this.beams()) {
      const v = sub(to, from);
      if (rayBox(from, unit(v), box, s.thickness / 2) > length(v)) continue;
      if (game.shielded(from)) continue;
      w.sinceHit = 0;
      game.hurtPlayer(s.damage, this.pos);
      return;
    }
  }

  private fireBolt(game: Game, from: Vec, at: Vec, speed: number, damage: number, spread: number, splash = 0, homing = 0, weapon: WeaponName = this.def.weapon) {
    const d = unit(sub(at, from));
    d.x += (game.random() - 0.5) * spread;
    d.y += (game.random() - 0.5) * spread;
    d.z += (game.random() - 0.5) * spread;
    game.launch(this.kind, from, d, speed, damage, splash, homing, weapon);
  }

  // ---------- Railgun ----------

  /** The beam sits on the player until it locks. Then it follows no faster than `follow`, so a walk doesn't dodge it but a sprint, a dash or cover does. */
  private aimRail(dt: number, muzzle: Vec, target: Vec, follow: number | null) {
    if (follow === null || !this.aimPoint) this.aimPoint = { ...target };
    else {
      const v = sub(target, this.aimPoint), l = length(v), step = Math.min(l, follow * dt);
      if (l > 1e-6) this.aimPoint = along(this.aimPoint, unit(v), step);
    }
    const d = unit(sub(this.aimPoint, muzzle));
    this.aimFrom = muzzle;
    this.locked = follow !== null;
    this.aim = along(muzzle, d, castWalls(muzzle, d, 90, this.walls));
  }

  private fireRail(game: Game, muzzle: Vec, damage: number) {
    const d = unit(sub(this.aimPoint!, muzzle)), dome = wardStops(game.ward, muzzle, d), wall = Math.min(castWalls(muzzle, d, 90, this.walls), dome);
    if (wall === dome) game.emit({ type: "wardHit", at: along(muzzle, d, dome) });
    if (rayBox(muzzle, d, game.playerBox()) < wall) game.hurtPlayer(damage, this.pos);
    game.emit({ type: "beam", from: muzzle, to: along(muzzle, d, wall), weapon: "rail" });
    this.dropRail();
  }

  private dropRail() {
    this.aim = this.aimFrom = this.aimPoint = null;
    this.locked = false;
  }

  // ---------- Weapons on their own timers ----------

  private stopExtras() {
    if (this.arming.some((a) => a.x.name === "rail" && a.time >= 0)) this.dropRail();
    for (const a of this.arming) a.time = -1;
  }

  private useExtras(dt: number, game: Game, target: Vec, distance: number) {
    if (!this.arming.length) return;
    // A sniper has one mind: it never uses both guns at once.
    const single = !!this.def.cloak, busy = this.state === "windup" || this.state === "fire";
    if (this.molted || this.presence < 1 || this.state === "arrive" || this.state === "slash" || this.state === "stunned" || this.state === "cloak" || this.cloaked > 0) return this.stopExtras();
    for (const a of this.arming) {
      const { x } = a, from = (n: number) => this.pointOn(x.bones[n % x.bones.length], x.muzzles[n % x.muzzles.length]);
      if (a.time < 0) {
        a.wait -= dt;
        if (a.wait > 0 || !this.sees || this.phase + 1 < x.fromPhase || distance < x.range[0] || distance > x.range[1]) continue;
        if ((single && busy) || this.arming.some((o) => o.time >= 0)) continue;
        a.time = 0;
        a.shots = 0;
        game.emit({ type: "windup", kind: this.kind, at: { ...this.pos }, weapon: x.name, time: x.windup + (x.name === "rail" ? x.lock : 0) });
      }
      a.time += dt;
      if (x.name === "rail") {
        const muzzle = from(this.volleys);
        this.aimRail(dt, muzzle, target, a.time < x.windup ? null : x.follow);
        if (a.time < x.windup + x.lock) continue;
        this.fireRail(game, muzzle, x.damage);
        this.rig.recoil(x.bones[this.volleys++ % x.bones.length], 1.4);
      } else {
        if (a.time < x.windup + a.shots * x.spacing) continue;
        this.fireBolt(game, from(a.shots), target, x.speed, x.damage, 0.22, 0, x.homing, "needles");
        this.rig.recoil(x.bones[a.shots % x.bones.length], 0.4);
        if (++a.shots < x.count) continue;
      }
      a.time = -1;
      a.wait = x.cooldown * this.pace * (0.8 + game.random() * 0.4);
    }
  }

  // ---------- Mortar arm ----------

  private throwMortar(dt: number, game: Game, distance: number) {
    const m = this.def.mortar;
    if (!m || this.molted || this.presence < 1 || this.state === "arrive") return;
    this.untilLob -= dt;
    if (this.lobbing > 0) {
      this.lobbing -= dt;
      if (this.lobbing > 0) return;
      const i = this.lobs % m.muzzles.length;
      game.lob(this.pointOn(m.bones[i], m.muzzles[i]), m);
      this.rig.recoil(m.bones[i], 1.2);
      // The next shell of the pair follows from the other shoulder.
      this.lobbing = ++this.lobs < m.count ? m.spacing : 0;
      this.untilLob = m.cooldown * this.pace - m.windup;
    } else if (this.untilLob <= 0 && this.state !== "slash" && distance >= m.range[0] && distance <= m.range[1]) {
      this.lobs = 0;
      this.lobbing = m.windup;
    }
  }

  // ---------- Climbing ----------

  /** How the rig has to turn the body to lie on the wall. */
  get surface() { return this.def.climb ? { lean: this.lean * this.lean * (3 - 2 * this.lean), heading: this.heading } : undefined; }

  /** Where it looks from, as a share of its height. On a wall that is out from the wall. */
  private eye(share: number): Vec {
    const f = this.wall?.face, up = this.height * share * (f ? 1 - this.lean : 1), out = f ? this.height * share * this.lean : 0;
    return { x: this.pos.x + (f ? f.nx * out : 0), y: this.pos.y + up, z: this.pos.z + (f ? f.nz * out : 0) };
  }

  /** A spot on a wall in the player's view, away from where it is. */
  private findWall(game: Game): { goal: Vec; field: FlowField | null } | null {
    const c = this.def.climb, faces = c ? game.climbs() : [];
    if (!c || !game.area || !faces.length) return null;
    const chest = game.playerChest(), floor = this.wall ? this.foot(this.wall, c.stand) : this.pos, here = game.routeTo(floor);
    const taken = game.enemies.flatMap((e) => (e !== this && e.next ? [e.foot(e.next, c.stand)] : e !== this && e.wall ? [e.foot(e.wall, c.stand)] : []));
    const good = faces.flatMap((face) => {
      const along = (game.random() - 0.5) * (face.w - 2 * c.margin), most = Math.min(c.height[1], face.y1 - face.y0);
      if (most < c.height[0] || face.w <= 2 * c.margin || Math.abs(face.y0 - floor.y) > 0.5) return [];
      const spot = { face, along, top: c.height[0] + game.random() * (most - c.height[0]) }, goal = this.foot(spot, c.stand);
      const far = Math.hypot(goal.x - floor.x, goal.z - floor.z), away = Math.hypot(chest.x - goal.x, chest.z - goal.z);
      const front = ((chest.x - goal.x) * face.nx + (chest.z - goal.z) * face.nz) / (away || 1);
      if (far < 3 || far > 24 || away < c.away[0] || away > c.away[1] || front < 0.25 || taken.some((t) => length(sub(t, goal)) < 2.5) || !here.direction(goal.x, goal.z)) return [];
      return canSee({ ...this.foot(spot, 1), y: face.y0 + spot.top }, chest, this.walls) ? [{ spot, goal }] : [];
    });
    if (!good.length) return null;
    // Rather where the player isn't looking.
    const behind = good.filter((o) => game.watched(o.goal) < VIEW), pool = behind.length ? behind : good;
    const { spot, goal } = pool[Math.floor(game.random() * pool.length)];
    this.next = spot;
    return { goal, field: game.routeTo(goal) };
  }

  /** The floor in front of a place on a wall, this far out from it. */
  private foot({ face: f, along }: { face: Climb; along: number }, out: number): Vec {
    return { x: f.x - f.nz * along + f.nx * out, y: f.y0, z: f.z + f.nx * along + f.nz * out };
  }

  /** At the foot of the wall it turns to it and starts up. */
  private mount() {
    const yaw = Math.atan2(-this.next!.face.nx, -this.next!.face.nz);
    this.wall = { ...this.next!, up: 0, leaving: false };
    this.next = null;
    this.heading = wrap(this.yaw - yaw);
    this.yaw = yaw;
    this.lean = 0;
  }

  /** Up the wall, a rest there to fire, and down again. It moves without the usual collisions, on a face the map says is free. */
  private cling(dt: number, game: Game, target: Vec, to: Vec) {
    const w = this.wall!, c = this.def.climb!, before = { ...this.pos };
    const turn = (goal: number, rate: number) => {
      const d = wrap(goal - this.heading);
      this.heading += Math.max(-rate * dt, Math.min(rate * dt, d));
      return Math.abs(d) < 0.15;
    };
    if (w.leaving) {
      turn(Math.PI, 9);
      if (w.up > 0) w.up = Math.max(0, w.up - c.speed * dt);
      else if (Math.abs(wrap(Math.PI - this.heading)) < 0.15) this.lean = Math.max(0, this.lean - dt / LEAN);
    } else if (this.lean < 1) {
      if (turn(0, 12)) this.lean = Math.min(1, this.lean + dt / LEAN);
    } else if ((this.state === "cloak" || c.pounce) && w.up < w.top - c.body && !(c.pounce && this.sinceDamage < 0.3 && this.dropOn(game, to))) {
      turn(0, 12);
      w.up = Math.min(w.top - c.body, w.up + c.speed * dt);
    } else if (c.pounce) {
      const s = Math.sin(this.yaw), k = Math.cos(this.yaw);
      const ready = turn(Math.atan2(to.x * k - to.z * s, to.y), 7);
      this.waited += dt;
      // It waits for the player to look away, but not for long.
      if (ready && (this.waited > c.pounce.patience * 0.6 || game.watched(this.pos) < VIEW || this.sinceDamage < 0.5)) this.dropOn(game, to);
      if (!this.jump && this.waited > c.pounce.patience) w.leaving = true;
    } else {
      if (this.state === "cloak") {
        this.cooldown = 0.35;
        this.enter("move");
      }
      const s = Math.sin(this.yaw), k = Math.cos(this.yaw);
      turn(Math.atan2(to.x * k - to.z * s, to.y), 5);
      if (this.state === "move") this.consider(game, to, Math.hypot(to.x, to.z));
      else this.shoot(dt, game, target);
    }
    const l = this.lean * this.lean * (3 - 2 * this.lean), at = this.foot(w, c.stand * (1 - l));
    this.pos = { x: at.x, y: w.face.y0 + c.body * l + w.up, z: at.z };
    this.vel = { x: (this.pos.x - before.x) / dt, y: (this.pos.y - before.y) / dt, z: (this.pos.z - before.z) / dt };
    this.stride += length(sub(this.pos, before));
    this.grounded = true;
    if (w.leaving && this.lean === 0) {
      this.wall = null;
      this.vel.y = 0;
      this.settle(dt);
    }
  }

  /** Stunned on a wall, it drops off. */
  private letGo() {
    if (!this.wall) return;
    const at = this.foot(this.wall, this.def.climb!.stand);
    this.pos = { ...at, y: this.pos.y };
    this.vel = { x: 0, y: 0, z: 0 };
    this.wall = null;
    this.grounded = false;
  }

  /** From the wall right at the player, if nothing is in between. */
  private dropOn(game: Game, to: Vec): boolean {
    const c = this.def.climb!, l = c.pounce!, flat = Math.hypot(to.x, to.z), p = game.player.pos;
    if (flat < l.range[0] || flat > l.range[1] || !this.sees || this.cooldown > 0) return false;
    if (game.enemies.some((e) => e !== this && e.jump)) return false;
    const from = { ...this.foot(this.wall!, c.stand), y: this.pos.y };
    for (const back of [NEAREST, 1.1]) {
      const x = p.x - (to.x / flat) * back, z = p.z - (to.z / flat) * back, goal = { x, y: game.floorBelow(x, p.y + 0.5, z), z };
      if (goal.y < p.y - 2.5 || goal.y > from.y || this.overlaps({ ...goal, y: goal.y + 0.02 })) continue;
      const vel = this.arc(goal, from, [0.25, 0.8]);
      if (!vel) continue;
      this.jump = { goal, crouch: l.warn, wait: l.warn, vel, flying: false };
      game.emit({ type: "windup", kind: this.kind, at: { ...this.pos }, weapon: "dash", time: l.warn });
      return true;
    }
    return false;
  }

  /** A spider on its way to a wall. Null when it has none in mind or gives up. */
  private prowl(game: Game, flat: number): { x: number; z: number } | null {
    const l = this.def.climb?.pounce;
    if (!l) return null;
    if (!this.next) {
      if (this.untilClimb > 0 || (flat < 6 && !this.fleeing) || !this.grounded || !game.area || this.backOff > 0) return null;
      this.untilClimb = l.every[0] + this.dice() * (l.every[1] - l.every[0]);
      if ((this.dice() > l.chance && !this.fleeing) || !game.onFloor(this.pos.y)) return null;
      this.walkTo = this.findWall(game);
      if (!this.walkTo) {
        this.untilClimb = 1;
        this.fleeing = false;
        return null;
      }
      this.lateAt = game.time + 5;
    }
    const { goal, field } = this.walkTo!, x = goal.x - this.pos.x, z = goal.z - this.pos.z, d = Math.hypot(x, z);
    if ((flat < 3.5 && !this.fleeing) || game.time > this.lateAt) { // too late for that
      this.next = null;
      this.fleeing = false;
      return null;
    }
    if (d < 0.45) {
      this.fleeing = false;
      this.waited = 0;
      this.mount();
      return { x: 0, z: 0 };
    }
    const dir = (d > 1.5 && field?.direction(this.pos.x, this.pos.z)) || { x: x / d, z: z / d }, speed = Math.min(this.walk, d * 8);
    return { x: dir.x * speed, z: dir.z * speed };
  }

  /** Back on its feet after a wall. */
  private settle(dt: number) {
    if (!this.def.climb || (this.lean === 0 && this.heading === 0)) return;
    this.lean = Math.max(0, this.lean - dt / this.def.climb.fall);
    if (this.lean > 0) return;
    this.yaw += this.heading;
    this.heading = 0;
  }

  // ---------- Cloak ----------

  private reveal() {
    this.revealed = this.def.cloak!.revealedFor;
    this.hiding = null;
    if (this.state !== "cloak") return;
    this.cooldown = Math.min(this.cooldown, 0.5);
    this.enter("move");
  }

  private fade(dt: number, game: Game) {
    const c = this.def.cloak;
    if (!c) return;
    this.revealed -= dt;
    const hide = this.state === "cloak" && this.revealed <= 0 && !this.molted;
    this.cloaked = hide ? Math.min(1, this.cloaked + dt / c.fadeOut) : Math.max(0, this.cloaked - dt / (this.state === "slash" ? 0.15 : c.fadeIn));
    this.untilHum -= dt;
    if (this.cloaked > 0.5 && this.untilHum <= 0 && length(sub(this.pos, game.player.pos)) < c.hum) {
      this.untilHum = 0.8;
      game.emit({ type: "hum", at: { ...this.pos } });
    }
  }

  private startCloak(game: Game) {
    const { leap, fadeOut, wait } = this.def.cloak!;
    this.enter("cloak");
    if (wait) {
      this.hiding = wait[0] + game.random() * (wait[1] - wait[0]);
      this.spent = 0;
      this.next = null;
      this.walkTo = this.findWall(game) ?? this.findHide(game);
      if (this.wall) this.wall.leaving = true;
      return;
    }
    // From block to block where there are any. It never walks down.
    if (this.grounded && this.findTop(game, leap).slice(0, 6).some((top) => this.leapTo(top, fadeOut))) return;
    this.walkTo = this.findSpot(game);
  }

  /** A place behind cover on the floor, out of the player's sight and away from where it is. */
  private findHide(game: Game): { goal: Vec; field: FlowField | null } | null {
    if (!game.area) return null;
    const p = game.player.pos, taken = game.enemies.flatMap((e) => (e !== this && e.def.cloak?.wait ? [e.walkTo?.goal ?? e.pos] : []));
    const here = game.routeTo(this.pos);
    const good = game.hides().filter((s) => length(sub(s, this.pos)) > 5 && length(sub(s, this.pos)) < 30 && length(sub(s, p)) > 7 && length(sub(s, p)) < 32
      && taken.every((t) => length(sub(t, s)) > 3) && here.direction(s.x, s.z));
    const out = game.hidden(good), behind = out.filter((s) => game.watched(s) < VIEW), pool = behind.length ? behind : out;
    if (!pool.length) return null;
    const goal = pool[Math.floor(game.random() * pool.length)];
    return { goal, field: game.routeTo(goal) };
  }

  /** Somewhere it can walk to on this level, best with a view of the player. */
  private findSpot(game: Game): { goal: Vec; field: FlowField | null } | null {
    const [min, max] = this.def.cloak!.relocate, chest = game.playerChest(), low = game.onFloor(this.pos.y);
    let spare: { goal: Vec; field: FlowField | null } | null = null;
    const field = low ? game.routeTo(this.pos) : null;
    for (let i = 0; i < 40; i++) {
      const a = game.random() * Math.PI * 2, r = min + game.random() * (max - min);
      const x = this.pos.x + Math.cos(a) * r, z = this.pos.z + Math.sin(a) * r;
      const goal = { x, y: game.floorBelow(x, this.pos.y + 0.5, z), z };
      if (Math.abs(goal.y - this.pos.y) > 0.3 || this.overlaps(goal)) continue;
      // The map runs from here, and a way there is also a way back.
      if (field ? !field.direction(x, z) : !this.clearWalk(game, goal)) continue;
      const seen = canSee({ x, y: goal.y + this.height * 0.8, z }, chest, this.walls);
      const spot = { goal, field: null };
      if (!seen || length(sub(goal, chest)) < 10) spare ??= spot;
      else {
        spare = spot;
        break;
      }
    }
    if (spare && low) spare.field = game.routeTo(spare.goal);
    return spare;
  }

  /** Whether a straight walk stays on the same floor and meets no wall. */
  private clearWalk(game: Game, goal: Vec) {
    const from = { ...this.pos, y: this.pos.y + 0.6 }, v = sub(goal, this.pos), l = length(v), d = unit(v);
    if (castWalls(from, d, l, this.walls, this.halfWidth) < l) return false;
    for (let t = 1; t < l; t += 0.8) {
      const p = along(from, d, t);
      if (Math.abs(game.floorBelow(p.x, p.y, p.z) - this.pos.y) > 0.3) return false;
    }
    return true;
  }

  private relocate(dt: number, game: Game) {
    const { maxTime, speed, wait } = this.def.cloak!;
    const to = this.walkTo;
    const flat = to ? Math.hypot(to.goal.x - this.pos.x, to.goal.z - this.pos.z) : 0;
    if (this.next) {
      if (this.time > maxTime) this.next = null;
      else if (flat < 0.4 && this.grounded) this.mount();
    }
    if (!this.next && !this.wall && this.hiding !== null && (this.time > maxTime || !to || flat < 0.6)) {
      this.hiding -= dt;
      if (this.hiding > 0) return { x: 0, z: 0 };
      this.hiding = null;
      this.time = 0;
    }
    if (this.wall) return { x: 0, z: 0 };
    if (wait && !this.next && this.hiding === null) {
      // From cover it creeps closer until it has a clear shot.
      const to = sub(game.player.pos, this.pos), again = length(sub(this.pos, this.firedAt)) < 4 && this.time < 2;
      if ((this.sees && !again && length(to) < this.def.attack.range[1] - 3) || this.time > maxTime) {
        this.cooldown = 0.2;
        this.enter("move");
        return { x: 0, z: 0 };
      }
      const way = game.route(this.halfWidth, this.pos.x, this.pos.z) ?? { x: 0, z: 0 };
      return { x: way.x * speed, z: way.z * speed };
    }
    // With nowhere to go it still hides for a moment.
    if (this.time > maxTime || (to ? !this.next && flat < 0.6 : this.time > 2)) {
      this.cooldown = 0.2;
      this.enter("move");
      return { x: 0, z: 0 };
    }
    if (!to) return { x: 0, z: 0 };
    const straight = { x: (to.goal.x - this.pos.x) / flat, z: (to.goal.z - this.pos.z) / flat };
    const dir = (flat > 1.5 && to.field?.direction(this.pos.x, this.pos.z)) || straight;
    return { x: dir.x * speed, z: dir.z * speed };
  }

  // ---------- Jumping between heights ----------

  /** The speed that carries it from here to `goal`, or null when something is in the way. */
  private arc(goal: Vec, from: Vec = this.pos, overs?: number[]): Vec | null {
    const g = 22, far = Math.hypot(goal.x - from.x, goal.z - from.z);
    // Long jumps go higher, unless a ceiling is in the way.
    for (const over of overs ?? [Math.max(1.3, far * 0.1), 1.3, 0.7]) {
      const apex = Math.max(from.y, goal.y) + over, up = Math.sqrt(2 * g * (apex - from.y)), time = up / g + Math.sqrt((2 * (apex - goal.y)) / g);
      const v = { x: (goal.x - from.x) / time, y: up, z: (goal.z - from.z) / time };
      let clear = true;
      for (let t = 0.05; t < time - 0.04 && clear; t += 0.05) clear = !this.overlaps({ x: from.x + v.x * t, y: from.y + up * t - (g * t * t) / 2 + 0.02, z: from.z + v.z * t });
      if (clear) return v;
    }
    return null;
  }

  private leapTo(goal: Vec, crouch: number): boolean {
    const vel = this.arc(goal);
    if (!vel) return false;
    this.jump = { goal, crouch, wait: crouch, vel, flying: false };
    return true;
  }

  private fly(dt: number, game: Game, to: Vec) {
    const j = this.jump!;
    if (!j.flying) {
      this.vel.x = this.vel.z = 0;
      if (!this.wall) this.turnTo(Math.atan2(j.goal.x - this.pos.x, j.goal.z - this.pos.z), dt * 2);
      j.wait -= dt;
      if (j.wait <= 0) {
        j.flying = true;
        this.letGo();
        this.vel = { ...j.vel };
        this.grounded = false;
        game.emit({ type: "leap", at: { ...this.pos }, kind: this.kind });
      }
      if (this.grounded && !this.wall) this.move(dt);
      return;
    }
    // Steered so it comes down on the spot even if it brushed something.
    this.vel.x = j.vel.x;
    this.vel.z = j.vel.z;
    const x = j.goal.x - this.pos.x, z = j.goal.z - this.pos.z;
    if (x * j.vel.x + z * j.vel.z <= 0) this.vel.x = this.vel.z = 0;
    if (this.lean > 0) this.settle(dt);
    else this.turnTo(Math.atan2(to.x, to.z), dt);
    this.move(dt);
    j.wait -= dt;
    if (!this.grounded && j.wait > -4) return;
    this.jump = null;
    this.vel.x = this.vel.z = 0;
    this.untilJump = this.def.leap?.cooldown ?? 0;
    game.emit({ type: "land", at: { ...this.pos }, kind: this.kind });
    if (this.state === "cloak") {
      this.cooldown = 0.2;
      this.enter("move");
    }
  }

  /** The best block top to jump to: away from the player, with a view, and with nobody on it. */
  private findTop(game: Game, [min, max]: [number, number]): Vec[] {
    const chest = game.playerChest();
    const good = game.tops().filter((p) => {
      const d = length(sub(p, this.pos));
      return d > min && d < max && !this.overlaps({ ...p, y: p.y + 0.02 })
        && !game.enemies.some((e) => e !== this && (length(sub(e.pos, p)) < 1.6 || (e.jump && length(sub(e.jump.goal, p)) < 1.6)));
    });
    const worth = (p: Vec) => (canSee({ ...p, y: p.y + this.height * 0.8 }, chest, this.walls) ? 2 : 0) + (length(sub(p, chest)) > 9 ? 1.5 : 0) + game.random();
    return good.map((p) => ({ p, n: worth(p) })).sort((a, b) => b.n - a.n).map((o) => o.p);
  }

  /** Starts a rush at the player if the way is clear. Only one of a pack does so at a time. */
  private gather(game: Game, to: Vec, flat: number): boolean {
    const d = this.def.dash;
    if (!d || this.untilLunge > 0 || !this.grounded || this.dodging > 0 || !this.sees || flat < d.range[0] || flat > d.range[1] || Math.abs(to.y) > 1) return false;
    if (game.enemies.some((e) => e !== this && e.lunge)) return false;
    const way = { x: to.x / flat, y: 0, z: to.z / flat };
    if (castWalls({ ...this.pos, y: this.pos.y + 0.7 }, way, flat - NEAREST, this.walls, this.halfWidth) < flat - NEAREST - 0.01) return false;
    this.lunge = { wait: d.warn, x: 0, z: 0, time: 0 };
    game.emit({ type: "windup", kind: this.kind, at: { ...this.pos }, weapon: "dash", time: d.warn });
    return true;
  }

  /** It crouches with its blades lit, then goes straight for where the player was at that moment. */
  private dash(dt: number, game: Game, to: Vec, flat: number) {
    const l = this.lunge!, d = this.def.dash!;
    if (l.wait > 0) {
      this.vel.x = this.vel.z = 0;
      this.turnTo(Math.atan2(to.x, to.z), dt);
      l.wait -= dt;
      if (l.wait <= 0) {
        l.x = (to.x / (flat || 1)) * d.speed;
        l.z = (to.z / (flat || 1)) * d.speed;
        l.time = Math.min(d.most, Math.max(0, flat - NEAREST)) / d.speed;
        game.emit({ type: "dash", at: { ...this.pos }, kind: this.kind });
      }
    } else {
      this.vel.x = l.x;
      this.vel.z = l.z;
      if (flat > 0.01 && Math.abs(to.y) < 1.2) this.keepOff(game, to, flat);
      l.time -= dt;
    }
    const before = { ...this.pos };
    this.move(dt);
    this.stride += Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
    if (l.wait > 0 || l.time > 0) return;
    this.lunge = null;
    this.untilLunge = d.cooldown[0] + this.dice() * (d.cooldown[1] - d.cooldown[0]);
  }

  /** A runner below or above the player jumps to their level. */
  private pounce(game: Game, to: Vec, flat: number) {
    const l = this.def.leap, p = game.player.pos;
    if (!l || this.untilJump > 0 || !this.grounded || !game.player.grounded || flat > l.range) return;
    const rise = p.y - this.pos.y;
    if (Math.abs(rise) < 1.2 || rise > l.up) return;
    this.untilJump = 0.3;
    // Beside the player if there is room, otherwise right at them.
    for (const back of [NEAREST, 1.1, 0]) {
      const x = p.x - (to.x / (flat || 1)) * back, z = p.z - (to.z / (flat || 1)) * back;
      const goal = { x, y: game.floorBelow(x, p.y + 0.5, z), z };
      if (Math.abs(goal.y - p.y) < 0.5 && !this.overlaps({ ...goal, y: goal.y + 0.02 }) && this.leapTo(goal, l.crouch)) return;
    }
    // Too close to the side of the block to get over its edge.
    if (rise > 0) this.backOff = 0.4;
  }

  // ---------- Flying ----------

  private wishY = 0;

  private flyWish(dt: number, game: Game) {
    const f = this.def.fly!, p = game.player.pos;
    this.untilTurn -= dt;
    if (!this.orbit || this.untilTurn <= 0) {
      this.untilTurn = f.changeEvery[0] + game.random() * (f.changeEvery[1] - f.changeEvery[0]);
      for (let i = 0; i < 16; i++) {
        const a = game.random() * Math.PI * 2, r = f.orbit[0] + game.random() * (f.orbit[1] - f.orbit[0]);
        const at = { x: p.x + Math.cos(a) * r, y: p.y + f.altitude[0] + game.random() * (f.altitude[1] - f.altitude[0]), z: p.z + Math.sin(a) * r };
        const v = sub(at, this.pos), l = length(v);
        if (!game.inBounds(at.x, at.z, 0.8) || castWalls(this.middle(), unit(v), l, this.walls, 0.6) < l || !canSee(at, game.playerChest(), this.walls)) continue;
        this.orbit = sub(at, p);
        break;
      }
    }
    this.wishY = this.orbit ? Math.max(-4, Math.min(4, (p.y + this.orbit.y - this.pos.y) * 3)) : 0;
    if (!this.orbit) return { x: 0, z: 0 };
    const x = p.x + this.orbit.x - this.pos.x, z = p.z + this.orbit.z - this.pos.z, l = Math.hypot(x, z) || 1;
    const speed = Math.min(f.speed, l * 3);
    return { x: (x / l) * speed, z: (z / l) * speed };
  }

  private middle() {
    return { x: this.pos.x, y: this.pos.y + this.height / 2, z: this.pos.z };
  }

  /** Smooth flight, with quick sidesteps. */
  private steer(dt: number, wishX: number, wishZ: number) {
    if (this.sidestep(dt)) return;
    const k = 1 - Math.exp(-5 * dt);
    this.vel.x += (wishX - this.vel.x) * k;
    this.vel.z += (wishZ - this.vel.z) * k;
    this.vel.y += (this.wishY - this.vel.y) * k;
  }

  /** True while it darts aside. */
  private sidestep(dt: number): boolean {
    this.dodging -= dt;
    if (this.dodging <= 0) return false;
    this.vel.x = this.dodge.x;
    this.vel.z = this.dodge.z;
    return true;
  }

  /** A shot went by. Drones and spiders that are not busy attacking dart aside, and then this is true. */
  nearMiss(o: Vec, d: Vec, reach: number): boolean {
    const f = this.def.fly ?? (this.def.dodge && { dodge: this.def.dodge });
    if (!f || !this.free) return false;
    const v = sub(this.middle(), o), t = v.x * d.x + v.y * d.y + v.z * d.z;
    if (t < 0 || t > reach + 1 || length(sub(along(o, d, t), this.middle())) > 1) return false;
    if (this.def.dodge) return this.jumpAside(d, this.def.dodge.chance, v.x * -d.z + v.z * d.x >= 0 ? 1 : -1);
    const speed = f.dodge.distance / f.dodge.time, l = Math.hypot(d.x, d.z) || 1;
    // Away from the line of the shot.
    const side = v.x * -d.z + v.z * d.x >= 0 ? 1 : -1;
    this.dodge = { x: (-d.z / l) * side * speed, z: (d.x / l) * side * speed };
    this.dodging = f.dodge.time;
    this.untilDodge = f.dodge.cooldown;
    return true;
  }

  /** Able to dart aside now. */
  private get free() { return this.shocked <= 0 && this.state === "move" && this.untilDodge <= 0 && !this.jump && !this.lunge && !this.wall; }

  /** It was hit from `from`. A spider sometimes jumps aside, and then this is true. */
  flinch(from: Vec, random: () => number): boolean {
    if (!this.def.dodge || !this.free || !this.grounded) return false;
    return this.jumpAside(unit(sub(this.middle(), from)), this.def.dodge.hitChance, random() < 0.5 ? 1 : -1);
  }

  /** Off the line `d` to one side, or to the other if a wall is in the way. Luck decides, so it can still be hit. */
  private jumpAside(d: Vec, chance: number, side: number): boolean {
    const f = this.def.dodge!, l = Math.hypot(d.x, d.z) || 1;
    this.untilDodge = 0.7;
    if (!this.grounded || this.dice() > chance) return false;
    for (const s of [side, -side]) {
      const x = (-d.z / l) * s, z = (d.x / l) * s, to = (n: number) => ({ x: this.pos.x + x * n, y: this.pos.y + 0.05, z: this.pos.z + z * n });
      if (this.overlaps(to(f.distance * 0.5)) || this.overlaps(to(f.distance))) continue;
      this.dodge = { x: (x * f.distance) / f.time, z: (z * f.distance) / f.time };
      this.dodging = f.time;
      this.untilDodge = f.cooldown;
      return true;
    }
    return false;
  }

  /** The tip of a gun, counting through the guns that take turns. */
  muzzle(n = 0): Vec {
    const { muzzles, muzzleBones } = this.def, i = n % muzzles.length;
    return this.pointOn(muzzleBones[i], this.aimed(muzzles[i]));
  }

  /** Throws a gun back after its shot. */
  private kick(n: number, strength: number) {
    const { muzzleBones } = this.def;
    this.rig.recoil(muzzleBones[n % muzzleBones.length], strength);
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

  private turnTo(yaw: number, dt: number) {
    const diff = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    // Behind a held shield it turns slowly, so you can get around it.
    const max = (this.shield > 0 && this.def.hex!.pane ? this.def.hex!.pane.turn : this.def.turn * (this.molted ? 2 : 1)) * dt;
    this.yaw += Math.max(-max, Math.min(max, diff));
  }

  private rush(game: Game, to: Vec, flat: number) {
    return this.walkTowards(game, to, flat, this.def.moltSpeed * (1 + 0.2 * this.hurry), 1.1);
  }

  private get walk() { return this.def.walk * (1 + 0.2 * this.hurry); }

  private manoeuvre(game: Game, to: Vec, flat: number) {
    // Snipers move only while cloaked.
    if (this.def.cloak) return { x: 0, z: 0 };
    const way = this.prowl(game, flat);
    if (way) return way;
    if (this.def.leap) return this.backOff > 0 ? { x: (-to.x / (flat || 1)) * this.walk, z: (-to.z / (flat || 1)) * this.walk } : this.stalk(game, to, this.walkTowards(game, to, flat, this.walk, 2), flat); // it strikes from a leg's length away
    // Under a block the player stands on it sees nothing, so it steps back until it does.
    const above = game.player.pos.y - this.pos.y;
    if (above > 1.2 && !this.sees && flat < 4 + above * 2.5) this.backOff = 0.7;
    if (this.backOff > 0) return { x: (-to.x / (flat || 1)) * this.walk, z: (-to.z / (flat || 1)) * this.walk };
    // Close in until it has a clear shot at mid range, then sidestep.
    if (this.sees && flat < 13 - 5 * this.hurry) {
      if (Math.floor(this.stride / 5) % 2) this.strafe = -Math.abs(this.strafe);
      else this.strafe = Math.abs(this.strafe);
      const s = (this.strafe * this.walk * 0.6) / (flat || 1);
      return { x: to.z * s, z: -to.x * s };
    }
    return this.walkTowards(game, to, flat, this.walk, 2);
  }

  /** Comes in from the side while the player looks its way, to get behind them. */
  private stalk(game: Game, to: Vec, wish: { x: number; z: number }, flat: number) {
    const seen = game.watched(this.pos);
    if (seen < VIEW || flat < 7 || flat > 26 || !this.sees || !(wish.x || wish.z)) return wish;
    this.strafe ||= 1;
    for (const side of [this.strafe, -this.strafe]) {
      const a = 0.95 * side, c = Math.cos(a), s = Math.sin(a), x = (to.x * c + to.z * s) / flat, z = (to.z * c - to.x * s) / flat;
      if (castWalls({ ...this.pos, y: this.pos.y + 0.7 }, { x, y: 0, z }, 2.5, this.walls, this.halfWidth) < 2.5) continue;
      this.strafe = side;
      return { x: x * this.walk, z: z * this.walk };
    }
    return wish;
  }

  private walkTowards(game: Game, to: Vec, flat: number, speed: number, stop: number) {
    if (flat < stop) return { x: 0, z: 0 };
    let dir = { x: to.x / flat, z: to.z / flat };
    // On the floor follow the route around cover. Higher up, walk straight and drop down.
    const near = flat < 4 && this.sees;
    if (game.onFloor(this.pos.y) && !near) dir = game.route(this.halfWidth, this.pos.x, this.pos.z) ?? { x: 0, z: 0 };
    return { x: dir.x * speed, z: dir.z * speed };
  }

  /** Decide whether to attack or teleport. */
  private consider(game: Game, to: Vec, flat: number) {
    const { attack } = this.def;
    this.pounce(game, to, flat);
    if (this.jump || (this.next && !this.molted)) return;
    if (this.gather(game, to, flat)) return;
    if ((this.molted || this.def.slashesAlways) && !this.def.slash?.weapon && this.cooldown <= 0 && !this.def.fixed) {
      if (this.def.slash && flat < this.def.slash.range && Math.abs(to.y) < 2.5) {
        if (this.def.leap) game.emit({ type: "windup", kind: this.kind, at: { ...this.pos }, weapon: "blade", time: this.def.slash.windup });
        return this.enter("slash");
      }
    }
    if (!this.molted && this.cooldown <= 0 && this.sees && !(this.def.cloak && this.arming.some((a) => a.time >= 0))) {
      const d = length(to);
      if (d >= attack.range[0] && d <= attack.range[1]) {
        this.shots = 0;
        game.emit({ type: "windup", kind: this.kind, at: { ...this.pos }, weapon: this.def.weapon, time: attack.windup + (attack.kind === "beam" ? attack.lock : 0) });
        return this.enter("windup");
      }
    }
    if (this.def.fixed) return;
    if (this.def.cloak?.wait && !this.molted && this.time > 1.5 && length(to) > attack.range[1] && this.revealed <= 0) return this.startCloak(game);
    if (this.def.cloak && !this.molted && this.sinceSeen > (this.def.cloak.wait ? 0.7 : 3) && this.sinceSeen < 14 && this.revealed <= 0) return this.startCloak(game);
    // Teleport when it has no way to reach the player.
    const stuck = this.sinceSeen > (this.def.cloak && !this.molted ? 14 : 6) || (this.molted && this.sinceBlink > 7 && this.time > 7);
    if (stuck) {
      const spot = (this.def.cloak && !this.def.cloak.wait && !this.molted && this.findTop(game, [0, Infinity])[0]) || game.spotNearPlayer(this, this.def.fly ? this.def.fly.orbit : this.def.cloak && !this.molted ? [14, 30] : [5, 11]);
      if (!spot) {
        this.sinceBlink = this.sinceSeen = 0;
        return;
      }
      this.destination = spot;
      game.emit({ type: "blink", at: { ...this.pos }, height: this.height });
      this.enter("leave");
    }
  }

  /** A robot that also shoots strikes whoever comes too close, with its head on or off. It breaks off a shot it has only begun to charge. */
  private slashIfClose(game: Game, to: Vec, flat: number) {
    const s = this.def.slash;
    if (!s?.weapon || this.untilSlash > 0 || this.lobbing > 0 || this.jump || !this.sees || flat > s.range || Math.abs(to.y) > 2.5) return;
    const charging = this.state === "windup" && this.time < this.def.attack.windup * 0.6;
    const hiding = this.state === "cloak" && this.time > 0.6 && this.grounded; // whoever finds a cloaked stalker gets the blade
    if (this.state !== "move" && this.state !== "recover" && !charging && !hiding) return;
    if (this.def.attack.kind === "beam") this.dropRail();
    this.hiding = null;
    this.swung = false;
    game.emit({ type: "windup", kind: this.kind, at: { ...this.pos }, weapon: s.weapon, time: s.windup });
    this.enter("slash");
  }

  /** The blow of a robot that also shoots: it swings, and a moment later it lands on whoever is still in front of it. */
  private strike(game: Game, flat: number, to: Vec) {
    const s = this.def.slash!, at = { ...this.pos }, { kind } = this;
    if (!this.swung) {
      if (this.time < s.windup) return;
      this.swung = true;
      this.rig.strike();
      game.emit({ type: "slash", at, kind, weapon: s.weapon });
    }
    if (this.time < s.windup + s.lands!) return;
    const off = Math.atan2(to.x, to.z) - this.yaw, turn = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
    if (flat < s.range + 0.3 && (turn < s.arc! || flat < 0.6) && Math.abs(to.y) < 2.5 && this.sees) {
      const before = game.health + game.shield;
      game.hurtPlayer(s.damage, this.pos);
      if (game.health + game.shield < before) {
        game.emit({ type: "meleeHit", at, kind });
        if (s.stuns) {
          game.stunPlayer();
          this.stinging = STING;
        }
      }
    }
    if (s.weapon === "smash") game.emit({ type: "smash", at: { x: at.x + Math.sin(this.yaw) * s.range * 0.6, y: at.y, z: at.z + Math.cos(this.yaw) * s.range * 0.6 }, kind });
    this.untilSlash = this.molted ? s.moltCooldown! : s.cooldown;
    this.cooldown = Math.max(this.cooldown, 0.7);
    this.enter("move");
  }

  /** 0 to 1: how much electricity runs over its two arms, before and right after a sting. */
  get sting() {
    const s = this.def.slash;
    if (!s?.stuns) return 0;
    return Math.max(this.state === "slash" ? 0.5 * Math.min(1, this.time / s.windup) : 0, Math.min(1, this.stinging / STING * 2));
  }

  private slash(game: Game, flat: number, to: Vec) {
    if (this.def.slash!.weapon) return this.strike(game, flat, to);
    const { damage, range, windup, cooldown, stuns } = this.def.slash!;
    if (this.time < windup) return;
    if (flat < range + 0.4 && Math.abs(to.y) < 2.5) {
      const before = game.health + game.shield;
      game.hurtPlayer(damage, this.pos);
      if (stuns && game.health + game.shield < before) {
        game.stunPlayer();
        this.stinging = STING;
      }
    }
    game.emit({ type: "slash", at: { ...this.pos }, kind: this.kind, weapon: this.def.leap ? "blade" : undefined });
    this.rig.strike();
    this.cooldown = cooldown;
    const wall = this.def.climb?.pounce;
    if (wall && !this.molted && this.dice() < wall.retreat) {
      this.fleeing = true;
      this.untilClimb = 0;
    }
    this.enter("move");
  }

  private shoot(dt: number, game: Game, target: Vec) {
    const a = this.def.attack;
    const muzzle = this.muzzle(this.volleys);
    if (this.state === "windup") {
      if (a.kind === "beam") this.aimRail(dt, muzzle, target, null);
      if (this.time >= a.windup) this.enter("fire");
    } else if (this.state === "fire") {
      if (a.kind === "beam") {
        this.aimRail(dt, muzzle, target, a.follow);
        if (this.time < a.lock) return;
        this.fireRail(game, muzzle, a.damage);
        this.kick(0, 1.6);
        this.enter("recover");
      } else if (a.kind === "burst") {
        if (this.time < this.shots * a.spacing) return;
        this.fireBolt(game, this.muzzle(this.shots), target, a.speed, a.damage, 0.05, a.splash, a.homing);
        this.kick(this.shots, 0.55);
        if (++this.shots >= a.count) this.enter("recover");
      } else {
        game.launch(this.kind, muzzle, unit(sub(target, muzzle)), a.speed, a.damage, a.splash, a.homing, this.def.weapon);
        this.kick(this.volleys++, 1.3);
        this.firedAt = { ...this.pos };
        this.enter("recover");
      }
    } else if (this.time >= a.recover) {
      this.cooldown = a.cooldown * this.pace * (0.8 + game.random() * 0.4);
      // With its shield up it stands its ground.
      if (this.def.cloak && this.revealed <= 0 && this.shield <= 0 && !this.raising && ++this.spent >= this.def.shotsPerSpot) return this.startCloak(game);
      this.enter("move");
    }
  }
}
