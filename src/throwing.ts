// Helpers for everything that is thrown or fired and flies: how near it is to an enemy, and how it comes off a wall.
import type { Vec } from "./body.ts";
import type { Enemy } from "./enemy.ts";
import type { Box } from "./map.ts";
import { along, castWalls } from "./ray.ts";

/** Nearest point on the middle line of a body, and the distance from its surface. */
export function toBody(e: Enemy, at: Vec): { point: Vec; distance: number } {
  const low = e.pos.y + e.lift, y = Math.min(low + e.height, Math.max(low + 0.2, at.y));
  const flat = Math.max(0, Math.hypot(at.x - e.pos.x, at.z - e.pos.z) - Math.max(e.halfWidth, e.def.solid));
  return { point: { x: e.pos.x, y, z: e.pos.z }, distance: Math.hypot(flat, at.y - y) };
}

/** Turns back whichever part of a motion runs into the wall. */
export function bounce(r: { pos: Vec; vel: Vec }, d: Vec, walls: Box[], keep = 0.85) {
  let turned = false;
  for (const axis of ["x", "y", "z"] as const) {
    const one = { x: 0, y: 0, z: 0 };
    one[axis] = Math.sign(d[axis]);
    if (!one[axis] || castWalls(r.pos, one, 0.12, walls) >= 0.12) continue;
    r.vel[axis] *= -0.45;
    turned = true;
  }
  if (!turned) r.vel = along({ x: 0, y: 0, z: 0 }, r.vel, -0.45);
  else for (const axis of ["x", "z"] as const) r.vel[axis] *= keep;
}
