import test from "node:test";
import assert from "node:assert/strict";
import { LOOP } from "../src/config.ts";
import { Game, type Input } from "../src/game.ts";
import { readMap, readObjects, type GameMap } from "../src/map.ts";
import { parseAll, readTexts } from "../tools/content.ts";
import { idle } from "./pilot.ts";

// All authored objects, also those on no shipped map, and a slab that goes up and down, which only this test has.
const objects = parseAll(readTexts()).content.objects, slab = objects.ferrySlab;
const move = (at: number, y: number) => ({ at, move: [0, y, 0] as [number, number, number] });
readObjects({ ...objects, testLift: { ...slab, id: "testLift", clips: { idle: { length: 7, tracks: { slab: [move(0, 0), move(3.5, 6), move(7, 0)] } } } } });

/** A floor in the deep with one thing that moves beside it. */
const with_ = (object: string, more = {}): GameMap => readMap({
  id: "t", order: 0, name: "T", test: true, spawn: { x: 0, y: 0, z: 0, yaw: 0 }, fall: { below: 30, damagePct: 0 }, checkpoints: [{ id: "a", x: 0, y: 0, z: 0, yaw: 0 }],
  platforms: [{ id: "a", x0: -3, x1: 3, z0: -3, z1: 3, top: 0 }], areas: [], climbDrones: [], grass: [],
  blocks: [{ id: "floor", x: 0, y: -0.5, z: 0, w: 6, h: 1, d: 6, role: "base", solid: true }], objects: [{ object, x: 0, y: 0, z: -20, ahead: 0, ...more }],
});
const run = (g: Game, seconds: number, input: Partial<Input> = {}, each = () => {}) => { for (let i = 0; i < seconds / LOOP.step; i++) { g.step(LOOP.step, { ...idle, ...input }); each(); } };
const on = (g: Game, i = 0) => { const b = g.carriers.list[i].box; g.player.teleport({ x: (b.minX + b.maxX) / 2, y: b.maxY + 0.01, z: (b.minZ + b.maxZ) / 2 }); };
const middle = (g: Game, i = 0) => { const b = g.carriers.list[i].box; return { x: (b.minX + b.maxX) / 2, y: b.maxY, z: (b.minZ + b.maxZ) / 2 }; };

test("a drifting slab takes you along, all the way there and back", () => {
  for (const rot of [undefined, [0, 90, 0]]) {
    const g = new Game(with_("ferrySlab", { rot }), "explore"), way: number[] = [];
    on(g);
    run(g, 0.2);
    const p = g.player.pos, m = middle(g), dx = p.x - m.x, dz = p.z - m.z;
    run(g, 14, {}, () => { assert.ok(g.player.grounded); way.push(rot ? g.player.pos.z : g.player.pos.x); });
    const end = middle(g);
    assert.ok(Math.hypot(g.player.pos.x - end.x - dx, g.player.pos.z - end.z - dz) < 0.05, "it kept its place on the slab");
    assert.ok(Math.max(...way) - Math.min(...way) > 9.5);
    assert.equal(g.deck.id, "a", "and nobody put it back on the floor");
  }
});

test("a lift goes up and down with you, and you stay on your feet", () => {
  const g = new Game(with_("testLift"), "explore");
  let high = 0;
  on(g);
  run(g, 0.2);
  run(g, 14, {}, () => { assert.ok(g.player.grounded); assert.ok(Math.abs(g.player.pos.y - middle(g).y) < 0.01); high = Math.max(high, g.player.pos.y); });
  assert.ok(high > 5.9);
});

test("a jump keeps the speed of the slab, so you land on it again", () => {
  const g = new Game(with_("ferrySlab"), "explore");
  on(g);
  run(g, 2);
  g.step(LOOP.step, { ...idle, jump: true });
  assert.ok(!g.player.grounded && Math.abs(g.player.vel.x) > 1);
  run(g, 1);
  assert.ok(g.player.grounded && Math.abs(g.player.pos.y - middle(g).y) < 0.01);
});

test("a cooling module slides horizontally out of the wall and carries the player", () => {
  const g = new Game(with_("coolingModule"), "explore"), xs: number[] = [];
  on(g);
  run(g, 0.2);
  run(g, 8.5, {}, () => { assert.ok(g.player.grounded); xs.push(g.player.pos.x); });
  assert.ok(Math.max(...xs) - Math.min(...xs) > 6.5, `cooling module extended and retracted cleanly (${(Math.max(...xs) - Math.min(...xs)).toFixed(2)}m)`);
});

test("a slab pushes you aside, and never ends up inside you", () => {
  const g = new Game(with_("ferrySlab", { x: 0, y: 1, z: 0 }), "explore");
  g.player.teleport({ x: 0, y: 0, z: 0 });
  run(g, 10, {}, () => assert.ok(!g.player.overlaps()));
});
