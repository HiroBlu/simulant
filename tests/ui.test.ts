import assert from "node:assert/strict";
import { test } from "node:test";
import { alarmLit, ALARM_BEAT, ArmDisplay } from "../src/armDisplay.ts";
import { FIGHT } from "../src/config.ts";
import { SPIRE, toBox } from "../src/map.ts";
import { rayBox } from "../src/ray.ts";
import { RevivePath, type ReviveView } from "../src/revive.ts";

test("the arm keeps a trace of lost health for a moment, and forgets it after a reset", () => {
  const arm = new ArmDisplay(), reading = (health: number, shield: number) => ({ health, shield, dashes: [1, 1], ready: {} });
  arm.update(reading(1, 1), 0.016);
  arm.update(reading(0.4, 0.5), 0.016);
  assert.equal(arm.shown.health, 0.4);
  assert.ok(arm.shown.lostHealth > 0.95 && arm.shown.lostShield > 0.95);
  for (let i = 0; i < 200; i++) arm.update(reading(0.4, 0.5), 0.016);
  assert.equal(arm.shown.lostHealth, 0.4);
  arm.update(reading(0, 0), 0.016);
  assert.equal(arm.shown.lostShield, 0, "the broken shield warning takes over at once");
  arm.reset();
  assert.deepEqual([arm.shown.health, arm.shown.shield, arm.shown.lostHealth, arm.shown.lostShield], [1, 1, 1, 1]);
});

test("the broken shield warning blinks on the beat and stops when the shield comes back", () => {
  assert.ok(alarmLit(0, 0) && alarmLit(0, ALARM_BEAT * 3 + 0.01));
  assert.ok(!alarmLit(0, ALARM_BEAT * 0.8));
  assert.ok(!alarmLit(0.01, 0));
});

test("after dying, the view follows the orb from any area to its start without a jolt", () => {
  // With every door shut, as in a fight.
  const walls = [...SPIRE.blocks.filter((b) => b.solid), ...SPIRE.gates].map(toBox), dt = 1 / 60;
  for (const area of SPIRE.areas) {
    const home = SPIRE.checkpoints.find((c) => c.id === area.id)!, { x0, x1, z0, z1, top } = area.bounds;
    for (const [i, j] of [[0.15, 0.15], [0.85, 0.2], [0.5, 0.4], [0.2, 0.85], [0.85, 0.85]]) {
      const fell = { x: x0 + (x1 - x0) * i, y: top, z: z0 + (z1 - z0) * j };
      const path = new RevivePath(fell, i * 6, home, walls), views: ReviveView[] = [];
      for (let d = FIGHT.respawn; d > 0.001; d -= dt) views.push(path.at(d, FIGHT.respawn, 0, FIGHT.rise));
      for (let r = FIGHT.rise; r > 0.001; r -= dt) views.push(path.at(0, FIGHT.respawn, r, FIGHT.rise));
      views.push(path.at(0, FIGHT.respawn, 0, FIGHT.rise));
      const [first, last] = [views[0], views.at(-1)!];
      assert.ok(first.out < 0.01 && last.out === 0 && last.veil === 0 && last.orb.size === 0, "it starts and ends in the player's eyes");
      assert.ok(Math.hypot(first.orb.at.x - fell.x, first.orb.at.z - fell.z) < 0.01, "the orb is where the player fell");
      assert.ok(Math.hypot(last.orb.at.x - home.x, last.orb.at.z - home.z) < 0.01, "and ends at the start of the area");
      const { eye } = path.at(0.3, FIGHT.respawn, 0, FIGHT.rise);
      assert.ok(!walls.some((b) => rayBox(eye, { x: 0, y: 1, z: 0 }, b) === 0), `${area.id}: the view ends up inside a wall`);
      const far = Math.hypot(home.x - fell.x, home.z - fell.z) + path.arc * 4;
      for (let k = 1; k < views.length; k++) {
        const a = views[k - 1].orb.at, b = views[k].orb.at;
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.03 + far * 0.016, `${area.id}: orb jumps`);
      }
    }
  }
});

test("the glitches of a stun are thin, small, and smallest where you aim", async () => {
  const { strips } = await import("../src/feed.ts");
  for (let i = 0; i < 200; i++) for (const [y, high, shift] of strips(1)) {
    assert.ok(high < 0.05 && Math.abs(shift) <= 0.03);
    if (Math.abs(y - 0.5) < 0.05) assert.ok(Math.abs(shift) < 0.012);
  }
});
