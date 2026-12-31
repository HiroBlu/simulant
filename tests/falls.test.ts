import test from "node:test";
import assert from "node:assert/strict";
import { HEALTH, LOOP, type EnemyKind } from "../src/config.ts";
import { Enemy } from "../src/enemy.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import { MAPS, toBox } from "../src/map.ts";
import { FlowField } from "../src/nav.ts";
import { idle } from "./pilot.ts";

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

/** The way through: along the river, over the stones, and through the yard. True is a jump. */
const WAY: [number, number, boolean?][] = [[-2, -30], [-2, -58], [-2, -78], [-2, -90], [0, -103], [1.4, -111.4, true], [1.6, -116], [0.6, -118.2, true], [-1.8, -122.2], [-1.6, -124.4, true], [-1.6, -130], [-2, -142], [-2, -150], [0, -165]];

test("the Falls plays from the meadow to the explosion", () => {
  const g = new Game(FALLS, "mission", seeded(8)), seen: string[] = [];
  let leg = 0, falls = 0, air = 0;
  for (let i = 0; i < 260 / LOOP.step && !g.over; i++) {
    g.health = HEALTH.max;
    const p = g.player.pos, [x, z] = WAY[Math.min(leg, WAY.length - 1)], there = Math.hypot(x - p.x, z - p.z) < 0.9;
    if (there && g.player.grounded && leg < WAY.length) leg++;
    air = g.player.grounded ? 0 : air + 1;
    const jump = !!WAY[leg - 1]?.[2] && (g.player.grounded && there || air === 22);
    g.step(LOOP.step, g.fight && g.area?.id === "basin" ? idle : leg === WAY.length ? { ...idle, use: true } : { ...idle, forward: 1, yaw: Math.atan2(p.x - x, p.z - z), jump });
    for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) { e.shield = 0; g.damageEnemy(e, 100, "body", e.pos); }
    for (const e of g.events.splice(0)) {
      if (e.type === "fight" || e.type === "cleared") seen.push(`${e.type} ${e.area.id}`);
      if (e.type === "bombPlanted" || e.type === "bombBlast" || e.type === "won") seen.push(e.type);
      if (e.type === "fell") { falls++; leg = 5; }
    }
  }
  assert.equal(g.over, "won", `stopped at ${g.deck.id}, leg ${leg}, ${JSON.stringify(g.player.pos)}`);
  assert.ok(falls <= 1, `${falls} falls`);
  assert.deepEqual(seen, ["fight basin", "cleared basin", "bombPlanted", "fight generator", "bombBlast", "cleared generator", "won"]);
});

test("each area can be crossed by walkers and has clear places to appear", () => {
  const walls = [...FALLS.blocks.filter((b) => b.solid), ...FALLS.gates].map(toBox);
  for (const { id, bounds, ground, perches, air, hides = [] } of FALLS.areas) {
    const field = new FlowField(walls, bounds, 0.95);
    field.aim(FALLS.checkpoints.find((c) => c.id === id)!);
    const clear = (kind: EnemyKind, x: number, y: number, z: number) => assert.equal(new Enemy(kind, walls, { x, y, z }, Math.random).overlaps(), false, `${kind} in ${id} at ${x}, ${z}`);
    for (const [x, z] of ground) {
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

test("dying takes the bomb back, and the guards' yard can be tried again", () => {
  const g = atBomb();
  plant(g);
  run(g, 5);
  g.hurtPlayer(10000, { x: 0, y: 1, z: -170 });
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
