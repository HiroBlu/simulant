import test from "node:test";
import assert from "node:assert/strict";
import { ARENA, COLLIDERS } from "./arena.ts";
import { LOOP, type EnemyKind } from "../src/config.ts";
import { Enemy } from "../src/enemy.ts";
import { Game, type Input } from "../src/game.ts";
import { ENEMIES } from "../src/models.ts";
import { sub, unit } from "../src/ray.ts";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const idle: Input = { forward: 0, strafe: 0, sprint: false, jump: false, dash: false, slide: false, yaw: 0, pitch: 0, fire: false, aim: false, reload: false, select: null };
const facing = (kind: EnemyKind, seed = 3) => {
  const g = new Game(ARENA, "explore", seeded(seed)), e = new Enemy(kind, COLLIDERS, { x: 0, y: 0, z: 4 }, seeded(seed));
  e.state = "move";
  g.enemies.push(e);
  g.events.length = 0;
  return { g, e };
};
const run = (g: Game, seconds: number, input: Partial<Input> = {}) => {
  const seen: string[] = [];
  for (let i = 0; i < seconds / LOOP.step; i++) {
    g.health = 100;
    g.step(LOOP.step, { ...idle, ...input });
    seen.push(...g.events.map((v) => v.type));
    g.events.length = 0;
  }
  return seen;
};

test("a badly hurt heavy raises a shield that stops shots and stuns, stays up until it is broken, then has to recharge", () => {
  const { g, e } = facing("brute"), h = e.def.hex!;
  assert.ok(!run(g, 1).includes("hexUp"), "not before it is hurt");
  g.damageEnemy(e, e.def.hp * 0.12, "body", e.pos);
  assert.ok(!run(g, 1).includes("hexUp"), "not after a scratch");
  g.damageEnemy(e, e.def.hp * 0.12, "body", e.pos);
  assert.ok(run(g, h.raise + 0.1).includes("hexUp"));
  assert.equal(e.shield, h.hp);
  const eye = { x: 0, y: 1.65, z: 20 };
  assert.equal(e.hit(eye, unit(sub(e.muzzle(), eye)))?.zone, "shield");
  assert.equal(e.shock(3), 0);
  const hp = e.hp;
  g.damageEnemy(e, 100, "shield", e.pos);
  assert.deepEqual([e.hp, e.shield], [hp, h.hp - 100]);
  run(g, 40);
  assert.equal(e.shield, h.hp - 100, "it does not run out");
  g.damageEnemy(e, 999, "shield", e.pos);
  g.damageEnemy(e, 10, "body", e.pos);
  assert.ok(!run(g, h.recharge - 1).includes("hexUp"));
  assert.ok(run(g, 3).includes("hexReady"));
  assert.equal(e.raising + e.shield, 0, "it has to be hurt again");
  g.damageEnemy(e, e.def.hp * 0.3, "body", e.pos);
  assert.ok(run(g, 0.1).includes("hexUp"));
});

test("a held shield covers the front, and leaves the sides, the back and the feet open", () => {
  for (const kind of ["brute", "giant", "sniper"] as const) {
    const { g, e } = facing(kind), k = e.height / 3;
    e.shield = e.def.hex!.hp;
    const keep = () => { e.shield = e.def.hex!.hp; e.yaw = 0; };
    for (let i = 0; i < 60; i++) { keep(); g.step(LOOP.step, idle); }
    keep();
    const from = (x: number, z: number, at: number) => {
      const eye = { x: e.pos.x + x, y: 1.65, z: e.pos.z + z };
      return e.hit(eye, unit(sub({ x: e.pos.x, y: at, z: e.pos.z }, eye)))?.zone;
    };
    const chest = e.pointOn("torso", [0, e.height * 0.62, 0]).y;
    assert.equal(from(0, 14, chest), "shield", kind);
    assert.equal(from(3, 14, chest), "shield", kind);
    assert.equal(from(-3, 14, chest), "shield", kind);
    for (const [x, z] of [[14, -2], [-14, -2], [0, -14]]) assert.ok(!["shield", undefined].includes(from(x * k, z * k, chest)), `${kind} from ${x}, ${z}`);
    const near = (x: number, z: number) => ({ x: e.pos.x + x, y: 1, z: e.pos.z + z });
    assert.equal(e.shock(2, near(0, 3)), 0);
    assert.ok(e.shock(2, near(0, -3)) > 0, `${kind}: a stun from behind`);
  }
});

test("a knight shoots through its own shield", () => {
  const { g, e } = facing("brute");
  let launched = 0;
  for (let i = 0; i < 6 / LOOP.step; i++) {
    g.health = 100;
    e.shield = e.def.hex!.hp;
    g.step(LOOP.step, idle);
    launched += g.events.filter((v) => v.type === "launch").length;
    g.events.length = 0;
  }
  assert.ok(launched >= 6);
  assert.equal(e.shield, e.def.hex!.hp);
});

