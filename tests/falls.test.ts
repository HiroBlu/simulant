import test from "node:test";
import assert from "node:assert/strict";
import { HEALTH, LOOP, type EnemyKind } from "../src/config.ts";
import { Enemy } from "../src/enemy.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import { MAPS, toBox } from "../src/map.ts";
import { FlowField } from "../src/nav.ts";
import { terrainFaces } from "../src/terrain.ts";
import { Hopper } from "./falls-way.ts";
import { idle, runWalls } from "./pilot.ts";

const FALLS = MAPS.falls, yard = FALLS.areas.at(-1)!, site = yard.bomb!;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** Plays on and returns what happened. Whatever appears dies, unless it is told to stay. */
const run = (g: Game, seconds: number, input: Partial<Input> = {}, { kill = true, until = () => false as boolean } = {}) => {
  const seen: GameEvent[] = [];
  for (let i = 0; i < seconds / LOOP.step && !g.over && !until(); i++) {
    g.step(LOOP.step, { ...idle, ...input });
    if (kill) for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) { e.shield = 0; g.damageEnemy(e, 1000, "body", e.pos); }
    seen.push(...g.events.splice(0));
  }
  return seen;
};
const kinds = (seen: GameEvent[]) => seen.map((e) => e.type as string);
/** At the bomb, with everything before it won. */
const atBomb = (seed = 5) => {
  const g = new Game(FALLS, "mission", seeded(seed));
  const [pool] = FALLS.areas;
  g.cleared.add(pool.id);
  for (const id of pool.opens) (g as unknown as { setGate(id: string, closed: boolean): void }).setGate(id, false);
  g.player.teleport({ x: 0, y: 0, z: site.at[2] + 1 });
  run(g, 0.3);
  return g;
};
const plant = (g: Game) => run(g, site.plant + 0.1, { use: true }, { until: () => g.bomb.state === "planted" });

/** The way through: places on the floor, stones by their name, the 2 cooling blocks [0..1] that come out of the wall, and the long run over two walls. */
const WAY: ([x: number, z: number] | string | number[])[] = [
  [-2, -30], [-2, -58], [-2, -78], [-2, -90], [0, -103], [-0.4, -111], "stone.1", [0], "stone.2", "stone.2b", "stone.2c", [18, -161.5], [21, -166.8],
  "stone.3a", "stone.3b", "stone.3", [1], "stone.3c", [21, -217.5], [14.5, -218.5], "walls", [0, -275], [0, -290], [0, -314], [0, -328.8],
];

