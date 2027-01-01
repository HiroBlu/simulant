import test from "node:test";
import assert from "node:assert/strict";
import { LOOP } from "../src/config.ts";
import type { Vec } from "../src/body.ts";
import { Game, type Input } from "../src/game.ts";
import { MAPS, readMap, readObjects, type GameMap } from "../src/map.ts";
import { parseAll, readTexts } from "../tools/content.ts";
import { Hopper } from "./falls-way.ts";
import { idle, runWalls } from "./pilot.ts";

const { content } = parseAll(readTexts());
readObjects(content.objects);
const map: GameMap = readMap(content.maps.parkour), dt = LOOP.step;

/** The way through: the walls to run along, each with where to jump off it, and the floor to land on. A number is a slab that moves. */
type Leg = { walls?: [at: number, until: number][]; to: string | number };
const WAY: Leg[] = [
  { walls: [[4, -32]], to: "left and right" },
  { walls: [[3, -69]], to: "pad.1" }, { walls: [[-7, -103]], to: "left" }, { walls: [[-23, -138]], to: "pad.2" }, { to: 0 }, { to: "pad.3" },
  { walls: [[7, -198]], to: "right" }, { walls: [[23, -233]], to: "pad.4" }, { walls: [[13, -263]], to: "up and down" },
  { walls: [[3.6, -299], [-3.6, -316]], to: "pad.5" }, { to: "stone.1" }, { to: "stone.2" }, { to: "top" }, { to: 1 },
  { walls: [[-4, -403]], to: "low" }, { walls: [[4, -440]], to: "gate" },
];
const floor = (id: string) => map.platforms.find((d) => d.id === id)!;

/** Plays the course the way a player would who knows it. `early` is how many metres sooner it jumps off each wall. */
function play(early = 0) {
  const g = new Game(map, "explore"), hop = new Hopper(g), seen: string[] = [], { player } = g, still = { x: 0, y: 0, z: 0 };
  const path: Vec[] = [];
  let stood = 0;
  const step = (input: Partial<Input>) => {
    hop.tick(dt);
    g.step(dt, { ...idle, ...input });
    path.push({ ...player.pos });
    if (Math.hypot(player.vel.x, player.vel.z) < 2) stood += dt;
    for (const e of g.events.splice(0)) seen.push(e.type);
  };
  WAY.forEach(({ walls, to }, i) => {
    const there = () => player.grounded && (typeof to === "number" ? hop.on(to) : g.deck.id === to), from = path.length;
    while (!there()) {
      assert.ok(path.length - from < 14 / dt && !seen.includes("fell"), `leg ${i} to ${to}: at ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}`);
      if (typeof to === "number") { const [at, speed] = hop.slab(to, dt); const way = hop.to(at, speed, dt, true); step(player.grounded && !way.jump && player.pos.z > g.deck.z0 + 1 ? { forward: 1, sprint: true } : way); continue; }
      const d = floor(to), x = (d.x0 + d.x1) / 2, z = walls ? (d.z0 + d.z1) / 2 : d.z1 - Math.min(2.5, (d.z1 - d.z0) / 2);
      const slab = WAY[i - 1]?.to;
      if (walls && typeof slab === "number" && player.grounded) {
        // Rides to the far end, then over its edge beside the wall.
        const [at] = hop.slab(slab, dt), side = walls[0][0] + 0.6;
        step(at.z > -382 ? {} : { forward: 1, sprint: true, yaw: Math.atan2(player.pos.x - side, 7), jump: player.pos.z < at.z - 1.2 });
      } else if (walls) step(runWalls(g, walls.map(([at, until]) => [at, until + early]), [x, z]));
      // Up to the edge first, then over. On a slab that moves it waits until the floor is close.
      else { const way = hop.to({ x, y: d.top, z }, still, dt, true); step(player.grounded && !way.jump && typeof WAY[i - 1]?.to !== "number" ? { forward: 1, sprint: true, yaw: way.yaw } : way); }
    }
  });
  while (!g.over && path.length < 200 / dt) step({ forward: 1, sprint: true, yaw: Math.atan2(player.pos.x, player.pos.z + 460) });
  return { g, seen, path, stood };
}

test("the whole course can be run, whether you jump off the walls late or early", () => {
  for (const early of [0, 2, 4]) {
    const { g, seen, stood } = play(early);
    assert.equal(g.over, "won");
    assert.equal(g.deaths, 0);
    assert.ok(seen.filter((e) => e === "wallRun").length >= 11, "over every wall");
    if (process.env.TELL) console.log(`${early} m early: ${g.time.toFixed(1)} s, of which ${stood.toFixed(1)} s nearly still`);
  }
});

test("it swings left and right on one level, then goes up, down and back to level, and meets the middle in between", () => {
  const { path } = play(), at = (z: number) => path.find((p) => p.z <= z)!, { max, min } = Math;
  const swing = path.filter((p) => p.z < -54 && p.z > -271), wave = path.filter((p) => p.z < -284 && p.z > -450);
  assert.ok(min(...swing.map((p) => p.x)) < -15 && max(...swing.map((p) => p.x)) > 15, "out to both sides");
  assert.ok(swing.findIndex((p) => p.x < -15) < swing.findIndex((p) => p.x > 15), "left first");
  assert.ok(max(...wave.map((p) => p.y)) > 12 && min(...wave.map((p) => p.y)) < -3.9, "up and down");
  assert.ok(wave.findIndex((p) => p.y > 12) < wave.findIndex((p) => p.y < -3.9), "up first");
  for (const z of [-48, -278, -362, -420, -454]) assert.ok(Math.abs(at(z).x) < 6, `in the middle at ${z}`);
  assert.deepEqual(["start", "gate"].map((id) => floor(id).top), [0, 0], "it ends on the level of the start");
  assert.ok(map.objects.every((o) => !["wheelSlab", "liftSlab"].includes(o.object.file.id)));
});

test("a fall puts you back at the last checkpoint at once, without dying", () => {
  const g = new Game(map, "explore"), seen: string[] = [], step = (input: Partial<Input>) => { g.step(dt, { ...idle, ...input }); for (const e of g.events.splice(0)) seen.push(e.type); };
  g.player.teleport({ x: 0, y: 1, z: -44 });
  for (let n = 0; n < 30; n++) step({});
  assert.equal(g.home.id, "left and right");
  g.player.teleport({ x: 8, y: 2, z: -60 });
  for (let n = 0; n < 240 && !seen.includes("fell"); n++) step({});
  assert.deepEqual([g.player.pos.x, g.player.pos.y, g.player.pos.z], [g.home.x, g.home.y, g.home.z]);
  assert.ok(!seen.includes("lost") && g.down === 0 && g.health === 100);
  assert.equal(g.deaths, 1);
  for (let n = 0; n < 60; n++) step({ forward: 1 });
  assert.ok(g.player.grounded && g.player.pos.z < g.home.z - 1, "and you can run on");
});

test("the course is a test map, outside the missions", () => {
  assert.ok(map.test && !("parkour" in MAPS));
  for (const c of map.checkpoints) assert.ok(map.platforms.some((d) => d.id === c.id && Math.abs(d.top - c.y) < 0.01), c.id);
});
