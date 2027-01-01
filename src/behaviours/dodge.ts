import type { Vec } from "../body.ts";
import { along, length, sub, unit } from "../ray.ts";
import { Behaviour } from "./behaviour.ts";
import { Climb } from "./climb.ts";
import { Dash } from "./dash.ts";

/** Jumps aside from shots: how likely after one that just missed, and after one that hit. Without a chance, as for flyers, it always does after a miss. */
export interface DodgeData { distance: number; time: number; cooldown: number; chance?: number; hitChance?: number }

export class Dodge extends Behaviour<DodgeData> {
  private left = 0;
  private way = { x: 0, z: 0 };
  private until = 0;

  get active() { return this.left > 0; }

  /** Able to dart aside now. */
  private get free() {
    const { e } = this;
    return e.shocked <= 0 && !e.crawls && (e.state === "move" || (!!e.def.fly && e.state === "recover")) && this.until <= 0 && !e.jump.now && !e.find(Dash)?.lunge && !e.find(Climb)?.wall;
  }

  override propel(dt: number) {
    this.until -= dt;
    this.left -= dt;
    if (this.left <= 0) return false;
    this.e.vel.x = this.way.x;
    this.e.vel.z = this.way.z;
    return true;
  }

  /** A shot went by. If it is not busy attacking it darts aside, and then this is true. */
  nearMiss(o: Vec, d: Vec, reach: number): boolean {
    if (!this.free) return false;
    const middle = this.e.middle(), v = sub(middle, o), t = v.x * d.x + v.y * d.y + v.z * d.z;
    if (t < 0 || t > reach + 1 || length(sub(along(o, d, t), middle)) > 1) return false;
    // Away from the line of the shot.
    const side = v.x * -d.z + v.z * d.x >= 0 ? 1 : -1;
    if (this.d.chance !== undefined) return this.aside(d, this.d.chance, side);
    const l = Math.hypot(d.x, d.z) || 1;
    this.go((-d.z / l) * side, (d.x / l) * side);
    return true;
  }

  /** It was hit from `from`, and sometimes jumps aside. Then this is true. */
  flinch(from: Vec, random: () => number): boolean {
    if (this.d.hitChance === undefined || !this.free || !(this.e.grounded || this.e.def.fly)) return false;
    return this.aside(unit(sub(this.e.middle(), from)), this.d.hitChance, random() < 0.5 ? 1 : -1);
  }

  /** Off the line `d` to one side, or to the other if a wall is in the way. Luck decides, so it can still be hit. */
  private aside(d: Vec, chance: number, side: number): boolean {
    const { e } = this, l = Math.hypot(d.x, d.z) || 1;
    this.until = 0.7;
    if (!(e.grounded || e.def.fly) || e.dice() > chance) return false;
    for (const s of [side, -side]) {
      const x = (-d.z / l) * s, z = (d.x / l) * s, to = (n: number) => ({ x: e.pos.x + x * n, y: e.pos.y + 0.05, z: e.pos.z + z * n });
      if (e.overlaps(to(this.d.distance * 0.5)) || e.overlaps(to(this.d.distance))) continue;
      this.go(x, z);
      return true;
    }
    return false;
  }

  private go(x: number, z: number) {
    const speed = this.d.distance / this.d.time;
    this.way = { x: x * speed, z: z * speed };
    this.left = this.d.time;
    this.until = this.d.cooldown;
  }

  override interrupt() { this.left = 0; }
}
