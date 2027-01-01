import test from "node:test";
import assert from "node:assert/strict";
import { LOOP, PLAYER } from "../src/config.ts";
import type { Box } from "../src/map.ts";
import { Player, type Move, type MoveInput } from "../src/player.ts";

const idle: MoveInput = { forward: 0, strafe: 0, sprint: false, jump: false, dash: false, slide: false, yaw: 0 };
const box = (minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number, run = false): Box => ({ minX, maxX, minY, maxY, minZ, maxZ, ...(run && { run }) });
/** A floor that ends at z = 0, and a long wall on the right behind it. */
const place = (run = true, more: Box[] = []) => new Player([box(-5, 5, -1, 0, 0, 20), box(1, 1.6, -3, 8, -60, 0, run), ...more], { x: 0.5, y: 0, z: 8 });
/** Plays until `until`, and tells what happened. */
const play = (p: Player, seconds: number, input: (t: number) => Partial<MoveInput>, until: () => boolean = () => false) => {
  const moves: Move["type"][] = [];
  let t = 0;
  for (; t < seconds && !until(); t += LOOP.step) { p.update(LOOP.step, { ...idle, ...input(t) }); moves.push(...p.moves.splice(0).map((m) => m.type)); }
  return { moves, t };
};
const ahead = { forward: 1, sprint: true };
/** Sprints to the edge, jumps and steers to the wall. */
const reach = (p: Player) => {
  play(p, 2, () => ahead, () => p.pos.z < 0.5);
  p.update(LOOP.step, { ...idle, ...ahead, jump: true });
  play(p, 1, () => ({ ...ahead, yaw: -0.3 }), () => !!p.wallRunning);
};

test("a wall with arrows carries you far over the deep, and then lets go", () => {
  const p = place();
  reach(p);
  assert.deepEqual(p.wallRunning, { x: -1, z: 0 });
  const z = p.pos.z, y = p.pos.y;
  let high = y;
  const { moves, t } = play(p, 5, () => { high = Math.max(high, p.pos.y); return ahead; }, () => !p.wallRunning);
  assert.ok(Math.abs(t - PLAYER.wallTime) < 0.05, `it lasted ${t}`);
  assert.ok(z - p.pos.z > 22, `it went ${z - p.pos.z} m`);
  assert.ok(high > y + 1 && p.pos.y > y - 1.5, "up a little, and down again");
  assert.ok(!moves.includes("airJump"));
  play(p, 1, () => ahead);
  assert.equal(p.wallRunning, null, "the same wall does not hold you again");
});

test("any other wall does nothing", () => {
  const p = place(false);
  reach(p);
  play(p, 0.5, () => ahead);
  assert.equal(p.wallRunning, null);
  assert.ok(p.pos.y < 1);
});

test("a jump kicks you to a wall on the other side, and the air jump is back", () => {
  const p = place(true, [box(-6, -5, -3, 9, -60, 0, true)]);
  reach(p);
  play(p, 0.6, () => ahead);
  p.update(LOOP.step, { ...idle, ...ahead, yaw: 0.5, jump: true });
  assert.ok(!p.wallRunning && p.vel.x < -5 && p.vel.y > 5, "away from the wall and up");
  const { moves } = play(p, 2, () => ({ ...ahead, yaw: 0.5 }), () => !!p.wallRunning);
  assert.deepEqual(p.wallRunning, { x: 1, z: 0 });
  assert.ok(moves.includes("wallJump") || moves.includes("wallRun"));
  p.update(LOOP.step, { ...idle, ...ahead, jump: true });
  play(p, 0.3, () => ahead);
  p.moves.length = 0;
  p.update(LOOP.step, { ...idle, ...ahead, jump: true });
  assert.equal(p.moves[0].type, "airJump");
});

test("letting go of the keys, holding away or something in the way ends it", () => {
  for (const input of [{}, { ...ahead, yaw: Math.PI / 2 }]) {
    const p = place();
    reach(p);
    play(p, 0.1, () => input);
    assert.equal(p.wallRunning, null);
  }
  const p = place(true, [box(-3, 1, -3, 9, -16, -15)]);
  reach(p);
  play(p, 1.6, () => ahead);
  assert.equal(p.wallRunning, null);
  assert.ok(p.pos.z > -15);
});

test("it needs speed along the wall, and the ground comes first", () => {
  const p = place();
  p.teleport({ x: 0.5, y: 3, z: -10 });
  play(p, 0.3, () => ({ ...ahead, yaw: -Math.PI / 2 }));
  assert.equal(p.wallRunning, null, "straight into it");
  const q = new Player([box(-5, 5, -1, 0, -60, 20), box(1, 1.6, 0, 8, -60, 20, true)], { x: 0.5, y: 0, z: 8 });
  play(q, 1, () => ({ ...ahead, yaw: -0.2 }));
  assert.equal(q.wallRunning, null, "on foot");
});

test("a dash along the wall goes through, and the run goes on with the time that was left", () => {
  const p = place();
  reach(p);
  play(p, 0.5, () => ahead);
  p.update(LOOP.step, { ...idle, ...ahead, dash: true });
  assert.ok(p.dashing > 0);
  play(p, 0.4, () => ahead, () => !p.dashing && !!p.wallRunning);
  assert.ok(p.wallRunning);
  const { t } = play(p, 5, () => ahead, () => !p.wallRunning);
  assert.ok(t < PLAYER.wallTime - 0.4, `it lasted ${t} more`);
});
