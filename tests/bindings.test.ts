import test from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, actionFor, assign, DEFAULTS, fresh, label, parse, type Action } from "../src/bindings.ts";

test("the default moves and abilities are where Blu wants them, and no code does two things", () => {
  const names = (a: Action) => DEFAULTS[a].filter(Boolean).map(label);
  assert.deepEqual(names("sprint"), ["Left Shift"]);
  assert.deepEqual(names("dash"), ["X", "Mouse 5"]);
  assert.deepEqual(names("slide"), ["Z", "Mouse 4"]);
  assert.deepEqual(names("grenade"), ["Q"]);
  assert.deepEqual(names("melee"), ["Middle mouse", "E"]);
  assert.deepEqual(names("ultimate"), ["F"]);
  const codes = Object.values(DEFAULTS).flat().filter(Boolean);
  assert.equal(new Set(codes).size, codes.length);
});

test("giving a key to an action takes it from the one that had it", () => {
  const b = fresh();
  assert.equal(assign(b, "slide", 1, "KeyR"), "reload");
  assert.deepEqual([b.slide, b.reload], [["KeyZ", "KeyR"], ["", ""]]);
  assert.equal(actionFor(b, "KeyR"), "slide");
  assert.equal(assign(b, "slide", 1, ""), null);
  assert.equal(actionFor(b, "KeyR"), null);
  assert.deepEqual(DEFAULTS.reload, ["KeyR", ""], "the defaults stay untouched");
});

test("saved keys survive a reload, and broken data falls back to the defaults", () => {
  const b = fresh();
  assign(b, "dash", 0, "KeyV");
  assert.deepEqual(parse(JSON.stringify(b)), b);
  for (const bad of [null, "", "{", "7", '{"dash":"KeyV"}', '{"dash":[1,2]}']) assert.deepEqual(parse(bad), DEFAULTS);
  assert.ok((Object.keys(ACTIONS) as Action[]).every((a) => parse("{}")[a].length === 2));
});

test("a new action does not take a key that was already in use", () => {
  const old = JSON.parse(JSON.stringify(DEFAULTS)) as Record<string, string[]>;
  delete old.grenade;
  delete old.melee;
  old.reload = ["KeyQ", ""];
  const b = parse(JSON.stringify(old));
  assert.deepEqual([b.reload, b.grenade, b.melee], [["KeyQ", ""], ["", ""], ["Mouse1", "KeyE"]]);
});
