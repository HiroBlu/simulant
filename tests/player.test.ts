import test from "node:test";
import assert from "node:assert/strict";
import { COLLIDERS, ROOM, SPAWN } from "./arena.ts";
import { LOOP, PLAYER } from "../src/config.ts";
import { Player, type MoveInput } from "../src/player.ts";

const idle: MoveInput = { forward: 0, strafe: 0, sprint: false, jump: false, dash: false, slide: false, yaw: 0 };
const run = (p: Player, seconds: number, input: Partial<MoveInput> = {}) => {
  for (let i = 0; i < seconds / LOOP.step; i++) p.update(LOOP.step, { ...idle, ...input });
};
const inRoom = (p: Player) =>
  p.pos.x >= ROOM.minX && p.pos.x <= ROOM.maxX && p.pos.z >= -ROOM.maxZ && p.pos.z <= -ROOM.minZ
  && p.pos.y >= ROOM.floorY - 0.001 && p.pos.y < ROOM.height;

test("the start point is clear and on the floor", () => {
  const p = new Player(COLLIDERS, SPAWN);
  assert.equal(p.overlaps(), false);
  run(p, 0.5);
  assert.equal(p.grounded, true);
  assert.ok(Math.abs(p.pos.y) < 1e-6);
});

test("forward moves along the look direction at the set speeds", () => {
  const p = new Player(COLLIDERS, SPAWN);
  run(p, 0.8, { forward: 1 });
  assert.ok(p.pos.z < SPAWN.z - 4);
  assert.ok(Math.abs(p.pos.x) < 1e-6);
  assert.ok(Math.abs(Math.hypot(p.vel.x, p.vel.z) - PLAYER.walkSpeed) < 0.05);
  run(p, 0.3, { forward: 1, strafe: 1, sprint: true });
  assert.ok(Math.hypot(p.vel.x, p.vel.z) <= PLAYER.sprintSpeed + 0.01, "diagonals are not faster");
});

test("a jump reaches its height, lands, and holding the key does not repeat it", () => {
  const p = new Player(COLLIDERS, SPAWN);
  run(p, 0.2);
  p.update(LOOP.step, { ...idle, jump: true });
  let top = 0;
  for (let i = 0; i < 240; i++) { p.update(LOOP.step, idle); top = Math.max(top, p.pos.y); }
  assert.ok(Math.abs(top - PLAYER.jumpHeight) < 0.06, `reached ${top}`);
  assert.equal(p.grounded, true);
});

test("all four walls stop a sprint", () => {
  for (const [yaw, axis, limit] of [
    [Math.PI / 2, "x", ROOM.minX + PLAYER.halfWidth],
    [-Math.PI / 2, "x", ROOM.maxX - PLAYER.halfWidth],
    [Math.PI, "z", -ROOM.minZ - PLAYER.halfWidth],
  ] as const) {
    const p = new Player(COLLIDERS, { x: 0, y: 0, z: 25 });
    run(p, 6, { forward: 1, sprint: true, yaw });
    assert.ok(Math.abs(p.pos[axis] - limit) < 1e-6, `${axis} stopped at ${p.pos[axis]}, wanted ${limit}`);
  }
  const p = new Player(COLLIDERS, { x: 15, y: ROOM.floorY, z: -40.5 });
  run(p, 3, { forward: 1, sprint: true });
  assert.ok(Math.abs(p.pos.z - (-ROOM.maxZ + PLAYER.halfWidth)) < 1e-6);
});

test("low rails are stepped over and tall blocks are not", () => {
  const p = new Player(COLLIDERS, { x: 8, y: 0, z: 14 });
  run(p, 0.1);
  run(p, 1.2, { forward: 1, yaw: -Math.PI / 2 });
  assert.ok(p.pos.x > 12, `got to x ${p.pos.x}`);
  const q = new Player(COLLIDERS, { x: -5, y: 0, z: 14 });
  run(q, 2, { forward: 1 });
  assert.ok(q.pos.y < 0.01 && q.pos.z > 11);
});

