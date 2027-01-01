import test from "node:test";
import assert from "node:assert/strict";
import { Sound, surfaceAt } from "../src/audio.ts";
import { HEALTH, LOOP, type EnemyKind } from "../src/config.ts";
import { Climb } from "../src/behaviours/climb.ts";
import { Enemy } from "../src/enemy.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import { MAPS, toBox } from "../src/map.ts";
import { FlowField } from "../src/nav.ts";
import { canSee } from "../src/ray.ts";
import type { Mixer } from "../src/sound/mixer.ts";
import { terrainHeight } from "../src/terrain.ts";
import { idle } from "./pilot.ts";

const JUNGLE = MAPS.jungle;
const summit = JUNGLE.areas.find((a) => a.id === "summitDish")!;
const site = summit.bomb!;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const run = (g: Game, seconds: number, input: Partial<Input> = {}, { kill = true, until = () => false as boolean } = {}) => {
  const seen: GameEvent[] = [];
  for (let i = 0; i < seconds / LOOP.step && !g.over && !until(); i++) {
    g.health = HEALTH.max;
    g.step(LOOP.step, { ...idle, ...input });
    if (kill) for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) { e.shield = 0; g.damageEnemy(e, 1000, "body", e.pos); }
    seen.push(...g.events.splice(0));
  }
  return seen;
};

const walkTo = (g: Game, x: number, z: number, maxSeconds = 40) => {
  for (let i = 0; i < maxSeconds / LOOP.step && !g.over; i++) {
    g.health = HEALTH.max;
    const p = g.player.pos, dx = x - p.x, dz = z - p.z;
    if (Math.hypot(dx, dz) < 2 && !g.fight) break;
    const input = g.fight ? idle : { ...idle, forward: 1, sprint: true, yaw: Math.atan2(p.x - x, p.z - z) };
    g.step(LOOP.step, input);
    for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) { e.shield = 0; g.damageEnemy(e, 1000, "body", e.pos); }
    g.events.length = 0;
  }
};

test("The Canopy plays end-to-end from fight to fight: basalt glade, mountain ridge, and blowing up the summit satellite dish", () => {
  const g = new Game(JUNGLE, "mission", seeded(7));
  assert.ok(g.isClosed("dish.core"), "satellite dish starts intact");
  assert.ok(!g.isClosed("glade.in") && g.isClosed("glade.out") && g.isClosed("ridge.out"), "the way on opens once everyone is beaten");

  // Climb from spawn valley (y=0) into Encounter 1: Basalt Glade (y=10)
  for (const [wx, wz] of [[10, 210], [22, 175], [24, 130], [24, 118]] as const) walkTo(g, wx, wz, 25);
  assert.ok(g.player.pos.y >= 9.5, `reached basalt glade (y=${g.player.pos.y.toFixed(2)})`);
  run(g, 45, {}, { until: () => g.cleared.has("jungleGlade") });
  assert.ok(g.cleared.has("jungleGlade"), "basalt glade cleared");
  assert.ok(!g.isClosed("glade.in") && !g.isClosed("glade.out"), "both gates of the glade are open again");

  // Climb mid-mountain switchback from y=10 into Encounter 2: Mountain Ridge (y=28)
  for (const [wx, wz] of [[24, 72], [20, 30], [14, -10], [2, -38], [-4, -56], [-4, -64]] as const) walkTo(g, wx, wz, 25);
  assert.ok(g.player.pos.y >= 27.5, `reached mountain ridge (y=${g.player.pos.y.toFixed(2)})`);
  run(g, 45, {}, { until: () => g.cleared.has("jungleRidge") });
  assert.ok(g.cleared.has("jungleRidge"), "mountain ridge cleared");

  // Ascend upper canyon switchback from y=28 to the Mountain Summit Satellite Array (y=48)
  for (const [wx, wz] of [[-4, -112], [-10, -152], [-10, -190], [-4, -218], [0, -236], [0, site.at[2] + 0.5]] as const) walkTo(g, wx, wz, 25);
  assert.ok(g.player.pos.y >= 47.5, `reached mountain summit (y=${g.player.pos.y.toFixed(2)})`);
  assert.ok(g.bomb.near, "at the satellite dish bomb site");

  run(g, site.plant + 0.2, { use: true }, { until: () => g.bomb.state === "planted" });
  assert.equal(g.bomb.state, "planted");

  const seen = run(g, site.fuse + 10);
  assert.equal(g.over, "won", "destroying the satellite dish completes the mission");
  assert.ok(!g.isClosed("dish.core"), "satellite dish collapsed");
  assert.ok(seen.some((e) => e.type === "bombBlast"));
});

