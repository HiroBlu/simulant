import { overBed } from "./map.ts";
import { ABILITIES, type AbilityId } from "./abilities/files.ts";
import { FACTIONS, type Moment, type Voice } from "./factions.ts";
import { ENEMIES } from "./models.ts";
import { BANK, type Channel, type SoundId } from "./sound/bank.ts";
import { Mixer, type Place, type PlayOptions } from "./sound/mixer.ts";
import { Music, type Mood } from "./sound/music.ts";
import type { Surface } from "./surfaces.ts";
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
  /** Something came off a rack. */
  loose?: boolean;
  part?: string;
  /** The moment of a reload. */
  step?: string;
  /** Which kind of ammo: "primary", "secondary" or "heavy". */
  slot?: string;
  crit?: boolean;
  /** How much of a hit on the player got through the shield. */
  health?: number;
  heavy?: boolean;
  closed?: boolean;
  sprint?: boolean;
  /** Fall speed of a landing, in metres a second. */
  speed?: number;
  /** The last warning before a bomb goes off. */
  last?: boolean;
  /** How big a falling piece is. */
  size?: string;
  /** Share of the magazine left after a shot, 0 to 1. The last quarter gets a warning tick. */
  left?: number;
}

/** The parts of the running game that sounds follow from frame to frame. `Game` fits this as it is. */
export interface World {
  player: { pos: Place; vel: Place; grounded: boolean; sliding?: number | null; wallRunning?: object | null; gliding?: boolean; dashWait?: number; dashesReady?: number };
  health: number;
  /** The player's own. At 0 it is broken. */
  shield?: number;
  /** The revive orb, while it waits. */
  orb?: { pos: Place } | null;
  down?: number;
  checkpoint?: number;
  area?: { scene?: Scene; under?: SoundId; music?: Mood; boss?: object; bomb?: { fuse: number }; laser?: object } | null;
  /** Servers to destroy in this fight. */
  racks?: { task: { left: number; of: number } | null };
  /** `pressure`, 0 to 1, is how far the enemies' patience has run out. */
  fight?: { wave: number; pressure?: number } | null;
  boss?: { phase?: number } | null;
  bomb?: { state: string; at: Place; planting: boolean; left?: number };
  /** The mirrors to break from the tower. */
  laser?: { destroyed: number; required: number };
  map?: { test?: boolean; sound?: Soundscape; checkpoints?: Place[]; machines?: Machine[]; blocks?: Block[]; grass?: Bed[]; terrain?: { solid?: boolean; surface?: Surface } };
  /** True while the player is firing the solar defense laser turret. */
  laserFiring?: boolean;
  /** Enemy shots in the air. */
  shots?: { pos: Place; weapon?: string }[];
  /** Shells in the air. */
  mortars?: { to: Place; time: number; flight: number }[];
  /** Ammo boxes and regen orbs on their way down or on the floor. */
  drops?: { list: { slot: string; pos: Place; landed: boolean }[] };
  /** A slab or a lift that moves with the player on it. */
  carriers?: { riding: { surface: string; steps?: Surface } | null };
  enemies: {
    /** Seconds before a raised launcher fires, or 0. */
    lobbing?: number;
    /** Running at the player with a blade. */
    charging?: boolean;
    kind: string; pos: Place; presence: number; shield: number; stride: number; cloaked: number;
    /** How far it has gathered its wave, from 0 to 1. */
    gatheringPulse?: number | null;
    def: { attack?: { windup: number; lock?: number } };
  }[];
}

/** Something in the map that turns. `reach` is its radius, `speed` degrees a second. */
export interface Machine extends Place { id: string; speed: number; reach: number; hum: string }

