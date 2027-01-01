import type { Box } from "./map.ts";
import type { Vec } from "./body.ts";

/** Distance along the ray to the box, or Infinity. A ray starting inside returns 0. */
export function rayBox(o: Vec, d: Vec, b: Box, pad = 0): number {
  let near = 0, far = Infinity;
  // Unrolled 3-axis slab test for hot-path raycasting performance
  if (Math.abs(d.x) < 1e-9) {
    if (o.x < b.minX - pad || o.x > b.maxX + pad) return Infinity;
  } else {
    const inv = 1 / d.x, t1 = (b.minX - pad - o.x) * inv, t2 = (b.maxX + pad - o.x) * inv;
    near = t1 < t2 ? (t1 > near ? t1 : near) : (t2 > near ? t2 : near);
    far = t1 < t2 ? (t2 < far ? t2 : far) : (t1 < far ? t1 : far);
    if (near > far) return Infinity;
  }
  if (Math.abs(d.y) < 1e-9) {
    if (o.y < b.minY - pad || o.y > b.maxY + pad) return Infinity;
  } else {
    const inv = 1 / d.y, t1 = (b.minY - pad - o.y) * inv, t2 = (b.maxY + pad - o.y) * inv;
    near = t1 < t2 ? (t1 > near ? t1 : near) : (t2 > near ? t2 : near);
    far = t1 < t2 ? (t2 < far ? t2 : far) : (t1 < far ? t1 : far);
    if (near > far) return Infinity;
  }
  if (Math.abs(d.z) < 1e-9) {
    if (o.z < b.minZ - pad || o.z > b.maxZ + pad) return Infinity;
  } else {
    const inv = 1 / d.z, t1 = (b.minZ - pad - o.z) * inv, t2 = (b.maxZ + pad - o.z) * inv;
    near = t1 < t2 ? (t1 > near ? t1 : near) : (t2 > near ? t2 : near);
    far = t1 < t2 ? (t2 < far ? t2 : far) : (t1 < far ? t1 : far);
    if (near > far) return Infinity;
  }
  return near <= far ? near : Infinity;
}

/** Height of the walkable ground at a place, and its highest point. */
export interface Ground { (x: number, z: number): number; top: number }
/** Everything solid. On maps with hills the list also knows the ground, so whatever stops at a wall stops at a hill too. */
export type Walls = Box[] & { ground?: Ground };

/** GUESS: how finely a ray is compared with the ground, in metres. The ground has a corner only every few metres. */
const STRIDE = 2.5;

/** Distance along the ray to where it goes into the ground, or `max`. Only from above, so nothing gets stuck that starts below it. */
export function castGround(o: Vec, d: Vec, max: number, ground: Ground): number {
  // Nothing to find where the ray is above the highest hill.
  let t = 0, end = max;
  if (o.y > ground.top) {
    if (d.y >= 0) return max;
    t = (ground.top - o.y) / d.y;
  } else if (d.y > 1e-9) end = Math.min(max, (ground.top - o.y) / d.y);
  if (t >= end) return max;
  const over = (t: number) => o.y + d.y * t - ground(o.x + d.x * t, o.z + d.z * t);
  let was = over(t);
  while (t < end) {
    const next = Math.min(end, t + STRIDE), is = over(next);
    if (was >= 0 && is < 0) {
      let above = t, below = next;
      for (let i = 0; i < 12; i++) {
        const middle = (above + below) / 2;
        if (over(middle) >= 0) above = middle; else below = middle;
      }
      return above;
    }
    [t, was] = [next, is];
  }
  return max;
}

/** Distance to the first wall within `max`, or `max`. Without `hills` the ground is no wall, for those that walk up it. */
export function castWalls(o: Vec, d: Vec, max: number, walls: Walls, pad = 0, hills = true): number {
  let best = max;
  for (let i = 0; i < walls.length; i++) {
    const t = rayBox(o, d, walls[i], pad);
    if (t < best) best = t;
  }
  return hills && walls.ground ? castGround(o, d, best, walls.ground) : best;
}

export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const along = (o: Vec, d: Vec, t: number): Vec => ({ x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t });
export const length = (v: Vec) => Math.hypot(v.x, v.y, v.z);
export function unit(v: Vec): Vec {
  const l = length(v) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
export function canSee(from: Vec, to: Vec, walls: Walls): boolean {
  const v = sub(to, from), l = length(v);
  if (l < 1e-6) return true;
  const d = { x: v.x / l, y: v.y / l, z: v.z / l };
  for (let i = 0; i < walls.length; i++) {
    if (rayBox(from, d, walls[i]) < l) return false;
  }
  return !walls.ground || castGround(from, d, l, walls.ground) >= l;
}
