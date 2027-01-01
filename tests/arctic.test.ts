import { hexGrid } from "../src/hexRoom.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { Sound, surfaceAt } from "../src/audio.ts";
import { HEALTH, LOOP } from "../src/config.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import { MAPS, over, toBox, type Area } from "../src/map.ts";
import { ENEMIES } from "../src/models.ts";
import { FlowField } from "../src/nav.ts";
import type { Mixer } from "../src/sound/mixer.ts";
import { castWalls } from "../src/ray.ts";
import { terrainHeight } from "../src/terrain.ts";
import { idle } from "./pilot.ts";

const MAP = MAPS.arctic, area = (id: string) => MAP.areas.find((a) => a.id === id)!;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const felled = (g: Game) => { for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) { e.shield = 0; e.invulnerable = 0; g.damageEnemy(e, 1500, "body", e.pos); } };

/** Plays on for a while. Robots fall as soon as they stand, unless `kill` is off. */
const run = (g: Game, seconds: number, input: Partial<Input> = {}, { kill = true, until = () => false as boolean } = {}) => {
  const seen: GameEvent[] = [];
  for (let i = 0; i < seconds / LOOP.step && !g.over && !until(); i++) {
    g.health = HEALTH.max;
    g.step(LOOP.step, { ...idle, ...input });
    if (kill) felled(g);
    seen.push(...g.events.splice(0));
  }
  return seen;
};
const walk = (g: Game, x: number, z: number, seconds = 40) => {
  const near = () => Math.hypot(x - g.player.pos.x, z - g.player.pos.z) < 1.2;
  for (let i = 0; i < seconds / LOOP.step && !near() && !g.over; i++) {
    const p = g.player.pos;
    run(g, LOOP.step, { forward: 1, sprint: true, yaw: Math.atan2(p.x - x, p.z - z) });
  }
  assert.ok(near(), `reaches ${x}, ${z} and not only ${g.player.pos.x.toFixed(1)}, ${g.player.pos.y.toFixed(1)}, ${g.player.pos.z.toFixed(1)}`);
};
const racksOf = (a: Area) => MAP.objects.filter((o) => o.object.file.id === a.racks!.object && over(a.bounds, o.at.x, o.at.z));
/** Everything that must go in a fight: racks, and in the backups the small robots and their boxes too. */
const targets = (g: Game, a: Area) => g.racks.list.filter((r) => r.area === a.id);
const wreck = (g: Game, a: Area) => { for (const r of targets(g, a)) g.glass.blast(r.at, r.servers.length ? 1.7 : 0.1, 5000); };
/** What counts in a rack: each server, or the thing itself. */
const worth = (g: Game, a: Area) => targets(g, a).reduce((n, r) => n + (r.servers.length || 1), 0);

