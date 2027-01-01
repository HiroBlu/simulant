import assert from "node:assert/strict";
import { test } from "node:test";
import { terrainHeight } from "../src/terrain.ts";
import { DRONES, GUARD, OUTPOST, titleMap } from "../src/titleScene.ts";

test("the title scene has all it promises, and nobody stands in the water", () => {
  const map = titleMap(), has = new Set(map.objects.map((o) => o.object.file.id));
  for (const id of ["waterfall", "roundTree", "bush", "windTurbine", "solarPanel", "titleOutpost"]) assert.ok(has.has(id), id);
  assert.ok(map.grass.length && DRONES.length >= 3);
  for (const { x, z } of [GUARD, OUTPOST, ...map.objects.filter((o) => o.object.file.id === "solarPanel").map((o) => o.at)]) assert.ok(terrainHeight(map.terrain!, x, z) > 0, `${x}, ${z}`);
});
