import test from "node:test"; import assert from "node:assert/strict";
import { Enemy } from "../src/enemy.ts"; import { SPIRE, toBox } from "../src/map.ts"; import { FlowField } from "../src/nav.ts"; import { castWalls, sub, unit, length } from "../src/ray.ts";
test("every hiding place is clear, can be walked to, and some are always out of sight", () => {
  const walls = SPIRE.blocks.filter((b) => b.solid).map(toBox);
  for (const a of SPIRE.areas) {
    const hides = a.hides ?? [], c = SPIRE.checkpoints.find((c) => c.id === a.id)!;
    const f = new FlowField(walls, a.bounds, 0.95); f.aim(a.id === "crown" ? { x: 0, y: 50, z: 17 } : c);
    for (const [x, y, z] of hides) { assert.equal(new Enemy("lurker", walls, { x, y, z }, Math.random).overlaps(), false, `${a.id} ${x} ${z}`); assert.ok(f.direction(x, z), `walk ${a.id} ${x} ${z}`); }
    let least = 99; const b = a.bounds;
    for (let x = b.x0 + 3; x < b.x1 - 3; x += 3) for (let z = b.z0 + 3; z < b.z1 - 3; z += 3) {
      const eye = { x, y: b.top + 1.65, z }; if (walls.some((w) => x > w.minX && x < w.maxX && z > w.minZ && z < w.maxZ && w.minY < eye.y && w.maxY > b.top + .1)) continue;
      const n = hides.filter(([hx, hy, hz]) => { const t = { x: hx, y: hy + 1, z: hz }, v = sub(t, eye); return castWalls(eye, unit(v), 80, walls) < length(v) - 0.1; }).length; least = Math.min(least, n); }
    console.log(a.id, "hides", hides.length, "fewest out of sight from any floor spot:", least); assert.ok(least >= 3, a.id);
  }
});
