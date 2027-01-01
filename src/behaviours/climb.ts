import type { Climb as Face } from "../map.ts";
import type { Vec } from "../body.ts";
import type { Game } from "../game.ts";
import type { FlowField } from "../nav.ts";
import { canSee, length, sub } from "../ray.ts";
import { Behaviour, NEAREST, VIEW, wrap, type Sight, type Wish } from "./behaviour.ts";
import { Dash } from "./dash.ts";

/** Walks up flat walls, clings there to fire and comes down again. Speed in metres a second, and how high it stops. */
export interface ClimbData {
  speed: number; height: number[]; fall: number;
  /** How far from the wall it stands before it climbs, how high its body rides, how much room its legs need to each side, and how far from the player the wall may be. */
  stand: number; body: number; margin: number; away: number[];
  /** The chance that it stays on its wall after a shot and only crawls somewhere else on it, as long as the player keeps away. */
  stays?: number;
  /** It comes in on a wall, if the area has one for it. */
  arrives?: boolean;
  /** Jumps at the player from the wall: how often it goes up one, how long it waits there, how far it jumps and how long it gathers. */
  pounce?: { chance: number; every: number[]; patience: number; range: number[]; warn: number };
}

/** It takes this long to lie onto a wall. */
const LEAN = 0.3;
interface Spot { face: Face; along: number; top: number }
export interface Way { goal: Vec; field: FlowField | null }
const smooth = (l: number) => l * l * (3 - 2 * l);

export class Climb extends Behaviour<ClimbData> {
  /** The wall it is on: how far along it and how high it goes, how high it is now, and whether it is on its way down. */
  wall: (Spot & { up: number; leaving: boolean }) | null = null;
  /** It lives on this wall and never comes down by itself. */
  held = false;
  /** It is up, and crawls from place to place. */
  private staying = false;
  /** Where along the wall it crawls to. */
  private aside = 0;
  /** The wall it walks to. */
  next: Spot | null = null;
  private way: Way | null = null;
  /** Until it next looks for a wall, how long it has been waiting on one, and when it gives up on getting to one. */
  private until = 0;
  private waited = 0;
  private lateAt = 0;
  /** How far over it lies onto the wall, and which way it faces there. */
  private lean = 0;
  private heading = 0;

  get lying() { return this.lean > 0; }
  /** How the rig has to turn the body to lie on the wall. */
  get surface() { return { lean: smooth(this.lean), heading: this.heading }; }

  /** Where it looks from, as a share of its height. On a wall that is out from the wall. */
  eye(share: number): Vec {
    const { pos, height } = this.e, f = this.wall?.face, up = height * share * (f ? 1 - this.lean : 1), out = f ? height * share * this.lean : 0;
    return { x: pos.x + (f ? f.nx * out : 0), y: pos.y + up, z: pos.z + (f ? f.nz * out : 0) };
  }

  override tick(dt: number) { this.until -= dt; }
  override beside(dt: number) { this.settle(dt); }
  /** Comes in on a wall: with a view of the player, rather behind their back, and out of their reach. Returns where it is then, or null without such a wall. */
  begin(game: Game): Vec | null {
    const { e, d: c } = this, faces = game.climbs(), top = game.area?.bounds.top;
    // Where everyone comes in through a door, so does it.
    if (!c.arrives || game.area?.from || !faces.length || top === undefined) return null;
    const p = game.player.pos, chest = game.playerChest(), route = game.routeTo(p), far = c.pounce ? c.pounce.range[1] : c.away[1];
    const good = faces.flatMap((f) => [f, f, f]).flatMap((face) => {
      const most = Math.min(c.height[1], face.y1 - face.y0);
      if (most < c.height[0] || face.w <= 2 * c.margin || Math.abs(face.y0 - top) > 0.5) return [];
      const spot: Spot = { face, along: (game.random() - 0.5) * (face.w - 2 * c.margin), top: c.height[0] + game.random() * (most - c.height[0]) };
      const goal = this.foot(spot, c.stand), away = Math.hypot(goal.x - p.x, goal.z - p.z);
      if (away < 9 || away > 40 || !route.direction(goal.x, goal.z) || game.enemies.some((o) => o !== e && Math.hypot(o.pos.x - goal.x, o.pos.z - goal.z) < 2.5)) return [];
      const view = away <= far && canSee({ ...this.foot(spot, 1), y: face.y0 + spot.top }, chest, e.walls);
      return [{ spot, worth: (view ? 2 : 0) + (game.watched(goal) < VIEW ? 1 : 0) }];
    });
    if (!good.length) return null;
    const best = Math.max(...good.map((o) => o.worth)), pool = good.filter((o) => o.worth === best), { spot } = pool[Math.floor(game.random() * pool.length)];
    this.next = spot;
    this.mount();
    this.lean = 1;
    this.heading = 0;
    this.staying = !!c.stays;
    this.wall!.up = Math.max(0, spot.top - c.body);
    const at = this.foot(this.wall!, 0);
    e.teleport({ x: at.x, y: spot.face.y0 + c.body + this.wall!.up, z: at.z });
    return e.pos;
  }