test("the skybridge can be reached on foot from the right-hand steps", () => {
  const p = new Player(COLLIDERS, { x: 7.6, y: 0, z: -6 });
  const goTo = (x: number, z: number, height: number, label: string) => {
    for (let i = 0; i < 360; i++) {
      const dx = x - p.pos.x, dz = z - p.pos.z, dist = Math.hypot(dx, dz);
      if (dist < 0.3 && p.grounded) break;
      const push = Math.min(1, dist);
      p.update(LOOP.step, { ...idle, forward: push, yaw: Math.atan2(-dx, -dz), jump: i === 0 });
    }
    assert.ok(Math.abs(p.pos.y - height) < 0.01, `${label}: at height ${p.pos.y.toFixed(2)}, wanted ${height}`);
  };
  run(p, 0.1);
  goTo(7.6, -9.7, 1.4, "step 1");
  goTo(7.6, -13.1, 2.8, "step 2");
  goTo(7.6, -17, 4.0, "step 3");
  goTo(12, -19, 4.6, "wing");
  goTo(14.5, -14, 4.6, "along wing");
  goTo(14.6, -6.8, 4.6, "below slab 1");
  goTo(16.8, -6.8, 6.0, "slab 1");
  goTo(16.8, -9.8, 7.4, "slab 2");
  goTo(16.8, -12.4, 8.8, "slab 3");
  goTo(16.8, -14.6, 10.3, "slab 4");
  goTo(16.8, -17.2, 11.8, "skybridge");
});

test("ten simulated minutes of random play never enters a wall or leaves the room", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let game = 0; game < 40; game++) {
    const p = new Player(COLLIDERS, SPAWN);
    // Half the runs start on the skybridge, the highest place you can jump from.
    if (game % 2) p.teleport({ x: rnd() * 30 - 15, y: 11.8, z: -18.6 });
    let input = { ...idle };
    for (let i = 0; i < 15 / LOOP.step; i++) {
      if (rnd() < 0.02) {
        input = { ...idle, forward: Math.floor(rnd() * 3) - 1, strafe: Math.floor(rnd() * 3) - 1, sprint: rnd() < 0.8, yaw: rnd() * 6.283 };
      }
      p.update(LOOP.step, { ...input, jump: rnd() < 0.03, dash: rnd() < 0.01, slide: rnd() < 0.01 });
      if (p.overlaps() || !inRoom(p)) assert.fail(`game ${game}: bad position ${JSON.stringify(p.pos)}`);
    }
  }
});

test("one extra jump in the air, and landing gives it back", () => {
  const p = new Player(COLLIDERS, SPAWN);
  run(p, 0.2);
  for (let round = 0; round < 2; round++) {
    p.update(LOOP.step, { ...idle, jump: true });
    let top = 0;
    for (let i = 1; i < 300; i++) {
      p.update(LOOP.step, { ...idle, jump: i === 46 || i === 80 });
      top = Math.max(top, p.pos.y);
    }
    assert.ok(Math.abs(top - PLAYER.jumpHeight - PLAYER.airJumpHeight) < 0.12, `reached ${top}`);
    assert.equal(p.grounded, true);
  }
  assert.deepEqual(p.moves.map((m) => m.type), ["land", "jump", "airJump", "land", "jump", "airJump", "land"]);
});

test("a dash covers its distance along the keys held, and two are stored and come back one by one", () => {
  const p = new Player(COLLIDERS, SPAWN);
  run(p, 0.2);
  const from = p.pos.x;
  p.update(LOOP.step, { ...idle, strafe: 1, dash: true });
  run(p, PLAYER.dashTime - LOOP.step);
  assert.ok(Math.abs(p.pos.x - from - PLAYER.dashSpeed * PLAYER.dashTime) < 0.4, `moved ${p.pos.x - from}`);
  assert.ok(Math.abs(p.pos.z - SPAWN.z) < 0.01);
  run(p, PLAYER.dashGap - PLAYER.dashTime + 0.02);
  p.update(LOOP.step, { ...idle, strafe: -1, dash: true });
  assert.ok(p.dashing > 0, "a second one right after");
  assert.equal(p.dashesReady, 0);
  run(p, 0.4);
  p.update(LOOP.step, { ...idle, dash: true });
  assert.equal(p.dashing, 0, "none left");
  run(p, PLAYER.dashCooldown - 0.6);
  assert.equal(p.dashesReady, 1);
  run(p, PLAYER.dashCooldown + 0.02);
  assert.deepEqual([p.dashesReady, p.dashProgress], [2, 1]);
});

test("dashes stop a fall, and only two fit in one time in the air", () => {
  const p = new Player(COLLIDERS, { x: 0, y: 8, z: 20 });
  run(p, 0.1);
  for (const works of [true, true, false]) {
    p.dashesReady = PLAYER.dashes;
    const height = p.pos.y;
    p.update(LOOP.step, { ...idle, dash: true });
    assert.equal(p.dashing > 0, works);
    if (!works) break;
    run(p, PLAYER.dashTime - 2 * LOOP.step);
    assert.ok(Math.abs(p.pos.y - height) < 0.02, "level in the air");
    run(p, PLAYER.dashGap - PLAYER.dashTime + 0.02);
  }
});

