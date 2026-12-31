import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SuperDome, cells } from "../src/superDome.ts";

test("the dome is a closed ball of hexagons with 12 pentagons", () => {
  const g = cells(6), center = g.getAttribute("center"), count = new Map<string, number>();
  for (let i = 0; i < center.count; i += 3) {
    const key = [center.getX(i), center.getY(i), center.getZ(i)].map((n) => n.toFixed(3)).join();
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const sides = [...count.values()];
  assert.deepEqual([sides.length, sides.filter((n) => n === 5).length, sides.filter((n) => n === 6).length], [362, 12, 350]);
});

test("it opens, ripples where it is hit, and is gone after it folds away", () => {
  const d = new SuperDome(new THREE.Scene()), eye = { x: 1, y: 1, z: 0 }, u = d.mesh.material.uniforms;
  assert.equal(d.mesh.visible, false);
  d.open({ x: 1, y: 1, z: 0 }, 5);
  d.update(0.4, 9.6, eye);
  assert.deepEqual([d.mesh.visible, u.opened.value, u.inside.value, u.warn.value], [true, 1, 1, 0]);
  d.hit({ x: 6, y: 1, z: 0 });
  assert.deepEqual(u.hits.value[0].toArray(), [1, 0, 0, 0]);
  d.update(0.1, 1, { x: 9, y: 1, z: 0 });
  assert.ok(u.warn.value > 0.5 && u.inside.value === 0);
  d.close();
  d.update(0.3, 0, eye);
  assert.equal(d.mesh.visible, true);
  d.update(0.2, 0, eye);
  assert.equal(d.mesh.visible, false);
});