interface Block extends Place { id?: string; w: number; h: number; d: number; role: string; solid: boolean; steps?: Surface }
interface Bed extends Place { w: number; d: number; clear?: { x: number; z: number; r: number }; turn?: number }
/** What is under a foot. A floor can say so itself. Of the others, floors that hang in the air, stairs and machinery are metal, sand tiles are sand, and paved floors are stone. */
export function surfaceAt({ x, y, z }: Place, map: World["map"]): Surface | null {
  if (!map?.blocks) return null;
  const over = (b: { x: number; z: number; w: number; d: number }, edge: number) => Math.abs(x - b.x) <= b.w / 2 + edge && Math.abs(z - b.z) <= b.d / 2 + edge;
  const under = (edge: number) => map.blocks!.find((b) => b.solid && Math.abs(y - b.y - b.h / 2) < 0.3 && over(b, edge));
  const on = under(0);
  if (on?.steps) return on.steps;
  if (map.grass?.some((g) => Math.abs(y - g.y) < 0.3 && overBed(g, x, z))) return "Grass";
  const b = on ?? under(0.45);
  if (b?.steps) return b.steps;
  if (!b) return map.terrain?.solid ? (map.terrain.surface ?? "Sand") : null;
  return b.role === "glass" ? "Glass" : b.role === "water" ? "Water" : b.id === "sandTile" || b.id === "duneMound" ? "Sand" : b.role === "mid" || (b.h < 2 && b.id !== "stoneTile" && b.id !== "sandstoneTile" && b.id !== "roadTile") ? "Metal" : "Stone";
}

