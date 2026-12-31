import test from "node:test";
import assert from "node:assert/strict";
import { ARENA } from "./arena.ts";
import { LOOP, type EnemyKind } from "../src/config.ts";
import { Game, type Input } from "../src/game.ts";
import { SPIRE } from "../src/map.ts";
import { WRECK } from "../src/wreck.ts";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const idle: Input = { forward: 0, strafe: 0, sprint: false, jump: false, dash: false, slide: false, yaw: 0, pitch: 0, fire: false, aim: false, reload: false, select: null };
const run = (g: Game, seconds: number) => {
  const seen: Game["events"] = [];
  for (let i = 0; i < seconds / LOOP.step; i++) {
    g.health = 100;
    g.step(LOOP.step, idle);
    seen.push(...g.events);
    g.events.length = 0;
  }
  return seen;
};
const broken = (kind: EnemyKind, seed = 4) => {
  const g = new Game(ARENA, "explore", seeded(seed)), e = g.place(kind, { x: 0, y: kind === "drone" ? 3 : 0, z: 4 });
  e.state = "move";
  run(g, 0.2);
  g.enemies = [e];
  g.shots = [];
  g.damageEnemy(e, 1e6, "body", e.pos);
  for (let i = 0; i < 2 && e.hp > 0; i++) { run(g, 2.1); e.shield = 0; g.damageEnemy(e, 1e6, "body", e.pos); }
  if (e.def.blast) run(g, e.def.blast.fuse + 0.1);
  return { g, e };
};

test("a destroyed robot falls into a few large pieces that come to rest on the ground", () => {
  const want: [EnemyKind, string[]][] = [
    ["drone", ["gun", "head", "rotorB.L", "rotorB.R", "rotorF.L", "rotorF.R", "torso"]],
    ["trooper", ["arm.L", "arm.R", "head", "thigh.L", "thigh.R", "torso"]],
    ["rusher", ["arm.L", "arm.R", "femurB.L", "femurB.R", "femurF.L", "femurF.R", "head", "tail", "torso"]],
    ["brute", ["back.L", "back.R", "head", "low.L", "low.R", "thigh.L", "thigh.R", "torso", "up.L", "up.R"]],
    ["lurker", ["femurB.L", "femurB.R", "femurF.L", "femurF.R", "head", "tail1", "torso"]],
    ["sniper", ["arms", "back.L", "back.R", "head", "thigh.L", "thigh.R", "torso"]],
    ["torus", ["fan.L", "fan.R", "head", "podLow.L", "podLow.R", "podUp.L", "podUp.R", "rail.L", "rail.R", "tail", "torso"]],
  ];
  for (const [kind, names] of want) for (let seed = 1; seed < 4; seed++) {
    const { g, e } = broken(kind, seed), w = g.wrecks.list[0];
    assert.equal(g.enemies.includes(e), false, kind);
    assert.deepEqual(w.pieces.map((p) => p.name).sort(), names, kind);
    const said = run(g, WRECK.settle + 1).filter((v) => v.type === "debris");
    assert.ok(said.length >= 3 && said.length <= names.length * 2, `${kind}: ${said.length} knocks`);
    assert.ok(w.resting, `${kind} lies still`);
    for (const p of w.pieces) {
      assert.ok(p.pos.y > -0.05 && p.pos.y < p.radius + 0.1, `${kind} ${p.name} at ${p.pos.y}`);
      assert.ok(Math.hypot(p.pos.x - w.at.x, p.pos.z - w.at.z) < 9, `${kind} ${p.name} stays close`);
    }
  }
});

test("a head that is shot off lies there on its own, and is not there twice", () => {
  const g = new Game(ARENA, "explore", seeded(4)), e = g.place("trooper", { x: 0, y: 0, z: 4 });
  e.state = "move";
  run(g, 0.1);
  g.damageEnemy(e, e.def.headHp, "head", e.pos);
  assert.deepEqual(g.wrecks.list.map((w) => w.pieces.map((p) => p.name)), [["head"]]);
  g.damageEnemy(e, 1e6, "body", e.pos);
  assert.ok(!g.wrecks.list[1].pieces.some((p) => p.name === "head"));
});

test("wrecks stay while the player is in the area, and go once the player has left it or starts again", () => {
  const g = new Game(SPIRE, "mission", seeded(2)), area = SPIRE.areas[0], { x0, x1, z0, z1, top } = area.bounds;
  const middle = { x: (x0 + x1) / 2, y: top, z: (z0 + z1) / 2 };
  g.player.teleport(SPIRE.checkpoints.find((c) => c.id === area.id)!);
  run(g, 0.1);
  assert.equal(g.area, area);
  const e = g.place("trooper", middle);
  e.state = "move";
  g.damageEnemy(e, 1e6, "body", e.pos);
  run(g, 20);
  assert.equal(g.wrecks.list.length, 1);
  g.cleared.add(area.id);
  g.fight = null;
  g.enemies = [];
  g.player.teleport({ x: x1 + 20, y: 90, z: z1 + 20 });
  run(g, WRECK.sink + 0.2);
  assert.equal(g.wrecks.list.length, 0);
});

test("ammo boxes and orbs slide out from under the pieces", () => {
  const { g } = broken("brute");
  run(g, 6);
  const w = g.wrecks.list[0];
  for (const p of w.pieces) g.drops.list.push({ slot: "primary", pos: { x: p.pos.x, y: 0, z: p.pos.z }, vel: { x: 0, y: 0, z: 0 }, age: 1, landed: true });
  g.player.teleport({ x: 0, y: 0, z: 20 });
  run(g, 6);
  for (const d of g.drops.list) for (const p of w.pieces) assert.ok(!p.covers(d.pos), p.name);
});
