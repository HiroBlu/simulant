// What the left hand does: it throws an energy grenade, or turns into a blaster whose blast stuns and does no damage.
import type { Host, Trigger } from "./arsenal.ts";
import type { Vec } from "./body.ts";
import type { EnemyKind } from "./config.ts";
import type { Enemy } from "./enemy.ts";
import type { Box } from "./map.ts";
import { along, canSee, castWalls, length, sub, unit } from "./ray.ts";

export type GearKind = "grenade" | "melee";
export type GearEvent =
  | { type: "throw"; what: GearKind; /** Until it leaves the hand. */ time: number }
  | { type: "grenadeBounce"; at: Vec }
  /** The grenade touched the ground. It hovers over that spot and sends out its blast after this many seconds. */
  | { type: "grenadeLand"; at: Vec; time: number }
  /** The left hand, turned into a blaster, fires. */
  | { type: "armBlast"; at: Vec }
  /** Its charge was lost, because the player died or started again. */
  | { type: "armLost" }
  | { type: "shock"; what: GearKind; at: Vec; radius: number }
  | { type: "stunned"; at: Vec; kind: EnemyKind }
  | { type: "hexHit"; at: Vec }
  | { type: "gearReady"; what: GearKind }
  /** Pressed while it is still charging. */
  | { type: "gearWait"; what: GearKind };

/** GUESS: every number here is a first guess to tune. Metres and seconds. */
export const GRENADE = {
  cooldown: 9, stun: 5, radius: 8, speed: 21, lift: 3, gravity: 20,
  /** Where it lands it rises this high, charges for this long, and sends out one blast in all directions at this speed. */
  hover: 0.8, wait: 2, wave: 28,
  /** The most time in the air, for a throw that never finds a floor. */
  air: 4,
  /** What is left of its speed after a wall or a robot. */
  grip: 0.3 };
export const MELEE = {
  cooldown: 5, stun: 4.5, radius: 1.6, speed: 55,
  /** It flies until it hits something. One that leaves the world is dropped after this many seconds. */
  life: 10,
  /** It charges from the press until the blast leaves by itself, and then the hand goes back to the gun. */
  release: 1.2, time: 1.58,
  /** The blast bends toward an enemy this close to the middle of the view, in degrees. */
  assist: 9,
  /** Far away it bends no further to the side than this, in metres. */
  pull: 2.8,
};
/** From the press until it leaves the hand, and until the hand is back on the gun. */
export const THROW = { release: 0.13, time: 0.46 };
export const motion = (what: GearKind) => (what === "melee" ? MELEE : THROW);

export interface Thrown { what: GearKind; pos: Vec; vel: Vec; age: number; target: Enemy | null;
  /** Age when it touched a floor, and the height of that floor. */
  landed?: number;
  floor?: number;
  /** It already bounced off a robot, and falls past the others. */
  touched?: boolean }

/** Nearest point on the middle line of a body, and the distance from its surface. */
export function toBody(e: Enemy, at: Vec): { point: Vec; distance: number } {
  const low = e.pos.y + e.lift, y = Math.min(low + e.height, Math.max(low + 0.2, at.y));
  const flat = Math.max(0, Math.hypot(at.x - e.pos.x, at.z - e.pos.z) - Math.max(e.halfWidth, e.def.solid));
  return { point: { x: e.pos.x, y, z: e.pos.z }, distance: Math.hypot(flat, at.y - y) };
}

/** Turns back whichever part of a motion runs into the wall. */
export function bounce(r: { pos: Vec; vel: Vec }, d: Vec, walls: Box[], keep = 0.85) {
  let turned = false;
  for (const axis of ["x", "y", "z"] as const) {
    const one = { x: 0, y: 0, z: 0 };
    one[axis] = Math.sign(d[axis]);
    if (!one[axis] || castWalls(r.pos, one, 0.12, walls) >= 0.12) continue;
    r.vel[axis] *= -0.45;
    turned = true;
  }
  if (!turned) r.vel = along({ x: 0, y: 0, z: 0 }, r.vel, -0.45);
  else for (const axis of ["x", "z"] as const) r.vel[axis] *= keep;
}

const look = ({ yaw, pitch }: Trigger): Vec => ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });

