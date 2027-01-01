import type { Vec } from "./body.ts";
import { Arsenal, type WeaponEvent } from "./arsenal.ts";
import { DIFFICULTY, FIGHT, HEALTH, PLAYER, SHIELD, STUN, type Difficulty, type EnemyKind } from "./config.ts";
import { Bomb, type BombEvent } from "./bomb.ts";
import { LaserTower, type LaserEvent } from "./laserTower.ts";
import { Ports, type PortEvent } from "./ports.ts";
import { Racks, type RackEvent } from "./racks.ts";
import { Carriers } from "./carriers.ts";
import { Climb as OnWall } from "./behaviours/climb.ts";
import { Drops, type DropEvent } from "./drops.ts";
import { Wrecks, type WreckEvent } from "./wreck.ts";
import { Enemy, type Struck, type Zone } from "./enemy.ts";
import { makeup } from "./plating.ts";
import { Prowl } from "./behaviours/prowl.ts";
import { over, toBox, type Area, type Box, type Climb, type Deck, type GameMap, type Squad } from "./map.ts";
import type { Phase } from "./behaviours/phases.ts";
import { ENEMIES, type WeaponName } from "./models.ts";
import { FlowField } from "./nav.ts";
import { Player, type Move, type MoveInput } from "./player.ts";
import { along, canSee, castWalls, length, rayBox, sub, unit, type Ground, type Walls } from "./ray.ts";
import { terrainHeight } from "./terrain.ts";
import { Dome, wardBetween, wardStops, type WardEvent } from "./abilities/dome.ts";
import { HAND_ABILITIES, type AbilityId } from "./abilities/index.ts";
import { DEFAULT_LOADOUT, type Loadout, type Slot } from "./weapons.ts";

/** Things that happened, for the picture and the sound to react to. The rules never read these. */
export type GameEvent =
  | Move
  | { type: "step"; sprint: boolean }
  | WeaponEvent
  /** `armor`: a plate took it. */
  | { type: "hit"; zone: Zone; at: Vec; armor?: boolean }
  | { type: "kill"; kind: EnemyKind; at: Vec; height: number; crit: boolean }
  | { type: "molt"; at: Vec }
  | { type: "plate"; at: Vec }
  /** An enemy starts to raise its shield, blocks a stun, loses the shield, runs out of it, or could raise it again. */
  | { type: "hexUp" | "hexBreak"; at: Vec; kind: EnemyKind; yaw?: number } | { type: "hexReady"; at: Vec }
  | { type: "fuse"; at: Vec }
  | { type: "lob"; at: Vec }
  | { type: "hum"; at: Vec }
  | { type: "hurt"; from: Vec; amount: number; health: number } // health: what got past the shield
  | { type: "shieldHit"; from: Vec } | { type: "shieldBreak"; from: Vec } | { type: "shieldBack" }
  | { type: "windup"; kind: EnemyKind; at: Vec; weapon: WeaponName | "dash" | "bash"; time: number }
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
  | { type: "blink"; at: Vec; height: number; kind?: EnemyKind }
  /** An energy curtain opens and an enemy's body is made in it. After `time` seconds it is there, and `awake` follows. */
  | { type: "teleport"; at: Vec; kind: EnemyKind; time: number }
  | { type: "awake"; at: Vec; kind: EnemyKind; height: number }
  | { type: "regenOrb"; at: Vec } // taken: health and shield are full
  | { type: "pickup"; slot: Slot } // slot: an ammo box from an enemy
  | DropEvent
  | WardEvent
  | BombEvent
  | LaserEvent
  | RackEvent | PortEvent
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
  /** A boss gathers a wave that stuns whoever is close, and lets it go. */
  | { type: "pulseAim"; at: Vec; time: number; radius: number } | { type: "pulse"; at: Vec; radius: number }
  /** A shot that stuns bursts beside the player. */
  | { type: "stunBurst"; at: Vec; radius: number }
  | { type: "fell" }
  | { type: "outOfBounds"; left: number }
  | { type: "respawn"; yaw: number }
  | { type: "orb"; at: Vec } | { type: "revive"; at: Vec } | { type: "risen" }
  | { type: "won" } | { type: "lost" };

/** Abilities are under their id, and true only on the step of the press. */
export interface Input extends MoveInput, Partial<Record<AbilityId, boolean>> {
  pitch: number;
  fire: boolean;
  /** Held to look down the sights. */
  aim: boolean;
  reload: boolean;
  /** Held to plant a bomb. */
  use?: boolean;
  /** Slot to switch to (0 primary, 1 secondary, 2 heavy), "last", "next", or null. */
  select: number | "last" | "next" | null;
}