test("The Arctic can be played from the snowstorm to the last Sentry", () => {
  const g = new Game(MAP, "mission", seeded(5)), won = (id: string) => () => g.cleared.has(id);
  for (const gate of ["cave.mouth", "data.gate", "servers.out", "backups.out"]) assert.ok(g.isClosed(gate), `${gate} is shut at first`);
  walk(g, 0, 148);
  assert.equal(g.fight?.area.id, "surface");
  run(g, 60, {}, { until: won("surface") });
  assert.ok(!g.isClosed("cave.mouth"), "the cave opens");
  walk(g, 6, 131); walk(g, 11, 125); walk(g, 11, 100); walk(g, 0, 90); walk(g, 0, 50); walk(g, 3, 33); walk(g, 7, 20); walk(g, 14, 10); walk(g, 14, -26);
  assert.equal(g.fight?.area.id, "cavern");
  assert.ok(g.player.pos.y < -11, "deep under the ice");
  run(g, 60, {}, { until: won("cavern") });
  assert.ok(!g.isClosed("data.gate"), "the gate opens");
  walk(g, 6, -47); walk(g, 6, -55); walk(g, 6, -68); walk(g, 0, -72); walk(g, 0, -96);
  assert.equal(g.fight?.area.id, "servers");
  assert.ok(g.isClosed("servers.in"), "the door shuts behind you");

  // Killing everyone is not enough, and neither is destroying the servers.
  run(g, 40);
  assert.ok(!g.cleared.has("servers") && g.isClosed("servers.out"));
  const all = racksOf(area("servers"));
  assert.ok(all.length >= 24, `${all.length} servers`);
  wreck(g, area("servers"));
  assert.ok(all.every((r) => g.racks.isBroken(r.name)) && g.racks.list.filter((r) => r.area === "servers").every((r) => r.servers.every((s) => [2, 4, 6].includes(s.pieces.length))), "they break into pieces");
  run(g, 60, {}, { until: won("servers") });
  assert.ok(!g.isClosed("servers.out"));

  // Straight along the walkway.
  walk(g, 0, -156); walk(g, 0, -186);
  assert.ok(Math.abs(g.player.pos.y + 20) < 0.1, "down the stairs");
  walk(g, 0, -195);
  assert.equal(g.fight?.area.id, "backups");
  const seen = run(g, 6, {}, { kill: false });
  assert.ok(seen.filter((e) => e.type === "teleport" && e.kind === "brute").length >= 2, "heavy robots defend the backups");
  wreck(g, area("backups"));
  run(g, 90, {}, { until: won("backups") });
  walk(g, 4, -198); walk(g, 4, -240); walk(g, 0, -246); walk(g, 0, -264); walk(g, 0, -272);
  assert.equal(g.fight?.area.id, "dome");
  run(g, 6, {}, { kill: false });
  assert.equal(g.boss?.kind, "titan");
  run(g, 60);
  assert.equal(g.over, "won");
});

test("Racks can't be destroyed before their fight, come back after a death, and stay down once it is won", () => {
  const g = new Game(MAP, "mission", seeded(3)), servers = area("servers");
  g.cleared.add("surface").add("cavern");
  wreck(g, servers);
  assert.ok(!racksOf(servers).some((r) => g.racks.isBroken(r.name)));
  g.player.teleport({ x: 0, y: -12, z: -98 });
  run(g, 1);
  assert.equal(g.fight?.area.id, "servers");
  const first = racksOf(servers)[0], from = { x: first.at.x, y: first.at.y + 1.5, z: first.at.z + 5.5 };
  const all = g.racks.list.find((r) => r.name === first.name)!.servers, need = Math.ceil(worth(g, servers) * 0.9);
  all.forEach((s, i) => {
    const shoot = () => g.glass.shot({ ...from, y: s.pos.y }, { x: 0, y: 0, z: -1 }, 5.5 - 1.15, 1);
    assert.ok(shoot() && s.off, "one bullet destroys a server, however weak");
    assert.equal(g.racks.task!.left, need - i - 1);
    assert.ok(!shoot(), "and it counts once");
    assert.equal(g.racks.task!.left, need - i - 1);
  });
  assert.ok(g.racks.isBroken(first.name));
  g.hurtPlayer(9999, from);
  for (let i = 0; i < 20 / LOOP.step && (g.down || g.rising || !i); i++) g.step(LOOP.step, idle);
  assert.ok(!g.racks.isBroken(first.name), "the fight starts over");
});

test("Every robot of the Arctic has room where it appears", () => {
  for (const a of MAP.areas) {
    const walls = [...MAP.blocks.filter((b) => b.solid).map(toBox)], flow = new FlowField(walls, a.bounds, 0.95), start = MAP.checkpoints.find((c) => c.id === a.id)!;
    const floor = (x: number, z: number) => Math.max(terrainHeight(MAP.terrain!, x, z), a.bounds.top === 0 ? -9 : a.bounds.top);
    flow.aim({ x: start.x, y: start.y, z: start.z - 3 });
    for (const [x, z] of a.ground) {
      assert.ok(flow.isOpen(x, z), `${a.id}: ${x}, ${z} is free`);
      assert.ok(flow.direction(x, z), `${a.id}: there is a way from ${x}, ${z}`);
    }
    for (const [x, y, z] of a.air) assert.ok(y > floor(x, z) + 2 && !walls.some((b) => x > b.minX - 0.6 && x < b.maxX + 0.6 && y > b.minY - 0.6 && y < b.maxY + 0.6 && z > b.minZ - 0.6 && z < b.maxZ + 0.6), `${a.id}: air ${x}, ${y}, ${z} is free`);
    if (a.waves?.some((w) => w.rusher || w.lurker)) assert.ok(a.climbs!.length > 3, `${a.id}: walls to climb`);
  }
});

