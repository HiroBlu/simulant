import test from "node:test";
import assert from "node:assert/strict";
import { ARENA, COLLIDERS, GROUND_SPAWNS, PERCHES, ROOM } from "./arena.ts";
import { HEALTH, SHIELD, LOOP, type EnemyKind } from "../src/config.ts";
import { Visor } from "../src/behaviours/visor.ts";
import { Enemy } from "../src/enemy.ts";
import { Game, type Input } from "../src/game.ts";
import { BUILT, ENEMIES } from "../src/models.ts";
import { FlowField } from "../src/nav.ts";
import { sub, unit } from "../src/ray.ts";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const idle: Input = { forward: 0, strafe: 0, sprint: false, jump: false, dash: false, slide: false, yaw: 0, pitch: 0, fire: false, aim: false, reload: false, select: null };
const run = (g: Game, seconds: number, input: Partial<Input> = {}) => {
  for (let i = 0; i < seconds / LOOP.step; i++) g.step(LOOP.step, { ...idle, ...input });
};
/** An enemy standing still in front of the player, with its attacks held off. */
const dummy = (g: Game, kind: EnemyKind, z = 12) => {
  const e = new Enemy(kind, COLLIDERS, { x: 0, y: 0, z }, seeded(3));
  e.state = "move";
  e.cloaked = 0; // some come in unseen
  g.enemies.push(e);
  return e;
};
const toward = (from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }) => unit(sub(to, from));
const chestOf = (e: Enemy) => {
  const { bounds: b, bone } = BUILT[e.kind].find((p) => p.id === "torso")!;
  return e.pointOn(bone, [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, b.maxZ]);
};
const headOf = (e: Enemy) => {
  // The cameras, or whatever part of the head reaches furthest forward.
  const parts = BUILT[e.kind].filter((p) => p.zone === "head" && !p.mirror);
  const { bounds: b, bone } = parts.find((p) => p.id === "eyeGem") ?? parts.sort((a, c) => c.bounds.maxZ - a.bounds.maxZ)[0];
  return e.pointOn(bone, [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2]);
};

test("every spawn point, and perch is clear, and ground spawns can walk to the player", () => {
  const field = new FlowField(COLLIDERS, ARENA.areas[0].bounds, 0.95);
  field.aim({ x: 0, y: 0, z: 20 });
  for (const [x, z] of GROUND_SPAWNS) {
    const y = Math.abs(x) > 12 ? ROOM.floorY : 0;
    const e = new Enemy("brute", COLLIDERS, { x, y, z }, Math.random);
    assert.equal(e.overlaps(), false, `spawn ${x}, ${z}`);
    assert.ok(field.direction(x, z), `route from ${x}, ${z}`);
  }
  for (const [x, y, z] of PERCHES) assert.equal(new Enemy("sniper", COLLIDERS, { x, y, z }, Math.random).overlaps(), false, `perch ${x}, ${y}, ${z}`);
  for (const [x, z] of GROUND_SPAWNS) {
    const e = new Enemy("drone", COLLIDERS, { x, y: 3, z }, Math.random);
    assert.equal(e.overlaps(), false, `drone over ${x}, ${z}`);
  }
});

test("one shot to the head kills a trooper, three body shots do too, and body shots alone are slow on a heavy", () => {
  const shots = (kind: "trooper" | "brute", where: "head" | "body") => {
    const g = new Game(ARENA, "explore", seeded(5));
    const e = dummy(g, kind);
    let n = 0;
    while (g.enemies.includes(e) && n < 50) {
      e.state = "move";
      e.shield = 0;
      e.yaw = 0;
      n++;
      g.damageEnemy(e, 50, where, e.pos);
    }
    return n;
  };
  assert.equal(shots("trooper", "head"), 1);
  assert.equal(shots("trooper", "body"), 3);
  assert.equal(shots("brute", "head"), 10);
  assert.equal(shots("brute", "body"), 20);
});

