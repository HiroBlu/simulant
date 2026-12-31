import type { Vec } from "./body.ts";
import { Arsenal, type WeaponEvent } from "./arsenal.ts";
import { DIFFICULTY, FIGHT, HEALTH, PLAYER, SHIELD, STUN, type Difficulty, type EnemyKind } from "./config.ts";
import { Drops, DROPS, type DropEvent } from "./drops.ts";
import { Wrecks, type WreckEvent } from "./wreck.ts";
import { Enemy, type Zone } from "./enemy.ts";
import { over, toBox, type Area, type Box, type Climb, type Deck, type DesignName, type GameMap, type Squad } from "./map.ts";
import { ENEMIES, type Phase, type WeaponName } from "./models.ts";
import { FlowField } from "./nav.ts";
import { Player, type Move, type MoveInput } from "./player.ts";
import { along, canSee, castWalls, length, rayBox, sub, unit } from "./ray.ts";
import { CHARGE, inside, WARD, wardBetween, wardStops, type Ward, type WardEvent } from "./ward.ts";
import { DEFAULT_LOADOUT, type Loadout, type Slot } from "./weapons.ts";

/** Things that happened, for the picture and the sound to react to. The rules never read these. */
export type GameEvent =
  | Move
  | { type: "step"; sprint: boolean }
  | WeaponEvent
  | { type: "hit"; zone: Zone; at: Vec }
  | { type: "kill"; kind: EnemyKind; at: Vec; height: number; crit: boolean }
  | { type: "molt"; at: Vec }
  /** An enemy starts to raise its shield, blocks a stun, loses the shield, runs out of it, or could raise it again. */
  | { type: "hexUp" | "hexBreak"; at: Vec; kind: EnemyKind; yaw?: number } | { type: "hexReady"; at: Vec }
  | { type: "fuse"; at: Vec }
  | { type: "lob"; at: Vec }
  | { type: "hum"; at: Vec }
  | { type: "hurt"; from: Vec; amount: number; health: number } // health: what got past the shield
  | { type: "shieldHit"; from: Vec } | { type: "shieldBreak"; from: Vec } | { type: "shieldBack" }
  | { type: "windup"; kind: EnemyKind; at: Vec; weapon: WeaponName | "dash"; time: number }
  | { type: "launch"; at: Vec; heavy: boolean; kind: EnemyKind; weapon: WeaponName }
  | { type: "burst"; at: Vec; radius: number }
  | { type: "beam"; from: Vec; to: Vec; weapon: WeaponName }
  | { type: "slash"; at: Vec; kind: EnemyKind; weapon?: WeaponName }
  /** A stalker's blade or a knight's guns reached the player. */
  | { type: "meleeHit"; at: Vec; kind: EnemyKind }
  /** A knight's guns came down on the floor, whether they hit or not. */
  | { type: "smash"; at: Vec; kind: EnemyKind }
  /** A spider starts running at the player. */
  | { type: "charge"; at: Vec; kind: EnemyKind }
  /** A spider rushes at the player, or jumps aside from a shot. */
  | { type: "dash" | "dodge"; at: Vec; kind: EnemyKind }
  /** An enemy jumps between heights. */
  | { type: "leap" | "land"; at: Vec; kind: EnemyKind }
  | { type: "blink"; at: Vec; height: number }
  /** An energy curtain opens and an enemy's body is made in it. After `time` seconds it is there, and `awake` follows. */
  | { type: "teleport"; at: Vec; kind: EnemyKind; time: number }
  | { type: "awake"; at: Vec; kind: EnemyKind; height: number }
  | { type: "regenOrb"; at: Vec } // taken: health and shield are full
  | { type: "pickup"; slot: Slot } // slot: an ammo box from an enemy
  | DropEvent
  | WardEvent
  /** A piece of a destroyed robot strikes the ground or a wall. */
  | WreckEvent
  /** A spider's sting or a stalker's blade: the player is slower for this long. */
  | { type: "playerStunned"; time: number }
  | { type: "gate"; id: string; closed: boolean; at: Vec }
  | { type: "checkpoint" }
  | { type: "fight"; area: Area } | { type: "backup" }
  | { type: "cleared"; area: Area }
  | { type: "boss"; name: string }
  | { type: "phase"; at: Vec; kind: EnemyKind; invulnerableFor: number }
  | { type: "sweep"; at: Vec; warning: number; duration: number }
  | { type: "fell" }
  | { type: "respawn"; yaw: number }
  | { type: "orb"; at: Vec } | { type: "revive"; at: Vec } | { type: "risen" }
  | { type: "won" } | { type: "lost" };

export interface Input extends MoveInput {
  pitch: number;
  fire: boolean;
  /** Held to look down the sights. */
  aim: boolean;
  reload: boolean;
  /** Throw a grenade, or the ranged shock melee. True only on the step of the press. */
  grenade?: boolean;
  melee?: boolean;
  /** Opens the dome. True only on the step of the press. */
  ultimate?: boolean;
  /** Slot to switch to (0 primary, 1 secondary, 2 heavy), "last", "next", or null. */
  select: number | "last" | "next" | null;
}