test("The last boss is bigger than the Sentry, has colours of its own, and nothing below it that holds it up", () => {
  const { torus, titan } = ENEMIES, { r, y } = titan.hex!.rings![0]!;
  assert.ok(titan.height > torus.height * 1.4 && titan.hp > torus.hp && titan.faction !== torus.faction && !titan.lift);
  for (const [x, up, z] of titan.muzzles) assert.ok(Math.hypot(x, z) < r && up < y[1]!, "its guns are inside its shield");
});

test("The last boss teleports again and again, to places with room for it, away from the player and in sight", () => {
  const g = new Game(MAP, "mission", seeded(11)), dome = area("dome"), start = MAP.checkpoints.find((c) => c.id === "dome")!;
  for (const a of MAP.areas) if (a !== dome) g.cleared.add(a.id);
  g.player.teleport({ x: start.x, y: start.y, z: start.z - 6 });
  run(g, 5, {}, { kill: false });
  const walls = MAP.blocks.filter((b) => b.solid).map(toBox);
  let times = 0, from = { ...g.boss!.pos };
  for (let i = 0; i < 90 / LOOP.step; i++) for (const e of run(g, LOOP.step, {}, { kill: false })) {
    if (e.type !== "teleport" || e.kind !== "titan") continue;
    const { x, y, z } = e.at, p = g.player.pos;
    times++;
    assert.equal(y, from.y);
    assert.ok(Math.hypot(x - from.x, z - from.z) >= 14 && Math.hypot(x - p.x, z - p.z) >= 15, `to ${x}, ${z}`);
    assert.ok(!walls.some((b) => b.maxY > y + 0.3 && b.minY < y + 12 && x > b.minX - 4 && x < b.maxX + 4 && z > b.minZ - 4 && z < b.maxZ + 4), `${x}, ${z} is free`);
    from = { ...e.at };
  }
  assert.ok(times >= 5 && times <= 13, `${times} times in 90 s`);
});

test("You hear snow, then the cave, then the servers", () => {
  const on = (x: number, z: number, y = terrainHeight(MAP.terrain!, x, z)) => surfaceAt({ x, y, z }, MAP);
  assert.equal(on(0, 200), "Snow");
  assert.equal(on(3, -98, -12), "Metal");
  const kept: string[] = [], s = new Sound({ setRoom() {}, listen() {}, keep: (id: string) => kept.push(id), play() {}, cut() {} } as unknown as Mixer), g = new Game(MAP, "mission", seeded(2));
  const at = (x: number, y: number, z: number, a: string | null) => { kept.length = 0; g.player.teleport({ x, y, z }); g.player.grounded = true; g.area = a ? area(a) : null; s.update(g, 0, 0.1); return kept[0]; };
  assert.equal(at(0, 2, 200, null), "arcticLoop");
  assert.equal(at(0, -12, -45, "cavern"), "iceLoop");
  assert.equal(at(0, -12, -100, "servers"), "serversLoop");
});

test("90% of the servers are enough, and every backup, shelf robot and box must go", () => {
  const g = new Game(MAP, "mission", seeded(4));
  for (const [id, x, y, z, share] of [["servers", 0, -12, -98, 0.9], ["backups", 0, -20, -196, 1]] as const) {
    const a = area(id), need = Math.ceil(worth(g, a) * share);
    for (const o of MAP.areas) { if (o === a) break; g.cleared.add(o.id); }
    g.player.teleport({ x, y, z });
    run(g, 1);
    assert.equal(g.fight?.area.id, id);
    assert.equal(g.racks.task!.of, need);
    if (id === "servers") assert.ok(need === 130 && targets(g, a).every((r) => r.servers.length === 6), "servers count, and not racks");
    const all: (() => void)[] = targets(g, a).flatMap((r) => (r.servers.length ? r.servers.map((s) => () => g.glass.blast(s.pos, 0.01, 1)) : [() => g.glass.blast(r.at, 0.1, 5000)]));
    all.slice(0, need - 1).forEach((hit) => hit());
    assert.equal(g.racks.task!.left, 1);
    run(g, 60);
    assert.ok(!g.cleared.has(id), `${id}: one is missing`);
    all[need - 1]();
    run(g, 20);
    assert.ok(g.cleared.has(id), id);
  }
});

