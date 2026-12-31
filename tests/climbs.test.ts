import test from "node:test"; import assert from "node:assert/strict";
import { SPIRE, toBox } from "../src/map.ts";
type Climb = { x: number; z: number; nx: number; nz: number; w: number; y0: number; y1: number };
test("every climbing wall is a flat face with free space in front of it", () => {
  const walls = SPIRE.blocks.filter((b) => b.solid).map(toBox), inside = (x: number, y: number, z: number) => walls.some((b) => x > b.minX && x < b.maxX && y > b.minY && y < b.maxY && z > b.minZ && z < b.maxZ);
  for (const a of SPIRE.areas) {
    const climbs = (a as { climbs?: Climb[] }).climbs ?? [];
    assert.ok(climbs.length >= 6, `${a.id} has ${climbs.length}`);
    for (const c of climbs) for (let u = -c.w / 2 + 0.05; u <= c.w / 2 - 0.05; u += 0.25) for (let y = c.y0 + 0.3; y < c.y1; y += 0.5) {
      const x = c.x + (c.nz ? u : 0), z = c.z + (c.nx ? u : 0), where = `${a.id} ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`;
      assert.ok(inside(x - c.nx * 0.05, y, z - c.nz * 0.05), `no wall at ${where}`);
      for (const out of [0.1, 0.7, 1.3]) assert.ok(!inside(x + c.nx * out, y, z + c.nz * out), `blocked at ${where}`);
    }
  }
});