  /** On its way to a wall it does nothing else. */
  override decide() { return !!this.next && !this.e.crippled; }

  // ---------- Getting to a wall ----------

  /** A spot on a wall in the player's view, away from where it is. */
  find(game: Game): Way | null {
    const { e, d: c } = this, faces = game.climbs();
    if (!game.area || !faces.length) return null;
    const chest = game.playerChest(), floor = this.wall ? this.foot(this.wall, c.stand) : e.pos, here = game.routeTo(floor);
    const taken = game.enemies.flatMap((o) => {
      const other = o === e ? undefined : o.find(Climb), spot = other?.next ?? other?.wall;
      return spot ? [this.foot(spot, c.stand)] : [];
    });
    // One that lives on walls goes further for one.
    const reach = c.stays ? 40 : 24, tries = faces.flatMap((f) => [f, f, f, f]);
    const good = tries.flatMap((face) => {
      const along = (game.random() - 0.5) * (face.w - 2 * c.margin), most = Math.min(c.height[1], face.y1 - face.y0);
      if (most < c.height[0] || face.w <= 2 * c.margin || Math.abs(face.y0 - floor.y) > 0.5) return [];
      const spot = { face, along, top: c.height[0] + game.random() * (most - c.height[0]) }, goal = this.foot(spot, c.stand);
      const far = Math.hypot(goal.x - floor.x, goal.z - floor.z), away = Math.hypot(chest.x - goal.x, chest.z - goal.z);
      const front = ((chest.x - goal.x) * face.nx + (chest.z - goal.z) * face.nz) / (away || 1);
      if (far < (c.pounce ? 0 : 3) || far > reach || away < c.away[0] || away > c.away[1] || front < 0.25 || taken.some((t) => length(sub(t, goal)) < 2.5) || !here.direction(goal.x, goal.z)) return [];
      return canSee({ ...this.foot(spot, 1), y: face.y0 + spot.top }, chest, e.walls) ? [{ spot, goal }] : [];
    });
    if (!good.length) return null;
    // Rather where the player isn't looking.
    const behind = good.filter((o) => game.watched(o.goal) < VIEW), pool = behind.length ? behind : good;
    const { spot, goal } = pool[Math.floor(game.random() * pool.length)];
    this.next = spot;
    return { goal, field: game.routeTo(goal) };
  }

  /** The floor at the foot of every wall it can climb. */
  feet(game: Game): Vec[] {
    const { d: c } = this, top = game.area?.bounds.top ?? 0;
    return game.climbs().filter((f) => f.w > 2 * c.margin && f.y1 - f.y0 >= c.height[0] && Math.abs(f.y0 - top) < 0.5).map((face) => this.foot({ face, along: 0 }, c.stand + 0.3));
  }

  /** The floor in front of a place on a wall, this far out from it. */
  private foot({ face: f, along }: { face: Face; along: number }, out: number): Vec {
    return { x: f.x - f.nz * along + f.nx * out, y: f.y0, z: f.z + f.nx * along + f.nz * out };
  }

  /** On its way to a wall to jump from. Null when it has none in mind or gives up. */
  override wish(_dt: number, { game, flat }: Sight): Wish | null {
    const { e, d: { pounce: l } } = this;
    if (!l) return null;
    if (!this.next) {
      if (this.until > 0 || flat < 4 || !e.grounded || !game.area || e.backOff > 0) return null;
      this.until = l.every[0] + e.dice() * (l.every[1] - l.every[0]);
      if (e.dice() > l.chance || !game.onFloor(e.pos.y)) return null;
      this.way = this.find(game);
      if (!this.way) {
        this.until = 0.4;
        return null;
      }
      this.lateAt = game.time + 5;
    }
    const { goal, field } = this.way!, x = goal.x - e.pos.x, z = goal.z - e.pos.z, d = Math.hypot(x, z);
    if (flat < 3.5 || game.time > this.lateAt) { // too late for that
      this.next = null;
      return null;
    }
    if (d < 0.45) {
      this.waited = 0;
      this.mount();
      return { x: 0, z: 0 };
    }
    const dir = (d > 1.5 && field?.direction(e.pos.x, e.pos.z)) || { x: x / d, z: z / d }, speed = Math.min(e.walk, d * 8);
    return { x: dir.x * speed, z: dir.z * speed };
  }