test("One hit destroys a server: no plates, no light, and broken into pieces that burn", () => {
  const g = new Game(MAP, "mission", seeded(4)), racks = g.racks.list.filter((r) => r.area === "servers");
  g.cleared.add("surface").add("cavern");
  g.player.teleport({ x: 0, y: -12, z: -98 });
  run(g, 1);
  const hit = (r: (typeof racks)[number], k: number, side: number, damage: number) => { const s = r.servers[k]; g.glass.shot({ x: s.pos.x, y: s.pos.y, z: s.pos.z + 4 * side }, { x: 0, y: 0, z: -side }, 4 - 1.15, damage); };
  for (const [i, side] of [1, -1].entries()) {
    const r = racks[i], s = r.servers[3];
    hit(r, 3, side, 1);
    assert.ok(s.off && !s.front.put && !s.back.put, "both plates come off, from whichever side you shoot");
    assert.ok(s.front.loose!.vel.z * s.back.loose!.vel.z < 0, "each to its own side");
    assert.ok([2, 4, 6].includes(s.pieces.length), `${s.pieces.length} pieces`);
    assert.ok(r.servers.every((o) => o === s || (!o.off && o.front.put && o.back.put && !o.pieces.length)) && !r.broken, "and only that server");
  }
  hit(racks[2], 2, 1, 400);
  assert.deepEqual(racks[2].servers.map((s) => s.off), [false, false, true, false, false, false], "a strong shot doesn't reach the others");
  for (const r of racks) g.glass.blast(r.at, 1.7, 5000);
  const landed = run(g, 6, {}, { kill: false }).filter((e) => e.type === "rackLand").length, all = racks.flatMap((r) => r.servers.flatMap((s) => s.pieces.map((p) => ({ p, r }))));
  const fell = all.filter(({ p }) => !p.put), servers = racks.length * 6;
  assert.ok(fell.length > servers * 0.25 && fell.length < servers * 0.55, `${fell.length} of ${servers} lost a piece`);
  assert.ok(landed > fell.length && fell.every(({ p }) => p.pos.y < -11.5 && p.loose!.resting), "those lie on the floor");
  for (const { p, r } of all) if (p.put) assert.ok(p.pos.x > r.box.minX && p.pos.x < r.box.maxX && Math.abs(p.pos.z - r.at.z) < 1.15 && p.pos.y > -11.8, "the rest stays in the rack");
});

test("Shelf robots can be shot while they work, and stop using a box that is gone", () => {
  const g = new Game(MAP, "mission", seeded(4)), a = area("backups");
  for (const id of ["surface", "cavern", "servers"]) g.cleared.add(id);
  g.player.teleport({ x: 0, y: -20, z: -196 });
  run(g, 2);
  const kinds = (k: string) => targets(g, a).filter((r) => r.kind === k), robots = kinds("robot"), boxes = kinds("machine");
  assert.deepEqual([kinds("glass").length, robots.length, boxes.length], [14, 6, 8]);
  assert.deepEqual(g.racks.task!.parts.map((p) => [p.name, p.of]), [["backups", 14], ["robots", 6], ["boxes", 8]]);
  const r = robots[0], from = { ...r.at };
  run(g, 8);
  assert.ok(Math.hypot(r.at.z - from.z, r.at.y - from.y) > 0.3, "it moves");
  for (const b of boxes) g.glass.blast(b.at, 0.1, 999);
  assert.ok(boxes.every((b) => b.broken) && robots.every((b) => b.robot!.in === undefined && b.robot!.out === undefined));
  const shelf = kinds("glass").map((x) => x.hp), nx = r.robot!.row.nx;
  run(g, 20);
  for (let i = 0; i < 4 && !r.broken; i++) g.glass.shot({ x: r.at.x + nx * 5, y: r.at.y, z: r.at.z }, { x: -nx, y: 0, z: 0 }, 5.24, 20);
  assert.ok(r.broken && g.racks.debris.length > 8, "a few bullets bring it down");
  assert.deepEqual(kinds("glass").map((x) => x.hp), shelf, "and the shelf behind it takes none of them");
});