test("only a shot at the head is a critical hit, from the front and from behind", () => {
  for (const kind of ["trooper", "sniper", "brute"] as const) {
    const g = new Game(ARENA, "explore", seeded(5));
    const e = dummy(g, kind);
    e.shield = 0;
    const eye = { x: 0, y: 1.65, z: 20 };
    const visor = e.find(Visor);
    assert.equal(!!visor, kind === "brute", `${kind} visor`);
    if (visor) {
      assert.equal(e.hit(eye, toward(eye, headOf(e)))?.zone, "visor", `${kind} behind its visor`);
      const { hp } = e;
      e.damage(visor.d.hp, "visor");
      assert.deepEqual([e.hp, visor.up], [hp, false], "it takes the hit, and breaks");
    }
    assert.equal(e.hit(eye, toward(eye, headOf(e)))?.zone, "head", `${kind} head`);
    assert.equal(e.hit(eye, toward(eye, chestOf(e)))?.zone, "body", `${kind} chest`);
    const behind = { x: 0, y: headOf(e).y, z: 4 };
    assert.equal(e.hit(behind, toward(behind, headOf(e)))?.zone, "head", `${kind} from behind`);
  }
  const g = new Game(ARENA, "explore", seeded(5));
  const e = new Enemy("drone", COLLIDERS, { x: 0, y: 3, z: 12 }, seeded(3));
  e.state = "move";
  g.enemies.push(e);
  const eye = { x: 0, y: 1.65, z: 18 };
  assert.equal(e.hit(eye, toward(eye, { x: 0, y: 2.87, z: 12.04 }))?.zone, "head", "the drone's globe of eyes is its head");
  e.damage(20, "head");
  assert.deepEqual([e.hp, e.molted], [ENEMIES.drone.hp - 55, false], "critical, but it never comes off");
});

test("a visor covers the cameras only from the front, goes out in a stun, and comes back", () => {
  for (const kind of ["brute", "giant"] as const) {
    const g = new Game(ARENA, "explore", seeded(5)), e = dummy(g, kind), visor = e.find(Visor)!;
    e.shield = 0;
    const at = headOf(e), front = { x: 0, y: at.y, z: 20 }, above = { x: 0, y: at.y + 6, z: at.z - 1 }, behind = { x: 0, y: at.y, z: 4 };
    const zone = (from: typeof at) => e.hit(from, toward(from, at))?.zone;
    assert.deepEqual([zone(front), zone(above), zone(behind)], ["visor", "head", "head"], kind);
    g.peace = true;
    e.shock(1);
    assert.equal(visor.up, false, `${kind}: a stun puts it out`);
    run(g, visor.d.recharge - 0.5);
    assert.equal(visor.up, false);
    run(g, 3);
    assert.equal(visor.up, true, `${kind}: it is back`);
  }
});

test("losing its head makes an enemy rush in and slash", () => {
  const g = new Game(ARENA, "explore", seeded(9));
  const e = dummy(g, "trooper", 6);
  e.damage(25, "head");
  assert.equal(e.molted, true);
  assert.equal(e.hp, ENEMIES.trooper.hp - 68.75, "the hit is critical");
  e.damage(5, "body");
  assert.equal(e.hp, ENEMIES.trooper.hp - 78.75, "without a head, every hit does as much");
  run(g, 4);
  assert.ok(g.health + g.shield < HEALTH.max + SHIELD.max);
});

test("each enemy type can hurt a player who stands still, and standing still loses", () => {
  for (const kind of ["trooper", "drone", "sniper", "brute"] as const) {
    const g = new Game(ARENA, "explore", seeded(21));
    g.step(LOOP.step, idle);
    g.spawn(kind);
    let hurt = 0;
    for (let i = 0; i < 40 / LOOP.step && !hurt; i++) {
      g.step(LOOP.step, idle);
      hurt = g.events.filter((e) => e.type === "hurt").length;
    }
    assert.ok(hurt, `${kind} never landed a hit`);
  }
  const g = new Game(ARENA, "mission", seeded(4));
  run(g, 120);
  assert.ok(g.deaths > 0);
  assert.equal(g.over, null);
});