export interface Shot { pos: Vec; dir: Vec; speed: number; damage: number; splash: number; life: number; homing: number; weapon: WeaponName }
/** A shell in the air. It lands at `to` when `time` reaches `flight`. */
export interface Mortar { from: Vec; to: Vec; time: number; flight: number; radius: number; damage: number }
/** Where a shell is on its arc. */
export function shellAt({ from, to, time, flight }: Mortar): Vec {
  const k = time / flight, arc = 7;
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k + arc * 4 * k * (1 - k), z: from.z + (to.z - from.z) * k };
}
/** `dry` is how long you have been out of primary ammo with nobody around who drops it. `time` is how long it has lasted, `sent` counts the backups, and `pressure` goes from 0 to 1. */
export interface Fight { area: Area; wave: number; timer: number; time: number; sent: number; pressure: number; dry: number }
export type Mode = "mission" | "explore";

/** Wide enough for each group of walkers. */
const RADIUS = { small: 0.5, big: 0.95 };
/** You are in an area once you are this far past its walls, so its doors can shut behind you. */
const INSIDE = 1.8;
const KIND: Record<DesignName, EnemyKind> = { tangent: "sniper", axiom: "brute", vector: "trooper", rusher: "rusher", locus: "drone", secant: "lurker" };
const BOSS = { axiom: "giant", torusBoss: "torus" } as const;

/** Up close a homing shot flies straight, so a late dash still dodges it. */
const HOMING_ENDS = 3;

function steer(s: Shot, to: Vec, dt: number) {
  const v = sub(to, s.pos), l = length(v), want = unit(v);
  const cos = want.x * s.dir.x + want.y * s.dir.y + want.z * s.dir.z;
  if (l < HOMING_ENDS || cos < 0.2) {
    s.homing = 0;
    return;
  }
  const angle = Math.acos(Math.min(1, cos)), k = angle < 1e-4 ? 1 : Math.min(1, (s.homing * Math.PI * dt) / 180 / angle);
  s.dir = unit({ x: s.dir.x + (want.x - s.dir.x) * k, y: s.dir.y + (want.y - s.dir.y) * k, z: s.dir.z + (want.z - s.dir.z) * k });
}

export class Game {
  readonly map: GameMap;
  readonly mode: Mode;
  /** Everything solid. Closed gates come and go, so this one list is shared and changed in place. */
  readonly walls: Box[];
  readonly player: Player;
  readonly random: () => number;
  health = HEALTH.max;
  /** Takes damage before health does. */
  shield: number = SHIELD.max;
  readonly loadout: Loadout;
  arms: Arsenal;
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  mortars: Mortar[] = [];
  /** Where the player last made a sound: a shot, a sprint or a landing. */
  noise: Vec | null = null;
  /** Ammo boxes left by enemies. */
  readonly drops = new Drops(this);
  /** The dome of the ultimate while it stands, and how much of the next one is charged, from 0 to 1. */
  ward: Ward | null = null;
  charge = 0;
  /** What is left of destroyed robots, until the player moves on. */
  readonly wrecks = new Wrecks(this);
  /** Can change at any time, also in the middle of a fight. */
  difficulty: Difficulty = "hard";
  /** Enemies only stand and look at you. Test maps use it. */
  peace = false;
  /** The floor enemies find their way on, whether or not there is a fight. */
  area: Area | null = null;
  fight: Fight | null = null;
  boss: Enemy | null = null;
  /** Ids of the areas you have won. */
  cleared = new Set<string>();
  /** Index of the checkpoint you return to after dying. */
  checkpoint = 0;
  /** Seconds until you are back at the checkpoint, or 0 while you live. */
  down = 0;
  /** Seconds until you are on your feet there. */
  rising = 0;
  /** The revive orb, from when it comes out until you are up. */
  orb: { pos: Vec } | null = null;
  deaths = 0;
  /** The last platform you stood on. */
  deck: Deck;
  time = 0;
  score = 0;
  kills = 0;
  over: "won" | null = null;
  events: GameEvent[] = [];
  /** Seconds that someone has been outside the fight they belong to. */
  private outside = new Map<Enemy | Player, number>();
  private queue: { kind: EnemyKind; in: number }[] = [];
  private sinceHurt = Infinity;
  private untilStun = 0;
  private small: FlowField | null = null;
  private big: FlowField | null = null;
  private gates = new Map<string, { box: Box; at: Vec; closed: boolean }>();
  /** A clear spot on the last platform. */
  private safe: Vec | null = null;
  private stranded = 0;
  private stride = 0;
  private climbed = new Set<string>();
  private fences: Box[] = [];
  private untilRoute = 0;
  /** Stairs between platforms, where you may stand as long as you like. */
  private steps: Box[] = [];
  /** Fixed enemies the routes currently lead around. */
  private inTheWay = 0;

  constructor(map: GameMap, mode: Mode = "mission", random: () => number = Math.random, loadout: Loadout = DEFAULT_LOADOUT) {
    this.map = map;
    this.loadout = loadout;
    this.arms = new Arsenal(this, loadout);
    this.mode = mode;
    // Exploring has no fights to charge it in, so it starts ready.
    if (mode === "explore") this.charge = 1;
    this.random = random;
    this.walls = map.blocks.filter((b) => b.solid).map(toBox);
    this.player = new Player(this.walls, map.spawn);
    this.deck = map.platforms[0];
    const waiting = new Set(map.areas.flatMap((a) => a.opens.filter((id) => !a.shuts.includes(id))));
    for (const g of map.gates) {
      this.gates.set(g.id, { box: toBox(g), at: { x: g.x, y: g.y, z: g.z }, closed: false });
      if (mode === "mission" && waiting.has(g.id)) this.setGate(g.id, true);
    }
    this.steps = map.blocks.filter((b) => b.solid && b.id === "step").map(toBox);
    this.events.length = 0;
  }