test("Every destroyed server burns by itself, and the gas puts the fires out slowly", () => {
  const g = new Game(MAP, "mission", seeded(4)), [first, second] = g.racks.list.filter((r) => r.area === "servers").flatMap((r) => r.servers);
  g.cleared.add("surface").add("cavern");
  g.player.teleport({ x: 0, y: -12, z: -98 });
  run(g, 1);
  const fire = (s: typeof first): number => s.fire, shoot = (s: typeof first) => g.glass.blast(s.pos, 0.01, 1);
  assert.ok(!g.racks.alarms.size);
  shoot(first);
  const seen = run(g, 3.5);
  assert.ok(fire(first) === 1 && fire(second) === 0 && !seen.some((e) => e.type === "rackAlarm"), "it burns before anything happens");
  assert.equal(run(g, 1).filter((e) => e.type === "rackAlarm").length, 1, "then the gas comes on once");
  run(g, 3);
  assert.ok(fire(first) > 0.3 && fire(first) < 0.9, "the fire goes out slowly");
  shoot(second);
  run(g, 2.5);
  assert.equal(fire(second), 1, "what breaks later still burns for a moment");
  run(g, 12);
  assert.ok(fire(first) === 0 && fire(second) === 0);
  assert.ok(g.racks.alarms.get("servers")! > 0, "and the lights keep turning");
});

test("A walkway leads through the server room from door to door, with racks only to its sides", () => {
  const a = area("servers"), racks = racksOf(a), left = racks.filter((r) => r.at.x < 0);
  assert.ok(racks.length === 24 && left.length === 12 && new Set(racks.map((r) => r.at.z)).size === 3, "three rows on each side");
  for (const b of [...MAP.blocks.filter((b) => b.solid).map(toBox), ...racks.flatMap((r) => r.blocks.map(toBox))]) {
    if (b.minZ < a.bounds.z1 - 1 && b.maxZ > a.bounds.z0 + 1 && b.maxY > -11.5 && b.minY < -9) assert.ok(b.minX > 4.5 || b.maxX < -4.5, `${b.minX} to ${b.maxX} is in the way`);
  }
  for (const r of racks) { const [b] = r.blocks.map(toBox); assert.ok(b.maxZ - b.minZ > 1.3 * (b.maxX - b.minX), "deep and narrow"); }
});

test("Glass breaks one row at a time and never burns, but shelf robots and boxes do, and bring the gas", () => {
  const g = new Game(MAP, "mission", seeded(7)), a = area("backups");
  for (const id of ["surface", "cavern", "servers"]) g.cleared.add(id);
  g.player.teleport({ x: 0, y: a.bounds.top, z: a.bounds.z1 - 4 });
  run(g, 0.5, {}, { kill: false });
  const all = targets(g, a), [r] = all.filter((o) => o.kind === "glass"), side = r.area === a.id && r.at.x < 0 ? 1 : -1;
  assert.equal(r.rows.length, 8, "four shelves with a row on each side");
  const row = r.rows.filter((o) => (o.at.x - r.at.x) * side > 0)[1], fire = (o: typeof r): number => o.fire;
  const standing = () => r.rows.filter((o) => o.hp > 0);
  g.glass.shot({ x: row.at.x + side * 3, y: row.at.y, z: row.at.z }, { x: -side, y: 0, z: 0 }, 3, r.full / 8 - 1);
  assert.equal(standing().length, 8, "a row stands until it has had enough");
  g.glass.shot({ x: row.at.x + side * 3, y: row.at.y, z: row.at.z }, { x: -side, y: 0, z: 0 }, 3, 2);
  assert.ok(standing().length === 7 && row.hp === 0, "then the one that was hit goes as a whole");
  for (const o of all.filter((o) => o.kind === "glass")) g.glass.blast(o.at, 0.1, 5000);
  assert.ok(r.broken && !standing().length);
  const seen = run(g, 6, {}, { kill: false });
  assert.ok(fire(r) === 0 && !g.racks.alarms.size && !seen.some((e) => e.type === "rackAlarm"), "no fire and no gas");
  const box = all.find((o) => o.kind === "machine")!;
  g.glass.blast(box.at, 0.1, 5000);
  const later = run(g, 5, {}, { kill: false });
  assert.ok(fire(box) > 0 && fire(r) === 0 && later.some((e) => e.type === "rackAlarm"), "a box burns and sets it off");
  assert.ok(a.racks!.lampColor && a.racks!.lamps!.length && a.racks!.vents!.length);
});

