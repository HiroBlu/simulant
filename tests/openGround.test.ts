import test from "node:test";
import assert from "node:assert/strict";
import { HEALTH, LOOP } from "../src/config.ts";
import { Game, type Input } from "../src/game.ts";
import { MAPS } from "../src/map.ts";
import { canSee, castWalls, unit } from "../src/ray.ts";
import { idle } from "./pilot.ts";

// Maps with hills: the ground stops whatever a wall stops, and nobody turns up beside the player out of nowhere.

const JUNGLE = MAPS.jungle, DUNES = MAPS.dunes;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (g: Game, seconds: number, input: Partial<Input> = {}, each = () => {}) => {
  for (let i = 0; i < seconds / LOOP.step; i++) {
    g.health = HEALTH.max;
    g.step(LOOP.step, { ...idle, ...input });
    g.events.length = 0;
    each();
  }
};

test("the ground stops shots and sight, but only from above", () => {
  const g = new Game(JUNGLE, "explore", seeded(1)), h = (x: number, z: number) => g.ground!(x, z);
  const at = { x: 10, y: h(10, 200) + 3, z: 200 }, d = castWalls(at, { x: 0, y: -1, z: 0 }, 50, g.walls);
  assert.ok(Math.abs(d - 3) < 0.02, `${d}`);
  // From the trail at the bottom through the mountain to the summit.
  assert.equal(canSee({ x: 0, y: 2, z: 260 }, { x: 0, y: 49, z: -290 }, g.walls), false);
  const up = unit({ x: 0, y: 1, z: 0.1 });
  assert.equal(castWalls({ x: at.x, y: h(at.x, 200) - 2, z: 200 }, up, 30, Object.assign([], { ground: g.ground })), 30);
});

test("a destroyed robot falls apart and its pieces stay on the slope", () => {
  for (const [map, x, z] of [[JUNGLE, 16, 185], [DUNES, 0, 200]] as const) {
    const g = new Game(map, "explore", seeded(3)), y = g.ground!(x, z);
    g.player.teleport({ x, y, z: z + 8 });
    g.player.pos.y = g.ground!(x, z + 8);
    const e = g.place("trooper", { x, y, z });
    run(g, 3);
    g.damageEnemy(e, 10000, "body", e.pos);
    run(g, 7);
    const [w] = g.wrecks.list;
    assert.ok(w.pieces.length > 3 && w.resting);
    for (const p of w.pieces) assert.ok(Math.abs(p.pos.y - g.ground!(p.pos.x, p.pos.z)) < 1.5, `${p.name} lies on the ground`);
  }
});

test("drones stay clear of the hills", () => {
  const g = new Game(JUNGLE, "mission", seeded(5));
  g.cleared.add("jungleGlade");
  g.player.teleport({ x: 20, y: g.ground!(20, 40), z: 40 });
  run(g, 1);
  for (let i = 0; i < 4; i++) g.place("drone", { x: 8 + i * 6, y: g.ground!(8 + i * 6, 10) + 4, z: 10 });
  let low = 0, n = 0;
  run(g, 25, {}, () => { for (const e of g.enemies) if (e.def.fly && e.presence === 1) { n++; if (e.pos.y - g.ground!(e.pos.x, e.pos.z) < 1.4) low++; } });
  assert.ok(n > 1000);
  assert.ok(low / n < 0.02, `${low} of ${n} close to the ground`);
});

test("between the fights nobody teleports to the player on open ground", () => {
  const g = new Game(JUNGLE, "mission", seeded(9));
  g.cleared.add("jungleGlade");
  g.player.teleport({ x: 18, y: g.ground!(18, 40), z: 40 });
  run(g, 0.5);
  assert.ok(g.enemies.length > 0);
  g.player.teleport({ x: 24, y: 10, z: 120 });
  const last = new Map(g.enemies.map((e) => [e, { ...e.pos }]));
  run(g, 25, {}, () => { for (const e of g.enemies) {
    const p = last.get(e);
    if (p) assert.ok(Math.hypot(p.x - e.pos.x, p.z - e.pos.z) < 1, "it walks or flies");
    last.set(e, { ...e.pos });
  } });
});