test("jungle trail plays grass footsteps and unique jungle music, without wind", () => {
  assert.equal(surfaceAt({ x: 0, y: 0, z: 260 }, JUNGLE), "Grass");
  assert.equal(surfaceAt({ x: 0, y: 48.02, z: -296 }, JUNGLE), "Stone");

  const kept: string[] = [], moods: string[] = [];
  const mixer = { play() {}, keep: (id: string) => kept.push(id), cut() {}, listen() {}, setRoom() {} } as unknown as Mixer;
  const sound = new Sound(mixer);
  sound.music.follow = (mood) => { moods.push(mood); };
  sound.update({ player: { pos: { x: 0, y: 0, z: 260 }, vel: { x: 0, y: 0, z: 0 }, grounded: true }, health: 100, enemies: [], map: JUNGLE }, 0, 0.016);
  // Blu wants no wind and no waves in the jungle, also not from running fast.
  sound.update({ player: { pos: { x: 0, y: 0, z: 260 }, vel: { x: 0, y: 0, z: -30 }, grounded: true }, health: 100, enemies: [], map: JUNGLE }, 0, 0.016);
  assert.deepEqual(kept, [], "nothing plays all the time");
  assert.deepEqual(JUNGLE.machines, [], "no machine hums");
  assert.equal(moods.at(-1), "jungle", "uses bespoke jungle music");
});

test("Canopy uses hexagonal basalt cliffs and Stalker jump pillars, and gates with no way around them", () => {
  assert.equal(JUNGLE.objects.filter((o) => o.object.file.id === "solarFence").length, 0, "no fences on the jungle map");
  const solid = [...JUNGLE.blocks.filter((b) => b.solid), ...JUNGLE.gates].map(toBox);
  for (const id of ["glade.in", "glade.out", "ridge.in", "ridge.out", "dish.in"]) {
    const gate = JUNGLE.gates.find((d) => d.id === id)!, blocked = (x: number, z: number) => solid.some((b) => Math.abs(x - (b.minX + b.maxX) / 2) < (b.maxX - b.minX) / 2 + 0.2 && Math.abs(z - (b.minZ + b.maxZ) / 2) < (b.maxZ - b.minZ) / 2 + 0.2 && b.minY < gate.y && b.maxY > gate.y + 3);
    // From the gate the rock goes on to both sides, until the hills are too high to walk up.
    for (const side of [-1, 1]) for (let d = 0; d < 28; d += 0.25) {
      const x = gate.x + side * d;
      if (![-4, -3, -2, -1, 0, 1, 2, 3, 4].some((dz) => blocked(x, gate.z + dz))) assert.fail(`a gap beside ${id} at ${x}`);
    }
  }
  assert.ok(JUNGLE.objects.filter((o) => o.object.file.id === "cliff" || o.object.file.id === "cliffB").length >= 100, "hexagonal basalt cliffs wall the play area");
  assert.ok(JUNGLE.objects.filter((o) => o.object.file.id === "basalt").length >= 25, "hexagonal basalt pillars serve as terrain & Stalker perches");

  const walls = [...JUNGLE.blocks.filter((b) => b.solid), ...JUNGLE.gates].map(toBox);
  for (const { id, bounds, ground, perches, air, hides = [] } of JUNGLE.areas) {
    assert.ok(perches.length >= 6, `${id} has at least 6 hexagonal basalt Stalker perches`);
    const field = new FlowField(walls, bounds, 0.95);
    field.aim(JUNGLE.checkpoints.find((c) => c.id === id)!);
    const clear = (kind: EnemyKind, x: number, y: number, z: number) =>
      assert.equal(new Enemy(kind, walls, { x, y, z }, Math.random).overlaps(), false, `${kind} in ${id} at ${x}, ${z}`);
    for (const [x, z] of ground) {
      clear("brute", x, bounds.top, z);
      assert.ok(field.direction(x, z), `route in ${id} from ${x}, ${z}`);
    }
    for (const p of perches) clear("sniper", ...p);
    for (const p of air) clear("drone", ...p);
    for (const p of hides) clear("lurker", ...p);
  }
  assert.ok(JUNGLE.objects.filter((o) => o.object.file.id === "jungleTree").length >= 80, "tier 1: tall jungle canopy trees");
  assert.ok(JUNGLE.objects.filter((o) => o.object.file.id === "palmTree").length >= 30, "tier 2: mid-height tropical palm trees");
  assert.ok(JUNGLE.objects.filter((o) => o.object.file.id === "jungleBush").length >= 50, "tier 3: tropical understory shrubs");
  assert.ok(JUNGLE.objects.filter((o) => o.object.file.id === "jungleFern").length >= 80, "tier 4: ground jungle ferns");
  assert.ok(JUNGLE.grass.length >= 15, "tier 5: long swaying jungle grass beds");
  assert.ok(JUNGLE.objects.some((o) => o.object.file.id === "satDish" && o.at.y === 48), "satellite dish atop the mountain");
  assert.ok(Math.abs(terrainHeight(JUNGLE.terrain!, 0, -296) - 48) < 0.01, "flat summit plateau under dish");

  // First area is balanced (<= 8 total enemies, no brute) and has plenty of cover objects
  const glade = JUNGLE.areas.find((a) => a.id === "jungleGlade")!;
  const gladeTotal = glade.waves!.flatMap((w) => Object.values(w)).reduce((a, b) => a + b, 0);
  assert.ok(gladeTotal <= 8, `first area enemy count is balanced (${gladeTotal})`);
  assert.ok(!glade.waves!.some((w) => (w.brute ?? 0) > 0), "no heavy brute in first area");
  const gladeCover = JUNGLE.objects.filter((o) =>
    ["ruinWall", "commsRelay", "basalt"].includes(o.object.file.id) &&
    o.at.x > -5 && o.at.x < 53 && o.at.z > 74 && o.at.z < 134,
  );
  assert.ok(gladeCover.length >= 12, `first area has abundant cover (${gladeCover.length})`);
});