test("clearing every wave wins, and all enemies turn up", () => {
  const g = new Game(ARENA, "mission", seeded(8));
  const seen: number[] = [];
  for (let i = 0; i < 200 / LOOP.step && !g.over; i++) {
    g.health = HEALTH.max;
    g.step(LOOP.step, idle);
    for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) {
      const n = g.fight!.wave - 1;
      seen[n] = (seen[n] ?? 0) + 1;
      g.damageEnemy(e, 5000, "body", e.pos);
    }
  }
  assert.equal(g.over, "won");
  assert.deepEqual(seen, [3, 5, 3]);
});

test("enemies stay out of walls and inside the room while chasing a moving player", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const rnd = seeded(seed * 77);
    const g = new Game(ARENA, "explore", rnd);
    g.step(LOOP.step, idle);
    for (const kind of ["trooper", "drone", "drone", "sniper", "brute"] as const) g.spawn(kind);
    if (seed > 2) for (const e of g.enemies) if (e.def.headHp < Infinity) e.damage(e.def.headHp, "head");
    let input = { ...idle };
    for (let i = 0; i < 40 / LOOP.step; i++) {
      if (rnd() < 0.01) input = { ...idle, forward: 1, sprint: rnd() < 0.5, yaw: rnd() * 6.283 };
      g.health = HEALTH.max;
      g.step(LOOP.step, { ...input, jump: rnd() < 0.02 });
      for (const e of g.enemies) {
        const p = e.pos;
        const ok = !e.overlaps() && p.x > ROOM.minX && p.x < ROOM.maxX && p.z > -ROOM.maxZ && p.z < -ROOM.minZ && p.y > -0.2;
        if (!ok) assert.fail(`seed ${seed} ${e.kind} ${e.state} at ${JSON.stringify(p)}`);
      }
    }
  }
});

test("a sniper cloaks after its shot, walks somewhere else, and any damage reveals it", () => {
  for (const at of [{ x: 0, y: 0, z: 4 }, { x: 0, y: 1.4, z: -28 }]) {
    const g = new Game({ ...ARENA, areas: ARENA.areas.map((o) => ({ ...o, perches: [] })) }, // with block tops it leaps, see melee.test.ts
      "explore", seeded(5));
    const e = dummy(g, "sniper");
    e.teleport(at);
    let cloaked = 0;
    for (let i = 0; i < 15 / LOOP.step && cloaked < 1; i++) {
      g.health = HEALTH.max;
      g.step(LOOP.step, idle);
      cloaked = g.events.some((v) => v.type === "beam") ? e.cloaked : 0;
    }
    assert.equal(cloaked, 1, "fully cloaked");
    assert.ok(g.events.some((v) => v.type === "beam"), "only after a shot");
    const from = { ...e.pos };
    let walked = 0;
    for (let i = 0; i < 6 / LOOP.step && e.state === "cloak"; i++) {
      g.step(LOOP.step, idle);
      walked = Math.max(walked, Math.hypot(e.pos.x - from.x, e.pos.z - from.z));
    }
    assert.ok(walked > 4, `walked ${walked.toFixed(1)} m from ${JSON.stringify(at)}`);
    assert.ok(Math.abs(e.pos.y - at.y) < 0.3, "stays on its level");

    e.state = "cloak";
    e.time = 0;
    e.cloaked = 1;
    g.damageEnemy(e, 10, "body", e.pos);
    for (let i = 0; i < 0.7 / LOOP.step; i++) g.step(LOOP.step, idle);
    assert.equal(e.cloaked, 0, "revealed");
  }
});

