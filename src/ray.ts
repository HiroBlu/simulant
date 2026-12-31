import type { Box } from "./map.ts";
import type { Vec } from "./body.ts";

/** Distance along the ray to the box, or Infinity. A ray starting inside returns 0. */
export function rayBox(o: Vec, d: Vec, b: Box, pad = 0): number {
  let near = 0, far = Infinity;
  for (const [p, v, lo, hi] of [
    [o.x, d.x, b.minX, b.maxX], [o.y, d.y, b.minY, b.maxY], [o.z, d.z, b.minZ, b.maxZ],
  ]) {
    if (Math.abs(v) < 1e-9) {
      if (p < lo - pad || p > hi + pad) return Infinity;
      continue;
    }
    const a = (lo - pad - p) / v, c = (hi + pad - p) / v;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
  }
  return near <= far ? near : Infinity;
}

/** Distance to the first wall within `max`, or `max`. */
export function castWalls(o: Vec, d: Vec, max: number, walls: Box[], pad = 0): number {
  let best = max;
  for (const b of walls) best = Math.min(best, rayBox(o, d, b, pad));
  return best;
}

export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const along = (o: Vec, d: Vec, t: number): Vec => ({ x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t });
export const length = (v: Vec) => Math.hypot(v.x, v.y, v.z);
export function unit(v: Vec): Vec {
  const l = length(v) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
export function canSee(from: Vec, to: Vec, walls: Box[]): boolean {
  const v = sub(to, from), l = length(v);
  return castWalls(from, unit(v), l, walls) >= l;
}