export class Gear {
  /** Seconds until each can be used again. 0 is ready. */
  wait: Record<GearKind, number> = { grenade: 0, melee: 0 };
  /** In the air. */
  thrown: Thrown[] = [];
  /** Blasts on their way outward. */
  private waves: { at: Vec; r: number; passed: Set<Enemy> }[] = [];
  /** The throw being made, for the hand. `time` counts from the press. */
  hand: { what: GearKind; time: number } | null = null;
  private host: Host;

  constructor(host: Host) { this.host = host; }

  /** Returns true when a throw starts. */
  step(dt: number, t: Trigger, eye: Vec): boolean {
    for (const what of ["grenade", "melee"] as const) {
      if (!this.wait[what]) continue;
      this.wait[what] = Math.max(0, this.wait[what] - dt);
      if (!this.wait[what]) this.host.emit({ type: "gearReady", what });
    }
    let started = false;
    const pressed = t.melee ? "melee" : t.grenade ? "grenade" : null;
    if (pressed && !this.hand) {
      if (this.wait[pressed] > 0) this.host.emit({ type: "gearWait", what: pressed });
      else {
        this.wait[pressed] = (pressed === "grenade" ? GRENADE : MELEE).cooldown;
        this.hand = { what: pressed, time: 0 };
        this.host.emit({ type: "throw", what: pressed, time: motion(pressed).release });
        started = true;
      }
    }
    if (this.hand) {
      const before = this.hand.time;
      this.hand.time += dt;
      const { release, time } = motion(this.hand.what);
      if (before < release && this.hand.time >= release) this.release(this.hand.what, t, eye);
      if (this.hand.time >= time) this.hand = null;
    }
    this.fly(dt);
    this.spread(dt);
    return started;
  }

  private release(what: GearKind, t: Trigger, eye: Vec) {
    const { host } = this, d = look(t);
    // It leaves from the left hand, unless a wall is in the way.
    const hand = { x: eye.x - Math.cos(t.yaw) * 0.25, y: eye.y - 0.12, z: eye.z + Math.sin(t.yaw) * 0.25 };
    const from = canSee(eye, hand, host.walls) ? hand : { ...eye };
    host.noise = host.playerChest();
    if (what === "grenade") {
      const vel = along({ x: 0, y: GRENADE.lift, z: 0 }, d, GRENADE.speed);
      this.thrown.push({ what, pos: from, vel, age: 0, target: null });
      return;
    }
    host.emit({ type: "armBlast", at: { ...from } });
    const target = this.nearestInView(eye, d);
    const reach = castWalls(eye, d, 200, host.walls);
    const aim = target ? this.middle(target) : along(eye, d, Math.max(2, reach));
    this.thrown.push({ what, pos: from, vel: along({ x: 0, y: 0, z: 0 }, unit(sub(aim, from)), MELEE.speed), age: 0, target });
  }

  private middle(e: Enemy): Vec { return { x: e.pos.x, y: e.pos.y + e.lift + e.height * 0.6, z: e.pos.z }; }

  private nearestInView(eye: Vec, d: Vec): Enemy | null {
    let best: Enemy | null = null, bestAngle = Infinity;
    for (const e of this.host.enemies) {
      if (e.presence < 1 || e.hp <= 0) continue;
      const v = sub(this.middle(e), eye), l = length(v);
      const angle = Math.acos(Math.min(1, (v.x * d.x + v.y * d.y + v.z * d.z) / l));
      // Close enemies are wide, so allow for their size.
      const allowed = Math.min((MELEE.assist * Math.PI) / 180, Math.atan2(MELEE.pull, l)) + Math.atan2(e.halfWidth, l);
      if (angle < allowed && angle < bestAngle && canSee(eye, this.middle(e), this.host.walls)) [best, bestAngle] = [e, angle];
    }
    return best;
  }

