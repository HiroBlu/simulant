import type { Box } from "./map.ts";
import type { Vec } from "./body.ts";

/** Distance along the ray to the box, or Infinity. A ray starting inside returns 0. */
export function rayBox(o: Vec, d: Vec, b: Box, pad = 0): number {
  let near = 0, far = Infinity;
  for (let i = 0; i < 3; i++) { // runs very often, so it makes no lists
    const p = i === 0 ? o.x : i === 1 ? o.y : o.z, v = i === 0 ? d.x : i === 1 ? d.y : d.z;
    const lo = i === 0 ? b.minX : i === 1 ? b.minY : b.minZ, hi = i === 0 ? b.maxX : i === 1 ? b.maxY : b.maxZ;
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