test("the Falls plays from the meadow to the explosion, over every slab", () => {
  const g = new Game(FALLS, "mission", seeded(8)), seen: string[] = [], hop = new Hopper(g), dt = LOOP.step;
  let leg = 0, falls = 0, home = 0, target = -1, ran = 0;
  for (let i = 0; i < 420 / dt && !g.over; i++) {
    g.health = HEALTH.max;
    hop.tick(dt);
    const p = g.player.pos, to = WAY[Math.min(leg, WAY.length - 1)], still = { x: 0, y: 0, z: 0 };
    const slabs = Array.isArray(to) && to.length !== 2 ? to : null;
    if (Array.isArray(to) && to.length === 2) {
      const from = WAY[leg - 1], jump = !!from && (typeof from === "string" || from.length !== 2);
      if (Math.hypot(to[0] - p.x, to[1] - p.z) < 0.9 && g.player.grounded && leg < WAY.length) { leg++; continue; }
      const input = g.fight && g.area?.id === "basin" ? idle : leg === WAY.length ? { ...idle, use: true } : jump && g.deck.z0 > to[1] + 1 ? hop.to({ x: to[0], y: 0, z: to[1] }, still, dt, true) : { ...idle, forward: 1, yaw: Math.atan2(p.x - to[0], p.z - to[1]) };
      g.step(dt, input);
    } else if (to === "walls") {
      if (g.player.grounded && p.z < -272.5) { leg++; continue; }
      g.step(dt, runWalls(g, [[16, -240], [7, -259]], [5, -275]));
    } else if (typeof to === "string") {
      const d = FALLS.platforms.find((d) => d.id === to)!;
      if (g.deck === d && g.player.grounded) { leg++; continue; }
      g.step(dt, hop.to({ x: (d.x0 + d.x1) / 2, y: d.top, z: (d.z0 + d.z1) / 2 }, still, dt, true));
    } else {
      const all = slabs!.map((n) => [n, ...hop.slab(n, dt)] as const);
      if (slabs!.some((n) => hop.on(n))) { leg++; target = -1; continue; }
      // It keeps to the slab it jumped for.
      if (g.player.grounded) target = -1;
      const input = all.filter(([n]) => target < 0 || n === target).map(([n, at, v]) => [n, hop.to(at, v, dt, true)] as const).find(([, i]) => i.jump || target >= 0);
      if (input && target < 0) target = input[0];
      g.step(dt, input?.[1] ?? idle);
    }
    if (g.deck.id === "near" || g.deck.id.startsWith("ledge")) home = Math.max(home, WAY.findIndex((w) => Array.isArray(w) && w.length === 2 && Math.abs(w[1] - g.deck.z0) < 1.3));
    for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) { e.shield = 0; g.damageEnemy(e, 100, "body", e.pos); }
    for (const e of g.events.splice(0)) {
      if (e.type === "fight" || e.type === "cleared") seen.push(`${e.type} ${e.area.id}`);
      if (e.type === "bombPlanted" || e.type === "bombBlast" || e.type === "won") seen.push(e.type);
      if (e.type === "wallRun") ran++;
      if (e.type === "fell") { falls++; const at = WAY.indexOf(g.deck.id); if (process.env.TELL) console.log("fell to", g.deck.id, "from leg", leg, WAY[leg]); leg = at >= 0 ? at + 1 : home; target = -1; }
    }
  }
  assert.equal(g.over, "won", `stopped at ${g.deck.id}, leg ${leg}, ${JSON.stringify(g.player.pos)}, ${falls} falls`);
  assert.ok(falls <= 4, `${falls} falls`);
  assert.ok(ran >= 2, "over both walls");
  assert.deepEqual(seen, ["fight basin", "cleared basin", "bombPlanted", "fight generator", "bombBlast", "cleared generator", "won"]);
});