  private fly(dt: number) {
    const { host } = this, walls = host.walls;
    this.thrown = this.thrown.filter((r) => {
      const dart = r.what === "melee";
      r.age += dt;
      if (r.landed !== undefined) {
        // It lifts off the ground, but not into a ceiling.
        const lift = Math.min(1, (r.age - r.landed) / 0.4), room = castWalls(r.pos, { x: 0, y: 1, z: 0 }, 0.3, walls);
        if (room > 0.2) r.pos.y = Math.max(r.pos.y, r.floor! + 0.06 + (GRENADE.hover - 0.06) * lift * lift * (3 - 2 * lift));
        if (r.age < r.landed + GRENADE.wait) return true;
        this.burst(r, null);
        return false;
      }
      if (!dart) r.vel.y -= GRENADE.gravity * dt;
      else if (r.target && r.target.hp > 0 && host.enemies.includes(r.target)) r.vel = along({ x: 0, y: 0, z: 0 }, unit(sub(this.middle(r.target), r.pos)), MELEE.speed);
      const speed = length(r.vel), d = unit(r.vel), reach = speed * dt, wall = castWalls(r.pos, d, reach + 0.2, walls);
      let struck: Enemy | null = null, near = Math.min(wall, reach + 0.1);
      for (const e of r.touched ? [] : host.enemies) {
        const hit = e.hit(r.pos, d);
        // The target of a dart is always reached, even through the gaps between its limbs.
        const distance = hit?.distance ?? (dart && e === r.target && toBody(e, r.pos).distance < reach ? 0 : Infinity);
        if (distance <= near) [struck, near] = [e, distance];
      }
      if (struck && !dart) {
        // It bounces off a robot and drops at its feet.
        r.pos = along(r.pos, d, Math.max(0, near - 0.06));
        r.vel = { x: -r.vel.x * 0.15, y: Math.min(0, r.vel.y), z: -r.vel.z * 0.15 };
        r.touched = true;
        struck = null;
        host.emit({ type: "grenadeBounce", at: { ...r.pos } });
      } else if (struck) r.pos = along(r.pos, d, near);
      else if (wall <= reach + 0.05) {
        r.pos = along(r.pos, d, Math.max(0, wall - 0.06));
        if (!dart) {
          if (r.vel.y < 0 && castWalls(r.pos, { x: 0, y: -1, z: 0 }, 0.12, walls) < 0.12) {
            r.landed = r.age;
            r.floor = r.pos.y - castWalls(r.pos, { x: 0, y: -1, z: 0 }, 0.12, walls);
            r.vel = { x: 0, y: 0, z: 0 };
            host.emit({ type: "grenadeLand", at: { ...r.pos }, time: GRENADE.wait });
            return true;
          }
          bounce(r, d, walls, GRENADE.grip);
          if (speed > 4) host.emit({ type: "grenadeBounce", at: { ...r.pos } });
        }
      } else r.pos = along(r.pos, d, reach);
      const over = dart ? wall <= reach + 0.05 : r.age >= GRENADE.air;
      if (dart && !struck && !over && r.age > MELEE.life) return false;
      if (!struck && !over) return true;
      this.burst(r, struck);
      return false;
    });
  }

  private burst(r: Thrown, struck: Enemy | null) {
    const { what } = r, { stun, radius } = what === "grenade" ? GRENADE : MELEE, at = { ...r.pos };
    this.host.emit({ type: "shock", what, at, radius });
    // The grenade's blast runs outward, and stuns each robot as it passes.
    if (what === "grenade") this.waves.push({ at, r: 0, passed: new Set() });
    else for (const e of [...this.host.enemies]) if (e === struck || this.reaches(e, at, radius)) this.stun(e, stun, at);
  }

  private reaches(e: Enemy, at: Vec, radius: number) {
    const { point, distance } = toBody(e, at);
    return distance < radius && canSee(at, point, this.host.walls);
  }

  private spread(dt: number) {
    this.waves = this.waves.filter((w) => {
      w.r = Math.min(GRENADE.radius, w.r + GRENADE.wave * dt);
      for (const e of [...this.host.enemies]) {
        if (w.passed.has(e) || !this.reaches(e, w.at, w.r)) continue;
        w.passed.add(e);
        this.stun(e, GRENADE.stun, w.at);
      }
      return w.r < GRENADE.radius;
    });
  }

  /** Neither the grenade nor the blaster does damage. A raised shield stops the stun. */
  private stun(e: Enemy, seconds: number, at: Vec) {
    if (e.presence < 1 || e.hp <= 0) return;
    if (e.covers(at)) this.host.emit({ type: "hexHit", at: toBody(e, at).point });
    else if (e.shock(seconds, at) > 0) this.host.emit({ type: "stunned", at: { ...e.pos }, kind: e.kind });
  }

  /** Back at a checkpoint: everything ready and nothing in the air. */
  refill() {
    if (this.hand?.what === "melee" && this.hand.time < MELEE.release) this.host.emit({ type: "armLost" });
    this.wait = { grenade: 0, melee: 0 };
    this.thrown = [];
    this.waves = [];
    this.hand = null;
  }
}
