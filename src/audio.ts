import { ABILITIES, type AbilityId } from "./abilities/files.ts";
import { BANK, type SoundId } from "./sound/bank.ts";
import { Mixer, type Channel, type Place, type PlayOptions } from "./sound/mixer.ts";
import { Music, type Mood } from "./sound/music.ts";
import { WEAPONS, type Weapon, type WeaponId } from "./weapons.ts";

// Decides which sound goes with what. The sounds themselves are recipes in src/sound/bank.ts.

/** Anything the game reports. Events it doesn't know are ignored, so new ones never break it. */
export interface Heard {
  /** How far the dome reaches. */
  radius?: number;
  type: string;
  at?: Place;
  from?: Place;
  kind?: string;
  zone?: string;
  weapon?: string | number;
  /** Seconds until the first shot of a windup. */
  time?: number;
  /** Which piece of gear: the shock grenade or the arm blaster. */
  what?: string;
  /** The moment of a reload. */
  step?: string;
  /** Which kind of ammo: "primary", "secondary" or "heavy". */
  slot?: string;
  /** For a pair of guns. */
  hand?: "left" | "right";
  crit?: boolean;
  heavy?: boolean;
  closed?: boolean;
  sprint?: boolean;
  /** Fall speed of a landing, in metres a second. */
  speed?: number;
  /** How big a falling piece is. */
  size?: string;
  /** Share of the magazine left after a shot, 0 to 1. The last quarter gets a warning tick. */
  left?: number;
}

/** The parts of the running game that sounds follow from frame to frame. `Game` fits this as it is. */
export interface World {
  player: { pos: Place; vel: Place; grounded: boolean; sliding?: number | null; gliding?: boolean; dashWait?: number; dashesReady?: number };
  health: number;
  /** The player's own. At 0 it is broken. */
  shield?: number;
  /** The revive orb, while it waits. */
  orb?: { pos: Place } | null;
  down?: number;
  checkpoint?: number;
  area?: { id?: string; boss?: { base: string } } | null;
  /** `pressure`, 0 to 1, is how far the enemies' patience has run out. */
  fight?: { wave: number; pressure?: number } | null;
  boss?: { phase?: number } | null;
  map?: { checkpoints?: Place[]; machines?: Machine[]; blocks?: Block[]; grass?: Bed[] };
  /** Enemy shots in the air. */
  shots?: { pos: Place; weapon?: string }[];
  /** Shells in the air. */
  mortars?: { to: Place; time: number; flight: number }[];
  /** Ammo boxes and regen orbs on their way down or on the floor. */
  drops?: { list: { slot: string; pos: Place; landed: boolean }[] };
  enemies: {
    /** Seconds before a raised launcher fires, or 0. */
    lobbing?: number;
    /** Running at the player with a blade. */
    charging?: boolean;
    kind: string; pos: Place; presence: number; shield: number; stride: number; cloaked: number;
    sweeping: { time: number } | null;
    def: { attack: { windup: number; lock?: number }; sweep?: { warning: number } | null };
  }[];
}

/** Something in the map that turns. `reach` is its radius, `speed` degrees a second. */
export interface Machine extends Place { id: string; speed: number; reach: number; hum: string }

interface Block extends Place { w: number; h: number; d: number; role: string; solid: boolean }
interface Bed extends Place { w: number; d: number; clear?: { x: number; z: number; r: number } }
type Surface = "Stone" | "Grass" | "Metal" | "Glass";
/** What is under a foot. Floors that hang in the air, stairs and machinery are metal, and floors on the ground are stone. */
export function surfaceAt({ x, y, z }: Place, map: World["map"]): Surface | null {
  if (!map?.blocks) return null;
  const over = (b: { x: number; z: number; w: number; d: number }, edge: number) => Math.abs(x - b.x) <= b.w / 2 + edge && Math.abs(z - b.z) <= b.d / 2 + edge;
  if (map.grass?.some((g) => Math.abs(y - g.y) < 0.3 && over(g, 0) && !(g.clear && Math.hypot(x - g.clear.x, z - g.clear.z) < g.clear.r))) {
    return "Grass";
  }
  const under = (edge: number) => map.blocks!.find((b) => b.solid && Math.abs(y - b.y - b.h / 2) < 0.3 && over(b, edge));
  const b = under(0) ?? under(0.45);
  return !b ? null : b.role === "glass" ? "Glass" : b.role === "mid" || b.h < 2 ? "Metal" : "Stone";
}

