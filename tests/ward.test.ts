import assert from "node:assert/strict";
import { test } from "node:test";
import { HEALTH, LOOP, SHIELD } from "../src/config.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import { WARD, wardBetween } from "../src/abilities/dome.ts";
import { ARENA } from "./arena.ts";
import { idle } from "./pilot.ts";

function start(open = true) {
  const g = new Game(ARENA, "explore", () => 0.5);
  g.player.teleport({ x: 0, y: 0, z: 0 });
  const run = (seconds: number, input: Partial<Input> = {}) => {
    const seen: GameEvent[] = [];
    for (let i = 0; i < Math.round(seconds / LOOP.step); i++) {
      g.step(LOOP.step, { ...idle, ...input });
      seen.push(...g.events.splice(0));
    }
    return seen;
  };
  run(0.2);
  if (open) run(LOOP.step, { ultimate: true });
  const count = (seen: GameEvent[], type: GameEvent["type"]) => seen.filter((e) => e.type === type).length;
  return { g, run, count };
}
const full = HEALTH.max + SHIELD.max;

test("the dome stands for 10 seconds, warns, and then charges again", () => {
  const { g, run, count } = start();
  assert.ok(g.ward);
  assert.equal(g.charge, 0);
  const seen = run(WARD.time - 0.1);
  assert.deepEqual([count(seen, "wardEnding"), count(seen, "wardEnd"), g.charge], [1, 0, 0]);
  assert.equal(count(run(0.2), "wardEnd"), 1);
  assert.equal(g.ward, null);
  assert.equal(count(run(LOOP.step, { ultimate: true }), "ultWait"), 1);
  assert.equal(g.ward, null);
  assert.ok(g.charge > 0);
  g.charge = 0.9999;
  assert.equal(count(run(1), "ultReady"), 1);
});

test("it heals the player inside at once, and not outside", () => {
  const { g, run } = start();
  g.hurtPlayer(1, { x: 0, y: 0, z: 1 }); // so that the usual healing waits
  g.health = 40;
  g.shield = 0;
  run(1);
  assert.ok(Math.abs(g.health - 60) < 0.5 && Math.abs(g.shield - 20) < 0.5, `${g.health} ${g.shield}`);
  g.player.teleport({ x: 0, y: 0, z: 9 });
  g.hurtPlayer(1, { x: 0, y: 0, z: 12 }); // so that the usual healing waits
  g.health = 40;
  g.shield = 1;
  run(1);
  assert.equal(g.health, 40);
});

test("shots from outside stop at the dome, and shots from inside get through", () => {
  const { g, run, count } = start();
  const fire = (z: number, splash = 0) => {
    g.health = HEALTH.max;
    g.shield = SHIELD.max;
    g.launch("trooper", { x: 0, y: 1.2, z }, { x: 0, y: 0, z: -1 }, 30, 20, splash);
    const seen = run(0.6);
    return [count(seen, "wardHit") > 0, count(seen, "hurt") > 0];
  };
  assert.deepEqual(fire(9), [true, false]);
  assert.deepEqual(fire(9, 4), [true, false]);
  assert.deepEqual(fire(3), [false, true]);
  g.ward = null;
  assert.deepEqual(fire(9), [false, true]);
});

test("a shell bursts on top of the dome, a blast outside does nothing, and a blow still hurts", () => {
  const { g, run, count } = start();
  g.lob({ x: 0, y: 2, z: 11 }, { flight: 0.5, radius: 3, damage: 30 });
  const seen = run(0.7);
  assert.deepEqual([count(seen, "wardHit"), count(seen, "hurt"), g.health + g.shield], [1, 0, full]);
  g.hurtPlayer(10, { x: 0, y: 0, z: 1 });
  assert.ok(g.health + g.shield < full);
});

test("death closes the dome and keeps the charge", () => {
  const { g, run, count } = start();
  g.hurtPlayer(9999, { x: 0, y: 0, z: 1 });
  assert.equal(count(run(0.1), "wardEnd"), 1);
  assert.equal(g.ward, null);
  g.charge = 0.6;
  run(8);
  assert.ok(g.charge >= 0.6);
});

test("the point it is struck at lies on the surface", () => {
  const ward = { at: { x: 0, y: 1, z: 0 }, time: 0 };
  const p = wardBetween(ward, { x: 10, y: 3, z: 2 }, { x: 0, y: 1, z: 0 })!;
  assert.ok(Math.abs(Math.hypot(p.x, p.y - 1, p.z) - WARD.radius) < 1e-9);
  assert.equal(wardBetween(ward, { x: 1, y: 1, z: 0 }, { x: 9, y: 1, z: 0 }), null);
});