test("The covers of the last boss rise and sink in a changing pattern, can be broken, and then its power is gone", () => {
  const g = new Game(MAP, "mission", seeded(8)), a = area("dome"), { ports } = g;
  for (const id of ["surface", "cavern", "servers", "backups"]) g.cleared.add(id);
  const at = { x: 0, y: a.bounds.top, z: -274 }, still = () => { g.health = 1e6; };
  assert.ok(ports.of === 6 && ports.powered && ports.list.every((p) => p.up === 0));
  g.player.teleport(at);
  const before = g.walls.length, sets = new Set<string>();
  for (let i = 0; i < 40; i++) {
    still();
    run(g, 1, {}, { kill: false });
    for (const p of ports.list) assert.equal(g.walls.includes(p.broken ? p.rest[0] : p.box), p.solid, "a cover is in the way only while it is up");
    sets.add(ports.list.map((p) => (p.rises ? 1 : 0)).join(""));
  }
  assert.ok(g.boss);
  assert.ok(sets.size >= 4, "the pattern changes");
  const down = ports.list.find((p) => p.up === 0);
  if (down) { g.glass.blast({ x: down.at.x, y: down.at.y - 0.4, z: down.at.z }, 2, 5000); assert.ok(!down.broken, "safe in the floor"); }
  let broken = 0, last = -1;
  for (let i = 0; i < 900 && ports.left; i++) {
    still();
    const up = ports.list.find((p) => p.solid && !p.broken && p.up > 0.9);
    if (up) g.glass.shot({ x: up.at.x, y: up.box.maxY - 1, z: up.at.z + 5 }, { x: 0, y: 0, z: -1 }, 5 - (up.at.z - up.box.minZ), 200);
    for (const e of run(g, 0.1, {}, { kill: false })) if (e.type === "portBreak") { broken++; last = e.left; }
  }
  assert.ok(broken === 6 && last === 0 && !ports.powered, `${broken} broken`);
  run(g, 1, {}, { kill: false });
  // Broken ones still come and go as cover, and only the window is open.
  const moved = new Set<number>();
  for (let i = 0; i < 45; i++) {
    still();
    run(g, 1, {}, { kill: false });
    ports.list.forEach((p, k) => {
      if (p.up === 1) moved.add(k);
      assert.ok(p.broken && !g.walls.includes(p.box) && p.rest.every((b) => g.walls.includes(b) === p.solid && b.minY < b.maxY));
      if (p.up < 1) return;
      const wall = (y: number, x: number) => castWalls({ x: p.at.x + x, y: p.at.y + y, z: p.at.z + 4 }, { x: 0, y: 0, z: -1 }, 5, p.rest);
      assert.ok(wall(0.8, 1) < 5 && wall(1.7, 1) >= 5 && wall(1.7, 0) < 5 && wall(2.5, 1) < 5, "foot, window, post and top");
    });
  }
  assert.equal(moved.size, 6, "all still rise");
  assert.ok(g.walls.length <= before + 18);
  g.health = 1;
  g.hurtPlayer(1e7, at);
  run(g, 8, {}, { kill: false });
  assert.ok(ports.left === 6 && ports.powered, "whole again after a death");
});

