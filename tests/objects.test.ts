import { test } from "node:test";
import assert from "node:assert/strict";
import { Matrix4, Quaternion, Vector3 } from "three";
import { Game } from "../src/game.ts";
import { MAPS, OBJECTS, readMap, readObjects, SPIRE, type GameMap } from "../src/map.ts";
import { MapObject, OBJECT_CLASSES, Placed, type ObjectFile, type Placement } from "../src/objects.ts";
import { surfaceAt } from "../src/audio.ts";
import { LOOP } from "../src/config.ts";
import { idle } from "./pilot.ts";
import { readTexts } from "../tools/content.ts";

readObjects(Object.fromEntries([...readTexts()].filter(([p]) => p.startsWith("objects/")).map(([p, t]) => [p.slice(8, -5), JSON.parse(t)])));
const put = (object: string, more: Partial<Placement> = {}) => new Placed({ object, x: 10, y: 2, z: -4, ...more }, OBJECTS[object], more.id ?? object);
const file = (more: Partial<ObjectFile>): ObjectFile => ({ id: "x", order: 0, name: "X", class: "wall", parts: [], solids: [], ...more });

test("a quarter turn swaps the sides of a solid box, exactly", () => {
  const [a] = put("wall", { scale: [2, 1, 1] }).blocks, [b] = put("wall", { scale: [2, 1, 1], rot: [0, 90, 0] }).blocks;
  assert.deepEqual([a.x, a.y, a.z, a.w, a.h, a.d], [10, 4, -4, 8, 4, 0.4]);
  assert.deepEqual([b.x, b.y, b.z, b.w, b.h, b.d], [10, 4, -4, 0.4, 4, 8]);
});

test("a wall at any other angle still has no holes, and stops nobody beside it", () => {
  for (const turn of [15, 45, 60, 130]) {
    const { blocks } = put("wall", { rot: [0, turn, 0], scale: [3, 1, 1] }), q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (turn * Math.PI) / 180);
    const hit = (along: number, aside: number) => { const p = new Vector3(along, 0, aside).applyQuaternion(q); return blocks.some((b) => Math.abs(p.x + 10 - b.x) <= b.w / 2 + 0.001 && Math.abs(p.z - 4 - b.z) <= b.d / 2 + 0.001); };
    for (let s = -5.7; s <= 5.7; s += 0.1) { assert.ok(hit(s, 0), `${turn}° hole at ${s}`); assert.ok(!hit(s, 1) && !hit(s, -1), `${turn}° too thick at ${s}`); }
  }
});

test("a trunk keeps its width in a bigger tree, and becomes higher", () => {
  const [b] = put("tree", { scale: [1.5, 1.5, 1.5], rot: [0, 53, 0] }).blocks;
  assert.deepEqual([b.w, b.h, b.d], [0.4, 4.95, 0.4]);
});

test("every wind turbine faces sideways and turns about a level axis", () => {
  for (const id of ["windTurbine", "shortTurbine"]) assert.equal(OBJECTS[id].file.joints!.rotor.axis, "z");
  const up = SPIRE.objects.filter((o) => /Turbine/.test(o.at.object)).map((o) => Math.abs(new Vector3(0, 0, 1).applyQuaternion(o.turned).y));
  assert.equal(up.length, 4);
  assert.ok(up.every((y) => y < 0.01));
});

test("joints take along what hangs from them, and closed doors stand still", () => {
  const o = new MapObject(file({ joints: { arm: { at: [0, 0, 0], spin: 90, axis: "z" }, hand: { parent: "arm", at: [1, 0, 0] }, still: { at: [0, 0, 0] } } })), out = new Map<string, Matrix4>();
  assert.deepEqual([...o.moving].sort(), ["arm", "hand"]);
  o.pose({ object: "x", x: 0, y: 0, z: 0 }, new Quaternion(), 1, 0, out);
  const p = new Vector3(1, 0, 0).applyMatrix4(out.get("hand")!);
  assert.ok(Math.abs(p.x) < 1e-6 && Math.abs(p.y - 1) < 1e-6);
  const door = put("door");
  door.object.pose(door.at, door.turned, 3, 0, out);
  assert.ok(new Vector3(0, 4, 0).applyMatrix4(out.get("panel")!).distanceTo(new Vector3(0, 4, 0)) < 1e-6);
  door.object.pose(door.at, door.turned, 3, 1, out);
  assert.ok(new Vector3(0, 4, 0).applyMatrix4(out.get("panel")!).y < 0.01);
});