  /** At the foot of the wall it turns to it and starts up. */
  mount() {
    const { e } = this, yaw = Math.atan2(-this.next!.face.nx, -this.next!.face.nz);
    this.wall = { ...this.next!, up: 0, leaving: false };
    this.aside = this.next!.along;
    this.waited = 0;
    this.staying = false;
    this.next = null;
    this.heading = wrap(e.yaw - yaw);
    e.yaw = yaw;
    this.lean = 0;
  }

  // ---------- On the wall ----------

  /** Puts it on a wall for good. It needs no floor and no area: it fires from there, and between shots it crawls somewhere else on the same wall. */
  cling(face: Face) {
    const { e, d: c } = this, high = Math.max(c.body, face.y1 - face.y0);
    this.held = true;
    this.next = { face, along: 0, top: high / 2 + c.body };
    this.mount();
    this.lean = 1;
    this.heading = 0;
    this.aside = 0;
    this.wall!.up = Math.max(0, high / 2 - c.body);
    const at = this.foot(this.wall!, 0);
    e.teleport({ x: at.x, y: face.y0 + c.body + this.wall!.up, z: at.z });
  }

  /** Whether it goes on from the wall it is on. */
  remains(game: Game): boolean {
    const { e, d: c } = this, away = length(sub(game.player.pos, e.pos));
    return this.held || (!!this.wall && !this.wall.leaving && this.lean === 1 && away > c.away[0] && away < c.away[1] && game.random() < (c.stays ?? 0));
  }

  /** Picks another place on its wall. Returns whether it found a good one. */
  crawl(game: Game): boolean {
    const w = this.wall;
    if (!w) return false;
    const { d: c } = this, { face: f } = w, side = Math.max(0, f.w / 2 - c.margin - 0.6), high = f.y1 - f.y0, was = { along: w.along, top: w.top };
    for (let i = 0; i < 8; i++) {
      // On a long wall it doesn't go far.
      this.aside = this.held ? (game.random() * 2 - 1) * side : Math.max(-side, Math.min(side, was.along + (game.random() * 2 - 1) * 8));
      w.top = Math.min(this.held ? high : c.height[1], high, 2 * c.body + game.random() * Math.max(0, high - 2 * c.body));
      if (Math.hypot(this.aside - was.along, w.top - was.top) > Math.min(2, side) && (this.held || this.sees(game, this.aside, w.top))) return true;
    }
    return false;
  }

  /** From a place on its wall it has the player in view, and at a distance. */
  private sees(game: Game, along: number, top: number): boolean {
    const chest = game.playerChest(), at = { ...this.foot({ face: this.wall!.face, along }, 1), y: this.wall!.face.y0 + top };
    const far = length(sub(chest, at));
    return far > this.d.away[0] && far < (this.d.pounce?.range[1] ?? Infinity) && canSee(at, chest, this.e.walls);
  }

  /** On over the wall to the place it picked. Returns whether it is still on its way. */
  private creep(dt: number, turn: (goal: number, rate: number) => boolean): boolean {
    const w = this.wall!, x = this.aside - w.along, y = w.top - this.d.body - w.up, far = Math.hypot(x, y), step = Math.min(far, this.d.speed * dt);
    if (far <= 0.05) return false;
    turn(Math.atan2(-x, y), 9);
    w.along += (x / far) * step;
    w.up += (y / far) * step;
    return true;
  }

  /** Crawls over its wall under its cloak, then turns to the player and fires. */
  private live(dt: number, s: Sight, turn: (goal: number, rate: number) => boolean, across: () => number) {
    const { e } = this;
    if (e.state !== "cloak") {
      turn(across(), 5);
      return e.fight(dt, s);
    }
    if (this.creep(dt, turn)) return;
    if (turn(across(), 7) && (e.sees || e.time > 4)) {
      e.cooldown = 0.3;
      e.enter("move");
    }
  }

