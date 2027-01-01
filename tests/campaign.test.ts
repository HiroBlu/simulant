import test from "node:test";
import assert from "node:assert/strict";
import { currentObjectiveId, isNew, isUnlocked, markCompleted, nextMissionId, parseCompleted, parseOpened, pickMissionId } from "../src/campaign.ts";
import { MAPS } from "../src/map.ts";

// The rules are tested on a list of their own, so that a new mission changes nothing here.
const ids = ["spire", "dunes", "falls", "jungle"];
const open = (completed: string[], unlockAll = false, opened: string[] = []) => ids.filter((id) => isUnlocked(id, ids, completed, unlockAll, opened));

test("only someone who never played gets the intro", () => {
  const saved = (...keys: string[]) => isNew((key) => (keys.includes(key) ? "" : null));
  assert.ok(saved() && saved("volume", "opened"), "the menu alone writes the list of opened missions");
  for (const key of ["intro", "completed", "map", "loadout"]) assert.ok(!saved(key), key);
});

test("the campaign starts with Spire, then Dunes, Falls and Canopy", () => {
  assert.deepEqual(Object.values(MAPS).slice(0, 4).map((m) => m.name), ["Spire", "Dunes", "Falls", "Canopy"]);
});

test("missions unlock in order as the one before is completed, and unlockAll opens all of them", () => {
  assert.deepEqual(open([]), ["spire"]);
  assert.equal(currentObjectiveId(ids, []), "spire");
  assert.equal(pickMissionId("jungle", ids, []), "spire", "locked saved map falls back to current mission");
  const one = markCompleted("spire", ids, []);
  assert.deepEqual(open(one), ["spire", "dunes"]);
  assert.equal(pickMissionId("dunes", ids, one), "dunes");
  assert.deepEqual(open(markCompleted("dunes", ids, one)), ["spire", "dunes", "falls"]);
  assert.deepEqual(open([], true), ids);
});

test("after a mission comes the next one that isn't completed, or an earlier one", () => {
  assert.equal(nextMissionId("spire", ids, ["spire"]), "dunes");
  assert.equal(nextMissionId("spire", ids, ["spire", "dunes"]), "falls");
  assert.equal(nextMissionId("jungle", ids, ["dunes", "falls", "jungle"]), "spire");
  assert.equal(nextMissionId("jungle", ids, ids), null);
});

test("only the last mission ends the game", () => {
  assert.deepEqual(Object.values(MAPS).filter((m) => m.ending).map((m) => m.name), [Object.values(MAPS).at(-1)!.name]);
});

test("nobody loses a mission that was open before the order changed", () => {
  const old = (completed: string[]) => open(completed, false, parseOpened(null, ids, completed, true));
  assert.deepEqual(old([]), ["spire", "dunes"]);
  assert.deepEqual(old(["dunes"]), ["spire", "dunes", "falls"]);
  assert.deepEqual(old(["dunes", "falls"]), ids);
  assert.deepEqual(parseOpened(null, ids, [], false), ["spire"], "a new player starts with the first");
  assert.deepEqual(parseOpened("[]", ids, [], true), ["spire"], "and so does one who cleared their progress");
  assert.deepEqual(parseOpened('["spire","falls"]', ["spire", "new", "falls"], [], true), ["spire", "falls"], "a new mission in between locks nothing");
});

test("corrupted or unknown completed storage is handled safely", () => {
  assert.deepEqual(parseCompleted(null, ids), []);
  assert.deepEqual(parseCompleted("not json", ids), []);
  assert.deepEqual(parseCompleted('["jungle","bogus","spire","spire"]', ids), ["spire", "jungle"]);
});