  emit(e: GameEvent) { this.events.push(e); }

  get rules() { return DIFFICULTY[this.difficulty]; }

  get enemiesLeft() { return this.enemies.length + this.queue.length; }

  /** 0 to 1: how long the player has let the current fight last. */
  get pressure() { return this.fight?.pressure ?? 0; }

  isClosed(gate: string) { return this.gates.get(gate)!.closed; }

  /** The next area to win, or null when all are won. */
  get goal(): Area | null { return this.map.areas.find((a) => !this.cleared.has(a.id)) ?? null; }

  /** Whether a height is on the floor of the current area. */
  onFloor(y: number) { return !!this.area && Math.abs(y - this.area.bounds.top) < 0.5; }

  inBounds(x: number, z: number, inset: number) { return !this.area || over(this.area.bounds, x, z, inset); }

  playerChest(): Vec {
    const p = this.player.pos;
    return { x: p.x, y: p.y + this.player.height * 0.65, z: p.z };
  }

  playerBox(): Box {
    const p = this.player.pos, r = PLAYER.halfWidth;
    return { minX: p.x - r, maxX: p.x + r, minY: p.y, maxY: p.y + this.player.height, minZ: p.z - r, maxZ: p.z + r };
  }

  /** A route map to any goal, for one walker of its own. */
  routeTo(goal: Vec): FlowField {
    const f = this.small!.fork();
    f.aim(goal);
    return f;
  }

  route(halfWidth: number, x: number, z: number) {
    return (halfWidth > RADIUS.small ? this.big : this.small)?.direction(x, z) ?? null;
  }

  /** Which way the player looks. */
  private look = 0;
  /** The way the player looks, in radians. */
  get facing() { return this.look; }

  /** How far this place is in the middle of the player's view: 1 straight ahead, -1 right behind. */
  watched(p: Vec): number {
    const x = p.x - this.player.pos.x, z = p.z - this.player.pos.z;
    return (-Math.sin(this.look) * x - Math.cos(this.look) * z) / (Math.hypot(x, z) || 1);
  }

  step(dt: number, input: Input) {
    if (this.over) return;
    this.look = input.yaw;
    this.time += dt;
    if (this.down > 0) {
      this.down -= dt;
      // The fight stands still, so nothing may hang in the air.
      this.shots = [];
      this.mortars = [];
      if (!this.orb && this.down <= FIGHT.respawn - FIGHT.orbAfter) {
        this.orb = { pos: this.orbSpot() };
        this.emit({ type: "orb", at: { ...this.orb.pos } });
      }
      if (this.down <= 0) this.respawn();
      return;
    }
    if (this.rising > 0) {
      this.rising = Math.max(0, this.rising - dt);
      if (this.rising > 0) return;
      this.orb = null;
      this.emit({ type: "risen" });
      return;
    }
    this.untilStun = Math.max(0, this.untilStun - dt);
    this.player.update(dt, input);
    this.listen(dt);
    this.followPlayer(dt);
    this.regenerate(dt);
    this.shelter(dt, !!input.ultimate);
    // Both hands are on the edge while you climb.
    if (this.player.climbing) this.arms.dropCharge();
    const hands = this.player.climbing ? { ...input, fire: false, aim: false, grenade: false, melee: false } : input;
    this.arms.step(dt, hands, { ...this.player.pos, y: this.player.pos.y + this.player.eye });
    this.drops.step(dt);
    this.wrecks.step(dt);

    this.untilRoute -= dt;
    if (this.small && this.big && this.untilRoute <= 0 && this.enemies.length) {
      this.untilRoute = 0.25;
      this.routeAroundFixed(this.small, this.big);
      this.small.aim(this.player.pos);
      this.big.aim(this.player.pos);
    }
    for (const e of this.enemies) e.update(dt, this);
    this.keepOutside();
    this.updateShots(dt);
    this.updateMortars(dt);
    if (this.fight && !this.down) this.updateFight(this.fight, dt);
  }

  /** Turns what the player just did into sounds that enemies can hear. */
  private listen(dt: number) {
    const { vel, grounded, moves, sliding } = this.player;
    for (const m of moves) {
      this.emit(m);
      if (m.type !== "slideEnd") this.noise = this.playerChest();
    }
    moves.length = 0;
    const speed = Math.hypot(vel.x, vel.z), sprint = speed > PLAYER.walkSpeed + 1;
    if (!grounded || sliding !== null) return;
    if (sprint) this.noise = this.playerChest();
    this.stride += speed * dt;
    if (speed < 1 || this.stride < (sprint ? 3.4 : 2.6)) return;
    this.stride = 0;
    this.emit({ type: "step", sprint });
  }

  private routeAroundFixed(small: FlowField, big: FlowField) {
    const fixed = this.enemies.filter((e) => e.def.fixed);
    if (fixed.length === this.inTheWay) return;
    this.inTheWay = fixed.length;
    const walls = [...this.walls, ...fixed.map(({ pos, height, def }): Box => {
      const r = Math.max(0.6, def.solid);
      return { minX: pos.x - r, maxX: pos.x + r, minY: pos.y, maxY: pos.y + height, minZ: pos.z - r, maxZ: pos.z + r };
    })];
    small.rebuild(walls);
    big.rebuild(walls);
  }