export type Scene = "field" | "under" | "spire" | "summit";
const ROOM: Record<Scene, number> = { field: 0.3, under: 1.15, spire: 0.85, summit: 0.65 };
const MUSIC: Record<Scene, Mood> = { field: "field", under: "under", spire: "climb", summit: "summit" };
/** What is heard now and then around you, and the seconds between. */
const AROUND: Record<Scene, { sounds: SoundId[]; gap: number }> = {
  field: { sounds: ["gust", "insects", "creature", "insects", "gust", "farGroan"], gap: 5 },
  under: { sounds: ["drip", "farGroan", "drip", "farMachine", "drip"], gap: 4 },
  spire: { sounds: ["farMachine", "gust", "farGroan", "farMachine"], gap: 6 },
  summit: { sounds: ["gust", "gust", "farGroan"], gap: 6 },
};
/** How far past its edge a machine is heard, in metres. */
const CARRY = { small: 20, large: 42 };
const OLD_NUMBERS = ["joyeuse", "durendal"];
const BIG = ["brute", "giant"];
const BOXES: Record<string, SoundId> = { regen: "dropRegen", secondary: "dropSecondary", heavy: "dropHeavy" };
/** More health or shield than this in one frame is not healing over time. */
const JUMP = 8;
/** The call each class gives as it wakes. */
/** Decided by Blu: these make no sound until they attack, so you notice them too late. */
const SILENT = ["rusher", "lurker"];
/** What they would otherwise give away, from teleporting in to the warning before an attack. */
const APPROACH = ["teleport", "awake", "charge", "windup", "leap", "dash", "dodge", "climb"];
const AWAKE: Record<string, SoundId> = { drone: "awakeDrone", trooper: "awakeSoldier", brute: "awakeKnight", giant: "awakeKnight", sniper: "awakeStalker" };
const SHIELD_UP: Record<string, SoundId> = { sniper: "hexUpStalker", torus: "hexUpSentry" };
const apart = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export class Sound {
  volume = 0.6;
  /** Set this to choose the background. Left empty, it follows the player's progress. */
  scene: Scene | null = null;
  readonly music = new Music();
  private mixer: Mixer;
  private world: World | null = null;
  private now: Scene = "field";
  private health = Infinity;
  private shield = Infinity;
  private untilAlarm = 0;
  /** How many more falling pieces may be heard right now. */
  private room = 4;
  private alarms = 0;
  private dashes = Infinity;
  private untilWrithe = 2;
  private untilAround = 3;
  private lastAround = "";
  private heardAt = 0;
  private healing = false;
  /** The dome around the player, and how much longer it stands. */
  private dome?: { at: { x: number; y: number; z: number }; radius: number; left: number };
  private splashes = 4;
  private raised = new WeakSet<object>();
  private boxes = new WeakSet<object>();
  private falling = new WeakSet<object>();
  private hidden = new WeakSet<object>();
  private strides = new WeakMap<object, number>();

  constructor(mixer = new Mixer()) {
    this.mixer = mixer;
    // When updates stop, the game is paused, and the score moves behind a wall.
    if (typeof document !== "undefined") setInterval(() => { if (this.heardAt && performance.now() - this.heardAt > 500) this.music.muffle(true); }, 250);
  }

  /** Call from a click, because browsers keep audio off until then. The menu's music starts here too. */
  start() {
    this.mixer.start();
    this.music.start(this.mixer);
  }

  private surface(): Surface {
    return (this.world && surfaceAt(this.world.player.pos, this.world.map)) ?? (this.now === "field" ? "Grass" : "Stone");
  }

  setMusicVolume(v: number) { this.music.setVolume(v); }

  setVolume(v: number) {
    this.volume = v;
    this.mixer.setVolume(v);
  }

  /** One kind of sound by itself: "ambience", "movement" or "weapons" (which includes abilities). */
  setChannel(name: Channel, v: number) { this.mixer.setChannel(name, v); }

  /** Menu sounds: "uiHover", "uiClick", "uiBack", "uiEquip", "uiBind", "uiDeny", "start". */
  ui(id: SoundId) { this.mixer.play(id); }

  /** Call once per frame while playing. When the calls stop, everything that repeats fades out by itself. */
  update(world: World, yaw: number, dt: number) {
    const { mixer } = this, { player, health } = world, { pos, vel } = player;
    this.world = world;
    this.room = Math.min(4, this.room + dt * 10);
    mixer.listen({ x: pos.x, y: pos.y + 1.5, z: pos.z }, yaw);
    const alive = !world.down;

    const torus = world.area?.boss?.base === "torusBoss";
    // The column hall is at ground level but indoors, so it sounds like the halls below.
    // Falling into a pit is not a new place, so this only changes on solid ground.
    if (this.scene) this.now = this.scene;
    else if (player.grounded) this.now = torus ? "summit" : pos.y < -6 || world.area?.id === "columnHall" ? "under" : this.pastTheUnder(world) ? "spire" : "field";
    mixer.setRoom(ROOM[this.now]);
    mixer.keep(`${this.now}Loop`);
    // The court is below ground but open to the sky.
    if (this.now === "under" && world.area?.id === "court") mixer.keep("fieldLoop", { gain: 0.5 });
    this.surroundings(world, dt);

    this.heardAt = typeof performance === "undefined" ? 0 : performance.now();
    this.music.muffle(!alive);
    if (torus && (world.fight || world.boss)) this.music.follow("boss", 0.35 + 0.35 * (world.boss?.phase ?? 0));
    else if (world.fight) this.music.follow(this.now === "under" ? "fightUnder" : "fight", world.area?.boss ? 1 : Math.max(world.fight.pressure ?? 0, 0.35 + 0.35 * Math.min(1, world.fight.wave)));
    else this.music.follow(MUSIC[this.now]);

    const speed = Math.hypot(vel.x, vel.y * 0.7, vel.z);
    const rush = Math.min(1, Math.max(0, (speed - 9) / 14));
    if (rush > 0 && alive) mixer.keep("windLoop", { gain: rush ** 1.5 * 1.6, rate: 0.8 + rush * 0.6 });
    if (player.gliding) mixer.keep("glideLoop", { rate: Math.min(1.25, Math.max(0.85, 1 + vel.y / 40)) });
    if (player.sliding != null) mixer.keep(this.surface() === "Stone" ? "slideLoop" : `slideLoop${this.surface() as "Metal"}`, { gain: Math.min(1.2, speed / 13), rate: 0.75 + speed / 45 });

    if (health < 30 && alive) mixer.keep("lowHealthLoop", { gain: 0.7 + (30 - health) / 60, rate: 1 + (30 - health) / 100 });
    // A jump to full is an orb or a revival, which have sounds of their own.
    if (health > this.health && health - this.health < JUMP && this.health < 100 && !this.healing) mixer.play("regen");
    this.healing = health > this.health || (this.healing && health === this.health && health < 100);
    this.health = health;

    const { shield = Infinity } = world;
    if (shield > this.shield && shield - this.shield < JUMP && this.shield < 1 && alive) mixer.play("shieldRise");
    this.shield = shield;
    // Broken: a beep every half second, together with the blinking arm, until the shield recharges. Softer after the first few.
    if (shield > 0 || !alive) (this.untilAlarm = 0), (this.alarms = 0);
    else if ((this.untilAlarm -= dt) <= 0) {
      mixer.play("shieldAlarm", { gain: this.alarms < 5 ? 1 : 0.55 });
      this.alarms++;
      this.untilAlarm += 0.5;
    }
    this.splashes = Math.min(4, this.splashes + dt * 9);
    if (this.dome) {
      const { at, radius, left } = this.dome;
      // From inside, the hum is all around you.
      const inside = Math.hypot(pos.x - at.x, pos.y - at.y, pos.z - at.z) < radius;
      mixer.keep("domeLoop", inside ? { gain: 1.4 } : { at, gain: 1.4 });
      this.dome.left = left - dt;
      // The game says when it closes. This is only for when it can't, such as after a restart.
      if (left < -1) this.dome = undefined;
    }
    if (world.orb) mixer.keep("orbLoop", { at: world.orb.pos, gain: 1.6 });

    const wait = player.dashWait ?? 0;
    const ready = player.dashesReady ?? (wait === 0 ? 1 : 0);
    // Higher when the last one comes back, so you can hear that you are full.
    if (ready > this.dashes && alive) mixer.play("dashReady", { rate: ready > 1 ? 1.25 : 1 });
    this.dashes = ready;

    // Each repeating sound follows the closest enemy that makes it.
    const closest = (test: (e: World["enemies"][number]) => boolean) => {
      let best: World["enemies"][number] | null = null;
      for (const e of world.enemies) if (e.presence > 0.5 && test(e) && (!best || apart(e.pos, pos) < apart(best.pos, pos))) best = e;
      return best;
    };
    const follow = (id: SoundId, test: (e: World["enemies"][number]) => boolean, gain = 1) => {
      const e = closest(test);
      if (e) mixer.keep(id, { at: e.pos, gain });
    };
    follow("droneLoop", (e) => e.kind === "drone", 1.5);
    follow("sniperLoop", (e) => !SILENT.includes(e.kind) && e.cloaked > 0.5 && apart(e.pos, pos) < 12, 1.5);
    // The closest homing shot rises as it closes in, so you know when to dash.
    let seeker: Place | null = null;
    for (const s of world.shots ?? []) if (s.weapon === "seeker" && (!seeker || apart(s.pos, pos) < apart(seeker, pos))) seeker = s.pos;
    if (seeker) mixer.keep("seekerLoop", { at: seeker, gain: 1.9, rate: 0.85 + 0.6 * Math.max(0, 1 - apart(seeker, pos) / 25) });
    follow("hexLoop", (e) => e.shield > 0, 1.6);
    follow("bossBeamLoop", (e) => !!e.sweeping && e.sweeping.time >= (e.def.sweep?.warning ?? 0), 2);

    for (const e of world.enemies) {
      if (SILENT.includes(e.kind)) continue;
      const hidden = e.cloaked > (this.hidden.has(e) ? 0.6 : 0.2);
      if (hidden !== this.hidden.has(e)) {
        mixer.play(hidden ? "cloak" : "reveal", { at: e.pos, gain: 1.6 });
        if (hidden) this.hidden.add(e); else this.hidden.delete(e);
      }
      const raised = (e.lobbing ?? 0) > 0;
      if (raised && !this.raised.has(e)) {
        mixer.play(e.kind === "torus" ? "bossAim" : "lobAim", { at: e.pos, gain: 1.6, last: e.lobbing });
        this.raised.add(e);
      } else if (!raised) this.raised.delete(e);
      if (e.charging && !BIG.includes(e.kind)) {
        const from = this.strides.get(e) ?? e.stride;
        const pace = 1.35;
        if (e.stride - from >= pace) mixer.play("chargeStep", { at: e.pos, gain: 1.6 });
        if (e.stride - from >= pace || !this.strides.has(e)) this.strides.set(e, e.stride);
      }
      if (!BIG.includes(e.kind)) continue;
      const was = this.strides.get(e) ?? e.stride, pace = e.kind === "giant" ? 2.6 : 1.7;
      if (e.stride - was >= pace) mixer.play("heavyStep", { at: e.pos, gain: e.kind === "giant" ? 1.8 : 1.2, rate: e.kind === "giant" ? 0.75 : 1 });
      if (e.stride - was >= pace || !this.strides.has(e)) this.strides.set(e, e.stride);
    }
    // Heard from where the shell will land, so the player knows which way to run.
    for (const m of world.mortars ?? []) {
      if (m.flight - m.time > 0.9 || this.falling.has(m)) continue;
      this.falling.add(m);
      mixer.play("shellFall", { at: m.to, gain: 1.8, last: m.flight - m.time });
    }
    let orb: Place | null = null;
    for (const d of world.drops?.list ?? []) {
      if (d.landed && d.slot === "regen" && apart(d.pos, pos) < 14 && (!orb || apart(d.pos, pos) < apart(orb, pos))) orb = d.pos;
      if (!d.landed || this.boxes.has(d)) continue;
      this.boxes.add(d);
      mixer.play(BOXES[d.slot] ?? "dropPrimary", { at: d.pos, gain: 1.5 });
    }
    if (orb) mixer.keep("regenLoop", { at: orb, gain: 1.6 });
    this.untilWrithe -= dt;
    if (this.untilWrithe <= 0) {
      const e = closest((e) => !SILENT.includes(e.kind) && apart(e.pos, pos) < 9);
      if (e) mixer.play("tentacles", { at: e.pos, gain: 1.6, rate: BIG.includes(e.kind) || e.kind === "torus" ? 0.7 : e.kind === "drone" ? 1.35 : 1 });
      this.untilWrithe = 1.2 + Math.random() * 1.8;
    }
  }

  /** Whether the player has come back up on the spire's side. */
  private pastTheUnder({ checkpoint = 0, map }: World) {
    const places = map?.checkpoints;
    if (!places) return checkpoint > 0;
    return places[checkpoint]?.y >= 0 && places.slice(0, checkpoint).some((c) => c.y < -6);
  }

  /** The map's turning machines, and life and weather around the player. */
  private surroundings(world: World, dt: number) {
    const { mixer } = this, { pos } = world.player;
    for (const m of world.map?.machines ?? []) {
      if (m.hum !== "small" && m.hum !== "large") continue;
      const close = 1 - Math.max(0, apart(m, pos) - m.reach) / CARRY[m.hum];
      if (close <= 0) continue;
      const rate = m.hum === "small" ? 0.75 + Math.abs(m.speed) / 90 : 0.8 + Math.abs(m.speed) / 60;
      mixer.keep(m.hum === "small" ? "machineLoop" : "rotorLoop", { at: m, near: close ** 1.6, gain: 1.1, rate }, `machine ${m.id}`);
    }
    this.untilAround -= dt;
    if (this.untilAround > 0) return;
    const { sounds, gap } = AROUND[this.now], choices = sounds.filter((id) => id !== this.lastAround);
    const id = choices[Math.floor(Math.random() * choices.length)], turn = Math.random() * Math.PI * 2, far = 12 + Math.random() * 25;
    this.lastAround = id;
    this.untilAround = gap * (0.6 + Math.random() * 1.1);
    // Quieter in a fight, so it never hides an enemy.
    mixer.play(id, { at: { x: pos.x + Math.cos(turn) * far, y: pos.y + 3, z: pos.z + Math.sin(turn) * far }, near: 0.45 + Math.random() * 0.5, gain: world.fight ? 0.5 : 1.2, rate: 0.9 + Math.random() * 0.2 });
  }

  /** Who is standing where an event happened, for events that don't say. */
  private whoIsAt(at?: Place) {
    if (!at || !this.world) return null;
    let best: World["enemies"][number] | null = null, distance = 6;
    for (const e of this.world.enemies) {
      const d = apart(e.pos, at);
      if (d < distance) (distance = d), (best = e);
    }
    return best;
  }

  /** `near` is 1 beside the player and falls toward 0 with distance. It is worked out from `e.at` when left out. */
  play(e: Heard, near?: number) {
    const { mixer } = this, at = e.at;
    const say = (id: SoundId, o: PlayOptions = {}) => void mixer.play(id, { at, near: at ? near : undefined, ...o });
    /** A message to the player, so distance never hides it. */
    const tell = (id: SoundId) => void mixer.play(id);
    /** A sound the bank may not have, such as one for a weapon added later. */
    const maybe = (id: string, otherwise: SoundId | null, o?: PlayOptions) => {
      const found = id in BANK ? (id as SoundId) : otherwise;
      if (found) say(found, o);
    };
    const side = e.hand === "left" ? -0.3 : e.hand === "right" ? 0.3 : 0;
    const gun = typeof e.weapon === "number" ? OLD_NUMBERS[e.weapon] : e.weapon, own = WEAPONS[gun as WeaponId] as Weapon | undefined;
    const { fire, reload, swap, blast }: Partial<Weapon["sounds"]> = own?.sounds ?? { fire: gun, reload: gun };
    const ability = ABILITIES[e.what as AbilityId]?.sounds;
    const cancelReload = () => mixer.cut((id) => id === "reload" || id.includes("_"));

    const kind = e.kind ?? (at && (e.type === "slash" || APPROACH.includes(e.type)) ? this.whoIsAt(at)?.kind : undefined), spider = kind === "rusher";
    if (kind && SILENT.includes(kind) && APPROACH.includes(e.type)) return;

    switch (e.type) {
      // Movement
      case "step": {
        const on = this.surface();
        say(on === "Stone" ? (e.sprint ? "sprintStep" : "step") : e.sprint ? `sprint${on}` : `step${on}`);
        break;
      }
      case "jump": say("jump"); break;
      case "airJump": say("doubleJump"); break;
      case "dash": say("dash"); break;
      case "slide": say("slideStart"); break;
      case "slideEnd": say("slideEnd"); break;
      case "leap": say("stalkerLeap", { gain: 1.7 }); break;
      case "land": {
        // Players land too, but without a kind.
        if (e.kind) {
          // A spider is only heard when it comes down on you, not when it moves around.
          if (!spider) say("stalkerLand", { gain: 1.7 });
          else if (at && this.world && apart(at, this.world.player.pos) < 3.5) say("spiderLand", { gain: 1.7 });
          break;
        }
        const v = e.speed ?? 8;
        const on = this.surface();
        if (v > 15) say("landHard", { gain: Math.min(1.3, v / 20) });
        if (v > 2) say(on === "Stone" ? "land" : `land${on}`, { gain: Math.min(1.5, 0.45 + v / 20) });
        break;
      }
      case "fell": say("fall"); break;
      case "respawn": if (!this.world?.orb) say("respawn"); break; // the orb has its own
      case "ledgeGrab": say("ledgeGrab"); break;
      case "ledgeClimb": say("ledgeClimb"); break;
      case "orb": say("orb", { gain: 1.6 }); break;
      case "revive": tell("revive"); break;
      case "risen": tell("orbHome"); break;

      // Weapons
      case "shot":
        maybe(fire ?? "", "joyeuse", { side });
        if (e.left !== undefined && e.left <= 0.25) say("lowAmmo", { rate: 1.25 - e.left, gain: 1.2 - e.left * 2 });
        break;
      case "cycle": maybe(`${reload}_cool` in BANK ? `${reload}_cool` : `${reload}_rack`, null); break;
      case "reload": say("reload"); break;
      case "reloadStep":
        // Both hand cannons are reloaded together, a moment apart.
        if (own?.pair && !e.hand) for (const [side, delay] of [[0.3, 0], [-0.3, 0.035]]) maybe(`${reload}_${e.step}`, "reload", { side, delay, gain: 0.8 });
        else maybe(`${reload}_${e.step}`, "reload", { side }); break;
      case "loaded": say("loaded"); break;
      case "empty": say("empty"); break;
      case "swap": cancelReload(); say((swap ?? "swap") as SoundId); break;
      case "bounce": say("grenadeBounce", { gain: 1.5 }); break;
      case "blast": say((blast ?? "explosion") as SoundId, { gain: 1.3 }); break;

      // Grenade, arm blaster and the player's shield
      case "throw":
        if (e.what !== "melee") { say(ability!.use as SoundId); break; }
        // The left hand turns into a blaster, which charges and fires by itself.
        say(ability!.use as SoundId, { side: -0.3 });
        say("armCharge", { side: -0.2, last: e.time ?? 1.2 });
        break;
      case "armLost": mixer.cut((id) => id === ABILITIES.melee.sounds.use || id === "armCharge"); break;
      case "armBlast":
        mixer.play("armBlast");
        mixer.play("armClose", { side: -0.3, delay: 0.18 });
        break;
      case "grenadeBounce": say("shockBounce", { gain: 1.5 }); break;
      case "grenadeLand": say("grenadeCharge", { gain: 1.5, last: e.time }); break;
      case "shock": say(ability!.burst as SoundId, { gain: 1.4 }); break;
      case "ultReady": say(ABILITIES.ultimate.sounds.ready as SoundId); break;
      case "ultWait": say(ABILITIES.ultimate.sounds.wait as SoundId); break;
      case "ward":
        if (at) this.dome = { at: { ...at }, radius: e.radius ?? 5, left: e.time ?? 10 };
        mixer.play(ABILITIES.ultimate.sounds.use as SoundId);
        break;
      case "wardHit":
        // A volley can hit it many times a second, so it thins out instead of turning into noise.
        if (this.splashes < 1) break;
        this.splashes--;
        say("domeHit", { gain: 1.4 });
        break;
      case "wardEnding": mixer.play("domeEnding"); break;
      case "wardEnd":
        this.dome = undefined;
        mixer.cut((id) => id === "domeEnding");
        say(ABILITIES.ultimate.sounds.burst as SoundId, { gain: 1.4 });
        break;
      case "gearReady": say(ability!.ready as SoundId, { rate: ability!.pitch ?? 1 }); break;
      case "gearWait": say(ability!.wait as SoundId, { rate: ability!.pitch ?? 1 }); break;
      case "shieldHit": say("shieldHurt"); break;
      case "shieldBreak": say("shieldGone"); break;
      case "shieldBack": say("shieldFill"); break;

      // Hits
      case "hit": tell(e.zone === "head" ? "hitHead" : e.zone === "shield" ? "hitShield" : "hit"); break;
      case "wallHit": say("wallHit", { gain: 1.4 }); break;
      case "kill":
        tell(e.crit ? "killCore" : "kill");
        say(e.kind === "torus" ? "bossDeath" : BIG.includes(e.kind ?? "") ? "deathHeavy" : e.kind === "drone" ? "deathSmall" : e.kind === "sniper" ? "deathStalker" : e.kind === "lurker" ? "deathLurker" : "death", { gain: e.kind === "torus" ? 2 : 1.4 });
        say("breakApart", { gain: e.kind === "drone" || e.kind === "lurker" ? 0.8 : 1.4, rate: e.kind === "drone" ? 1.35 : e.kind === "lurker" ? 1.2 : BIG.includes(e.kind ?? "") || e.kind === "torus" ? 0.8 : 1 });
        break;
      case "debris": {
        // Twenty pieces can land within two seconds, so small ones give way when it gets crowded.
        const { size = "small", speed = 4 } = e, cost = size === "big" ? 0.5 : size === "medium" ? 0.8 : 1;
        if (this.room < cost) break;
        this.room -= cost;
        say(size === "big" ? "debrisBig" : size === "medium" ? "debrisMedium" : "debrisSmall", { gain: Math.min(1.7, 0.5 + speed / 8), rate: 0.94 + Math.random() * 0.12 });
        break;
      }
      case "hurt": tell("hurt"); break;
      case "playerStunned": tell("dazed"); break;

      // Enemies
      case "windup": {
        const a = this.whoIsAt(at)?.def.attack, time = e.time ?? (a ? a.windup + (a.lock ?? 0) : undefined);
        if (e.weapon === "blade" && e.kind === "sniper") say("stalkerBladeAim", { gain: 1.6, last: time });
        else if (e.weapon === "smash") say("smashAim", { gain: 1.6, last: time, rate: e.kind === "giant" ? 0.85 : 1 });
        else if (e.weapon === "blade") say("bladeAim", { gain: 1.6, last: time });
        else if (e.weapon === "needles") say("needleAim", { gain: 1.6, last: time });
        else if (e.weapon === "rail" || (!e.weapon && e.kind === "sniper")) say("sniperAim", { gain: 1.8, last: time });
        else if (e.kind === "torus") say("bossAim", { gain: 2, last: time });
        else if (BIG.includes(e.kind ?? "")) say("heavyAim", { gain: 1.6, last: time });
        else say(e.kind === "drone" ? "droneAim" : "trooperAim", { gain: 1.5 });
        break;
      }
      case "launch": {
        const kind = e.kind ?? this.whoIsAt(at)?.kind;
        if (e.weapon === "seeker") say("seekerShot", { gain: 1.6 });
        else if (e.weapon === "needles") say("needleShot", { gain: 1.4 });
        else if (kind === "torus") say("bossShot", { gain: 1.8 });
        else say(e.heavy || BIG.includes(kind ?? "") ? "heavyShot" : kind === "drone" ? "droneShot" : "trooperShot", { gain: 1.4, rate: kind === "giant" ? 0.8 : 1 });
        break;
      }
      case "lob": say((e.kind ?? this.whoIsAt(at)?.kind) === "torus" ? "bossMortar" : "heavyLob", { gain: 1.6 }); break;
      case "beam": say("sniperShot", { at: e.from, near: undefined, gain: 1.7 }); break;
      case "charge":
        if (gun) maybe(`${gun}_charge`, null, { last: e.time });
        else say("charge", { gain: 1.6 });
        break;
      case "chargeEnd": mixer.cut((id) => id === `${gun}_charge`); break;
      case "smash": say("smashGround", { gain: 1.5, rate: e.kind === "giant" ? 0.85 : 1 }); break;
      case "meleeHit": {
        const id = e.kind === "sniper" ? "stalkerBladeHit" : BIG.includes(e.kind ?? "") ? "smashHit" : null;
        if (id) tell(id);
        break;
      }
      case "slash": say(e.weapon === "smash" ? "smash" : e.weapon === "blade" && e.kind === "sniper" ? "stalkerBlade" : spider ? "spiderStrike" : e.weapon === "blade" ? "bladeStrike" : BIG.includes(e.kind ?? this.whoIsAt(at)?.kind ?? "") ? "swing" : "slash", { gain: 1.4 }); break;
      case "burst": say("explosion", { gain: 1.2, rate: 1.12 }); break;
      case "blink": say("spawn", { gain: 1.3 }); break;
      case "teleport": say((e.time ?? 0) > 1.5 ? "teleportBig" : "teleport", { gain: 1.4, last: e.time }); break;
      case "awake": if (e.kind && AWAKE[e.kind]) say(AWAKE[e.kind], { gain: 1.5, rate: e.kind === "giant" ? 0.8 : 1 }); break;
      case "dodge": say("droneDart", { gain: 1.4 }); break;
      case "molt":
        say("enrage", { gain: 1.4 });
        if ((e.kind ?? this.whoIsAt(at)?.kind) !== "drone") say("tentacleBurst", { gain: 1.5 });
        break;
      case "shieldDown": say("hexBreak", { gain: 1.6 }); break;
      case "hexUp": say(SHIELD_UP[e.kind ?? ""] ?? "hexUp", { gain: 1.6, rate: e.kind === "giant" ? 0.8 : 1 }); break;
      case "hexHit": say("hexHit", { gain: 1.6 }); break;
      case "hexBreak": say("hexBreak", { gain: 1.6 }); break;
      case "hexReady": say("hexReady", { gain: 1.6 }); break;
      case "backup": tell("backup"); break;
      case "fuse": say((e.kind ?? this.whoIsAt(at)?.kind) === "torus" ? "bossStunned" : "fuse", { gain: 1.6 }); break;
      case "boss": say("bossIntro"); break;
      case "phase": say("bossPhase", { gain: 2 }); say("shieldUp", { gain: 1.5, delay: 0.7 }); break;
      case "stunned":
        // A robot that seizes up doesn't finish its warning.
        if (e.kind === "sniper" || BIG.includes(e.kind ?? "")) mixer.cut((id) => id === (e.kind === "sniper" ? "stalkerBladeAim" : "smashAim"));
        say(e.kind === "torus" ? "bossStunned" : "stunned", { gain: 1.7, rate: BIG.includes(e.kind ?? "") ? 0.75 : e.kind === "drone" ? 1.3 : 1 }); break;
      case "sweep": say("bossAim", { gain: 2, rate: 0.6 }); break;

      // The mission
      // A box is heard as it lands, in update.
      case "ammoDrop": if (!this.world?.drops) say(BOXES[e.slot ?? ""] ?? "dropPrimary", { gain: 1.5 }); break;
      case "regenDrop": if (!this.world?.drops) say("dropRegen", { gain: 1.5 }); break;
      case "regenOrb": tell("regenOrb"); break;
      case "pickup": say(e.slot === "heavy" ? "pickHeavy" : e.slot === "secondary" ? "pickSecondary" : "pickup"); break;
      case "gate": say("door", { gain: 1.6, rate: e.closed ? 1.25 : 1 }); break;
      case "checkpoint": say("checkpoint"); break;
      case "objective": say("objective"); break;
      case "fight": case "wave": say("wave"); break;
      case "cleared": say("cleared"); break;
      case "won":
        say("won", { delay: 0.6 });
        this.heardAt = 0;
        this.music.muffle(false);
        this.music.follow("won");
        break;
      case "lost": say("lost"); break;
    }
  }
}
