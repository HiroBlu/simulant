import { test } from "node:test";
import assert from "node:assert/strict";
import { readTexts } from "../tools/content.ts";
import { Store } from "../editor/store.ts";

Object.assign(globalThis, { window: globalThis });
const open = () => { const s = new Store(); s.take(Object.fromEntries(readTexts())); return s; };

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
  const s = open(), path = "maps/arena.json";
  assert.equal(s.files[path].shapes, undefined);
  s.apply(path, [[["shapes", 0], { id: "rock" }]], "Add");
  assert.deepEqual(s.files[path].shapes, [{ id: "rock" }]);
});

test("opening variants and saving them changes nothing", () => { assert.deepEqual(changed(open()), []); });
/** Objects that would be written. */
const changed = (s: Store) => s.dirty.filter((p) => p.startsWith("objects/"));

test("a variant follows its original, except for what it changed itself", () => {
  const s = open(), tree = "objects/tree.json", tall = "objects/tallTree.json", part = (path: string, id: string) => s.files[path].parts.find((p: { id: string }) => p.id === id), before = s.text(tall);
  const i = s.files[tree].parts.findIndex((p: { id: string }) => p.id === "leaves-2"), j = s.files[tall].parts.findIndex((p: { id: string }) => p.id === "leaves-3");
  s.apply(tall, [[["parts", j, "tone"], "green"]], "Paint");
  s.apply(tree, [[["parts", i, "tone"], "deep"], [["parts", j, "tone"], "base"], [["parts", i, "pos"], [0, 9, 0]]], "Change the original");
  assert.equal(part(tall, "leaves-2").tone, "deep");
  assert.equal(part(tall, "leaves-3").tone, "green");
  assert.deepEqual(part(tall, "leaves-2").pos, JSON.parse(before!).parts["leaves-2"].pos);
  assert.deepEqual(Object.keys(JSON.parse(s.text(tall)!).parts["leaves-3"]).sort(), ["pos", "scale", "tone"]);
  s.undo();
  s.undo();
  assert.equal(s.text(tall), before);
  assert.deepEqual(changed(s), []);
});

test("parts that a variant adds or leaves out are kept as such", () => {
  const s = open(), path = "objects/tallTree.json", n = s.files[path].parts.length;
  s.apply(path, [[["parts", n], { id: "nest", type: "box", tone: "deep", pos: [0, 5, 0] }], [["parts", 1]]], "Change");
  const { parts } = JSON.parse(s.text(path)!);
  assert.equal(parts["leaves-1"], null);
  assert.equal(parts.nest.type, "box");
});

test("a variant stays as it is when its original is deleted", () => {
  const s = open(), path = "objects/tallTree.json", parts = s.files[path].parts;
  s.step({ "objects/tree.json": null }, "Delete");
  assert.equal(s.files[path].basedOn, undefined);
  assert.deepEqual(JSON.parse(s.text(path)!).parts.length, parts.length);
});