  // ---------- The way up ----------

  private setGate(id: string, closed: boolean) {
    const g = this.gates.get(id)!;
    if (g.closed === closed) return;
    g.closed = closed;
    if (closed) this.walls.push(g.box);
    else this.walls.splice(this.walls.indexOf(g.box), 1);
    this.emit({ type: "gate", id, closed, at: g.at });
  }

  /** Unseen walls above the real ones, so nobody jumps out of a fight. */
  private fence(area: Area | null) {
    for (const b of this.fences) this.walls.splice(this.walls.indexOf(b), 1);
    this.fences = [];
    if (!area) return;
    const { x0, x1, z0, z1, top } = area.bounds, t = 0.3, minY = top + 3.9, maxY = top + 40;
    const side = (minX: number, maxX: number, minZ: number, maxZ: number) => this.fences.push({ minX, maxX, minY, maxY, minZ, maxZ });
    side(x0, x0 + t, z0, z1);
    side(x1 - t, x1, z0, z1);
    side(x0, x1, z0, z0 + t);
    side(x0, x1, z1 - t, z1);
    this.walls.push(...this.fences);
  }

  /** Keeps track of the platform, the area and the checkpoint the player has reached. */
  private followPlayer(dt: number) {
    const { player, map } = this, p = player.pos;
    if (player.grounded) {
      const deck = map.platforms.reduce<Deck | null>((best, d) =>
        over(d, p.x, p.z, -PLAYER.halfWidth) && p.y > d.top - 0.1 && p.y < d.top + 15 && d.top > (best?.top ?? -Infinity) ? d : best, null);
      if (deck) {
        if (deck !== this.deck) {
          this.deck = deck;
          this.safe = null;
          this.sendClimbDrones(deck);
        }
        this.stranded = 0;
        if (over(deck, p.x, p.z, 0.9) && Math.abs(p.y - deck.top) < 0.05) this.safe = { ...p };
      } else if (!this.steps.some((b) => Math.abs(p.y - b.maxY) < 0.05 && p.x > b.minX - 0.4 && p.x < b.maxX + 0.4 && p.z > b.minZ - 0.4 && p.z < b.maxZ + 0.4)) {
        // On a beam under the map, with no way back up.
        this.stranded += dt;
        if (this.stranded > 1.5) this.backToDeck();
      }
    }
    if (p.y < this.deck.top - map.fall.below) {
      // GUESS: a fall hurts but never kills.
      this.health = Math.max(1, this.health - (map.fall.damagePct / 100) * HEALTH.max);
      this.sinceHurt = 0;
      this.backToDeck();
      this.emit({ type: "fell" });
    }

    map.checkpoints.forEach((c, i) => {
      if (this.mode === "mission" && i > this.checkpoint && Math.hypot(c.x - p.x, c.z - p.z) < 3 && Math.abs(c.y - p.y) < 1) this.reach(i);
    });
    if (this.fight) return;
    const inside = map.areas.find(({ bounds: b }) => over(b, p.x, p.z, INSIDE) && p.y > b.top - 0.5 && p.y < b.top + 15) ?? null;
    if (inside && inside !== this.area) this.enter(inside);
    else if (this.area && !over(this.area.bounds, p.x, p.z)) this.enter(null);
    if (inside && this.mode === "mission" && !this.cleared.has(inside.id)) this.startFight(inside);
  }

  private backToDeck() {
    const d = this.deck, near = (v: number, a: number, b: number) => Math.max(a + 1, Math.min(b - 1, v)), p = this.player.pos;
    this.player.teleport(this.safe ?? { x: near(p.x, d.x0, d.x1), y: d.top, z: near(p.z, d.z0, d.z1) });
    this.stranded = 0;
  }

  private reach(checkpoint: number) {
    if (checkpoint <= this.checkpoint) return;
    this.checkpoint = checkpoint;
    this.emit({ type: "checkpoint" });
  }

  /** Prepares the floor of an area for walkers. */
  private enter(area: Area | null) {
    this.area = area;
    this.inTheWay = 0;
    this.untilRoute = 0;
    this.small = area && new FlowField(this.walls, area.bounds, RADIUS.small);
    this.big = area && new FlowField(this.walls, area.bounds, RADIUS.big);
  }

  private sendClimbDrones(deck: Deck) {
    const group = this.map.climbDrones.find((c) => c.on === deck.id);
    if (!group || this.mode !== "mission" || this.climbed.has(deck.id)) return;
    this.climbed.add(deck.id);
    for (const [x, y, z] of group.at) this.place("drone", { x, y, z });
  }

  /** The orb floats where the player stood. */
  private orbSpot(): Vec {
    const { x, y, z } = this.player.pos;
    return { x, y: y + 1.1, z };
  }

  /** Where dying takes you back to. */
  get home() { return this.map.checkpoints[this.checkpoint]; }