test("nuclear plant waves spawn outside in the open courtyard and storm into the reactor chamber while cave.in shuts the courtyard", () => {
  assert.equal(FALLS.sound?.start, "reactor", "nuclear plant has its own ambience, not Spire wind");
  assert.equal(yard.scene, "chamber");
  assert.equal(site.kind, "meltdown");
  assert.ok(FALLS.objects.filter((o) => o.object.file.id === "coolingTower").length >= 2, "cooling towers flank the plant");
  assert.ok(FALLS.objects.some((o) => o.object.file.id === "nuclearReactor"), "heavy-water nuclear reactor stands in the chamber");
  assert.ok(FALLS.objects.some((o) => o.object.file.id === "controlPanel"), "cooling control panel stands in the chamber");
  assert.equal(FALLS.objects.some((o) => o.object.file.id === "ferrySlab"), false, "cooling blocks are the ONLY moving platform type on The Falls");
  const blocks = FALLS.objects.filter((o) => o.object.file.id === "coolingModule");
  assert.equal(blocks.length, 2, "few cooling blocks in the canyon walls");
  const modFile = blocks[0].object.file;
  const vis = modFile.parts.find((p) => p.id === "block-body")!;
  const col = modFile.solids.find((s) => s.id === "module")!;
  assert.deepEqual(col.pos, vis.pos, "cooling block solid collider matches visible block position 1:1");
  assert.deepEqual(col.size, vis.scale, "cooling block solid collider matches visible block dimensions 1:1");
  assert.ok((modFile.clips?.idle?.tracks.module[0].move?.[0] ?? 0) >= 10, "retracted block slides completely inside the cliff wall behind the square hole");
  // Nothing of a block shows where it can't be stood on: out, it still reaches into the rock, and back in, all of its top is under rock.
  assert.ok(modFile.parts.every((p) => p.group), "no part of it stays behind when it goes in");
  const rock = FALLS.blocks.filter((b) => b.solid && b.id === "canyon").map(toBox), { pos: [cx, cy], size: [w, h, d] } = col;
  for (const { at } of blocks) for (const [move, from] of [[modFile.clips!.idle!.tracks.module[0].move![0], 0], [0, w]] as const) for (let z = -d / 2; z <= d / 2; z += d / 8) {
    const x = at.x + move + cx - w / 2 + from, y = at.y + cy + h / 2 + 0.05;
    assert.ok(rock.some((b) => x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY && at.z + z >= b.minZ && at.z + z <= b.maxZ), `block at ${at.z}: ${x.toFixed(1)}, ${(at.z + z).toFixed(1)} is in the open`);
  }
  // Airtight containment shell blocks seal the reactor chamber from the abyss
  for (const id of ["rxWallW", "rxWallE", "rxWallN", "rxArchTop", "rxRoof", "rxSubFloor"]) {
    assert.ok(FALLS.blocks.some((b) => b.id === id), `reactor containment block ${id} seals abyss`);
  }

  const g = atBomb();
  assert.ok(!g.isClosed("cave.in"), "courtyard entrance starts open");
  plant(g);
  assert.ok(g.isClosed("cave.in"), "courtyard entrance shuts during meltdown");
  const fromZ: number[] = [];
  let enteredChamber = 0;
  for (let i = 0; i < 55; i++) {
    g.health = HEALTH.max;
    for (const e of run(g, 1, {}, { kill: false })) if (e.type === "teleport") fromZ.push(e.at.z);
    // Enemies that stormed through the open chamber archway (z < -317) are eliminated.
    for (const e of g.enemies.filter((e) => e.pos.z < -317 && e.state !== "dying")) { enteredChamber++; e.shield = 0; g.damageEnemy(e, 10000, "body", e.pos); }
  }
  assert.ok(fromZ.length >= 8 && fromZ.every((z) => z > -315 && z < -284), `spawns outside in courtyard: ${fromZ}`);
  assert.ok(enteredChamber >= 10, `${enteredChamber} of ${fromZ.length} stormed into the reactor chamber`);
});

test("the green ground ends at the walls, and no water runs through the reactor hall", () => {
  // The middle of a small piece of ground: none may hang over a floor.
  const over: string[] = [];
  for (const [a, b, c] of terrainFaces(FALLS.terrain!, FALLS.platforms)) for (let u = 0.05; u < 1; u += 0.15) for (let v = 0.05; u + v < 1; v += 0.15) {
    const [x, y, z] = [0, 1, 2].map((n) => a[n] + (b[n] - a[n]) * u + (c[n] - a[n]) * v), d = FALLS.platforms.find((d) => x > d.x0 + 0.01 && x < d.x1 - 0.01 && z > d.z0 + 0.01 && z < d.z1 - 0.01);
    if (d && y > d.top) over.push(`${d.id} at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`);
  }
  assert.deepEqual(over.slice(0, 5), []);
  const hall = FALLS.platforms.find((d) => d.id === "generator")!;
  assert.deepEqual(FALLS.objects.filter((o) => /water/.test(o.object.file.id) && o.at.z < hall.z1).map((o) => o.object.file.id), []);
});

