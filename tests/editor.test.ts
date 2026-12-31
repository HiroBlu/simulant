import { test } from "node:test";
import assert from "node:assert/strict";
import { readTexts } from "../tools/content.ts";
import { Store } from "../editor/store.ts";

Object.assign(globalThis, { window: globalThis });
const open = () => { const s = new Store(); s.files = Object.fromEntries([...readTexts()].map(([p, t]) => [p, JSON.parse(t)])); return s; };

test("undo and redo bring back exactly what was there, and nothing else changes", () => {
  const s = open(), path = "weapons/tilida.json", before = s.text(path), others = s.files["weapons/joyeuse.json"];
  s.apply(path, [[["stats", "damage"], 99], [["parts", 0, "pos", 1], 0.5]], "Change");
  s.apply(path, [[["parts", 2]], [["parts", 0]]], "Remove");
  const after = s.text(path), ids = s.files[path].parts.map((p: { id: string }) => p.id), all = JSON.parse(before!).parts.map((p: { id: string }) => p.id);
  assert.deepEqual(ids, all.filter((_: string, i: number) => i !== 0 && i !== 2));
  s.undo();
  s.undo();
  assert.equal(s.text(path), before);
  s.redo();
  s.redo();
  assert.equal(s.text(path), after);
  assert.equal(s.files["weapons/joyeuse.json"], others);
});

test("dragging a number is one step to undo", () => {
  const s = open(), path = "player.json", before = s.text(path);
  for (let i = 0; i < 20; i++) s.apply(path, [[["movement", "walk"], i]], "Walk", "walk");
  s.settle();
  s.apply(path, [[["movement", "walk"], 30]], "Walk", "walk");
  s.undo();
  assert.equal(s.files[path].movement.walk, 19);
  s.undo();
  assert.equal(s.text(path), before);
});

test("something can be added to a list that the file doesn't have yet", () => {
  const s = open(), path = "maps/spire.json";
  assert.equal(s.files[path].formations, undefined);
  s.apply(path, [[["formations", 0], { id: "rock" }]], "Add");
  assert.deepEqual(s.files[path].formations, [{ id: "rock" }]);
});
