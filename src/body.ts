import type { Box } from "./map.ts";

export interface Vec { x: number; y: number; z: number }
type Axis = "x" | "y" | "z";

export const EPS = 1e-5;

/** An upright box that slides along other boxes. `pos` is the centre of the feet. */
export class Body {
  pos: Vec;
  vel: Vec = { x: 0, y: 0, z: 0 };
  grounded = false;
  /** Height climbed or dropped on steps this tick, for smoothing the camera. */
  stepped = 0;
  protected colliders: Box[];
  protected ground?: (x: number, z: number) => number;
  readonly halfWidth: number;
  height: number;
  private stepHeight: number;
  private gravity: number;

  constructor(colliders: Box[], at: Vec, shape: { halfWidth: number; height: number; stepHeight: number; gravity: number }, ground?: (x: number, z: number) => number) {
    this.colliders = colliders;
    this.ground = ground;
    this.pos = { x: at.x, y: at.y, z: at.z };
    this.halfWidth = shape.halfWidth;
    this.height = shape.height;
    this.stepHeight = shape.stepHeight;
    this.gravity = shape.gravity;
  }

  teleport(p: Vec) {
    this.pos = { x: p.x, y: p.y, z: p.z };
    this.vel = { x: 0, y: 0, z: 0 };
  }

  /** Taken along by the floor under the feet, which is this high now. */
  carry(dx: number, y: number, dz: number) {
    this.pos.y = y;
    this.slide(this.pos, "x", dx);
    this.slide(this.pos, "z", dz);
  }

  /** Advance by the current velocity, with gravity. */
  move(dt: number) {
    this.moveHorizontally(this.vel.x * dt, this.vel.z * dt);
    this.moveVertically(dt);
  }

  private moveHorizontally(dx: number, dz: number) {
    const start = { ...this.pos };
    const flat = { ...start };
    let hitX = this.slide(flat, "x", dx), hitZ = this.slide(flat, "z", dz);
    this.pos = flat;

    if (this.grounded && (hitX || hitZ)) {
      const up = { ...start, y: start.y + this.stepHeight };
      if (!this.overlaps(up)) {
        const upX = this.slide(up, "x", dx), upZ = this.slide(up, "z", dz);
        const landed = this.slide(up, "y", -this.stepHeight);
        const gained = Math.hypot(up.x - start.x, up.z - start.z) - Math.hypot(flat.x - start.x, flat.z - start.z);
        if (landed && gained > EPS) {
          this.stepped += up.y - start.y;
          this.pos = up;
          hitX = upX;
          hitZ = upZ;
        }
      }
    }
    if (hitX) this.vel.x = 0;
    if (hitZ) this.vel.z = 0;
    if (this.ground) {
      const floor = this.ground(this.pos.x, this.pos.z);
      if (this.pos.y < floor && floor - this.pos.y <= this.stepHeight) {
        const up = { ...this.pos, y: floor };
        if (!this.overlaps(up)) this.pos.y = floor;
      }
    }
  }

  private moveVertically(dt: number) {
    const wasGrounded = this.grounded;
    this.vel.y -= this.gravity * dt;
    const falling = this.vel.y <= 0;
    let hit = this.slide(this.pos, "y", this.vel.y * dt);
    if (this.ground) {
      const floor = this.ground(this.pos.x, this.pos.z);
      if (this.pos.y <= floor) {
        this.pos.y = floor;
        hit = true;
      } else if (wasGrounded && !hit && falling && this.pos.y - floor <= this.stepHeight) {
        this.pos.y = floor;
        hit = true;
      }
    }
    this.grounded = hit && falling;
    if (hit) this.vel.y = 0;

    // Walk down small ledges instead of hopping off them.
    if (wasGrounded && !this.grounded && falling) {
      const down = { ...this.pos };
      if (this.slide(down, "y", -this.stepHeight)) {
        this.stepped += down.y - this.pos.y;
        this.pos = down;
        this.vel.y = 0;
        this.grounded = true;
      }
    }
  }

  /** Move along one axis and stop at the first surface. Returns whether something was hit. */
  private slide(p: Vec, axis: Axis, delta: number): boolean {
    if (delta === 0) return false;
    p[axis] += delta;
    let hit = false;
    for (const b of this.colliders) {
      if (!this.touches(p, b)) continue;
      hit = true;
      if (axis === "x") p.x = delta > 0 ? b.minX - this.halfWidth : b.maxX + this.halfWidth;
      else if (axis === "z") p.z = delta > 0 ? b.minZ - this.halfWidth : b.maxZ + this.halfWidth;
      else p.y = delta > 0 ? b.minY - this.height : b.maxY;
    }
    return hit;
  }

  overlaps(p: Vec = this.pos): boolean {
    return this.colliders.some((b) => this.touches(p, b));
  }

  private touches(p: Vec, b: Box): boolean {
    const r = this.halfWidth - EPS;
    return p.x + r > b.minX && p.x - r < b.maxX
      && p.z + r > b.minZ && p.z - r < b.maxZ
      && p.y + this.height - EPS > b.minY && p.y + EPS < b.maxY;
  }
}