  /** Up the wall, a rest there to fire, and down again. It moves without the usual collisions, on a face the map says is free. */
  override takes(dt: number, s: Sight) {
    if (this.wall && this.e.crippled && !this.held) this.letGo(); // it can't hold on any more
    if (!this.wall) return false;
    if (this.e.state === "leave") {
      // It teleports away from the wall, and is off it once it is gone.
      this.e.vanish(s.game);
      if (this.e.state !== "leave") this.wall = null;
      return true;
    }
    const { e, d: c } = this, { game, to } = s, w = this.wall, before = { ...e.pos };
    const turn = (goal: number, rate: number) => {
      const d = wrap(goal - this.heading);
      this.heading += Math.max(-rate * dt, Math.min(rate * dt, d));
      return Math.abs(d) < 0.15;
    };
    /** Which way it has to face on the wall to look at the player. */
    const across = () => { const s = Math.sin(e.yaw), k = Math.cos(e.yaw); return Math.atan2(to.x * k - to.z * s, to.y); };
    if (e.state === "arrive") {
      if (e.arrived) {
        e.enter(c.pounce ? "move" : "cloak");
        if (!c.pounce) this.crawl(game);
      }
    } else if (this.held || (!c.pounce && this.staying && this.lean === 1 && !w.leaving)) this.live(dt, s, turn, across);
    else if (w.leaving) {
      turn(Math.PI, 9);
      if (w.up > 0) w.up = Math.max(0, w.up - c.speed * dt);
      else if (Math.abs(wrap(Math.PI - this.heading)) < 0.15) this.lean = Math.max(0, this.lean - dt / LEAN);
    } else if (this.lean < 1) {
      if (turn(0, 12)) this.lean = Math.min(1, this.lean + dt / LEAN);
    } else if ((e.state === "cloak" || c.pounce) && !(c.pounce && this.staying) && w.up < w.top - c.body && !(c.pounce && e.sinceDamage < 0.3 && this.dropOn(s))) {
      turn(0, 12);
      w.up = Math.min(w.top - c.body, w.up + c.speed * dt);
    } else if (c.pounce && !e.jump.now && this.creep(dt, turn)) {
      // On its way to another place on the wall.
    } else if (c.pounce) {
      const ready = turn(across(), 7);
      this.staying = true;
      this.waited += dt;
      // It waits for the player to look away, but not for long.
      if (ready && (this.waited > c.pounce.patience * 0.6 || game.watched(e.pos) < VIEW || e.sinceDamage < 0.5)) this.dropOn(s);
      // Without a chance from here it tries another place on the wall, and comes down only when there is none.
      if (!e.jump.now && this.waited > c.pounce.patience) {
        this.waited = 0;
        if (e.dice() > (c.stays ?? 0) || !this.crawl(game)) w.leaving = true;
      }
    } else {
      this.aside = w.along;
      this.staying = !!c.stays;
      if (e.state === "cloak") {
        e.cooldown = 0.35;
        e.enter("move");
      }
      turn(across(), 5);
      e.fight(dt, s);
    }
    const l = smooth(this.lean), at = this.foot(w, c.stand * (1 - l));
    e.pos = { x: at.x, y: w.face.y0 + c.body * l + w.up, z: at.z };
    e.vel = { x: (e.pos.x - before.x) / dt, y: (e.pos.y - before.y) / dt, z: (e.pos.z - before.z) / dt };
    e.stride += length(sub(e.pos, before));
    e.grounded = true;
    if (w.leaving && this.lean === 0) {
      this.wall = null;
      e.vel.y = 0;
      this.settle(dt);
    }
    return true;
  }

  /** From the wall right at the player, if nothing is in between. */
  private dropOn({ game, to, flat }: Sight): boolean {
    const { e, d: c } = this, l = c.pounce!, p = game.player.pos;
    if (flat < l.range[0] || flat > l.range[1] || !e.sees || e.cooldown > 0) return false;
    if (game.enemies.some((o) => o !== e && o.jump.now)) return false;
    const from = { ...this.foot(this.wall!, c.stand), y: e.pos.y };
    for (const back of [NEAREST, 1.1]) {
      const x = p.x - (to.x / flat) * back, z = p.z - (to.z / flat) * back, goal = { x, y: game.floorBelow(x, p.y + 0.5, z), z };
      if (goal.y < p.y - 2.5 || goal.y > from.y || e.overlaps({ ...goal, y: goal.y + 0.02 })) continue;
      if (!e.jump.start(goal, l.warn, e.jump.arc(goal, from, [0.25, 0.8]))) continue;
      e.find(Dash)?.arm();
      game.emit({ type: "windup", kind: e.kind, at: { ...e.pos }, weapon: "dash", time: l.warn });
      return true;
    }
    return false;
  }

  /** Stunned on a wall, it drops off. */
  letGo() {
    if (!this.wall) return;
    this.held = false;
    const { e } = this, at = this.foot(this.wall, this.d.stand);
    e.pos = { ...at, y: e.pos.y };
    e.vel = { x: 0, y: 0, z: 0 };
    this.wall = null;
    e.grounded = false;
  }

  /** Back on its feet after a wall. */
  settle(dt: number) {
    if (this.lean === 0 && this.heading === 0) return;
    this.lean = Math.max(0, this.lean - dt / this.d.fall);
    if (this.lean > 0) return;
    this.e.yaw += this.heading;
    this.heading = 0;
  }

  override interrupt() { if (this.d.pounce) this.next = null; }
  override hang(dt: number) {
    this.letGo();
    this.settle(dt);
  }
  override calm() { if (!this.held) this.wall = null; }
}