const tower = () => {
  const g = new Game(DUNES, "mission", seeded(21));
  for (const id of ["mirrorField", "innerRing"]) g.cleared.add(id);
  for (const id of ["plant.inner", "control.south"]) g.setGate(id, false);
  g.player.teleport({ x: 0, y: 0.1, z: -163 });
  run(g, 0.2);
  run(g, 2, { use: true });
  assert.equal(g.laser.controlling, true);
  return g;
};

test("nobody gets into the control room by teleport, however often the barrier breaks", () => {
  const g = tower();
  for (let round = 0; round < 3; round++) {
    run(g, 15, {}, () => { for (const e of g.enemies) assert.ok(!g.laser.inRoom(e.pos.x, e.pos.z, 0) || e.pos.y > 8.9, `${e.kind} in the sealed room`); });
    // Broken by stray shots alone, which used to leave a dead barrier in place.
    g.laser.absorbDamage(1e6);
    run(g, 0.1);
    assert.equal(g.laser.controlling, false);
    const last = new Map(g.enemies.map((e) => [e, { ...e.pos }]));
    run(g, 13, {}, () => { for (const e of g.enemies) {
      const p = last.get(e), jumped = !p || Math.hypot(p.x - e.pos.x, p.z - e.pos.z) > 2;
      if (jumped) assert.ok(!g.laser.inRoom(e.pos.x, e.pos.z, 0), `${e.kind} appeared inside`);
      last.set(e, { ...e.pos });
    } });
    g.player.teleport({ x: 0, y: 0.1, z: -163 });
    run(g, 0.1);
    run(g, 0.1, { use: true });
    assert.equal(g.laser.controlling, true, "sealed again");
    g.endHelp();
  }
});

test("the player's own guns break a panel into pieces that stay on the ground and count", () => {
  const g = new Game(DUNES, "explore", seeded(2)), m = DUNES.objects.find((o) => o.object.file.id === "heliostat")!;
  const at = { x: m.at.x, y: m.at.y + 4.27, z: m.at.z }, eye = { x: at.x + 1, y: at.y + 14, z: at.z + 2 };
  const dir = unit({ x: at.x - eye.x, y: at.y - eye.y, z: at.z - eye.z });
  assert.equal(g.laser.shot(eye, { x: -dir.x, y: -dir.y, z: -dir.z }, 100, 200), false, "the other way");
  assert.equal(g.laser.shot(eye, dir, 100, 20), true);
  assert.equal(g.laser.destroyed, 0, "one weak shot only scratches it");
  g.laser.shot(eye, dir, 100, 40);
  assert.equal(g.laser.destroyed, 1);
  assert.ok(g.laser.isBroken(m.name));
  assert.ok(g.laser.shards.length >= 20, `${g.laser.shards.length} pieces`);
  run(g, 5);
  for (const s of g.laser.shards) {
    assert.ok(s.resting);
    assert.ok(Math.abs(s.pos.y - g.ground!(s.pos.x, s.pos.z)) < 0.15);
  }
});

test("a wave at the dish waits for the one before it, and you get time to breathe", () => {
  const g = new Game(JUNGLE, "mission", seeded(12));
  for (const id of ["jungleGlade", "jungleRidge"]) g.cleared.add(id);
  // Someone from the trail who never came along.
  g.player.teleport({ x: 0, y: 48, z: -286.5 });
  run(g, 0.2);
  g.place("trooper", { x: -10, y: g.ground!(-10, -160), z: -160 });
  run(g, 2.6, { use: true });
  assert.equal(g.bomb.state, "planted");
  run(g, 3);
  assert.equal(g.enemiesLeft, 5, "only the first wave");
  run(g, 10);
  assert.equal(g.enemiesLeft, 5);
  g.endHelp();
  run(g, 4);
  assert.equal(g.enemiesLeft, 0, "a pause");
  run(g, 3);
  assert.equal(g.enemiesLeft, 5, "then the second");
});
