import type { Vec } from "../body.ts";
import { length, sub, canSee } from "../ray.ts";
import type { Enemy } from "../enemy.ts";
import type { Game } from "../game.ts";
import { Climb } from "./climb.ts";
import { Cloak } from "./cloak.ts";
import { Leap } from "./leap.ts";
import type { Sight } from "./behaviour.ts";

/** A jump to another height: first it crouches for a moment, then it flies. Leaping, cloaking and climbing all use it. */
export class Jump {
  now: { goal: Vec; crouch: number; wait: number; vel: Vec; flying: boolean } | null = null;
  private e: Enemy;
  constructor(e: Enemy) { this.e = e; }

  /** The speed that carries it to `goal`, or null when something is in the way. */
  arc(goal: Vec, from: Vec = this.e.pos, overs?: number[]): Vec | null {
    const g = 22, far = Math.hypot(goal.x - from.x, goal.z - from.z);
    // Long jumps go higher, unless a ceiling is in the way.
    for (const over of overs ?? [Math.max(1.3, far * 0.1), 1.3, 0.7]) {
      const apex = Math.max(from.y, goal.y) + over, up = Math.sqrt(2 * g * (apex - from.y)), time = up / g + Math.sqrt((2 * (apex - goal.y)) / g);
      const v = { x: (goal.x - from.x) / time, y: up, z: (goal.z - from.z) / time };
      let clear = true;
      for (let t = 0.05; t < time - 0.04 && clear; t += 0.05) clear = !this.e.overlaps({ x: from.x + v.x * t, y: from.y + up * t - (g * t * t) / 2 + 0.02, z: from.z + v.z * t });
      if (clear) return v;
    }
    return null;
  }

  start(goal: Vec, crouch: number, vel = this.arc(goal)): boolean {
    if (!vel) return false;
    this.now = { goal, crouch, wait: crouch, vel, flying: false };
    return true;
  }

  /** The best block tops to jump to: away from the player, with a view, and with nobody on them. */
  tops(game: Game, [min, max]: number[]): Vec[] {
    const { e } = this, chest = game.playerChest();
    const good = game.tops().filter((p) => {
      const d = length(sub(p, e.pos));
      return d > min && d < max && !e.overlaps({ ...p, y: p.y + 0.02 })
        && !game.enemies.some((o) => o !== e && (length(sub(o.pos, p)) < 1.6 || (o.jump.now && length(sub(o.jump.now.goal, p)) < 1.6)));
    });
    const worth = (p: Vec) => (canSee({ ...p, y: p.y + e.height * 0.8 }, chest, e.walls) ? 2 : 0) + (length(sub(p, chest)) > 9 ? 1.5 : 0) + game.random();
    return good.map((p) => ({ p, n: worth(p) })).sort((a, b) => b.n - a.n).map((o) => o.p);
  }

  step(dt: number, { game, to }: Sight) {
    const { e } = this, j = this.now!, climb = e.find(Climb);
    if (!j.flying) {
      e.vel.x = e.vel.z = 0;
      if (!climb?.wall) e.turnTo(Math.atan2(j.goal.x - e.pos.x, j.goal.z - e.pos.z), dt * 2);
      j.wait -= dt;
      if (j.wait <= 0) {
        j.flying = true;
        climb?.letGo();
        e.vel = { ...j.vel };
        e.grounded = false;
        game.emit({ type: "leap", at: { ...e.pos }, kind: e.kind });
      }
      if (e.grounded && !climb?.wall) e.move(dt);
      return;
    }
    // Steered so it comes down on the spot even if it brushed something.
    e.vel.x = j.vel.x;
    e.vel.z = j.vel.z;
    const x = j.goal.x - e.pos.x, z = j.goal.z - e.pos.z;
    if (x * j.vel.x + z * j.vel.z <= 0) e.vel.x = e.vel.z = 0;
    if (climb?.lying) climb.settle(dt);
    else e.turnTo(Math.atan2(to.x, to.z), dt);
    e.move(dt);
    j.wait -= dt;
    if (!e.grounded && j.wait > -4) return;
    this.now = null;
    e.vel.x = e.vel.z = 0;
    e.find(Leap)?.rest();
    game.emit({ type: "land", at: { ...e.pos }, kind: e.kind });
    if (e.state === "cloak" && !e.find(Cloak)?.onward(game)) {
      e.cooldown = 0.2;
      e.enter("move");
    }
  }
}
