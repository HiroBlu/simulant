import { ABILITY_FILE } from "../../content/index.ts";
import type { Vec } from "../body.ts";
import type { Enemy } from "../enemy.ts";
import { along, canSee, castWalls, length, sub, unit } from "../ray.ts";
import { toBody } from "../throwing.ts";
import { HandAbility, type Thrown } from "./ability.ts";

export const MELEE = ABILITY_FILE.melee.numbers;
const ZERO = { x: 0, y: 0, z: 0 };

/** The left hand turns into a blaster, which charges and fires by itself. The blast bends toward the enemy you look at, and stuns it. */
export class Blast extends HandAbility {
  readonly id = "melee";
  readonly numbers = MELEE;

  release(from: Vec, d: Vec, eye: Vec) {
    const { host } = this;
    host.emit({ type: "armBlast", at: { ...from } });
    const target = this.nearestInView(eye, d), reach = castWalls(eye, d, 200, host.walls);
    const aim = target ? this.middle(target) : along(eye, d, Math.max(2, reach));
    this.thrown.push({ what: this.id, pos: from, vel: along(ZERO, unit(sub(aim, from)), MELEE.speed), age: 0, target });
  }

  override lost() { this.host.emit({ type: "armLost" }); }

  private middle(e: Enemy): Vec { return { x: e.pos.x, y: e.pos.y + e.lift + e.tall * 0.6, z: e.pos.z }; }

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

  protected override fly(r: Thrown, dt: number): boolean {
    const { host } = this;
    r.age += dt;
    if (r.target && r.target.hp > 0 && host.enemies.includes(r.target)) r.vel = along(ZERO, unit(sub(this.middle(r.target), r.pos)), MELEE.speed);
    const d = unit(r.vel), reach = length(r.vel) * dt, wall = castWalls(r.pos, d, reach + 0.2, host.walls);
    let struck: Enemy | null = null, near = Math.min(wall, reach + 0.1);
    for (const e of host.enemies) {
      // The target is always reached, even through the gaps between its limbs.
      const distance = e.hit(r.pos, d)?.distance ?? (e === r.target && toBody(e, r.pos).distance < reach ? 0 : Infinity);
      if (distance <= near) [struck, near] = [e, distance];
    }
    const over = wall <= reach + 0.05;
    r.pos = along(r.pos, d, struck ? near : over ? Math.max(0, wall - 0.06) : reach);
    if (!struck && !over) return r.age <= MELEE.life;
    const at = { ...r.pos };
    host.emit({ type: "shock", what: this.id, at, radius: MELEE.radius });
    host.glass?.shock?.(at, MELEE.radius);
    for (const e of [...host.enemies]) if (e === struck || this.reaches(e, at, MELEE.radius)) this.stun(e, MELEE.stun, at);
    return false;
  }
}