/** One that stuns bursts as soon as it is within `near` metres of the player. */
export interface Shot { pos: Vec; dir: Vec; speed: number; damage: number; splash: number; life: number; homing: number; weapon: WeaponName; near?: number;
  /** A long streak from a machine gun. */
  tracer?: boolean }
/** A shell in the air. It lands at `to` when `time` reaches `flight`. `arc` is how high it rises. */
export interface Mortar { from: Vec; to: Vec; time: number; flight: number; radius: number; damage: number; arc?: number }
/** Where a shell is on its arc. */
export function shellAt({ from, to, time, flight, arc = 7 }: Mortar): Vec {
  const k = time / flight;
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k + arc * 4 * k * (1 - k), z: from.z + (to.z - from.z) * k };
}
/** `dry` is how long you have been out of primary ammo with nobody around who drops it. `time` is how long it has lasted, `sent` counts the backups, and `pressure` goes from 0 to 1. */
export interface Fight { area: Area; wave: number; timer: number; time: number; sent: number; pressure: number; dry: number }
export type Mode = "mission" | "explore";

/** Wide enough for each group of walkers. */
const RADIUS = { small: 0.5, big: 0.95 };
/** You are in an area once you are this far past its walls, so its doors can shut behind you. */
const INSIDE = 1.8;