test("drones stay in the air near the player and dodge a near miss", () => {
  const g = new Game(ARENA, "explore", seeded(5));
  g.step(LOOP.step, idle);
  const e = g.spawn("drone");
  let near = 0, steps = 0;
  for (let i = 0; i < 20 / LOOP.step; i++) {
    g.health = HEALTH.max;
    g.step(LOOP.step, idle);
    if (i * LOOP.step < 8 || e.presence < 1) continue;
    steps++;
    assert.ok(e.pos.y > 1.8 && e.pos.y < 6, `height ${e.pos.y}`);
    if (Math.hypot(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z) < 16) near++;
  }
  assert.ok(near / steps > 0.8, `near the player ${near} of ${steps}`);

  e.state = "move";
  e.time = 0;
  e.vel = { x: 0, y: 0, z: 0 };
  const eye = { x: 0, y: 1.65, z: 20 }, before = { ...e.pos };
  e.nearMiss(eye, toward(eye, { x: e.pos.x + 0.6, y: e.pos.y, z: e.pos.z }), 50);
  for (let i = 0; i < 0.35 / LOOP.step; i++) g.step(LOOP.step, idle);
  assert.ok(Math.hypot(e.pos.x - before.x, e.pos.z - before.z) > 1.5);
});

test("a heavy fires a pair of mortars from its back arms, and stops when headless", () => {
  const g = new Game(ARENA, "explore", seeded(5));
  const e = dummy(g, "brute", 0);
  const lobs = (seconds: number) => {
    g.events.length = 0;
    for (let i = 0; i < seconds / LOOP.step; i++) {
      g.health = HEALTH.max;
      g.step(LOOP.step, idle);
    }
    return g.events.filter((v) => v.type === "lob").length;
  };
  assert.equal(lobs(7.4) % 2, 0);
  assert.ok(lobs(12) >= 3);
  e.damage(ENEMIES.brute.headHp, "head");
  assert.equal(lobs(8), 0);
});

test("mortar shells hurt inside their circle, and miss a player who moves", () => {
  const shell = { flight: 1.5, radius: 3, damage: 30 };
  const after = (at: { x: number; y: number; z: number }, input: Partial<Input>) => {
    const g = new Game(ARENA, "explore", seeded(5));
    g.player.teleport(at);
    g.lob({ x: 0, y: 8, z: -12 }, shell);
    run(g, 1.6, input);
    return g.health + g.shield - SHIELD.max;
  };
  assert.equal(after({ x: 0, y: 0, z: 14 }, {}), 70);
  assert.equal(after({ x: 0, y: 0, z: 14 }, { forward: 1 }), 100);
});

test("the shield takes damage first, comes back first, and lets the rest through", () => {
  const g = new Game(ARENA, "explore", seeded(5)), said = () => g.events.splice(0).map((e) => e.type);
  said();
  g.hurtPlayer(25, g.player.pos);
  assert.deepEqual([g.shield, g.health, said()], [SHIELD.max - 25, HEALTH.max, ["shieldHit", "hurt"]]);
  g.hurtPlayer(SHIELD.max, g.player.pos);
  assert.deepEqual([g.shield, g.health, said()], [0, HEALTH.max - 25, ["shieldBreak", "hurt"]]);
  run(g, SHIELD.regenDelay + SHIELD.max / SHIELD.regenRate + 0.1);
  assert.equal(g.shield, SHIELD.max);
  assert.ok(g.health > HEALTH.max - 25 && g.health < HEALTH.max, "health comes back more slowly");
  // Every hit starts the wait again.
  g.hurtPlayer(SHIELD.max, g.player.pos);
  for (let i = 0; i < 3; i++) { run(g, SHIELD.regenDelay - 0.5); g.hurtPlayer(1, g.player.pos); }
  assert.equal(g.shield, 0);
  assert.ok(said().includes("shieldBack"));
});

test("a shocked enemy does nothing for a while, and then goes on", () => {
  const g = new Game(ARENA, "explore", seeded(9)), e = dummy(g, "trooper", 9);
  assert.equal(e.shock(2), 2);
  const from = { ...e.pos };
  run(g, 1.9);
  assert.ok(Math.hypot(e.pos.x - from.x, e.pos.z - from.z) < 0.3);
  assert.equal(g.shots.length, 0);
  assert.equal(g.health + g.shield, HEALTH.max + SHIELD.max);
  run(g, 6);
  assert.equal(e.shocked, 0);
  assert.ok(g.health + g.shield < HEALTH.max + SHIELD.max || g.shots.length > 0 || e.stride > 1);
});
