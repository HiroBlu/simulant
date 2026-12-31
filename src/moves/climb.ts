import type { Vec } from "../body.ts";
import { PLAYER } from "../config.ts";
import { MoveState, type Wish } from "./state.ts";

/** Pulling yourself onto an edge: up first, then forward over it. */
export class Climb extends MoveState {
  override readonly alone = true;
  /** Where from, where to, and for how long already. */
  way: { from: Vec; to: Vec; time: number } | null = null;

  /** Takes hold of an edge in the direction the keys point, if there is one. */
  override grabs({ keys }: Wish): boolean {
    const { p: player } = this, { pos: p, halfWidth: r } = player, near = PLAYER.climbNear;
    if (player.low || player.vel.y > PLAYER.climbBelow) return false;
    let best: Vec | null = null;
    for (const b of player.surfaces) {
      const up = b.maxY - p.y;
      if (up < PLAYER.climbFrom || up > PLAYER.climbReach || (best && b.maxY <= best.y)) continue;
      // The side you face most, out of those you are beside.
      const sides = [
        { gap: b.minX - (p.x + r), facing: keys.x, ax: 1 }, { gap: p.x - r - b.maxX, facing: -keys.x, ax: -1 },
        { gap: b.minZ - (p.z + r), facing: keys.z, az: 1 }, { gap: p.z - r - b.maxZ, facing: -keys.z, az: -1 },
      ];
      const side = sides.find((s) => s.gap > -0.02 && s.gap < near && s.facing > 0.5
        && (s.ax ? p.z + r * 0.5 > b.minZ && p.z - r * 0.5 < b.maxZ : p.x + r * 0.5 > b.minX && p.x - r * 0.5 < b.maxX));
      if (!side) continue;
      const inward = side.gap + r + 0.15;
      const to = { x: p.x + (side.ax ?? 0) * inward, y: b.maxY + 0.01, z: p.z + (side.az ?? 0) * inward };
      // There must be room to rise, and then room to stand.
      if (player.overlaps({ ...p, y: to.y }) || player.overlaps(to)) continue;
      best = to;
    }
    if (best) this.way = { from: { ...p }, to: best, time: 0 };
    return !!best;
  }

  override begin() {
    this.p.vel = { x: 0, y: 0, z: 0 };
    this.p.gliding = false;
    this.p.moves.push({ type: "ledgeGrab" }, { type: "ledgeClimb" });
  }

  steer(dt: number) {
    const { p } = this, c = this.way!;
    c.time += dt;
    const k = Math.min(1, c.time / PLAYER.climbTime), ease = (v: number) => v * v * (3 - 2 * v);
    const up = ease(Math.min(1, k / 0.7)), over = ease(Math.max(0, (k - 0.7) / 0.3));
    const next = { x: c.from.x + (c.to.x - c.from.x) * over, y: c.from.y + (c.to.y - c.from.y) * up, z: c.from.z + (c.to.z - c.from.z) * over };
    // A door may have shut in the way.
    if (p.overlaps(next)) return p.run();
    p.pos = next;
    if (k < 1) return;
    p.run();
    p.restore();
    // You come out of it with some speed.
    const dx = c.to.x - c.from.x, dz = c.to.z - c.from.z, l = Math.hypot(dx, dz) || 1;
    p.vel = { x: (dx / l) * 5, y: 0, z: (dz / l) * 5 };
  }

  override stop() { this.way = null; }
}
