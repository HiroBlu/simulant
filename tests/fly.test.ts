import assert from "node:assert/strict";
import { test } from "node:test";
import { HEALTH, LOOP } from "../src/config.ts";
import { Fly } from "../src/fly.ts";
import { Game, type Input } from "../src/game.ts";
import { MAPS, readMap, readObjects, type GameMap } from "../src/map.ts";
import { clear, jump } from "../src/skip.ts";
import { readTexts } from "../tools/content.ts";
import { idle } from "./pilot.ts";

// The test maps have objects that are in no mission.
const texts = readTexts();
readObjects(Object.fromEntries([...texts].filter(([p]) => p.startsWith("objects/")).map(([p, t]) => [p.slice(8, -5), JSON.parse(t)])));

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const all: [string, GameMap][] = [...Object.entries(MAPS), ...["arena", "parkour", "yard"].map((id): [string, GameMap] => [id, readMap(JSON.parse(texts.get(`maps/${id}.json`)!))])];
const run = (g: Game, seconds: number, input: Partial<Input> = {}) => { for (let t = 0; t < seconds && !g.over; t += LOOP.step) g.step(LOOP.step, { ...idle, ...input }); };
/** Flies in a straight line to a place. */
const flyTo = (g: Game, x: number, y: number, z: number) => {
  for (let i = 0; i < 120 * 60; i++) {
    const p = g.player.pos, dx = x - p.x, dy = y - p.y, dz = z - p.z, flat = Math.hypot(dx, dz);
    if (Math.hypot(flat, dy) < 1) return;
    g.step(LOOP.step, { ...idle, forward: 1, sprint: Math.hypot(flat, dy) > 15, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, flat) });
  }
  assert.fail(`never got to ${x}, ${y}, ${z}`);
};
const state = (g: Game) => JSON.stringify([g.checkpoint, [...g.cleared], g.fight?.area.id, g.fight?.wave, g.area?.id, g.deaths, g.enemies.length, g.enemiesLeft, g.bomb.state, g.bomb.left, g.laser.state, g.map.gates.map((d) => g.isClosed(d.id))]);

test("you fly where you look, up with jump and down with slide, and faster with sprint", () => {
  const g = new Game(MAPS.spire, "explore"), fly = new Fly();
  let down = false;
  assert.ok(fly.start(g, () => down));
  const go = (input: Partial<Input>) => { const { x, y, z } = g.player.pos; run(g, 1, input); return { x: g.player.pos.x - x, y: g.player.pos.y - y, z: g.player.pos.z - z }; };
  const up = go({ glide: true });
  assert.ok(up.y > 8 && Math.abs(up.x) + Math.abs(up.z) < 0.01);
  run(g, 1);
  assert.ok(Math.abs(go({}).y) < 0.01, "and you stay in the air");
  const ahead = go({ forward: 1, pitch: 0.5 });
  assert.ok(ahead.z < -8 && ahead.y > 4);
  run(g, 1);
  assert.ok(go({ forward: 1, sprint: true }).z < -30);
  run(g, 1);
  down = true;
  assert.ok(go({}).y < -8);
});

for (const [id, map] of all) {
  test(`${id}: flying through the whole map changes nothing in the mission, and you land safely anywhere`, () => {
    for (const mode of map.test ? ["explore"] as const : ["mission", "explore"] as const) {
      const g = new Game(map, mode, seeded(5)), fly = new Fly();
      run(g, 0.5);
      fly.start(g, () => false);
      const before = state(g);
      for (const c of [...map.checkpoints, ...map.platforms.slice(-3).map((d) => ({ x: d.x0, y: d.top - 3, z: d.z0 }))]) flyTo(g, c.x, c.y, c.z);
      flyTo(g, 500, -60, 300);
      run(g, 7);
      assert.equal(state(g), before, mode);
      fly.stop();
      assert.ok(!Object.hasOwn(g, "followPlayer") && !Object.hasOwn(g.player, "update") && !g.peace, "all parts are back");
    }
    // From everywhere: in the air, in walls, under the floor and far outside.
    const dice = seeded(11), xs = map.platforms.flatMap((d) => [d.x0, d.x1]), zs = map.platforms.flatMap((d) => [d.z0, d.z1]), ys = map.platforms.map((d) => d.top);
    const any = (list: number[], more: number) => { const a = Math.min(...list) - more, b = Math.max(...list) + more; return a + (b - a) * dice(); };
    for (let n = 0; n < 60; n++) {
      const g = new Game(map, "explore"), fly = new Fly(), at = { x: any(xs, 25), y: any(ys, 20), z: any(zs, 25) };
      fly.start(g, () => false);
      fly["move"] = (p) => { Object.assign(p, at); };
      run(g, 0.05);
      fly.stop();
      const where = `${id} from ${[at.x, at.y, at.z].map((v) => v.toFixed(1))} to ${[g.player.pos.x, g.player.pos.y, g.player.pos.z].map((v) => v.toFixed(1))}`;
      assert.ok(!g.player.overlaps(), `${where}: free`);
      run(g, 6);
      assert.ok(g.deaths === 0 && g.player.grounded && g.outOfBounds === 0, `${where}: stands at ${g.player.pos.y.toFixed(1)}`);
    }
  });
}

test("a fight waits while you fly: nobody hurts you, no wave comes and no robot moves, and it goes on after you land", () => {
  const g = new Game(MAPS.spire, "mission", seeded(3)), fly = new Fly();
  jump(g, 1);
  run(g, 4);
  assert.ok(g.fight && g.enemies.length);
  g.health = HEALTH.max;
  fly.start(g, () => false);
  const before = state(g), health = g.health;
  flyTo(g, 0, 90, 0);
  run(g, 20);
  g.hurtPlayer(50, { x: 0, y: 0, z: 0 });
  assert.equal(state(g), before);
  assert.ok(g.health >= health && g.down === 0);
  const { bounds: b } = g.fight.area;
  flyTo(g, (b.x0 + b.x1) / 2, b.top + 6, (b.z0 + b.z1) / 2);
  fly.stop();
  run(g, 20);
  assert.ok(g.deaths > 0 || g.shield + g.health < HEALTH.max, "they attack again");
});

test("the cheat keys work while you fly, also for a bomb and the tower", () => {
  for (const [id, map] of Object.entries(MAPS)) map.areas.forEach((a, i) => {
    const g = new Game(map, "mission", seeded(3)), fly = new Fly();
    jump(g, i + 1);
    const { bounds: b } = a;
    g.player.teleport({ x: (b.x0 + b.x1) / 2, y: g.player.pos.y, z: (b.z0 + b.z1) / 2 });
    run(g, 0.1);
    if (g.area !== a) return;
    assert.ok(fly.start(g, () => false), `${id} ${a.id}`);
    clear(g);
    run(g, 12);
    assert.ok(g.cleared.has(a.id) || g.over, `${id} ${a.id}`);
  });
});
