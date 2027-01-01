import { ABILITY_FILE } from "../../content/index.ts";
import type { Vec } from "../body.ts";
import type { Enemy } from "../enemy.ts";
import { along, castWalls, length, unit } from "../ray.ts";
import { bounce } from "../throwing.ts";
import { HandAbility, type Thrown } from "./ability.ts";

export const GRENADE = ABILITY_FILE.grenade.numbers;

/** An energy grenade. It lands, hovers, and sends out one blast that stuns each robot as it passes. */
export class Grenade extends HandAbility {
  readonly id = "grenade";
  readonly numbers = GRENADE;
  /** Blasts on their way outward. */
  private waves: { at: Vec; r: number; passed: Set<Enemy> }[] = [];

  release(from: Vec, d: Vec) {
    this.thrown.push({ what: this.id, pos: from, vel: along({ x: 0, y: GRENADE.lift, z: 0 }, d, GRENADE.speed), age: 0, target: null });
  }

  override step(dt: number) {
    super.step(dt);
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

  protected override fly(r: Thrown, dt: number): boolean {
    const { host } = this, { walls } = host;
    r.age += dt;
    if (r.landed !== undefined) {
      // It lifts off the ground, but not into a ceiling.
      const lift = Math.min(1, (r.age - r.landed) / 0.4), room = castWalls(r.pos, { x: 0, y: 1, z: 0 }, 0.3, walls);
      if (room > 0.2) r.pos.y = Math.max(r.pos.y, r.floor! + 0.06 + (GRENADE.hover - 0.06) * lift * lift * (3 - 2 * lift));
      return r.age < r.landed + GRENADE.wait || this.burst(r);
    }
    r.vel.y -= GRENADE.gravity * dt;
    const speed = length(r.vel), d = unit(r.vel), reach = speed * dt, wall = castWalls(r.pos, d, reach + 0.2, walls);
    let near = Math.min(wall, reach + 0.1), struck = false;
    for (const e of r.touched ? [] : host.enemies) {
      const distance = e.hit(r.pos, d)?.distance ?? Infinity;
      if (distance <= near) [struck, near] = [true, distance];
    }
    if (struck) {
      // It bounces off a robot and drops at its feet.
      r.pos = along(r.pos, d, Math.max(0, near - 0.06));
      r.vel = { x: -r.vel.x * 0.15, y: Math.min(0, r.vel.y), z: -r.vel.z * 0.15 };
      r.touched = true;
      host.emit({ type: "grenadeBounce", at: { ...r.pos } });
    } else if (wall <= reach + 0.05) {
      r.pos = along(r.pos, d, Math.max(0, wall - 0.06));
      const floor = castWalls(r.pos, { x: 0, y: -1, z: 0 }, 0.12, walls);
      if (r.vel.y < 0 && floor < 0.12) {
        r.landed = r.age;
        r.floor = r.pos.y - floor;
        r.vel = { x: 0, y: 0, z: 0 };
        host.emit({ type: "grenadeLand", at: { ...r.pos }, time: GRENADE.wait });
        return true;
      }
      bounce(r, d, walls, GRENADE.grip);
      if (speed > 4) host.emit({ type: "grenadeBounce", at: { ...r.pos } });
    } else r.pos = along(r.pos, d, reach);
    return r.age < GRENADE.air || this.burst(r);
  }

  private burst(r: Thrown) {
    const at = { ...r.pos };
    this.host.emit({ type: "shock", what: this.id, at, radius: GRENADE.radius });
    this.host.glass?.shock?.(at, GRENADE.radius);
    this.waves.push({ at, r: 0, passed: new Set() });
    return false;
  }

  override reset() {
    super.reset();
    this.waves = [];
  }
}