  private respawn() {
    const c = this.home;
    this.down = 0;
    this.enemies = [];
    this.shots = [];
    this.mortars = [];
    this.queue = [];
    this.boss = null;
    for (const id of this.fight?.area.shuts ?? []) this.setGate(id, false);
    this.fight = null;
    this.fence(null);
    this.climbed.clear();
    this.closeWard();
    this.health = HEALTH.max;
    this.shield = SHIELD.max;
    this.arms.refill();
    this.drops.list = [];
    this.wrecks.clear();
    this.player.teleport(c);
    this.deck = this.map.platforms.find((d) => over(d, c.x, c.z) && Math.abs(d.top - c.y) < 0.1) ?? this.deck;
    this.safe = { x: c.x, y: c.y, z: c.z };
    this.enter(null);
    this.rising = FIGHT.rise;
    this.orb = { pos: this.orbSpot() };
    this.emit({ type: "respawn", yaw: c.yaw });
    this.emit({ type: "revive", at: { ...this.orb.pos } });
  }

  // ---------- Player ----------

  hurtPlayer(amount: number, from: Vec) {
    if (this.over || this.down > 0 || this.rising > 0) return;
    amount *= this.rules.hurt;
    const stopped = Math.min(this.shield, amount);
    this.shield -= stopped;
    this.health = Math.max(0, this.health - amount + stopped);
    this.sinceHurt = 0;
    if (stopped) this.emit({ type: this.shield === 0 ? "shieldBreak" : "shieldHit", from: { ...from } });
    this.emit({ type: "hurt", from: { ...from }, amount, health: amount - stopped });
    if (this.health === 0) {
      this.down = FIGHT.respawn;
      this.deaths++;
      this.closeWard();
      this.emit({ type: "lost" });
    }
  }

  /** A blow that dazes the player. All enemies share the wait, so a pack can't keep the player slow. */
  stunPlayer() {
    if (this.over || this.down > 0 || this.rising > 0 || this.untilStun > 0) return;
    this.untilStun = STUN.every;
    this.player.stunned = STUN.time;
    this.emit({ type: "playerStunned", time: STUN.time });
  }

  /** Keeps the player from walking through the bosses. */
  private keepOutside() {
    const p = this.player.pos;
    for (const { pos, def, height, presence } of this.enemies) {
      const x = p.x - pos.x, z = p.z - pos.z, d = Math.hypot(x, z) || 0.001;
      const near = def.solid + PLAYER.halfWidth;
      if (presence < 1 || d >= near || p.y > pos.y + height || p.y + this.player.height < pos.y) continue;
      const to = { x: pos.x + (x / d) * near, y: p.y, z: pos.z + (z / d) * near };
      if (!this.player.overlaps(to)) this.player.pos = to;
    }
  }

  get hurt() { return this.health < HEALTH.max || this.shield < SHIELD.max; }

  /** A regen orb. */
  restore() {
    this.health = HEALTH.max;
    this.shield = SHIELD.max;
  }

  private regenerate(dt: number) {
    this.sinceHurt += dt;
    if (this.sinceHurt > SHIELD.regenDelay && this.shield < SHIELD.max) {
      this.shield = Math.min(SHIELD.max, this.shield + SHIELD.regenRate * dt);
      if (this.shield === SHIELD.max) this.emit({ type: "shieldBack" });
    }
    if (this.sinceHurt > (this.fight || this.enemies.length ? HEALTH.regenDelay : HEALTH.regenDelayCalm)) this.health = Math.min(HEALTH.max, this.health + HEALTH.regenRate * dt);
  }

  // ---------- The ultimate ----------

  private shelter(dt: number, pressed: boolean) {
    const p = this.player.pos;
    if (!this.ward) this.fill(CHARGE.time * dt);
    if (pressed && !this.ward) {
      if (this.charge < 1) this.emit({ type: "ultWait" });
      else {
        this.charge = 0;
        // It stands on the floor, also when it is opened in the middle of a jump.
        const floor = Math.max(p.y - 6, this.floorBelow(p.x, p.y + 0.5, p.z));
        this.ward = { at: { x: p.x, y: Math.max(floor, p.y - 2) + WARD.up, z: p.z }, time: 0 };
        this.emit({ type: "ward", at: { ...this.ward.at }, radius: WARD.radius, time: WARD.time });
      }
    }
    const { ward } = this;
    if (!ward) return;
    const before = ward.time, warn = WARD.time - WARD.warn;
    ward.time += dt;
    if (before < warn && ward.time >= warn) this.emit({ type: "wardEnding", at: { ...ward.at } });
    if (ward.time >= WARD.time) return this.closeWard();
    if (!inside(ward, this.playerChest())) return;
    this.health = Math.min(HEALTH.max, this.health + WARD.heal * dt);
    if (this.shield === SHIELD.max) return;
    this.shield = Math.min(SHIELD.max, this.shield + WARD.heal * dt);
    if (this.shield === SHIELD.max) this.emit({ type: "shieldBack" });
  }

  private closeWard() {
    if (!this.ward) return;
    this.emit({ type: "wardEnd", at: { ...this.ward.at } });
    this.ward = null;
  }

  private fill(share: number) {
    if (this.charge >= 1 || this.ward) return;
    this.charge = Math.min(1, this.charge + share);
    if (this.charge === 1) this.emit({ type: "ultReady" });
  }

  /** Whether the dome keeps this from reaching the player. `from` is where it was fired or went off. */
  shielded(from: Vec, to = this.playerChest()): boolean {
    const at = wardBetween(this.ward, from, to);
    if (at) this.emit({ type: "wardHit", at });
    return !!at;
  }

