import test from "node:test";
import assert from "node:assert/strict";
import { Game } from "../src/game.ts";
import { MAPS } from "../src/map.ts";
import { ENEMIES, tonesOf } from "../src/models.ts";

test("every robot of the Arctic wears the colours of the last boss, and elsewhere each wears its own", () => {
  const arctic = new Game(MAPS.arctic, "mission"), spire = new Game(MAPS.spire, "mission"), at = { x: 0, y: 0, z: 0 };
  for (const kind of Object.keys(ENEMIES)) {
    assert.equal(arctic.place(kind, at).faction, ENEMIES.titan.faction, kind);
    assert.equal(spire.place(kind, at).faction, ENEMIES[kind].faction, kind);
  }
  assert.notDeepEqual(tonesOf("trooper"), tonesOf("trooper", "overseers"));
  assert.deepEqual(tonesOf("titan"), tonesOf("trooper", "overseers"));
});