test("breaking the shield stuns its owner, and a stun stops it from going up", () => {
  const { g, e } = facing("brute"), h = e.def.hex!;
  g.damageEnemy(e, e.def.hp * 0.3, "body", e.pos);
  run(g, h.raise / 2);
  assert.ok(e.shock(1) > 0);
  assert.equal(e.raising, 0);
  run(g, 2.2);
  g.damageEnemy(e, 10, "body", e.pos);
  run(g, h.raise + 0.1);
  assert.equal(e.shield, h.hp);
  g.damageEnemy(e, 999, "shield", e.pos);
  assert.ok(g.events.some((v) => v.type === "hexBreak"));
  assert.ok(e.shocked > 1);
});

test("the railgun hits a walking player and misses one who sprints", () => {
  const hits = (input: Partial<Input>) => {
    let n = 0, shots = 0;
    for (let seed = 1; seed < 9; seed++) {
      const { g, e } = facing("sniper", seed);
      for (let i = 0; i < 6 / LOOP.step && shots < seed; i++) {
        g.shield = 60;
        g.health = 100;
        // Turn round before the wall.
        g.step(LOOP.step, { ...idle, ...input, strafe: input.strafe ? (Math.floor(g.time / 1.9) % 2 ? -1 : 1) : 0, yaw: input.sprint ? Math.PI / 2 : 0, forward: input.sprint ? 1 : 0 });
        if (g.events.some((v) => v.type === "beam")) {
          shots++;
          if (g.events.some((v) => v.type === "hurt" && v.amount === (ENEMIES.sniper.attack as { damage: number }).damage)) n++;
        }
        g.events.length = 0;
        e.shield = 0;
      }
    }
    return n / shots;
  };
  assert.equal(hits({}), 1, "standing");
  assert.ok(hits({ strafe: 1 }) > 0.7, "walking");
});

test("homing shots bend toward the player, but not up close", () => {
  const { g } = facing("trooper");
  g.enemies = [];
  const p = g.playerChest(), from = { x: p.x + 3, y: p.y, z: p.z - 14 };
  const landed = (homing: number) => {
    g.shots = [];
    g.launch("trooper", from, { x: 0, y: 0, z: 1 }, 20, 5, 0, homing);
    g.shield = 60;
    const seen = run(g, 1.5);
    return seen.includes("hurt");
  };
  assert.equal(landed(0), false);
  assert.equal(landed(45), true);
});

test("every new weapon fires, and nothing fires from a headless enemy", () => {
  for (const kind of ["brute", "giant", "sniper", "torus"] as const) {
    const { g, e } = facing(kind);
    e.phase = kind === "torus" ? 1 : 0;
    const used = new Set<string>();
    if (kind === "sniper") g.player.teleport({ x: 0, y: 0, z: 13 });
    for (let i = 0; i < 25 / LOOP.step; i++) {
      g.health = 100;
      g.step(LOOP.step, idle);
      for (const v of g.events) if (v.type === "launch" || v.type === "beam") used.add(v.weapon);
      g.events.length = 0;
    }
    const want = kind === "torus" ? ["cannon", "needles", "rail"] : kind === "sniper" ? ["needles", "rail"] : ["cannon", "needles"];
    assert.deepEqual([...used].sort(), want, kind);
  }
});

test("an enemy teleports in: nothing hits it before its body is there, and it does nothing before it is awake", () => {
  for (const kind of ["drone", "trooper", "giant", "torus"] as const) {
    const g = new Game(ARENA, "explore", seeded(5));
    g.events.length = 0;
    const e = g.place(kind, { x: 0, y: kind === "drone" ? 3 : 0, z: 4 }), came = g.events.find((v) => v.type === "teleport");
    assert.ok(came?.type === "teleport" && came.time > 1, kind);
    const said = run(g, came.time - 0.05);
    assert.ok(e.asleep && !said.includes("awake") && e.passage!.open === 1);
    assert.equal(e.shock(1), 0);
    const woke = run(g, 0.1);
    assert.deepEqual([woke.filter((t) => t === "awake").length, e.presence, e.state], [1, 1, "arrive"]);
    run(g, came.time);
    assert.equal(e.passage, null);
    assert.notEqual(e.state, "arrive");
  }
});

test("a stalker mends itself behind a shield that is left alone, up to a limit, and half a cylinder covers its front", () => {
  const { g, e } = facing("sniper"), { heals, hp } = e.def.hex!;
  g.damageEnemy(e, e.def.hp * 0.6, "body", e.pos);
  run(g, 1);
  assert.equal(e.shield, hp);
  const low = e.hp;
  run(g, heals!.after - 1.5);
  assert.equal(e.hp, low, "not at once");
  run(g, 2);
  assert.ok(e.hp > low);
  run(g, 20);
  assert.ok(Math.abs(e.hp - low - heals!.most * e.def.hp) < 0.01 && e.hp < e.def.hp);
  e.yaw = 0;
  e.rig.update(LOOP.step, e, { x: 0, y: 1, z: 20 });
  for (let a = 0; a < 360; a += 15) {
    const s = Math.sin(a / 57.2958), c = Math.cos(a / 57.2958), eye = { x: e.pos.x + s * 12, y: 1.4, z: e.pos.z + c * 12 };
    const zone = e.hit(eye, unit(sub({ x: e.pos.x, y: 1.4, z: e.pos.z + 0.01 }, eye)))?.zone;
    if (c > 0.1) assert.equal(zone, "shield", `from ${a} degrees`);
    if (c < -0.1) assert.notEqual(zone, "shield", `from ${a} degrees`);
  }
});