  // ---------- Weapons ----------

  damageEnemy(e: Enemy, amount: number, zone: Zone, at: Vec) {
    if (e.hp <= 0) return;
    if (e.invulnerable > 0) return this.emit({ type: "hit", zone: "shield", at });
    const hadHead = !e.molted, hadShield = e.shield > 0, absorbed = zone === "shield";
    if (absorbed) e.struck = { at: { ...at }, age: 0 };
    const had = e.hp + e.shield, dead = e.damage(amount * this.rules.power, zone);
    this.fill(CHARGE.damage * Math.max(0, had - Math.max(0, e.hp) - e.shield));
    this.emit({ type: "hit", zone: absorbed ? "shield" : zone, at });
    if (hadShield && e.shield === 0) this.emit({ type: "hexBreak", at: { ...e.pos }, kind: e.kind, yaw: e.yaw });
    if (hadHead && e.molted) {
      this.emit({ type: "molt", at });
      this.wrecks.add(e, "head");
    }
    if (!dead) {
      if (e.flinch(this.playerChest(), this.random)) this.emit({ type: "dodge", at: { ...e.pos }, kind: e.kind });
      return;
    }
    this.kills++;
    this.fill(CHARGE.kill[e.kind]);
    this.drops.roll(e.kind, this.dropSpot(e));
    // A kill through the head counts double, and so does one that has lost it.
    const headshot = zone === "head" && hadHead;
    this.score += e.def.score * (headshot || e.molted ? 2 : 1);
    if (e === this.boss) this.endHelp();
    if (e.def.blast) {
      e.startDying();
      this.emit({ type: "fuse", at: { ...e.pos } });
    } else this.remove(e, headshot);
  }

  private remove(e: Enemy, crit: boolean) {
    this.enemies = this.enemies.filter((o) => o !== e);
    this.wrecks.add(e);
    this.emit({ type: "kill", kind: e.kind, at: { ...e.pos }, height: e.height, crit });
    if (e === this.boss && this.fight) this.winFight(this.fight.area);
  }

  /** A boss takes its helpers and everything in the air down with it. */
  private endHelp() {
    this.queue = [];
    this.shots = [];
    this.mortars = [];
    for (const e of this.enemies) if (e !== this.boss) this.remove(e, false);
  }

  /** The end of a dying enemy's fuse. */
  explode(e: Enemy) {
    const { radius, damage } = e.def.blast!;
    const at = { ...e.pos, y: e.pos.y + 1 };
    this.remove(e, false);
    if (!radius) return;
    this.emit({ type: "burst", at, radius });
    this.blast(at, radius, damage);
  }

  /** Full damage inside a marked circle, unless a wall is in the way. */
  private blast(at: Vec, radius: number, damage: number) {
    const chest = this.playerChest();
    if (Math.hypot(chest.x - at.x, chest.z - at.z) < radius && Math.abs(chest.y - at.y) < 3 && canSee(at, chest, this.walls) && !this.shielded(at, chest)) this.hurtPlayer(damage, at);
  }

  /** Inside the area the enemy died in, so that no box falls over the edge. */
  private dropSpot(e: Enemy): Vec {
    const at = { x: e.pos.x, y: e.pos.y + e.lift + 0.6, z: e.pos.z }, b = this.area?.bounds;
    if (!b) return at;
    const keep = (v: number, lo: number, hi: number) => Math.min(hi - 1.2, Math.max(lo + 1.2, v));
    return { ...at, x: keep(at.x, b.x0, b.x1), z: keep(at.z, b.z0, b.z1) };
  }

  // ---------- Enemy shots ----------

  /** `homing` is how many degrees a second the shot can turn toward the player. */
  launch(kind: EnemyKind, from: Vec, dir: Vec, speed: number, damage: number, splash: number, homing = 0, weapon: WeaponName = "bolts") {
    this.shots.push({ pos: { ...from }, dir: unit(dir), speed, damage, splash, life: 5, homing, weapon });
    this.emit({ type: "launch", at: { ...from }, heavy: splash > 0, kind, weapon });
  }

  /** Fires a shell at the spot the player is on now. */
  lob(from: Vec, shell: { flight: number; radius: number; damage: number }) {
    const { x, y, z } = this.player.pos;
    const { flight, radius, damage } = shell;
    this.mortars.push({ from, to: { x, y: this.floorBelow(x, y + 1, z), z }, time: 0, flight, radius, damage });
    this.emit({ type: "lob", at: { ...from } });
  }

  private updateMortars(dt: number) {
    this.mortars = this.mortars.filter((m) => {
      const before = shellAt(m);
      m.time += dt;
      // A shell that comes down on the dome bursts there.
      const roof = wardBetween(this.ward, before, shellAt(m));
      if (roof) this.emit({ type: "wardHit", at: roof });
      else if (m.time < m.flight) return true;
      const at = roof ?? { ...m.to, y: m.to.y + 0.4 };
      this.emit({ type: "burst", at, radius: m.radius });
      this.blast(at, m.radius, m.damage);
      return false;
    });
  }

