import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { difference, play, replay, type Recording } from "./replay.ts";

const dir = new URL("./replays/", import.meta.url);
for (const file of readdirSync(dir)) {
  const { setup, steps, input, seconds }: Recording = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
  test(`the recorded run "${setup.name}" plays back the same`, () => {
    assert.equal(difference(seconds, play(setup, steps, replay(input)).seconds), null);
  });
}

test("a changed rule shows up in a recorded run", () => {
  const { setup, input, seconds }: Recording = JSON.parse(readFileSync(new URL("yard.json", dir), "utf8"));
  const weaker = play({ ...setup, difficulty: "medium" }, 60 * 120, replay(input));
  assert.match(difference(seconds, weaker.seconds)!, /^second \d+\./);
});
