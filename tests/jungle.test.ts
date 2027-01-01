import test from "node:test";
import assert from "node:assert/strict";
import { Sound, surfaceAt } from "../src/audio.ts";
import { HEALTH, LOOP, type EnemyKind } from "../src/config.ts";
import { Enemy } from "../src/enemy.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import { MAPS, toBox } from "../src/map.ts";
import { FlowField } from "../src/nav.ts";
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

test("The Canopy plays end-to-end with open progression: basalt glade, mountain ridge, and blowing up the summit satellite dish", () => {
  const g = new Game(JUNGLE, "mission", seeded(7));
  assert.ok(g.isClosed("dish.core"), "satellite dish starts intact");
  assert.ok(JUNGLE.areas.every((a) => a.shuts.length === 0), "no closed-off gates along the jungle trail");

  // Climb from spawn valley (y=0) into Encounter 1: Basalt Glade (y=10)
  for (const [wx, wz] of [[10, 210], [22, 175], [24, 130], [24, 118]] as const) walkTo(g, wx, wz, 25);
  assert.ok(g.player.pos.y >= 9.5, `reached basalt glade (y=${g.player.pos.y.toFixed(2)})`);
  run(g, 45, {}, { until: () => g.cleared.has("jungleGlade") });
  assert.ok(g.cleared.has("jungleGlade"), "basalt glade cleared");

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

test("jungle trail plays grass footsteps, jungle ambience, and unique jungle music", () => {
  assert.equal(surfaceAt({ x: 0, y: 0, z: 260 }, JUNGLE), "Grass");
  assert.equal(surfaceAt({ x: 0, y: 48.02, z: -296 }, JUNGLE), "Stone");

  const kept: string[] = [], moods: string[] = [];
  const mixer = { play() {}, keep: (id: string) => kept.push(id), cut() {}, listen() {}, setRoom() {} } as unknown as Mixer;
  const sound = new Sound(mixer);
  sound.music.follow = (mood) => { moods.push(mood); };
  sound.update({ player: { pos: { x: 0, y: 0, z: 260 }, vel: { x: 0, y: 0, z: 0 }, grounded: true }, health: 100, enemies: [], map: JUNGLE }, 0, 0.016);
  assert.ok(kept.includes("jungleLoop"), "uses bespoke jungle ambience");
  assert.equal(moods.at(-1), "jungle", "uses bespoke jungle music");
});

test("Canopy uses hexagonal basalt cliffs and Stalker jump pillars with zero fences or energy shields", () => {
  assert.equal(JUNGLE.objects.filter((o) => o.object.file.id === "solarFence").length, 0, "no fences on the jungle map");
  assert.equal(JUNGLE.objects.filter((o) => o.object.file.id === "energyShield").length, 0, "no energy-shield gates closing off jungle trail");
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
