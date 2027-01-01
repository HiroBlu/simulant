// Nothing in a map may be open where it should be closed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAPS, toBox, type Box, type GameMap } from "../src/map.ts";
import { Game } from "../src/game.ts";
import { Ray, Vector3, Box3 } from "three";
import { terrainFaces } from "../src/terrain.ts";
import { idle } from "./pilot.ts";
import { LOOP } from "../src/config.ts";

const EYE = 1.7, FAR = 35;

/** How often you look at the back of the rock from this floor, which is not drawn, so that you see through it. */
function seenThrough(map: GameMap, id: string): string[] {
  const deck = map.platforms.find((d) => d.id === id)!, drawn = new Set(map.objects.flatMap((o) => o.blocks.map((b) => JSON.stringify(b))));
  const walls = map.blocks.filter((b) => b.role !== "glass" && (!b.hidden || drawn.has(JSON.stringify(b)))).map(toBox).map((b) => new Box3(new Vector3(b.minX, b.minY, b.minZ), new Vector3(b.maxX, b.maxY, b.maxZ)));
  const near = new Box3(new Vector3(deck.x0 - FAR, -1000, deck.z0 - FAR), new Vector3(deck.x1 + FAR, 1000, deck.z1 + FAR));
  const rock = terrainFaces(map.terrain!, map.platforms).map((t) => t.map((p) => new Vector3(...p))).filter((t) => near.intersectsBox(new Box3().setFromPoints(t)));
  const found: string[] = [], hit = new Vector3();
  for (const u of [0.1, 0.5, 0.9]) for (const v of [0.1, 0.5, 0.9]) for (let i = 0; i < 24; i++) for (const pitch of [-0.3, -0.05, 0.3]) {
    const from = new Vector3(deck.x0 + (deck.x1 - deck.x0) * u, deck.top + EYE, deck.z0 + (deck.z1 - deck.z0) * v), turn = (i / 24) * Math.PI * 2 + 0.05;
    const ray = new Ray(from, new Vector3(Math.cos(turn) * Math.cos(pitch), Math.sin(pitch), Math.sin(turn) * Math.cos(pitch)));
    let front = FAR, back = FAR;
    for (const [a, b, c] of rock) {
      if (ray.intersectTriangle(a, b, c, true, hit)) front = Math.min(front, hit.distanceTo(from));
      else if (ray.intersectTriangle(c, b, a, true, hit)) back = Math.min(back, hit.distanceTo(from));
    }
    if (back < front && !walls.some((w) => ray.intersectBox(w, hit) && hit.distanceTo(from) < back)) found.push(`${id}: from ${from.toArray().map((n) => n.toFixed(1))} at ${ray.at(back, hit).toArray().map((n) => n.toFixed(1))}`);
  }
  return found;
}

test("the rock around the start of the Spire is closed where the way is cut through it", () => {
  for (const id of ["field", "pass", "yard", "lane", "grove", "link"]) assert.deepEqual(seenThrough(MAPS.spire, id).slice(0, 3), []);
});

test("every floor is there on the maps where you could fall out", () => {
  for (const [name, map] of Object.entries(MAPS)) {
    if (map.terrain?.solid) continue; // the ground is solid everywhere
    const solid: Box[] = map.blocks.filter((b) => b.solid).map(toBox);
    for (const d of map.platforms) for (let x = d.x0 + 0.5; x < d.x1; x += 1) for (let z = d.z0 + 0.5; z < d.z1; z += 1) {
      assert.ok(solid.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && b.maxY > d.top - 0.5 && b.minY < d.top + 0.1), `${name}: no floor at ${x}, ${d.top}, ${z} in ${d.id}`);
    }
  }
});

test("you can't walk off the sides of the pass at the start of the Spire", () => {
  for (const yaw of [0, Math.PI]) for (const x of [-57, -54, -51]) {
    const g = new Game(MAPS.spire, "explore");
    Object.assign(g.player.pos, { x, y: 0, z: 182 });
    for (let t = 0; t < 4; t += LOOP.step) g.step(LOOP.step, { ...idle, forward: 1, yaw });
    assert.ok(g.player.pos.y > -0.5, `fell at ${x}, ${g.player.pos.z}`);
  }
});
