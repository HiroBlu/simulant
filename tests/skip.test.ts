import assert from "node:assert/strict";
import { test } from "node:test";
import { HEALTH, LOOP } from "../src/config.ts";
import { Game, type GameEvent } from "../src/game.ts";
import { MAPS, over, type Area, type GameMap } from "../src/map.ts";
import { clear, jump, stops } from "../src/skip.ts";
import { idle } from "./pilot.ts";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (g: Game, seconds: number, until = () => false) => {
  const seen: GameEvent[] = [];
  for (let t = 0; t < seconds && !g.over && !until(); t += LOOP.step) { g.step(LOOP.step, idle); seen.push(...g.events.splice(0)); }
  return seen;
};
const isSafe = (g: Game, where: string) => {
  const c = g.map.checkpoints[g.checkpoint], p = g.player.pos;
  assert.equal(g.down, 0, `${where}: alive`);
  assert.ok(Math.hypot(p.x - c.x, p.z - c.z) < 3 && Math.abs(p.y - c.y) < 1.5, `${where}: stands at ${c.id} and not ${p.x}, ${p.y}, ${p.z}`);
};
/** One checkpoint is on the porch of its area, a few steps before it. */
const walkIn = (g: Game, a: Area) => { const { x, y, z } = g.player.pos; if (!over(a.bounds, x, z, 2)) g.player.teleport({ x, y, z: a.bounds.z1 - 3 }); };
const missions: [string, GameMap][] = Object.entries(MAPS);

for (const [id, map] of missions) {
  const last = map.areas.length;

  test(`${id}: every number leads to its area, with everything before it done and nothing after it, also backward`, () => {
    assert.ok(last <= 9, "a key for each");
    const g = new Game(map, "mission", seeded(7)), order = [...Array(last + 1).keys(), ...[...Array(last + 1).keys()].reverse(), last, 1, last];
    for (const n of order) {
      const where = `${id} ${n}`;
      assert.ok(jump(g, n), where);
      for (let i = 0; i < 60; i++) { g.health = HEALTH.max; g.step(LOOP.step, idle); }
      isSafe(g, where);
      assert.deepEqual([...g.cleared], map.areas.slice(0, Math.max(0, n - 1)).map((a) => a.id), where);
      const area = n ? map.areas[n - 1] : null;
      assert.equal(g.goal, map.areas[Math.max(0, n - 1)], where);
      if (area) { walkIn(g, area); g.step(LOOP.step, idle); assert.equal(g.area, area, where); }
      if (area && !area.bomb && !area.laser) assert.equal(g.fight?.area, area, `${where}: its fight is on`);
      for (const r of g.racks.list) assert.equal(r.broken, g.cleared.has(r.area), `${where}: ${r.name}`);
    }
  });

  test(`${id}: dying after a jump starts again there`, () => {
    const g = new Game(map, "mission", seeded(3));
    jump(g, last);
    run(g, 2);
    const at = g.checkpoint, done = [...g.cleared];
    g["killPlayer"]();
    run(g, 20, () => !g.down && !g.rising);
    run(g, 0.3);
    assert.equal(g.checkpoint, at);
    isSafe(g, id);
    assert.deepEqual([...g.cleared], done);
  });

  test(`${id}: kill all finishes area after area, up to the end of the mission`, () => {
    const g = new Game(map, "mission", seeded(5));
    map.areas.forEach((a, i) => {
      jump(g, i + 1);
      walkIn(g, a);
      run(g, 5);
      assert.ok(!g.cleared.has(a.id) && g.goal === a);
      const other = new Set(map.gates.map((o) => o.id).filter((o) => g.isClosed(o) && !a.opens.includes(o)));
      assert.ok(clear(g));
      assert.equal(g.enemiesLeft, 0, a.id);
      run(g, 12, () => g.cleared.has(a.id));
      assert.ok(g.cleared.has(a.id), `${a.id} is won`);
      assert.equal(g.enemiesLeft, 0, `${a.id}: nobody comes after`);
      for (const o of a.opens) assert.ok(!g.isClosed(o), `${a.id}: ${o} opens`);
      for (const o of other) if (!a.shuts.includes(o)) assert.ok(g.isClosed(o), `${a.id}: ${o} stays shut`);
    });
    assert.equal(g.over, "won");
  });
}

test("a boss that is already there dies too, and a jump out of a death works", () => {
  const g = new Game(MAPS.arctic, "mission", seeded(5)), end = MAPS.arctic.areas.length;
  jump(g, end);
  run(g, 20, () => !!g.boss);
  assert.ok(g.boss);
  g["killPlayer"]();
  run(g, 1);
  assert.ok(g.down > 0 && !clear(g), "not while you are down");
  jump(g, end);
  for (let i = 0; i < 20 / LOOP.step && !(g.boss?.presence === 1); i++) { g.health = HEALTH.max; g.step(LOOP.step, idle); }
  assert.ok(g.boss);
  clear(g);
  assert.equal(g.over, "won");
});

test("the numbers name every area and say where the boss is", () => {
  assert.equal(stops(MAPS.arctic).length, 6);
  assert.match(stops(MAPS.arctic)[5].name, /boss/);
  const g = new Game(MAPS.spire, "explore");
  assert.ok(jump(g, 8) && !jump(g, 9));
  run(g, 1);
  isSafe(g, "exploring");
  assert.equal(g.enemiesLeft, 0);
});