  private updateShots(dt: number) {
    const box = this.playerBox(), chest = this.playerChest();
    this.shots = this.shots.filter((s) => {
      if (s.homing) steer(s, chest, dt);
      const reach = s.speed * dt;
      const pad = s.splash ? 0.25 : 0.12;
      const player = rayBox(s.pos, s.dir, box, pad), wall = castWalls(s.pos, s.dir, reach, this.walls);
      s.life -= dt;
      const dome = wardStops(this.ward, s.pos, s.dir);
      if (dome <= reach && dome < wall && dome <= player) {
        const at = along(s.pos, s.dir, dome);
        this.emit({ type: "wardHit", at });
        if (s.splash) this.emit({ type: "burst", at, radius: s.splash });
        return false;
      }
      if (player <= wall && player <= reach) {
        const from = along(s.pos, s.dir, -5);
        this.hurtPlayer(s.damage, from);
        if (s.splash) this.emit({ type: "burst", at: along(s.pos, s.dir, player), radius: s.splash });
        return false;
      }
      if (wall < reach) {
        const at = along(s.pos, s.dir, wall);
        if (s.splash) {
          const d = length(sub(this.playerChest(), at));
          if (d < s.splash && !this.shielded(at)) this.hurtPlayer(s.damage * (1 - d / s.splash), at);
          this.emit({ type: "burst", at, radius: s.splash });
        } else this.emit({ type: "wallHit", at });
        return false;
      }
      s.pos = along(s.pos, s.dir, reach);
      return s.life > 0;
    });
  }

  // ---------- Fights ----------

  private startFight(area: Area) {
    // Drones that followed you up stay outside.
    for (const e of this.enemies) this.emit({ type: "blink", at: { ...e.pos }, height: e.height });
    this.enemies = [];
    this.fight = { area, wave: 0, timer: FIGHT.firstWave, time: 0, sent: 0, pressure: 0, dry: 0 };
    this.reach(this.map.checkpoints.findIndex((c) => c.id === area.id));
    for (const id of area.shuts) this.setGate(id, true);
    this.fence(area);
    this.emit({ type: "fight", area });
  }

  private updateFight(fight: Fight, dt: number) {
    for (const q of this.queue) q.in -= dt;
    for (const q of this.queue.filter((q) => q.in <= 0)) this.spawn(q.kind);
    this.queue = this.queue.filter((q) => q.in > 0);
    this.bringBack(fight.area, dt);
    this.press(fight, dt);
    this.supply(fight, dt);
    if (this.enemiesLeft > 0) return;

    const { boss, waves = [] } = fight.area;
    if (!boss && fight.wave === waves.length) return this.winFight(fight.area);
    fight.timer -= dt;
    if (fight.timer > 0) return;
    if (boss) {
      const [x, y, z] = boss.at;
      this.boss = this.place(BOSS[boss.base], { x, y, z });
      this.emit({ type: "boss", name: this.boss.def.name });
      return;
    }
    this.send(waves[fight.wave++]);
    fight.timer = FIGHT.waveBreak;
  }

  /** Sends backup when the player takes too long, and makes everyone more aggressive with each one. */
  private press(fight: Fight, dt: number) {
    const p = fight.area.pressure;
    if (!p) return;
    fight.time += dt * this.rules.rush;
    // The clock waits for room, so two squads never arrive at once.
    if (fight.sent === p.backups.length || fight.time < p.after + fight.sent * p.every) return;
    if (this.enemiesLeft >= p.most) return void (fight.time = p.after + fight.sent * p.every);
    // With nobody left, the next wave or the end comes first.
    if (!this.enemiesLeft) return;
    this.send(p.backups[fight.sent++]);
    fight.pressure = Math.min(1, fight.pressure + p.urge);
    this.emit({ type: "backup" });
  }

  /** Ammo comes only from kills, so a player who runs low with nothing small left to kill gets drones, and those always drop some. */
  private supply(fight: Fight, dt: number) {
    // With every gun empty there is no way to get a kill, so a box drops close by.
    if (this.arms.empty && !this.drops.list.some((d) => d.slot === "primary")) {
      fight.dry += dt;
      if (fight.dry < FIGHT.supply) return;
      fight.dry = 0;
      const { bounds } = fight.area, eye = this.playerChest(), start = this.random() * Math.PI * 2;
      // A few steps away with nothing in between, or right here in a tight spot.
      const spots = Array.from({ length: 12 }, (_, i): Vec => ({ x: eye.x + Math.cos(start + i * 2.4) * 4.5, y: eye.y, z: eye.z + Math.sin(start + i * 2.4) * 4.5 }));
      const clear = spots.find((s) => over(bounds, s.x, s.z, 1.5) && canSee(eye, s, this.walls) && this.floorBelow(s.x, s.y, s.z) > bounds.top - 0.5);
      return this.drops.give("primary", clear ?? eye);
    }
    const small = (kind: EnemyKind) => !!DROPS[kind]?.primary;
    const waiting = !this.enemiesLeft || !this.arms.low || this.drops.list.some((d) => d.slot === "primary")
      || this.enemies.some((e) => small(e.kind)) || this.queue.some((q) => small(q.kind));
    fight.dry = waiting ? 0 : fight.dry + dt;
    if (fight.dry < FIGHT.supply) return;
    fight.dry = 0;
    this.send({ locus: 2 });
  }