test("each area can be crossed by walkers and has clear places to appear", () => {
  const doors = FALLS.areas.flatMap((a) => a.lets ?? []);
  const walls = [...FALLS.blocks.filter((b) => b.solid), ...FALLS.gates.filter((g) => !doors.includes(g.id))].map(toBox);
  for (const { id, bounds, ground, perches, air, hides = [], from = [] } of FALLS.areas) {
    const field = new FlowField(walls, bounds, 0.95);
    field.aim(id === "generator" ? { x: site.at[0], y: site.at[1], z: site.at[2] } : FALLS.checkpoints.find((c) => c.id === id)!);
    const clear = (kind: EnemyKind, x: number, y: number, z: number) => assert.equal(new Enemy(kind, walls, { x, y, z }, Math.random).overlaps(), false, `${kind} in ${id} at ${x}, ${z}`);
    for (const [x, z] of [...ground, ...from]) {
      clear("brute", x, bounds.top, z);
      assert.ok(field.direction(x, z), `route in ${id} from ${x}, ${z}`);
    }
    for (const p of perches) clear("sniper", ...p);
    for (const p of air) clear("drone", ...p);
    for (const p of hides) clear("lurker", ...p);
  }
  for (const { at, kind = "drone" } of FALLS.climbDrones) for (const [x, y, z] of at) assert.equal(new Enemy(kind, walls, { x, y, z }, Math.random).overlaps(), false, `${kind} at ${x}, ${z}`);
});

test("the bomb is planted by holding the key, and letting go starts it over", () => {
  const g = atBomb();
  assert.ok(g.bomb.near);
  const fighting = () => g.fight?.area.id ?? null;
  assert.equal(fighting(), null, "no fight before the bomb");
  run(g, site.plant * 0.6, { use: true });
  assert.ok(g.bomb.planting);
  assert.ok(kinds(run(g, 0.1)).includes("bombStop"));
  assert.equal(g.bomb.progress, 0);
  run(g, site.plant * 0.6, { use: true });
  assert.equal(g.bomb.state, "waiting");
  assert.ok(kinds(plant(g)).includes("bombPlanted"));
  assert.equal(fighting(), "generator");
});

test("the waves come while the bomb ticks, and never more robots than allowed at once", () => {
  const g = atBomb();
  run(g, 1);
  plant(g);
  const seen = run(g, site.fuse + 1, {}, { until: () => g.bomb.state === "blown" });
  assert.equal(seen.filter((e) => e.type === "kill").length >= yard.waves!.flatMap((w) => Object.values(w)).reduce((a, b) => a + b, 0), true, "every wave came");
  assert.deepEqual(seen.flatMap((e) => e.type === "bombTime" ? [e.left] : []), [60, 30, 10]);
  const busy = atBomb(9);
  run(busy, 1);
  plant(busy);
  const most = site.most + Math.max(...yard.waves!.map((w) => Object.values(w).reduce((a, b) => a + b, 0)));
  for (let i = 0; i < 40; i++) {
    busy.health = HEALTH.max;
    run(busy, 1, {}, { kill: false });
    assert.ok(busy.enemiesLeft < most, `${busy.enemiesLeft} robots`);
  }
});

test("dying takes the bomb back, and the cave can be tried again", () => {
  const g = atBomb();
  plant(g);
  run(g, 5);
  g.hurtPlayer(10000, { x: 0, y: 1, z: -316 });
  run(g, 12, {}, { until: () => g.bomb.state === "waiting" && !g.down && !g.rising });
  assert.equal(g.bomb.state, "waiting");
  assert.equal(g.fight, null);
  g.player.teleport({ x: 0, y: 0, z: site.at[2] + 1 });
  run(g, 0.3);
  plant(g);
  assert.equal(g.bomb.state, "planted");
});

test("the explosion ends the fight, hurts who is close and never kills", () => {
  for (const [z, hurt] of [[site.at[2] + 1, true], [site.at[2] + site.blast + 2, false]] as const) {
    const g = atBomb();
    plant(g);
    run(g, site.fuse, {}, { until: () => g.bomb.left < 0.5 });
    g.player.teleport({ x: 0, y: 0, z });
    g.shield = 0;
    g.health = hurt ? 20 : HEALTH.max;
    const seen = run(g, 1);
    assert.ok(kinds(seen).includes("bombBlast"));
    assert.equal(g.down, 0);
    assert.ok(g.health > 0);
    if (!hurt) assert.equal(g.health, HEALTH.max);
    assert.equal(g.enemiesLeft, 0);
    run(g, 6);
    assert.equal(g.over, "won");
  }
});
