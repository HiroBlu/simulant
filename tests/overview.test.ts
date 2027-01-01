import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIONS, type Action } from "../src/bindings.ts";
import { CONTROLS } from "../src/overview.ts";

test("the intro explains every control, except the one that only some missions have", () => {
  const shown = new Set<Action>([...Object.values(CONTROLS).flat().flatMap((c) => c.actions), "primary", "secondary", "heavy"]); // the last three stand with the guns
  assert.deepEqual((Object.keys(ACTIONS) as Action[]).filter((a) => !shown.has(a)), ["use"]);
});