export type Scene = "field" | "desert" | "reactor" | "chamber" | "jungle" | "under" | "spire" | "summit" | "arctic" | "ice" | "servers";
/** Where a map sounds like what: at its start, below a height, and above that again later on. An area can have a scene of its own. */
export interface Soundscape { start: Scene; below?: { y: number; scene: Scene }; after?: Scene }
const ROOM: Record<Scene, number> = { field: 0.3, desert: 0.22, reactor: 0.42, chamber: 1.25, jungle: 0.48, under: 1.15, spire: 0.85, summit: 0.65, arctic: 0.2, ice: 1.3, servers: 0.7 };
const MUSIC: Record<Scene, Mood> = { field: "field", desert: "desert", reactor: "reactor", chamber: "reactor", jungle: "jungle", under: "under", spire: "climb", summit: "summit", arctic: "arctic", ice: "arctic", servers: "servers" };
/** What plays in a fight, at the end of a mission and once it is won. Everywhere else it is the Spire's music. */
const MISSIONS: Partial<Record<Scene, { fight: Mood; final: Mood; won: Mood }>> = {
  desert: { fight: "desertFight", final: "desertFinal", won: "desertWon" },
  reactor: { fight: "reactorFight", final: "reactorFinal", won: "reactorWon" },
  jungle: { fight: "jungleFight", final: "jungleFinal", won: "jungleWon" },
};
MISSIONS.chamber = MISSIONS.reactor;
MISSIONS.arctic = MISSIONS.ice = MISSIONS.servers = { fight: "arcticFight", final: "arcticFinal", won: "arcticWon" };
/** What is heard now and then around you, and the seconds between. */
const AROUND: Record<Scene, { sounds: SoundId[]; gap: number }> = {
  field: { sounds: ["gust", "insects", "creature", "insects", "gust", "farGroan"], gap: 5 },
  desert: { sounds: ["desertGust", "sandDrift", "heatHum", "desertGust", "distantTower"], gap: 6.5 },
  reactor: { sounds: ["steamVent", "turbineGroan", "coolantPipe", "steamVent", "turbineGroan"], gap: 5.5 },
  chamber: { sounds: ["geigerTick", "coolantPipe", "turbineGroan", "geigerTick"], gap: 3.8 },
  jungle: { sounds: ["jungleBird", "jungleInsect"], gap: 3.4 },
  under: { sounds: ["drip", "farGroan", "drip", "farMachine", "drip"], gap: 4 },
  spire: { sounds: ["farMachine", "gust", "farGroan", "farMachine"], gap: 6 },
  summit: { sounds: ["gust", "gust", "farGroan"], gap: 6 },
  arctic: { sounds: ["blizzardGust", "snowDrift", "blizzardGust", "iceGroan"], gap: 5 },
  ice: { sounds: ["drip", "iceCrack", "iceGroan", "drip", "iceCrack"], gap: 4.5 },
  servers: { sounds: ["fanRack", "relayChatter", "fanRack", "farMachine"], gap: 5 },
};
/** How far past its edge a machine is heard, in metres. */
const CARRY = { small: 20, large: 42, falls: 48, stream: 13 };
/** What each kind sounds like. Machines turn, and water doesn't. */
const HUMS = { small: "machineLoop", large: "rotorLoop", falls: "fallsLoop", stream: "streamLoop" } as const;
/** Only the closest few of each are heard, so that a river is not a choir. */
const AT_ONCE = { small: 6, large: 6, falls: 3, stream: 1 };
const OLD_NUMBERS = ["joyeuse", "durendal"];
const BOXES: Record<string, SoundId> = { regen: "dropRegen", secondary: "dropSecondary", heavy: "dropHeavy" };
/** More health or shield than this in one frame is not healing over time. */
const JUMP = 8;
/** The sounds of an enemy, from its file and its faction. */
const voiceOf = (kind?: string): Voice => ENEMIES[kind!]?.voice ?? Object.values(FACTIONS)[0].voice;
/** Which of them an enemy makes, for events that only say where. */
const OWN = ["slash", "launch", "lob", "molt", "fuse", "stunned", "smash"];
/** What a silent enemy keeps to itself, up to the warning before an attack. Only its arrival is heard. */
const APPROACH = ["awake", "charge", "windup", "leap", "dash", "dodge", "climb"];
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
  /** How hard the jet engine on the body pushes, 0 to 1. */
  private thrust = 0;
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
    if (this.world?.player.wallRunning) return "Stone";
    const slab = this.world?.carriers?.riding;
    if (this.now === "ice") return "Stone";
    if (slab) return slab.steps ?? slab.surface === "mid" ? "Metal" : "Stone";
    return (this.world && surfaceAt(this.world.player.pos, this.world.map)) ?? (this.now === "desert" ? "Sand" : this.now === "field" || this.now === "jungle" ? "Grass" : "Stone");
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

    // Falling into a pit is not a new place, so this only changes on solid ground.
    if (this.scene) this.now = this.scene;
    else if (player.grounded) this.now = world.area?.scene ?? this.sceneAt(world);
    mixer.setRoom(ROOM[this.now]);
    // Blu wants no wind and no waves in the jungle, so nothing plays all the time there: only birds and insects, now and then.
    const still = this.now === "jungle";
    if (!still) mixer.keep(`${this.now as Exclude<Scene, "jungle">}Loop`);
    // A place can be below ground but open to the sky.
    if (world.area?.under) mixer.keep(world.area.under, { gain: 0.5 });
    this.surroundings(world, dt);

    this.heardAt = typeof performance === "undefined" ? 0 : performance.now();
    this.music.muffle(!alive);
    this.music.hush(!!world.map?.test);
    const mission = MISSIONS[this.now], { area } = world;
    if (mission && (world.fight || world.boss)) {
      // The end grows with what is left to do: the fuse of the bomb, or the mirrors.
      const { bomb, laser } = world, done = area?.bomb ? (bomb?.state === "planted" ? 1 - (bomb.left ?? 0) / area.bomb.fuse : 1) : area?.laser && laser ? laser.destroyed / Math.max(1, laser.required) : world.boss?.phase ?? 0;
      if (area?.bomb || area?.laser || area?.music === "boss") this.music.follow(mission.final, Math.min(1, 0.3 + 0.7 * done));
      else {
        const task = world.racks?.task, gone = task ? 0.6 * (1 - task.left / task.of) : 0;
        this.music.follow(mission.fight, Math.max(world.fight?.pressure ?? 0, 0.35 + 0.35 * Math.min(1, world.fight?.wave ?? 0), 0.35 + gone));
      }
    } else if (world.area?.music && (world.fight || world.boss)) this.music.follow(world.area.music, 0.35 + 0.35 * (world.boss?.phase ?? 0));
    else if (world.fight) this.music.follow(this.now === "under" ? "fightUnder" : "fight", world.area?.boss ? 1 : Math.max(world.fight.pressure ?? 0, 0.35 + 0.35 * Math.min(1, world.fight.wave)));
    else this.music.follow(MUSIC[this.now]);

    const speed = Math.hypot(vel.x, vel.y * 0.7, vel.z);
    const rush = Math.min(1, Math.max(0, (speed - 9) / 14));
    // The jet engine is what you hear while hovering, so the rush of air steps back.
    if (rush > 0 && alive && !still) mixer.keep("windLoop", { gain: rush ** 1.5 * (player.gliding ? 0.6 : 1.6), rate: 0.8 + rush * 0.6 });
    // The jet engine spools up and down, so its pitch and its strength follow the thrust.
    this.thrust = Math.min(1, Math.max(0, this.thrust + (player.gliding && alive ? dt / 0.16 : -dt / 0.28)));
    if (this.thrust > 0) mixer.keep("glideLoop", { gain: this.thrust, rate: 0.68 + 0.32 * this.thrust });
    if (player.sliding != null) mixer.keep(this.surface() === "Stone" ? "slideLoop" : `slideLoop${this.surface() as "Metal"}`, { gain: Math.min(1.2, speed / 13), rate: 0.75 + speed / 45 });
    if (world.laserFiring && alive) mixer.keep("laserBeamLoop", { gain: 1.35 });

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
    for (const kind of new Set(world.enemies.map((e) => e.kind))) {
      const { loop } = voiceOf(kind);
      if (loop) follow(loop.sound as SoundId, (e) => e.kind === kind, loop.gain);
    }
    follow("sniperLoop", (e) => !voiceOf(e.kind).silent && e.cloaked > 0.5 && apart(e.pos, pos) < 12, 1.5);
    // The closest homing shot rises as it closes in, so you know when to dash.
    let seeker: Place | null = null;
    for (const s of world.shots ?? []) if (s.weapon === "seeker" && (!seeker || apart(s.pos, pos) < apart(seeker, pos))) seeker = s.pos;
    if (seeker) mixer.keep("seekerLoop", { at: seeker, gain: 1.9, rate: 0.85 + 0.6 * Math.max(0, 1 - apart(seeker, pos) / 25) });
    follow("hexLoop", (e) => e.shield > 0, 1.6);
    follow("bossBeamLoop", (e) => typeof e.gatheringPulse === "number", 2);

    for (const e of world.enemies) {
      const { silent, step, lobAim } = voiceOf(e.kind);
      if (silent) continue;
      const hidden = e.cloaked > (this.hidden.has(e) ? 0.6 : 0.2);
      if (hidden !== this.hidden.has(e)) {
        mixer.play(hidden ? "cloak" : "reveal", { at: e.pos, gain: 1.6 });
        if (hidden) this.hidden.add(e); else this.hidden.delete(e);
      }
      const raised = (e.lobbing ?? 0) > 0;
      if (raised && !this.raised.has(e)) {
        if (lobAim) mixer.play(lobAim.sound as SoundId, { at: e.pos, gain: lobAim.gain, rate: lobAim.rate, last: lobAim.fill ? e.lobbing : undefined });
        this.raised.add(e);
      } else if (!raised) this.raised.delete(e);
      if (e.charging && !step) {
        const from = this.strides.get(e) ?? e.stride;
        const pace = 1.35;
        if (e.stride - from >= pace) mixer.play("chargeStep", { at: e.pos, gain: 1.6 });
        if (e.stride - from >= pace || !this.strides.has(e)) this.strides.set(e, e.stride);
      }
      if (!step) continue;
      const was = this.strides.get(e) ?? e.stride, pace = step.every ?? 1.7;
      if (e.stride - was >= pace) mixer.play(step.sound as SoundId, { at: e.pos, gain: step.gain, rate: step.rate });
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
      const e = closest((e) => !voiceOf(e.kind).silent && !!voiceOf(e.kind).writhe && apart(e.pos, pos) < 9), cue = e && voiceOf(e.kind).writhe;
      if (e && cue) mixer.play(cue.sound as SoundId, { at: e.pos, gain: cue.gain, rate: cue.rate });
      this.untilWrithe = 1.2 + Math.random() * 1.8;
    }
  }

  /** What the map says it sounds like here. */
  private sceneAt({ player: { pos }, checkpoint = 0, map }: World): Scene {
    const { start = "field", below, after } = map?.sound ?? {}, places = map?.checkpoints;
    if (below && pos.y < below.y) return below.scene;
    // Back up on the far side.
    if (below && after && places && places[checkpoint]?.y >= 0 && places.slice(0, checkpoint).some((c) => c.y < below.y)) return after;
    return start;
  }

  /** The map's turning machines, and life and weather around the player. */
  private surroundings(world: World, dt: number) {
    const { mixer } = this, { pos } = world.player;
    // A generator that is blown up is silent.
    const { bomb } = world, dead = (m: Machine) => bomb?.state === "blown" && (m.hum === "large" || m.hum === "small") && apart(m, bomb.at) < 14;
    const near = (world.map?.machines ?? []).filter((m) => m.hum in HUMS && !dead(m)).map((m) => ({ m, hum: m.hum as keyof typeof HUMS, close: 1 - Math.max(0, apart(m, pos) - m.reach) / CARRY[m.hum as keyof typeof HUMS] })).filter((n) => n.close > 0).sort((a, b) => b.close - a.close);
    const heard = { small: 0, large: 0, falls: 0, stream: 0 };
    for (const { m, hum, close } of near) {
      if (heard[hum]++ >= AT_ONCE[hum]) continue;
      const rate = hum === "small" ? 0.75 + Math.abs(m.speed) / 90 : hum === "large" ? 0.8 + Math.abs(m.speed) / 60 : 1;
      mixer.keep(HUMS[hum], { at: m, near: close ** 1.6, gain: 1.1, rate }, `machine ${m.id}`);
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
    const gun = typeof e.weapon === "number" ? OLD_NUMBERS[e.weapon] : e.weapon, own = WEAPONS[gun as WeaponId] as Weapon | undefined;
    const { fire, reload, handling: rate, swap, blast }: Partial<Weapon["sounds"]> = own?.sounds ?? { fire: gun, reload: gun };
    const ability = ABILITIES[e.what as AbilityId]?.sounds;
    const cancelReload = () => mixer.cut((id) => id === "reload" || id.includes("_"));

    const kind = e.kind ?? (at && (OWN.includes(e.type) || APPROACH.includes(e.type)) ? this.whoIsAt(at)?.kind : undefined), voice = voiceOf(kind);
    if (kind && voice.silent && APPROACH.includes(e.type)) return;
    /** The sound that this enemy has for a moment, if it has one. */
    const cue = (moment: Moment, last = e.time, o: PlayOptions = {}) => {
      const c = voice[moment];
      if (c && !(c.near && at && this.world && apart(at, this.world.player.pos) >= c.near)) say(c.sound as SoundId, { gain: c.gain, rate: c.rate, last: c.fill ? last : undefined, ...o });
    };

    switch (e.type) {
      // Movement
      case "step": {
        const on = this.surface();
        say(on === "Stone" ? (e.sprint ? "sprintStep" : "step") : e.sprint ? `sprint${on}` : `step${on}`);
        break;
      }
      case "jump": say("jump"); break;
      case "airJump": say("doubleJump"); break;
      case "wallRun": say("ledgeGrab", { gain: 0.6 }); break;
      case "wallJump": say("jump"); break;
      // Enemies rush too: a Knight behind its shield, with thrusters.
      case "dash": if (e.kind) say("shieldRush", { gain: 1.6 }); else say("dash"); break;
      case "slide": say("slideStart"); break;
      case "slideEnd": say("slideEnd"); break;
      case "leap": cue("leap"); break;
      case "land": {
        // Players land too, but without a kind.
        if (e.kind) {
          cue("land");
          break;
        }
        const v = e.speed ?? 8;
        const on = this.surface();
        if (v > 15) say("landHard", { gain: Math.min(1.3, v / 20) });
        if (v > 2) say(on === "Stone" ? "land" : `land${on}`, { gain: Math.min(1.5, 0.45 + v / 20) });
        break;
      }
      case "fell": say("fall"); break;
      case "outOfBounds": tell("bombTick"); break;
      case "respawn": if (!this.world?.orb) say("respawn"); break; // the orb has its own
      case "ledgeGrab": say("ledgeGrab"); break;
      case "ledgeClimb": say("ledgeClimb"); break;
      case "orb": say("orb", { gain: 1.6 }); break;
      case "revive": tell("revive"); break;
      case "risen": tell("orbHome"); break;

      // Weapons
      case "shot":
        maybe(fire ?? "", "joyeuse");
        if (e.left !== undefined && e.left <= 0.25) say("lowAmmo", { rate: 1.25 - e.left, gain: 1.2 - e.left * 2 });
        break;
      // Only a gun that fires energy has coils to cool.
      case "cycle": maybe(`${fire}_cool` in BANK ? `${fire}_cool` : `${reload}_rack`, null, { rate }); break;
      case "reload": say("reload"); break;
      case "reloadStep":
        maybe(`${reload}_${e.step}`, "reload", { rate }); break;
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
        cue("death");
        cue("breaks");
        break;
      case "debris": {
        // Twenty pieces can land within two seconds, so small ones give way when it gets crowded.
        const { size = "small", speed = 4 } = e, cost = size === "big" ? 0.5 : size === "medium" ? 0.8 : 1;
        if (this.room < cost) break;
        this.room -= cost;
        say(size === "big" ? "debrisBig" : size === "medium" ? "debrisMedium" : "debrisSmall", { gain: Math.min(1.7, 0.5 + speed / 8), rate: 0.94 + Math.random() * 0.12 });
        break;
      }
      // A shot that the shield stops has its own sound.
      case "hurt": if (e.health !== 0) tell("hurt"); break;
      case "playerStunned": tell("dazed"); break;

      // Enemies
      case "windup": {
        const a = this.whoIsAt(at)?.def.attack, time = e.time ?? (a ? a.windup + (a.lock ?? 0) : undefined);
        if (e.weapon === "blade" || e.weapon === "smash" || e.weapon === "bash") cue("blowAim", time);
        else if (e.weapon === "needles") say("needleAim", { gain: 1.6, last: time });
        else if (e.weapon === "rail") say("sniperAim", { gain: 1.8, last: time });
        else cue("aim", time);
        break;
      }
      case "launch": {
        if (e.weapon === "seeker") say("seekerShot", { gain: 1.6 });
        else if (e.weapon === "needles") say("needleShot", { gain: 1.4 });
        // Shots without a burst, one after another, are lighter.
        else cue(voice.spray && !e.heavy ? "spray" : "shot");
        break;
      }
      case "lob": cue("lob"); break;
      case "beam": say("sniperShot", { at: e.from, near: undefined, gain: 1.7 }); break;
      case "charge":
        if (gun) maybe(`${gun}_charge`, null, { last: e.time });
        else cue("charge");
        break;
      case "chargeEnd": mixer.cut((id) => id === `${gun}_charge`); break;
      case "smash": cue("smash"); break;
      case "meleeHit": cue("blowHit", undefined, { at: undefined, near: undefined }); break;
      case "slash": cue("blow"); break;
      case "burst": say("explosion", { gain: 1.2, rate: 1.12 }); break;
      case "blink": say("spawn", { gain: 1.3 }); break;
      case "teleport": say((e.time ?? 0) > 1.5 ? "teleportBig" : "teleport", { gain: 1.4, last: e.time }); break;
      case "awake": cue("awake"); break;
      case "dodge": cue("dodge"); break;
      case "molt":
        // With the last shot the enemy is gone already, and its own sound would be a guess.
        say("enrage", { gain: 1.4 });
        if (kind) cue("molt");
        break;
      case "shieldDown": say("hexBreak", { gain: 1.6 }); break;
      case "hexUp": cue("hexUp"); break;
      case "hexHit": say("hexHit", { gain: 1.6 }); break;
      case "hexBreak": say("hexBreak", { gain: 1.6 }); break;
      case "hexReady": say("hexReady", { gain: 1.6 }); break;
      case "backup": tell("backup"); break;
      case "bombSite": tell("objective"); break;
      case "bombStart": say("bombArm", { gain: 1.4 }); break;
      case "bombStop": mixer.cut((id) => id === "bombArm"); break;
      case "bombPlanted": tell("bombSet"); break;
      case "bombTick": say(e.kind === "meltdown" ? "meltdownAlarm" : "bombTick", { gain: 1.3, near: Math.max(0.35, near ?? 0) }); break;
      case "bombTime": tell(e.last ? "bombLast" : "objective"); break;
      case "bombBlast": tell("bombBlast"); break;
      case "rackBreak": say(e.what === "robot" ? "carrierBreak" : e.what === "glass" ? "glassRow" : "serverBreak", { gain: 1.1 }); break;
      case "rackHit": if (e.loose) say(e.part === "server" ? "boxCrack" : e.part === "row" ? "glassRow" : "rackSpark", { gain: 1 }); break;
      case "rackLand": say("plateLand", { gain: 0.9 }); break;
      case "rackAlarm": say("gasRelease", { gain: 1.3, near: 0.5 }); break;
      case "portMove": say("portMove", { gain: 1.1 }); break;
      case "portHit": say("portHit", { gain: 1 }); break;
      case "portBreak": say("portBreak", { gain: 1.5, near: 0.3 }); break;
      case "mirrorBreak": say("mirrorShatter", { gain: 1.4 }); break;
      case "aaFire": say("flakShot", { gain: 1.1 }); break;
      case "turretLock": say("turretLock", { gain: 1.5 }); break;
      case "gunHeat": tell("gunHeat"); break;
      case "gunOverheat": tell("gunOverheat"); break;
      case "barrierBreak": tell("shieldGone"); say("hexBreak", { gain: 1.8 }); break;
      case "barrierReady": tell("shieldUp"); break;
      case "laserCapture": tell("objective"); break;
      case "fuse": cue("fuse"); break;
      case "boss": say("bossIntro"); break;
      case "phase": say("bossPhase", { gain: 2 }); say("shieldUp", { gain: 1.5, delay: 0.7 }); break;
      case "stunned":
        // A robot that seizes up doesn't finish its warning.
        if (kind && voice.blowAim) mixer.cut((id) => id === voice.blowAim!.sound);
        cue("stunned"); break;
      case "pulseAim": say("pulseCharge", { gain: 2, last: e.time }); break;
      case "pulse": say("stunPulse", { gain: 2 }); break;
      case "stunBurst": say("stunBurst", { gain: 1.5 }); break;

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
        this.music.follow(MISSIONS[this.now]?.won ?? "won");
        break;
      case "lost": say("lost"); break;
    }
  }
}