test("trees lean with the wind of the map, whichever way they stand", () => {
  const top = (turn: number) => { const p = put("tree", { rot: [0, turn, 0] }), out = new Map<string, Matrix4>(); p.object.pose(p.at, p.turned, 1.5, 0, out); return new Vector3(0, 5, 0).applyMatrix4(out.get("trunk")!).applyMatrix4(p.matrix); };
  assert.ok(top(0).distanceTo(top(140)) < 1e-6);
});

test("a map can be made of objects alone, and a fight can shut its doors", () => {
  const yard = JSON.parse(readTexts().get("maps/yard.json")!), map: GameMap = readMap(yard), g = new Game(map, "explore");
  assert.equal(yard.blocks.length, 0);
  assert.ok(map.gates.length > 0 && map.grass.length > 0 && map.machines.length > 0);
  const { id } = map.gates[0];
  assert.equal(g.isClosed(id), false);
  g.setGate(id, true);
  assert.equal(g.isClosed(id), true);
  for (let i = 0; i < 60; i++) g.step(LOOP.step, idle);
  assert.ok(Math.abs(g.player.pos.y - yard.spawn.y) < 0.2, `stands at ${g.player.pos.y}`);
  assert.ok(!("yard" in MAPS), "test maps are never published");
});

test("the object yard has things of every class, and a field of each surface to walk on", () => {
  const map = readMap(JSON.parse(readTexts().get("maps/yard.json")!)), named = map.objects.filter((o) => o.at.plate);
  assert.deepEqual([...new Set(named.map((o) => o.object.file.class))].sort(), [...OBJECT_CLASSES].sort());
  const fields = named.filter((o) => o.at.z === 0).map((o) => surfaceAt({ x: o.at.x + 1, y: 0, z: 1 }, map));
  assert.deepEqual(fields.sort(), ["Glass", "Grass", "Metal", "Plastic", "Sand", "Snow", "Stone"]);
  // Doors start open, and what can be blown up still stands.
  const g = new Game(map, "explore");
  for (const o of map.objects) if (o.gate) assert.equal(g.isClosed(o.name), o.object.file.class !== "door", o.name);
});

test("every object is in the yard, and you can't walk through dunes and ruins", () => {
  const files = [...readTexts()], map = readMap(JSON.parse(readTexts().get("maps/yard.json")!)), here = new Set(map.objects.map((o) => o.object.file.id));
  assert.deepEqual(files.map(([p]) => /^objects\/(.+)\.json$/.exec(p)?.[1]).filter((id) => id && !id.startsWith("title") && !here.has(id)), []);
  for (const id of ["duneMound", "ruinArch", "ruinPillar", "ruinWall"]) {
    const { at, blocks } = map.objects.find((o) => o.object.file.id === id)!, g = new Game(map, "explore"), x = blocks[0].x, front = Math.max(...blocks.map((b) => b.z + b.d / 2));
    g.player.teleport({ x, y: 0, z: front + 2 });
    for (let t = 0; t < 1; t += LOOP.step) g.step(LOOP.step, { ...idle, forward: 1 });
    const { pos } = g.player;
    assert.ok(pos.z > at.z - 20 && (id === "duneMound" ? pos.y > 0.5 : pos.z > blocks[0].z), `${id}: stopped or on top, at ${pos.y}, ${pos.z}`);
  }
});
