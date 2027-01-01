import test from "node:test";
import assert from "node:assert/strict";
import { HEALTH, LOOP } from "../src/config.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import { MAPS } from "../src/map.ts";
import { TURRET } from "../src/turret.ts";
import { idle } from "./pilot.ts";

// The gun of the solar tower: while it hunts you, and once it is yours.

const DUNES = MAPS.dunes;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (g: Game, seconds: number, input: Partial<Input> = {}, each = (_: GameEvent[]) => {}) => {
  for (let i = 0; i < seconds / LOOP.step; i++) {
    g.health = HEALTH.max;
    g.step(LOOP.step, { ...idle, ...input });
    each(g.events.splice(0));
  }
};
const approach = (z: number) => {
  const g = new Game(DUNES, "mission", seeded(4));
  if (z < -58) g.cleared.add("mirrorField");
  g.player.teleport({ x: 2, y: g.ground!(2, z), z });
  return g;
};

test("the tower fires straight out of its barrels, in short bursts with a pause to run", () => {
  const g = approach(-18), at: number[] = [];
  let time = 0, turned = 0, yaw = g.laser.turret.yaw;
  run(g, 25, {}, (events) => {
    time += LOOP.step;
    g.enemies.length = 0;
    const { turret } = g.laser;
    turned = Math.max(turned, Math.abs(turret.yaw - yaw) / LOOP.step);
    yaw = turret.yaw;
    if (!events.some((e) => e.type === "aaFire")) return;
    at.push(time);
    const s = g.shots.at(-1)!, { dir, muzzle } = turret, from = Math.hypot(s.pos.x - muzzle.x, s.pos.y - muzzle.y, s.pos.z - muzzle.z);
    assert.ok(from < 0.1 + TURRET.speed * LOOP.step, `${from} from the muzzle`);
    assert.ok(s.dir.x * dir.x + s.dir.y * dir.y + s.dir.z * dir.z > 0.999, "the way it points");
  });
  assert.ok(at.length >= TURRET.shots * 3);
  assert.ok(turned <= TURRET.turn + 0.01, "its motors have a limit");
  const pauses = at.slice(1).map((t, i) => t - at[i]).filter((d) => d > 0.3);
  assert.ok(pauses.length >= 2 && pauses.every((d) => d > TURRET.rest), `${pauses}`);
});

test("the tower can't fire down at you once you are close", () => {
  const g = approach(-115);
  let fired = 0, low = 0;
  run(g, 20, {}, (events) => { g.enemies.length = 0; low = Math.min(low, g.laser.turret.pitch); fired += events.filter((e) => e.type === "aaFire").length; });
  assert.equal(fired, 0);
  assert.ok(low >= TURRET.lowest);
});

const manned = (seed = 5) => {
  const g = new Game(DUNES, "mission", seeded(seed));
  for (const id of ["mirrorField", "innerRing"]) g.cleared.add(id);
  for (const id of ["plant.inner", "control.south"]) g.setGate(id, false);
  g.player.teleport({ x: 0, y: 0.1, z: -163 });
  run(g, 0.2);
  run(g, 2, { use: true });
  assert.equal(g.laser.controlling, true);
  return g;
};

test("steady fire overheats the gun, which drops the barrier and keeps you off until it is cool", () => {
  const g = manned();
  for (let i = 0; i < 4; i++) { run(g, 2, { fire: true, pitch: 0.5 }); run(g, 3); }
  assert.equal(g.laser.controlling, true, "bursts keep it cool");
  const seen: string[] = [];
  run(g, 5.5, { fire: true, pitch: 0.5 }, (events) => seen.push(...events.map((e) => e.type)));
  for (const t of ["gunHeat", "gunOverheat", "barrierBreak"]) assert.equal(seen.filter((s) => s === t).length, 1, t);
  assert.equal(g.laser.controlling, false);
  assert.equal(g.isClosed("control.south"), false);
  run(g, 1);
  run(g, 0.1, { use: true });
  assert.equal(g.laser.controlling, false, "still too hot");
  g.enemies.length = 0;
  run(g, 12);
  g.player.teleport({ x: 0, y: 0.1, z: -163 });
  run(g, 0.1);
  run(g, 0.1, { use: true });
  assert.equal(g.laser.controlling, true);
  assert.equal(g.laser.heat, 0);
});

test("waves of soldiers and knights break the barrier when nobody stops them", () => {
  const { waves = [] } = DUNES.areas.find((a) => a.laser)!;
  assert.ok(waves.length >= 4 && waves.every((w) => Object.keys(w).every((k) => k === "trooper" || k === "brute")) && waves.some((w) => w.brute));
  const g = manned();
  let near = false, time = 0;
  while (g.laser.barrierDown <= 0 && time < 60) {
    run(g, 0.5);
    time += 0.5;
    near ||= g.enemies.some((e) => Math.hypot(e.pos.x, e.pos.z + 154) < 10);
  }
  assert.ok(near, "they walk up to it");
  assert.ok(time > 15 && time < 60, `broken after ${time} s`);
});
