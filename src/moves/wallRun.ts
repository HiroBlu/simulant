import { PLAYER } from "../config.ts";
import { MoveState, type Wish } from "./state.ts";

/** An upright face of a solid box: the line it lies on, and which way it looks. */
interface Face { axis: "x" | "z"; out: 1 | -1; at: number }
const same = (a: Face | null, b: Face) => !!a && a.axis === b.axis && a.out === b.out && Math.abs(a.at - b.at) < 0.05;

/**
 * Running along a wall, only on surfaces that are made for it (`run` on a solid box, such as the wall with arrows).
 * It starts by itself when you reach one in the air with some speed along it. You rise a little, then sink, and fall off when your time is up.
 * A jump kicks you away from the wall. Every new wall gives the air jump and the air dashes back. The same wall doesn't, until you land.
 */
export class WallRun extends MoveState {
  override readonly canJump = false;
  /** The wall you are on. */
  on: Face | null = null;
  private found: Face | null = null;
  private last: Face | null = null;
  /** Seconds left on this wall. */
  private left = 0;
  private since = Infinity;
  private way = 1;
  private speed = 0;

  override tick(dt: number) { this.since += dt; }
  override restore() { this.last = null; }

  /** The closest wall to run on beside the player, or only this one. */
  private beside(only?: Face): { face: Face; gap: number } | null {
    const { p } = this, { pos, halfWidth: r } = p;
    let best: { face: Face; gap: number } | null = null;
    for (const b of p.surfaces) {
      // At least the waist has to be at the wall, and not only the feet.
      if (!b.run || pos.y + p.height * 0.5 < b.minY || pos.y + 0.3 > b.maxY) continue;
      const alongX = pos.x > b.minX && pos.x < b.maxX, alongZ = pos.z > b.minZ && pos.z < b.maxZ;
      const sides: [Face, number, boolean][] = [
        [{ axis: "x", out: -1, at: b.minX }, b.minX - pos.x - r, alongZ], [{ axis: "x", out: 1, at: b.maxX }, pos.x - r - b.maxX, alongZ],
        [{ axis: "z", out: -1, at: b.minZ }, b.minZ - pos.z - r, alongX], [{ axis: "z", out: 1, at: b.maxZ }, pos.z - r - b.maxZ, alongX],
      ];
      for (const [face, gap, beside] of sides) {
        if (beside && gap > -0.02 && gap < PLAYER.wallNear && (!best || gap < best.gap) && (!only || same(only, face))) best = { face, gap };
      }
    }
    return best;
  }

  override grabs({ keys }: Wish): boolean {
    const { p } = this;
    if (this.on || p.low || p.dashing || this.since < PLAYER.wallRest || p.vel.y > PLAYER.wallBelow) return false;
    const face = this.beside()?.face;
    if (!face || (same(this.last, face) && this.left <= 0)) return false;
    const along = face.axis === "x" ? "z" : "x", v = p.vel[along];
    if (Math.abs(v) < PLAYER.wallFrom || keys[along] * Math.sign(v) < 0.3 || p.vel[face.axis] * face.out > 1) return false;
    this.found = face;
    return true;
  }

  override begin() {
    const { p } = this, face = this.found!, v = p.vel[face.axis === "x" ? "z" : "x"];
    if (same(this.last, face)) p.vel.y = Math.min(PLAYER.wallRise, Math.max(0, p.vel.y));
    else {
      p.restore();
      this.last = face;
      this.left = PLAYER.wallTime;
      p.vel.y = PLAYER.wallRise;
    }
    this.on = face;
    this.way = Math.sign(v);
    this.speed = Math.abs(v);
    p.gliding = false;
    p.moves.push({ type: "wallRun" });
  }

  steer(dt: number, { moving, keys }: Wish) {
    const { p } = this, face = this.on!, along = face.axis === "x" ? "z" : "x", wall = this.beside(face);
    this.left -= dt;
    // You let go by holding away from it or back.
    if (!wall || this.left <= 0 || !moving || keys[face.axis] * face.out > 0.85 || keys[along] * this.way < -0.5) return p.run();
    this.speed += (PLAYER.wallSpeed - this.speed) * (1 - Math.exp(-4 * dt));
    p.vel[along] = this.way * this.speed;
    p.vel[face.axis] = -face.out * Math.min(4, Math.max(0, wall.gap) / dt);
    // Gravity follows in the same step, so take most of it off here.
    p.vel.y += PLAYER.gravity * (1 - PLAYER.wallGravity) * dt;
  }

  override jumps(): boolean {
    const { p } = this, face = this.on!;
    p.vel[face.axis] = face.out * PLAYER.wallJumpOut;
    p.vel.y = Math.sqrt(2 * PLAYER.gravity * PLAYER.wallJumpHeight);
    p.moves.push({ type: "wallJump" });
    p.run();
    return true;
  }

  override after() {
    // Something is in the way, or the ground is here.
    if (this.on && (this.p.grounded || this.p.vel[this.on.axis === "x" ? "z" : "x"] === 0)) this.p.run();
  }

  override stop() {
    this.on = null;
    this.since = 0;
  }
}