test("Only the glass of a cover can be shot, and the towers stand on a plate each with a top to land on", () => {
  const g = new Game(MAP, "mission", seeded(12)), { ports } = g, { plate } = hexGrid(MAP.hexRoom!), a = area("dome");
  for (const id of ["surface", "cavern", "servers", "backups"]) g.cleared.add(id);
  g.player.teleport({ x: 0, y: a.bounds.top, z: -274 });
  run(g, 4, {}, { kill: false });
  const p = ports.list.find((o) => o.up === 1)!, shoot = (y: number) => g.glass.shot({ x: p.at.x, y: p.at.y + y, z: p.at.z + 5 }, { x: 0, y: 0, z: -1 }, 5 - (p.at.z - p.box.minZ), 50);
  shoot(0.5); shoot(2.6);
  assert.equal(p.hp, a.ports!.hp);
  shoot(1.7);
  assert.equal(p.hp, a.ports!.hp - 50);
  assert.equal(a.perches.length, 6);
  for (const [x, y, z] of a.perches) {
    assert.ok(Math.abs(Math.hypot(x - MAP.hexRoom!.x, z - MAP.hexRoom!.z) - 8 * Math.sqrt(3) * plate) < 0.01, "a whole plate");
    assert.ok(MAP.blocks.some((b) => b.solid && Math.abs(b.x - x) < 0.01 && Math.abs(b.z - z) < 0.01 && Math.abs(b.y + b.h / 2 - y) < 0.01 && b.w > 4 && b.d > 4), "room on top");
  }
});

test("A cover never rises under you or next to the boss", () => {
  const g = new Game(MAP, "mission", seeded(9)), { ports } = g;
  for (const id of ["surface", "cavern", "servers", "backups"]) g.cleared.add(id);
  const [first, , third] = ports.list;
  g.player.teleport({ x: first.at.x, y: first.at.y, z: first.at.z });
  run(g, 3, {}, { kill: false });
  assert.ok(!first.solid && third.up > 0.9, "it waits for you, and the others don't");
});

test("The gold plates fit every edge of the last room", () => {
  const room = MAP.hexRoom!, { plate, slope, wall, top } = hexGrid(room), across = (2 * room.r * Math.tan(Math.PI / 6)) / (Math.sqrt(3) * plate), down = (room.cap + slope + wall + room.r) / (3 * plate);
  assert.ok(Math.abs(across - Math.round(across)) < 1e-9 && Math.abs(down - Math.round(down)) < 1e-9, "only whole plates between two corners, and between ceiling and floor");
  assert.ok(Math.abs(wall - room.wall) < 3.2 && top > wall + 10);
  for (const [x, , z] of area("dome").ports!.at) {
    const far = Math.hypot(x - room.x, z - room.z);
    assert.ok(Math.abs(far - 9 * plate) < 0.01, "a cover is a plate of the floor");
  }
});

test("A bullet destroys every server it goes through, and so does the shock of a grenade or the hand", () => {
  const start = () => {
    const g = new Game(MAP, "mission", seeded(5));
    g.cleared.add("surface").add("cavern");
    g.player.teleport({ x: 0, y: -12, z: -98 });
    run(g, 1);
    return { g, r: g.racks.list.find((o) => o.area === "servers")! };
  };
  const steep = start(), { pos } = steep.r.servers[3], d = { x: 0, y: -Math.sin(0.3), z: -Math.cos(0.3) }, far = 3;
  // Into the lower part of a front plate, so that it comes out of the one below.
  const face = { x: pos.x, y: pos.y - 0.1, z: pos.z + 1.15 };
  steep.g.glass.shot({ x: face.x, y: face.y - d.y * far, z: face.z - d.z * far }, d, far, 20);
  assert.deepEqual(steep.r.servers.map((s) => s.off), [false, false, true, true, false, false]);
  for (const radius of [1.6, 8]) {
    const { g, r } = start(), before = g.racks.task!.left;
    g.glass.shock({ x: r.at.x, y: r.at.y, z: r.at.z + 1.4 }, radius);
    const gone = before - g.racks.task!.left;
    assert.ok(gone >= 5 && gone <= 21, `${gone} at ${radius} m`);
  }
});