test("player is never randomly teleported during open jungle fights, even when stepping outside area bounds or onto sloped terrain", () => {
  const g = new Game(JUNGLE, "mission", seeded(19));
  // Start the first area fight in Basalt Glade
  g.player.teleport({ x: 24, y: 10, z: 128 });
  run(g, 0.5, {}, { kill: false });
  assert.equal(g.fight?.area.id, "jungleGlade");

  // Step back south past the glade boundary onto the sloped trail (below bounds.top - 1) for > 5 seconds (well past FIGHT.outside)
  g.player.teleport({ x: 24, y: terrainHeight(JUNGLE.terrain!, 24, 148), z: 148 });
  let prev = { ...g.player.pos };
  for (let i = 0; i < 6 / LOOP.step; i++) {
    g.health = HEALTH.max;
    g.step(LOOP.step, { ...idle, forward: 1, yaw: Math.PI });
    const jump = Math.hypot(g.player.pos.x - prev.x, g.player.pos.z - prev.z);
    assert.ok(jump < 0.8, `no sudden player teleportation (step moved ${jump.toFixed(2)}m)`);
    prev = { ...g.player.pos };
  }
});

test("once a Canopy area is cleared, enemies never spawn on roads behind it, and summit dish uses discrete paced waves", () => {
  const g = new Game(JUNGLE, "mission", seeded(31));
  g.cleared.add("jungleGlade");
  g.player.teleport({ x: 24, y: 10, z: 120 });
  run(g, 0.2, {}, { kill: false });
  // Stepping back onto the already-passed jungleTrail must NOT spawn enemies behind the cleared area!
  g.player.teleport({ x: 16, y: terrainHeight(JUNGLE.terrain!, 16, 175), z: 175 });
  run(g, 0.4, {}, { kill: false });
  assert.equal(g.enemies.length, 0, "no enemies spawn on roads behind an already-cleared area");

  // Moving forward onto midTrail (ahead of jungleGlade) DOES spawn the road patrol ahead!
  g.player.teleport({ x: 18, y: terrainHeight(JUNGLE.terrain!, 18, 40), z: 40 });
  run(g, 0.4, {}, { kill: false });
  assert.ok(g.enemies.length > 0, "road patrol spawns ahead on midTrail");

  // Decided by Blu: nobody waits on the last climb, so the dish is the next fight after the ridge.
  assert.ok(!JUNGLE.climbDrones.some((c) => c.on === "upperTrail"));

  // Summit dish bomb uses paced discrete waves (never stacks Wave 2 on top of live Wave 1!)
  assert.equal(site.paced, true, "summit dish uses discrete paced waves");
  assert.equal(summit.waves!.length, 4, "summit dish has 4 discrete waves");
  const g2 = new Game(JUNGLE, "mission", seeded(33));
  g2.cleared.add("jungleGlade");
  g2.cleared.add("jungleRidge");
  g2.player.teleport({ x: 0, y: 48, z: site.at[2] + 0.5 });
  run(g2, 0.3, {}, { kill: false });
  run(g2, site.plant + 0.2, { use: true }, { kill: false, until: () => g2.bomb.state === "planted" });
  run(g2, 3, {}, { kill: false });
  const wave1Count = g2.enemiesLeft;
  assert.equal(wave1Count, 5, `Wave 1 spawns 5 enemies (got ${wave1Count})`);
  // Wait 20 seconds without killing Wave 1: Wave 2 must NOT stack on top!
  run(g2, 20, {}, { kill: false });
  assert.equal(g2.enemiesLeft, wave1Count, "Wave 2 waits until Wave 1 is cleared instead of endlessly swarming");
});