  /** Puts whoever left the locked area back into it. */
  private bringBack({ id, bounds }: Area, dt: number) {
    for (const who of [this.player, ...this.enemies]) {
      const { x, y, z } = who.pos;
      const away = !over(bounds, x, z, -0.5) || y < bounds.top - 1;
      const time = away ? (this.outside.get(who) ?? 0) + dt : 0;
      this.outside.set(who, time);
      if (time < FIGHT.outside) continue;
      this.outside.delete(who);
      if (who === this.player) this.player.teleport(this.map.checkpoints.find((c) => c.id === id) ?? this.safe ?? this.player.pos);
      else {
        const e = who as Enemy, spot = this.spotFor(e.kind);
        e.teleport(spot);
        this.emit({ type: "blink", at: { ...spot }, height: e.height });
      }
    }
  }

  private winFight(area: Area) {
    this.fight = this.boss = null;
    this.outside.clear();
    this.cleared.add(area.id);
    for (const id of area.opens) this.setGate(id, false);
    this.fence(null);
    this.emit({ type: "cleared", area });
    if (this.goal) return;
    this.over = "won";
    this.emit({ type: "won" });
  }

  /** Enemies appear one after another. */
  private send(squad: Squad) {
    let n = 0;
    for (const [name, kind] of Object.entries(KIND)) {
      for (let i = 0; i < (squad[name as DesignName] ?? 0); i++) this.queue.push({ kind, in: n++ * 0.35 });
    }
  }

  nextPhase(e: Enemy, phase: Phase) {
    this.send(phase.adds);
    this.emit({ type: "phase", at: { ...e.pos }, kind: e.kind, invulnerableFor: phase.invulnerableFor });
  }

  /** Adds an enemy to the current area. */
  spawn(kind: EnemyKind): Enemy { return this.place(kind, this.spotFor(kind)); }

  /** A place to appear, away from the player and from other enemies. */
  private spotFor(kind: EnemyKind): Vec {
    const { ground, air, perches, bounds, hides = [] } = this.area!;
    const at = ([x, y, z]: [number, number, number]) => ({ x, y, z });
    const spots: Vec[] = kind === "sniper" && perches.length ? perches.map(at) : kind === "drone" && air.length ? air.map(at) : kind === "lurker" && hides.length ? this.hidden(hides.map(at))
      : ground.map(([x, z]) => ({ x, y: this.floorBelow(x, bounds.top + 1, z), z }));
    const { room } = ENEMIES[kind];
    const far = (s: Vec) => length(sub(s, this.player.pos));
    const free = spots.filter((s) => this.enemies.every((e) => length(sub(e.pos, s)) > e.def.room + room));
    const pool = (free.length ? free : spots).sort((a, b) => far(b) - far(a));
    const good = pool.filter((s) => far(s) > 13);
    const from = good.length ? good : pool.slice(0, 1);
    return from[Math.floor(this.random() * from.length)];
  }

  place(kind: EnemyKind, spot: Vec): Enemy {
    const e = new Enemy(kind, this.walls, spot, this.random);
    this.enemies.push(e);
    this.emit({ type: "teleport", at: { ...spot }, kind, time: e.arrivesIn });
    return e;
  }

  /** The places the player can't see, or all of them if there are none. */
  hidden(spots: Vec[]): Vec[] {
    const chest = this.playerChest(), out = spots.filter((s) => !canSee({ ...s, y: s.y + 1.2 }, chest, this.walls));
    return out.length ? out : spots;
  }

  /** Where a lurker can wait on the floor. */
  hides(): Vec[] {
    const { hides, ground = [], bounds } = this.area ?? {};
    return hides?.map(([x, y, z]) => ({ x, y, z })) ?? ground.map(([x, z]) => ({ x, y: bounds!.top, z }));
  }

  /** Walls that lurkers and spiders can climb. */
  climbs(): Climb[] { return this.area?.climbs ?? []; }

  /** Places on top of blocks where a sniper can stand, or none in areas without any. */
  tops(): Vec[] {
    const { perches = [], bounds } = this.area ?? {};
    return perches.filter((p) => p[1] > bounds!.top + 0.8).map(([x, y, z]) => ({ x, y, z }));
  }

  /** Height of the first surface under a point. */
  floorBelow(x: number, y: number, z: number): number {
    return y - castWalls({ x, y, z }, { x: 0, y: -1, z: 0 }, 60, this.walls);
  }

  /** A clear place to teleport to, at a distance between `min` and `max` from the player. */
  spotNearPlayer(e: Enemy, [min, max]: [number, number]): Vec | null {
    const p = this.player.pos;
    for (let i = 0; i < 40; i++) {
      const a = this.random() * Math.PI * 2, r = min + this.random() * (max - min);
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const edge = e.halfWidth + 0.1;
      if (!this.inBounds(x, z, edge + 0.3)) continue;
      const { fly } = e.def, top = p.y + 1.7;
      // The start of the drop must be in open air, not inside a wall.
      if (this.walls.some((b) => rayBox({ x, y: top, z }, { x: 0, y: 1, z: 0 }, b) === 0)) continue;
      const spot = { x, y: fly ? p.y + fly.altitude[0] : this.floorBelow(x, top, z), z };
      if (e.overlaps(spot) || this.enemies.some((o) => o !== e && length(sub(o.pos, spot)) < o.def.room + e.def.room - 0.5)) continue;
      return spot;
    }
    return null;
  }
}