/** While both hands are on an edge. */
const HANDS_OFF = { fire: false, aim: false, ...Object.fromEntries(Object.keys(HAND_ABILITIES).map((id) => [id, false])) };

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
  readonly walls: Walls;
  /** Walkable terrain height function when `map.terrain.solid` is set. */
  readonly ground?: Ground;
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
  readonly dome = new Dome(this);
  readonly bomb = new Bomb(this);
  readonly laser: LaserTower;
  /** Servers to destroy. */
  readonly racks: Racks;
  /** Covers that power the boss. */
  readonly ports: Ports;
  /** What shots break and go through. */
  readonly glass = {
    shot: (from: Vec, dir: Vec, reach: number, damage: number) => this.ports.shot(from, dir, reach, damage) || (this.racks.any ? this.racks : this.laser).shot(from, dir, reach, damage),
    blast: (at: Vec, radius: number, damage: number) => { this.ports.blast(at, radius, damage); (this.racks.any ? this.racks : this.laser).blast(at, radius, damage); },
    shock: (at: Vec, radius: number) => this.racks.shock(at, radius),
  };
  get laserFiring() { return this.laser.firing; }
  get ward() { return this.dome.up; }
  set ward(w) { this.dome.up = w; }
  get charge() { return this.dome.charge; }
  set charge(share) { this.dome.charge = share; }
  /** What is left of destroyed robots, until the player moves on. */
  readonly wrecks = new Wrecks(this);
  /** Can change at any time, also in the middle of a fight. */
  difficulty: Difficulty = "hard";
  /** Enemies only stand and look at you. Test maps use it. */
  peace = false;
  /** Whose colours every robot that comes in wears, or null for its own. */
  faction: string | null = null;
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
  /** Seconds left to return inside `map.playArea`, or 0 while inside. */
  outOfBounds = 0;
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
  /** Seconds that an enemy has been outside the fight it belongs to. */
  private outside = new Map<Enemy, number>();
  private queue: { kind: EnemyKind; in: number }[] = [];
  private sinceHurt = Infinity;
  private untilStun = 0;
  private small: FlowField | null = null;
  private big: FlowField | null = null;
  private gates = new Map<string, { box: Box; at: Vec; closed: boolean }>();
  private stride = 0;
  private climbed = new Set<string>();
  private fences: Box[] = [];
  private untilRoute = 0;
  /** Slabs and lifts that move, and take the player along. */
  readonly carriers: Carriers;
  /** Fixed enemies and covers the routes currently lead around. */
  private inTheWay = 0;

  constructor(map: GameMap, mode: Mode = "mission", random: () => number = Math.random, loadout: Loadout = DEFAULT_LOADOUT) {
    this.map = map;
    this.faction = map.faction ?? null;
    this.laser = new LaserTower(this);
    this.racks = new Racks(this);
    this.ports = new Ports(this);
    this.loadout = loadout;
    this.arms = new Arsenal(this, loadout);
    this.mode = mode;
    // Exploring has no fights to charge it in, so it starts ready.
    if (mode === "explore") this.charge = 1;
    this.random = random;
    this.walls = map.blocks.filter((b) => b.solid).map(toBox);
    if (map.terrain?.solid) {
      const t = map.terrain;
      this.walls.ground = this.ground = Object.assign((x: number, z: number) => terrainHeight(t, x, z), { top: Math.max(...t.heights) });
    }
    this.player = new Player(this.walls, map.spawn, this.ground);
    this.deck = map.platforms[0];
    const waiting = new Set(map.areas.flatMap((a) => [...a.opens.filter((id) => !a.shuts.includes(id)), ...(a.lets ?? [])]));
    // What a bomb is for stands until then, also when there is nothing to win.
    const targets = new Set(map.areas.flatMap((a) => (a.bomb ? a.opens.filter((id) => !a.shuts.includes(id)) : [])));
    // Whatever can be blown up stands as well, until it is. Only doors start open.
    for (const o of map.objects) if (o.object.gate && o.object.file.class !== "door") targets.add(o.name);
    for (const g of map.gates) {
      this.gates.set(g.id, { box: toBox(g), at: { x: g.x, y: g.y, z: g.z }, closed: false });
      if (targets.has(g.id) || (mode === "mission" && waiting.has(g.id))) this.setGate(g.id, true);
    }
    this.carriers = new Carriers(map.objects);
    this.walls.push(...this.carriers.list.map((c) => c.box));
    this.events.length = 0;
  }

  emit(e: GameEvent) { this.events.push(e); }

  get rules() { return DIFFICULTY[this.difficulty]; }

  get enemiesLeft() { return this.enemies.length + this.queue.length; }

  /** 0 to 1: how long the player has let the current fight last. */
  get pressure() { return this.fight?.pressure ?? 0; }

  isClosed(gate: string) { return this.gates.get(gate)!.closed; }

  gateBox(gate: string): Box { return this.gates.get(gate)!.box; }

  /** The next area to win, or null when all are won. */
  get goal(): Area | null { return this.map.areas.find((a) => !this.cleared.has(a.id)) ?? null; }

  /** Whether a height is on the floor of the current area. */
  onFloor(y: number) { return !!this.area && Math.abs(y - this.area.bounds.top) < 0.5; }

  inBounds(x: number, z: number, inset: number) { return !this.area || over(this.area.bounds, x, z, inset); }

  playerChest(): Vec {
    const p = this.player.pos;
    return { x: p.x, y: p.y + this.player.height * 0.65, z: p.z };
  }

  /** What enemies go for: you, or the barrier while you are safe behind it. */
  prey(): Vec { return this.laser.siege ?? this.playerChest(); }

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
    this.carriers.step(this.time, dt, this.player);
    const moveInput = this.laser.controlling ? { ...input, forward: 0, strafe: 0, jump: false, sprint: false, dash: false, slide: false } : input;
    this.player.update(dt, moveInput);
    this.carriers.leave(this.player);
    this.listen(dt);
    this.followPlayer(dt);
    if (this.down > 0) return;
    this.bomb.step(dt, input);
    this.laser.step(dt, input);
    this.racks.step(dt);
    this.ports.step(dt);
    if (this.over) return;
    this.regenerate(dt);
    this.dome.step(dt, input);
    // Both hands are on the edge while you climb, on the bomb/panel while interacting, or operating the laser turret.
    const busy = this.player.climbing || this.bomb.planting || this.laser.capturing || this.laser.controlling;
    if (busy) this.arms.dropCharge();
    const hands = busy ? { ...input, ...HANDS_OFF } : input;
    this.arms.step(dt, hands, { ...this.player.pos, y: this.player.pos.y + this.player.eye });
    this.drops.step(dt);
    this.wrecks.step(dt);

    this.untilRoute -= dt;
    if (this.small && this.big && this.untilRoute <= 0 && this.enemies.length) {
      this.untilRoute = 0.25;
      this.routeAroundFixed(this.small, this.big);
      const goal = this.laser.siege ?? this.player.pos;
      this.small.aim(goal);
      this.big.aim(goal);
    }
    for (const e of this.enemies) {
      e.update(dt, this);
      // Nothing that flies ends up in a hill.
      if (this.ground && e.def.fly) e.pos.y = Math.max(e.pos.y, this.ground(e.pos.x, e.pos.z) + 0.8);
    }
    this.keepOutside();
    this.updateShots(dt);
    this.updateMortars(dt);
    if (this.fight && !this.down) this.updateFight(this.fight, dt);
  }

  /** Turns what the player just did into sounds that enemies can hear. */
  private listen(dt: number) {
    const { vel, grounded, moves, sliding, wallRunning } = this.player;
    for (const m of moves) {
      this.emit(m);
      if (m.type !== "slideEnd") this.noise = this.playerChest();
    }
    moves.length = 0;
    const speed = Math.hypot(vel.x, vel.z), sprint = speed > PLAYER.walkSpeed + 1;
    if ((!grounded && !wallRunning) || sliding !== null) return;
    if (sprint) this.noise = this.playerChest();
    this.stride += speed * dt;
    if (speed < 1 || this.stride < (sprint ? 3.4 : 2.6)) return;
    this.stride = 0;
    this.emit({ type: "step", sprint });
  }

  private routeAroundFixed(small: FlowField, big: FlowField) {
    const fixed = this.enemies.filter((e) => e.def.stand);
    const now = fixed.length + this.ports.version * 100;
    if (now === this.inTheWay) return;
    this.inTheWay = now;
    const walls = [...this.walls, ...fixed.map(({ pos, height, def }): Box => {
      const r = Math.max(0.6, def.solid);
      return { minX: pos.x - r, maxX: pos.x + r, minY: pos.y, maxY: pos.y + height, minZ: pos.z - r, maxZ: pos.z + r };
    })];
    small.rebuild(walls);
    big.rebuild(walls);
  }

  // ---------- The way up ----------

  setGate(id: string, closed: boolean) {
    const g = this.gates.get(id)!;
    if (g.closed === closed) return;
    g.closed = closed;
    if (closed) this.walls.push(g.box);
    else this.walls.splice(this.walls.indexOf(g.box), 1);
    this.emit({ type: "gate", id, closed, at: g.at });
  }

  /** Unseen walls above the real ones, so nobody jumps out of a locked fight. */
  private fence(area: Area | null) {
    for (const b of this.fences) this.walls.splice(this.walls.indexOf(b), 1);
    this.fences = [];
    if (!area || !area.shuts.length) return;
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
        over(d, p.x, p.z, -PLAYER.halfWidth) && p.y > d.top - 0.1 && p.y < d.top + 40 && d.top > (best?.top ?? -Infinity) ? d : best, null);
      if (deck) {
        if (deck !== this.deck) {
          this.deck = deck;
          this.sendClimbDrones(deck);
        }
      }
    }
    if (map.course) return this.followCourse(map.course);
    if (p.y < this.deck.top - map.fall.below) {
      this.emit({ type: "fell" });
      this.killPlayer();
      return;
    }
    const pa = map.playArea;
    if (pa) {
      const outside = p.x < pa.x0 || p.x > pa.x1 || p.z < pa.z0 || p.z > pa.z1;
      if (outside) {
        if (this.outOfBounds <= 0) {
          this.outOfBounds = pa.countdown;
          this.emit({ type: "outOfBounds", left: Math.ceil(this.outOfBounds) });
        } else {
          const prev = Math.ceil(this.outOfBounds);
          this.outOfBounds = Math.max(0, this.outOfBounds - dt);
          const now = Math.ceil(this.outOfBounds);
          if (now < prev && now > 0) this.emit({ type: "outOfBounds", left: now });
          if (this.outOfBounds <= 0) {
            this.killPlayer();
            return;
          }
        }
      } else {
        this.outOfBounds = 0;
      }
    }

    map.checkpoints.forEach((c, i) => {
      if (this.mode === "mission" && i > this.checkpoint && Math.hypot(c.x - p.x, c.z - p.z) < 3 && Math.abs(c.y - p.y) < 1) this.reach(i);
    });
    if (this.fight) return;
    const slack = this.ground ? 6 : 0.5, ceiling = this.ground ? 24 : 15;
    const matches = ({ bounds: b }: Area) => over(b, p.x, p.z, INSIDE) && p.y > b.top - slack && p.y < b.top + ceiling;
    const inside = map.areas.find((a) => !this.cleared.has(a.id) && matches(a)) ?? map.areas.find(matches) ?? null;
    if (inside && inside !== this.area) this.enter(inside);
    else if (this.area && !over(this.area.bounds, p.x, p.z)) this.enter(null);
    if (inside && this.mode === "mission" && !this.cleared.has(inside.id) && !inside.bomb && !inside.laser) this.startFight(inside);
  }

  private followCourse({ below }: { below: number }) {
    const { player, map, home } = this, last = map.checkpoints.length - 1;
    if (player.pos.y < below) {
      this.deaths++;
      player.teleport(home);
      this.deck = map.platforms.find((d) => d.id === home.id) ?? this.deck;
      this.emit({ type: "fell" });
      return this.emit({ type: "respawn", yaw: home.yaw });
    }
    if (!player.grounded) return;
    this.reach(map.checkpoints.findIndex((c) => c.id === this.deck.id));
    if (this.checkpoint !== last) return;
    this.over = "won";
    this.emit({ type: "won" });
  }

  private killPlayer() {
    if (this.over || this.down > 0 || this.rising > 0) return;
    this.health = 0;
    this.shield = 0;
    this.sinceHurt = 0;
    this.down = FIGHT.respawn;
    this.deaths++;
    this.dome.reset();
    this.emit({ type: "lost" });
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
    if (this.mode !== "mission" || this.climbed.has(deck.id)) return;
    // Never spawn trail patrols behind or inside an already-cleared area — only on roads ahead!
    const deckIdx = this.map.platforms.indexOf(deck);
    let furthestCleared = -1;
    for (const id of this.cleared) {
      const idx = this.map.platforms.findIndex((d) => d.id === id);
      if (idx > furthestCleared) furthestCleared = idx;
    }
    if (deckIdx >= 0 && deckIdx <= furthestCleared) {
      this.climbed.add(deck.id);
      return;
    }
    this.climbed.add(deck.id);
    for (const { on, kind, at, walls = [] } of this.map.climbDrones) {
      if (on !== deck.id) continue;
      for (const [x, y, z] of at) this.place(kind ?? "drone", { x, y, z });
      for (const w of walls) {
        const e = this.place("lurker", { x: w.x + w.nx, y: (w.y0 + w.y1) / 2, z: w.z + w.nz });
        e.find(OnWall)?.cling(w);
      }
    }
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
    this.outOfBounds = 0;
    this.enemies = [];
    this.shots = [];
    this.mortars = [];
    this.queue = [];
    this.boss = null;
    for (const id of this.fight?.area.shuts ?? []) this.setGate(id, false);
    for (const id of this.fight?.area.lets ?? []) this.setGate(id, true);
    this.fight = null;
    this.fence(null);
    this.climbed.clear();
    this.dome.reset();
    this.bomb.reset();
    this.laser.reset();
    this.racks.reset();
    this.ports.reset();
    this.health = HEALTH.max;
    this.shield = SHIELD.max;
    this.arms.refill();
    this.drops.list = [];
    this.wrecks.clear();
    this.player.teleport(c);
    this.deck = this.map.platforms.find((d) => over(d, c.x, c.z) && Math.abs(d.top - c.y) < 0.1) ?? this.deck;
    this.enter(null);
    this.rising = FIGHT.rise;
    this.orb = { pos: this.orbSpot() };
    this.emit({ type: "respawn", yaw: c.yaw });
    this.emit({ type: "revive", at: { ...this.orb.pos } });
  }

  // ---------- Player ----------

  hurtPlayer(amount: number, from: Vec) {
    if (this.over || this.down > 0 || this.rising > 0) return;
    // While sealed inside the control room behind an intact barrier, absorb stray damage into the barrier instead of the player.
    if (this.laser.barrierActive) {
      this.laser.absorbDamage(amount);
      return;
    }
    amount *= this.rules.hurt;
    const stopped = Math.min(this.shield, amount);
    this.shield -= stopped;
    this.health = Math.max(0, this.health - amount + stopped);
    this.sinceHurt = 0;
    if (stopped) this.emit({ type: this.shield === 0 ? "shieldBreak" : "shieldHit", from: { ...from } });
    this.emit({ type: "hurt", from: { ...from }, amount, health: amount - stopped });
    if (this.health === 0) this.killPlayer();
  }

  /** An explosion that hurts but never kills: a percentage of full health. */
  scorch(percent: number, from: Vec) {
    const amount = Math.min(this.health - 1, (percent / 100) * HEALTH.max);
    this.health -= amount;
    this.sinceHurt = 0;
    this.emit({ type: "hurt", from: { ...from }, amount, health: amount });
  }

  /** A blow that dazes the player. All enemies share the wait, so a pack can't keep the player slow. */
  stunPlayer() {
    if (this.over || this.down > 0 || this.rising > 0 || this.untilStun > 0) return;
    this.untilStun = STUN.every;
    this.player.stunned = STUN.time;
    this.emit({ type: "playerStunned", time: STUN.time });
  }

  /** Pushes the player away from `from`, at this many metres a second. */
  shove(from: Vec, speed: number) {
    const p = this.player, x = p.pos.x - from.x, z = p.pos.z - from.z, d = Math.hypot(x, z) || 1;
    if (this.down > 0 || this.rising > 0 || p.climbing) return;
    p.vel = { x: p.vel.x + (x / d) * speed, y: Math.max(p.vel.y, speed * 0.3), z: p.vel.z + (z / d) * speed };
    p.grounded = false;
  }

  /** A wave of a boss: it hurts and stuns whoever is within reach with nothing in between. */
  pulse(at: Vec, radius: number, damage: number) {
    this.emit({ type: "pulse", at, radius });
    const chest = this.playerChest(), from = { ...at, y: chest.y };
    if (Math.hypot(chest.x - at.x, chest.z - at.z) > radius || Math.abs(chest.y - at.y) > 6 || !canSee(from, chest, this.walls) || this.shielded(from, chest)) return;
    this.hurtPlayer(damage, at);
    this.stunPlayer();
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

  /** Health and shield at once, as inside the dome. */
  heal(amount: number) {
    this.health = Math.min(HEALTH.max, this.health + amount);
    if (this.shield === SHIELD.max) return;
    this.shield = Math.min(SHIELD.max, this.shield + amount);
    if (this.shield === SHIELD.max) this.emit({ type: "shieldBack" });
  }

  /** Whether the dome keeps this from reaching the player. `from` is where it was fired or went off. */
  shielded(from: Vec, to = this.playerChest()): boolean {
    const at = wardBetween(this.ward, from, to);
    if (at) this.emit({ type: "wardHit", at });
    return !!at;
  }

  // ---------- Weapons ----------

  damageEnemy(e: Enemy, amount: number, zone: Zone, at: Vec, on?: Struck) {
    if (e.hp <= 0) return;
    if (e.invulnerable > 0) return this.emit({ type: "hit", zone: "shield", at });
    const hadHead = !e.molted, hadShield = e.shield > 0, absorbed = zone === "shield";
    if (absorbed) e.struck = { at: { ...at }, age: 0 };
    const armor = on === "blast" || (!!on && !e.lost.has(on) && makeup(e.kind).plateOf.has(on));
    const had = e.hp + e.shield, dead = e.damage(amount * this.rules.power, zone, on, at);
    this.dome.fed(Math.max(0, had - Math.max(0, e.hp) - e.shield));
    this.emit({ type: "hit", zone: zone === "visor" ? "shield" : zone, at, armor });
    if (hadShield && e.shield === 0) this.emit({ type: "hexBreak", at: { ...e.pos }, kind: e.kind, yaw: e.yaw });
    for (const { parts, limb } of e.fallen.splice(0)) {
      this.emit({ type: limb ? "molt" : "plate", at });
      this.wrecks.drop(e, parts);
    }
    if (!dead) {
      if (e.flinch(this.playerChest(), this.random)) this.emit({ type: "dodge", at: { ...e.pos }, kind: e.kind });
      return;
    }
    this.kills++;
    this.dome.fill(e.def.ultimate);
    const spot = this.dropSpot(e);
    this.drops.roll(e.kind, spot, this.wayDown(spot));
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
  endHelp() {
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

  /** The closest place to walk to for what would stay lying on a pillar or a roof, on your side of it if there is one. */
  private wayDown(at: Vec): Vec | undefined {
    const b = this.area?.bounds, you = this.player.pos;
    if (!b) return;
    const base = (x: number, z: number) => this.ground?.(x, z) ?? b.top, top = this.floorBelow(at.x, at.y, at.z);
    if (top < base(at.x, at.z) + 1.5 || top < you.y + 1.5) return;
    const ways = this.small && this.routeTo(you), facing = Math.atan2(you.z - at.z, you.x - at.x);
    for (let far = 2; far <= 14; far += 1.5) for (let i = 0; i < 12; i++) {
      const turn = facing + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 6), x = at.x + Math.cos(turn) * far, z = at.z + Math.sin(turn) * far;
      if (!over(b, x, z, 1.2) || (ways && !(ways.isOpen(x, z) && ways.direction(x, z)))) continue;
      const y = this.floorBelow(x, at.y + 1, z);
      if (Math.abs(y - base(x, z)) < 0.6) return { x, y, z };
    }
  }

  // ---------- Enemy shots ----------

  /** `homing` is how many degrees a second the shot can turn toward the player. */
  launch(kind: EnemyKind, from: Vec, dir: Vec, speed: number, damage: number, splash: number, homing = 0, weapon: WeaponName = "bolts", near?: number) {
    this.shots.push({ pos: { ...from }, dir: unit(dir), speed, damage, splash, life: 5, homing, weapon, near });
    this.emit({ type: "launch", at: { ...from }, heavy: splash > 0, kind, weapon });
  }

  /** Fires a shell at the spot the player is on now. */
  lob(from: Vec, shell: { flight: number; radius: number; damage: number; arc?: number }) {
    const { x, y, z } = this.laser.siege ?? this.player.pos;
    const { flight, radius, damage, arc } = shell;
    this.mortars.push({ from, to: { x, y: this.floorBelow(x, y + 1, z), z }, time: 0, flight, radius, damage, arc });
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
      this.laser.struck(at, m.damage);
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
        if (s.near) this.emit({ type: "stunBurst", at, radius: s.near });
        if (s.splash) this.emit({ type: "burst", at, radius: s.splash });
        return false;
      }
      if (s.near) {
        // The closest it comes in this step.
        const v = sub(chest, s.pos), t = Math.max(0, Math.min(reach, wall, v.x * s.dir.x + v.y * s.dir.y + v.z * s.dir.z)), at = along(s.pos, s.dir, t);
        if (length(sub(chest, at)) < s.near && canSee(at, chest, this.walls) && !this.shielded(at)) {
          this.emit({ type: "stunBurst", at, radius: s.near });
          this.hurtPlayer(s.damage, along(s.pos, s.dir, -5));
          this.stunPlayer();
          return false;
        }
      }
      if (player <= wall && player <= reach) {
        const from = along(s.pos, s.dir, -5);
        this.hurtPlayer(s.damage, from);
        if (s.splash) this.emit({ type: "burst", at: along(s.pos, s.dir, player), radius: s.splash });
        return false;
      }
      if (wall < reach) {
        const at = along(s.pos, s.dir, wall);
        this.laser.struck(at, s.damage);
        if (s.splash) {
          const d = length(sub(this.playerChest(), at));
          if (d < s.splash && !this.shielded(at)) this.hurtPlayer(s.damage * (1 - d / s.splash), at);
          this.emit({ type: "burst", at, radius: s.splash });
        } else this.emit(s.near ? { type: "stunBurst", at, radius: s.near } : { type: "wallHit", at });
        return false;
      }
      s.pos = along(s.pos, s.dir, reach);
      if (s.near && s.life <= 0) this.emit({ type: "stunBurst", at: s.pos, radius: s.near });
      return s.life > 0;
    });
  }

  // ---------- Fights ----------

  startFight(area: Area) {
    // Drones that followed you up stay outside. Those around a bomb or laser console were there before.
    // On open ground those still on the trail behind you stay behind too.
    const stay = (e: Enemy) => (!!area.bomb || !!area.laser) && (!this.ground || over(area.bounds, e.pos.x, e.pos.z));
    for (const e of this.enemies) if (!stay(e)) this.emit({ type: "blink", at: { ...e.pos }, height: e.height });
    this.enemies = this.enemies.filter(stay);
    this.fight = { area, wave: 0, timer: FIGHT.firstWave, time: 0, sent: 0, pressure: 0, dry: 0 };
    const stop = this.map.checkpoints.findIndex((c) => c.id === area.id);
    if (stop >= 0 && stop !== this.checkpoint) {
      this.checkpoint = stop;
      this.emit({ type: "checkpoint" });
    }
    for (const id of area.shuts) this.setGate(id, true);
    for (const id of area.lets ?? []) this.setGate(id, false);
    // The way out of there is new.
    if (area.lets) this.enter(area);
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
    if (fight.area.bomb || fight.area.laser) return;
    if (fight.area.racks) return void (this.racks.fight(fight, dt) && this.winFight(fight.area));
    if (this.enemiesLeft > 0) return;

    const { boss, waves = [] } = fight.area;
    if (!boss && fight.wave === waves.length) return this.winFight(fight.area);
    fight.timer -= dt;
    if (fight.timer > 0) return;
    if (boss) {
      const [x, y, z] = boss.at;
      this.boss = this.place(boss.base, { x, y, z });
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
    const small = (kind: EnemyKind) => !!ENEMIES[kind].drops.primary;
    const waiting = !this.enemiesLeft || !this.arms.low || this.drops.list.some((d) => d.slot === "primary")
      || this.enemies.some((e) => small(e.kind)) || this.queue.some((q) => small(q.kind));
    fight.dry = waiting ? 0 : fight.dry + dt;
    if (fight.dry < FIGHT.supply) return;
    fight.dry = 0;
    this.send({ [this.map.helper ?? "drone"]: 2 });
  }

  /** Puts any enemy that left its fight area back into it. Never teleports the player. */
  private bringBack({ bounds }: Area, dt: number) {
    const floorSlack = this.ground ? 6 : 1;
    for (const e of this.enemies) {
      const { x, y, z } = e.pos;
      const away = !over(bounds, x, z, -0.5) || y < bounds.top - floorSlack;
      const time = away ? (this.outside.get(e) ?? 0) + dt : 0;
      this.outside.set(e, time);
      if (time < FIGHT.outside) continue;
      this.outside.delete(e);
      const spot = this.spotFor(e.kind);
      e.teleport(spot);
      this.emit({ type: "blink", at: { ...spot }, height: e.height });
    }
  }

  winFight(area: Area) {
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
  send(squad: Squad) {
    let n = 0;
    for (const [kind, count] of Object.entries(squad)) for (let i = 0; i < count; i++) this.queue.push({ kind, in: n++ * 0.35 });
  }

  nextPhase(e: Enemy, phase: Phase) {
    if (phase.adds) this.send(phase.adds);
    this.emit({ type: "phase", at: { ...e.pos }, kind: e.kind, invulnerableFor: phase.invulnerableFor ?? 0 });
  }

  /** Adds an enemy to the current area. */
  spawn(kind: EnemyKind): Enemy { return this.place(kind, this.spotFor(kind), true); }

  /** A place to appear, away from the player and from other enemies. */
  private spotFor(kind: EnemyKind): Vec {
    const { ground, air, perches, bounds, hides = [], from: door, laser } = this.area!;
    const at = ([x, y, z]: [number, number, number]) => ({ x, y, z });
    const { room, appears } = ENEMIES[kind], own = { perch: perches, air, hidden: hides, ground: [] }[appears.where].map(at);
    let spots: Vec[] = door ? door.map(([x, z]) => ({ x, y: bounds.top + (ENEMIES[kind].fly ? 2.5 : 0), z })) : !own.length ? ground.map(([x, z]) => ({ x, y: this.floorBelow(x, bounds.top + 1, z), z })) : appears.where === "hidden" ? this.hidden(own) : own;
    // Never spawn enemies inside the tower control room perimeter!
    if (laser) {
      const [tx, , tz] = laser.vantage;
      const outside = spots.filter((s) => Math.hypot(s.x - tx, s.z - tz) >= 23);
      if (outside.length) spots = outside;
    }
    const far = (s: Vec) => length(sub(s, this.player.pos));
    const free = spots.filter((s) => this.enemies.every((e) => length(sub(e.pos, s)) > e.def.room + room));
    const pool = (free.length ? free : spots).sort((a, b) => far(b) - far(a));
    const good = pool.filter((s) => far(s) > 13);
    const from = good.length ? good : pool.slice(0, 1);
    return from[Math.floor(this.random() * from.length)];
  }

  /** Puts an enemy here, or on a wall if it is one that comes in on walls and may. */
  place(kind: EnemyKind, spot: Vec, walls = false): Enemy {
    const e = new Enemy(kind, this.walls, spot, this.random, this.ground);
    e.faction = this.faction ?? e.faction;
    if (walls) spot = e.find(OnWall)?.begin(this) ?? e.find(Prowl)?.begin(this) ?? spot;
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
    const wall = y - castWalls({ x, y, z }, { x: 0, y: -1, z: 0 }, 60, this.walls);
    return this.ground ? Math.max(wall, this.ground(x, z)) : wall;
  }

  /** A clear place to teleport to, at a distance between `min` and `max` from the player. */
  spotNearPlayer(e: Enemy, [min, max]: [number, number]): Vec | null {
    const p = this.player.pos;
    // On open ground nobody follows you by teleport between the fights: what is cleared stays empty.
    if (this.ground && !this.fight && this.mode === "mission") return null;
    // There they also need more room, since you can be seen from all sides.
    if (this.ground && !e.def.fly && max < 14) [min, max] = [min + 5, max + 6];
    // Everyone comes in through the door.
    if (this.area?.from?.some(([x, z]) => Math.hypot(x - e.pos.x, z - e.pos.z) < 8)) return null;
    for (let i = 0; i < 40; i++) {
      const a = this.random() * Math.PI * 2, r = min + this.random() * (max - min);
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const edge = e.halfWidth + 0.1;
      if (!this.inBounds(x, z, edge + 0.3) || this.laser.inRoom(x, z)) continue;
      const { fly } = e.def, top = p.y + 1.7;
      // The start of the drop must be in open air, not inside a wall.
      if (this.walls.some((b) => rayBox({ x, y: top, z }, { x: 0, y: 1, z: 0 }, b) === 0)) continue;
      const spot = { x, y: fly ? Math.max(p.y, this.ground?.(x, z) ?? -Infinity) + fly.altitude[0] : this.floorBelow(x, top, z), z };
      if (e.overlaps(spot) || this.enemies.some((o) => o !== e && length(sub(o.pos, spot)) < o.def.room + e.def.room - 0.5)) continue;
      return spot;
    }
    return null;
  }
}