test("holding jump floats for a while, and a tap does not", () => {
  const airTime = (hold: boolean) => {
    const p = new Player([{ minX: -50, maxX: 50, minY: -1, maxY: 0, minZ: -50, maxZ: 50 }], { x: 0, y: 0, z: 0 });
    run(p, 0.1);
    p.update(LOOP.step, { ...idle, jump: true, glide: hold });
    let time = 0, top = 0;
    for (; !p.grounded && time < 10; time += LOOP.step) {
      p.update(LOOP.step, { ...idle, glide: hold });
      top = Math.max(top, p.pos.y);
      if (p.gliding) assert.ok(p.vel.y > -PLAYER.glideFall - 0.3, `falls at ${p.vel.y}`);
    }
    return { time, top };
  };
  const tap = airTime(false), held = airTime(true);
  assert.ok(Math.abs(tap.top - PLAYER.jumpHeight) < 0.06);
  assert.ok(held.time > tap.time + 0.4 && held.time < tap.time + PLAYER.glideTime + 0.5, `${tap.time} and ${held.time}`);
  assert.ok(held.top < PLAYER.jumpHeight + 0.6, `reached ${held.top}`);
});

test("a slide goes under a low gap where walking can't, and there is no standing up inside", () => {
  const floor = { minX: -20, maxX: 20, minY: -1, maxY: 0, minZ: -40, maxZ: 40 };
  const roof = { minX: -20, maxX: 20, minY: 1.2, maxY: 3, minZ: -6, maxZ: 0 };
  const start = { x: 0, y: 0, z: 2 };
  const walker = new Player([floor, roof], start);
  run(walker, 1.5, { forward: 1, sprint: true });
  assert.ok(walker.pos.z > 0);
  const p = new Player([floor, roof], start);
  run(p, 0.1);
  p.update(LOOP.step, { ...idle, forward: 1, slide: true });
  run(p, 0.2, { forward: 1 });
  run(p, 0.05, { forward: 1, jump: true });
  assert.ok(p.pos.z < 0 && p.low && p.pos.y < 0.01, "no jumping under the roof");
  run(p, 1.5, { forward: 1 });
  assert.ok(p.pos.z < -6.4);
  assert.equal(p.height, PLAYER.height);

  const stuck = new Player([floor, { ...roof, minZ: -40 }], start);
  run(stuck, 0.1);
  stuck.update(LOOP.step, { ...idle, forward: 1, slide: true });
  run(stuck, 2, { forward: 1 });
  assert.ok(stuck.low);
  assert.ok(Math.abs(Math.hypot(stuck.vel.x, stuck.vel.z) - PLAYER.crawlSpeed) < 0.1);
  assert.equal(stuck.overlaps(), false);
});

test("an edge within reach is climbed, and higher or lower ones are not", () => {
  const block = (top: number) => [{ minX: -5, maxX: 5, minY: -1, maxY: 0, minZ: -10, maxZ: 10 }, { minX: -5, maxX: 5, minY: -1, maxY: top, minZ: -10, maxZ: 0 }];
  const tryIt = (top: number, twice = false) => {
    const p = new Player(block(top), { x: 0, y: 0, z: 1 });
    run(p, 0.1);
    p.update(LOOP.step, { ...idle, jump: true, forward: 1 });
    run(p, 0.35, { forward: 1 });
    if (twice) p.update(LOOP.step, { ...idle, jump: true, forward: 1 });
    run(p, 1.1, { forward: 1 });
    return p;
  };
  const walk = new Player(block(1), { x: 0, y: 0, z: 1 });
  run(walk, 1, { forward: 1 });
  assert.equal(walk.pos.y, 0, "walking into a block does not climb it");
  for (const [top, twice] of [[1.5, false], [3, false], [4.6, true]] as const) assert.ok(Math.abs(tryIt(top, twice).pos.y - top) < 0.02, `${top}`);
  assert.equal(tryIt(3.8).pos.y, 0);
  assert.equal(tryIt(5.4, true).pos.y, 0);
});

test("nothing is climbed without room to stand on it", () => {
  const p = new Player([{ minX: -5, maxX: 5, minY: -1, maxY: 0, minZ: -10, maxZ: 10 }, { minX: -5, maxX: 5, minY: 0, maxY: 1.5, minZ: -10, maxZ: 0 }, { minX: -5, maxX: 5, minY: 2.8, maxY: 4, minZ: -10, maxZ: 0 }], { x: 0, y: 0, z: 1 });
  run(p, 0.1);
  p.update(LOOP.step, { ...idle, jump: true, forward: 1 });
  run(p, 1.5, { forward: 1 });
  assert.equal(p.pos.y, 0);
});
