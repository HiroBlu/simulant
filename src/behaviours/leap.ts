import type { Vec } from "../body.ts";
import { castWalls } from "../ray.ts";
import type { Game } from "../game.ts";
import { Behaviour, NEAREST, VIEW, type Sight, type Wish } from "./behaviour.ts";
import { Climb } from "./climb.ts";
import { Dash } from "./dash.ts";

export interface LeapData { range: number; up: number; crouch: number; cooldown: number }

/** Runs at the player from the moment it appears, comes in from behind, and jumps after them onto blocks. */
export class Leap extends Behaviour<LeapData> {
  private until = 0;

  override tick(dt: number) { this.until -= dt; }
  /** It has landed. */
  rest() { this.until = this.d.cooldown; }

  override decide(s: Sight) {
    this.pounce(s);
    return !!this.e.jump.now;
  }

  /** Below or above the player it jumps to their level. */
  private pounce({ game, to, flat }: Sight) {
    const { e, d } = this, p = game.player.pos;
    if (this.until > 0 || !e.grounded || !game.player.grounded || flat > d.range) return;
    const rise = p.y - e.pos.y;
    if (Math.abs(rise) < 1.2 || rise > d.up) return;
    this.until = 0.3;
    // Beside the player if there is room, otherwise right at them.
    for (const back of [NEAREST, 1.1, 0]) {
      const x = p.x - (to.x / (flat || 1)) * back, z = p.z - (to.z / (flat || 1)) * back;
      const goal = { x, y: game.floorBelow(x, p.y + 0.5, z), z };
      if (Math.abs(goal.y - p.y) < 0.5 && !e.overlaps({ ...goal, y: goal.y + 0.02 }) && e.jump.start(goal, d.crouch)) {
        e.find(Dash)?.arm();
        return;
      }
    }
    // Too close to the side of the block to get over its edge.
    if (rise > 0) e.backOff = 0.4;
  }

  /** It strikes from a leg's length away. A wall it wants to climb comes first. */
  override wish(dt: number, s: Sight): Wish {
    const { e } = this;
    return e.find(Climb)?.wish(dt, s) ?? (e.backOff > 0 ? e.back(s) : this.stalk(s.game, s.to, e.walkTowards(s, e.walk, 2), s.flat));
  }

  /** Comes in from the side while the player looks its way, to get behind them. */
  private stalk(game: Game, to: Vec, wish: Wish, flat: number) {
    const { e } = this;
    if (game.watched(e.pos) < VIEW || flat < 7 || flat > 26 || !e.sees || !(wish.x || wish.z)) return wish;
    e.strafe ||= 1;
    for (const side of [e.strafe, -e.strafe]) {
      const a = 0.95 * side, c = Math.cos(a), s = Math.sin(a), x = (to.x * c + to.z * s) / flat, z = (to.z * c - to.x * s) / flat;
      if (castWalls({ ...e.pos, y: e.pos.y + 0.7 }, { x, y: 0, z }, 2.5, e.walls, e.halfWidth, false) < 2.5) continue;
      e.strafe = side;
      return { x: x * e.walk, z: z * e.walk };
    }
    return wish;
  }

  override brake(s: Sight) { if (this.e.grounded) this.e.keepOff(s); }
}
