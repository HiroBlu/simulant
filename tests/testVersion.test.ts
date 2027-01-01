import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MAP_FILES } from "../content/index.ts";
import { LOOP } from "../src/config.ts";
import { Game } from "../src/game.ts";
import { MAPS } from "../src/map.ts";
import { parseAll, readTexts } from "../tools/content.ts";
import { labelOf, inBase, repoOf, versions } from "../tools/versions.ts";
import { idle } from "./pilot.ts";

test("the base game has the missions and none of the test maps", () => {
  const { maps } = parseAll(readTexts()).content, tests = Object.keys(maps).filter((id) => maps[id].test);
  for (const id of ["arena", "parkour", "yard"]) assert.ok(tests.includes(id), id);
  assert.deepEqual(Object.keys(MAP_FILES).filter((id) => tests.includes(id)), []);
});

test("exploring without enemies has none, wherever you go in a mission", () => {
  for (const [id, map] of Object.entries(MAPS)) {
    const g = new Game(map, "explore", () => 0.5);
    for (const c of [...map.checkpoints, ...map.areas.map((a) => ({ x: (a.bounds.x0 + a.bounds.x1) / 2, y: a.bounds.top, z: (a.bounds.z0 + a.bounds.z1) / 2 }))]) {
      Object.assign(g.player.pos, { x: c.x, y: c.y + 0.1, z: c.z });
      for (let t = 0; t < 2; t += LOOP.step) g.step(LOOP.step, idle);
      assert.equal(g.enemiesLeft, 0, `${id}: an enemy at ${c.x}, ${c.z}`);
      assert.equal(g.fight, null, id);
    }
  }
});

test("the dev menu knows which changes the base game is missing", () => {
  const index = readFileSync(new URL("../content/index.ts", import.meta.url), "utf8");
  assert.ok(inBase("src/game.ts", index) && inBase("content/maps/spire.json", index) && inBase("content/player.json", index));
  assert.ok(!inBase("content/maps/yard.json", index) && !inBase("src/previews/test/yard.jpg", index), "test maps never reach it");
  for (const link of ["https://github.com/a/b.git", "git@github.com:a/b.git", "https://github.com/a/b"]) assert.equal(repoOf(link), "a/b");
  assert.equal(repoOf(null), null);
  const v = versions(join(tmpdir(), "no such game.html"));
  assert.equal(v.base, null);
  assert.ok(v.testMaps.some((m) => m.id === "yard"));
});

test("the title screen names a version only when it is that release", () => {
  assert.equal(labelOf("v0.2.0", false, false), "v0.2.0");
  assert.equal(labelOf("v0.2.0", true, false), "Newer than v0.2.0");
  assert.equal(labelOf("v0.2.0", false, true), "Test version, based on v0.2.0");
  assert.equal(labelOf(null, true, false), "");
  assert.match(readFileSync(new URL("../index.html", import.meta.url), "utf8"), /<p class="version"><\/p>/); // the place it is written to
});