test("a Lurker on a wall that loses sight of the player gets away from there, so a fight can always end", () => {
  for (const map of [JUNGLE, MAPS.falls, MAPS.spire, MAPS.arctic]) for (const area of map.areas.filter((a) => a.climbs?.length && !a.boss)) for (const climb of area.climbs!) {
    const g = new Game(map, "explore", seeded(3)), b = area.bounds;
    g.player.teleport({ x: (b.x0 + b.x1) / 2, y: b.top, z: (b.z0 + b.z1) / 2 });
    run(g, 0.1, {}, { kill: false });
    const e = g.place("lurker", { x: climb.x + climb.nx, y: b.top, z: climb.z + climb.nz });
    e.find(Climb)!.cling(climb);
    e.find(Climb)!.held = false;
    run(g, 2, {}, { kill: false });
    e.leaveFor({ x: (b.x0 + b.x1) / 2 + 3, y: b.top, z: (b.z0 + b.z1) / 2 }, g);
    run(g, 2.5, {}, { kill: false });
    assert.ok(e.state !== "leave" && e.presence === 1, `${map.id} ${area.id}: ${e.state}`);
  }
});

test("the fight before the dish ends for a player who shoots only what is in sight, and has one cloaked enemy at a time", () => {
  const ridge = JUNGLE.areas.find((a) => a.id === "jungleRidge")!;
  assert.ok(ridge.waves!.every((w) => (w.lurker ?? 0) <= 1));
  for (let seed = 1; seed <= 12; seed++) {
    const g = new Game(JUNGLE, "mission", seeded(seed * 77));
    g.cleared.add("jungleGlade");
    g.player.teleport({ x: -4, y: 28, z: -58 });
    for (let i = 0; i < 150 / LOOP.step && !g.cleared.has("jungleRidge"); i++) {
      g.health = HEALTH.max;
      const p = g.player.pos, x = p.x + 4, z = p.z + 80, yaw = Math.hypot(x, z) > 14 ? Math.atan2(x, z) : seed * 1.3 + Math.floor(i / 60) * 0.78;
      g.step(LOOP.step, { ...idle, forward: seed % 3 ? 1 : 0, yaw });
      g.events.length = 0;
      for (const e of [...g.enemies]) if (e.age > 14 && e.presence === 1 && e.state !== "dying" && canSee({ x: p.x, y: p.y + 1.6, z: p.z }, { ...e.pos, y: e.pos.y + e.height * 0.6 }, g.walls)) { e.shield = 0; g.damageEnemy(e, 1000, "body", e.pos); }
    }
    assert.ok(g.cleared.has("jungleRidge"), `seed ${seed}: ${g.enemies.map((e) => `${e.kind} ${e.state}`)}`);
  }
});
