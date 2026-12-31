import test from "node:test";
import assert from "node:assert/strict";
import { DIFFICULTY, FIGHT, HEALTH, SHIELD, LOOP, type EnemyKind } from "../src/config.ts";
import { Enemy } from "../src/enemy.ts";
import { Game, type Input } from "../src/game.ts";
import { SPIRE, toBox } from "../src/map.ts";
import { ENEMIES } from "../src/models.ts";
import { FlowField } from "../src/nav.ts";
import { terrainFaces } from "../src/terrain.ts";
import { sub, unit } from "../src/ray.ts";
import { idle, Pilot } from "./pilot.ts";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (g: Game, seconds: number, input: Partial<Input> = {}, immortal = true) => {
  for (let i = 0; i < seconds / LOOP.step; i++) {
    if (immortal && !g.down) g.health = HEALTH.max;
    g.step(LOOP.step, { ...idle, ...input });
  }
};
const area = (id: string) => SPIRE.areas.find((a) => a.id === id)!;
/** A game where everything before this area is won, with the player at its checkpoint. */
const at = (id: string, seed = 5) => {
  const g = new Game(SPIRE, "mission", seeded(seed));
  for (const a of SPIRE.areas.slice(0, SPIRE.areas.indexOf(area(id)))) {
    g.cleared.add(a.id);
    for (const gate of a.opens) (g as unknown as { setGate(id: string, closed: boolean): void }).setGate(gate, false);
  }
  g.player.teleport(SPIRE.checkpoints.find((c) => c.id === id)!);
  return g;
};
const torusFight = () => {
  const g = at("crown");
  run(g, 0.1);
  g.player.teleport({ x: 5, y: 50, z: 17 });
  run(g, 2.5);
  assert.equal(g.boss?.kind, "torus");
  while (g.boss!.state === "arrive") run(g, 0.1);
  g.damageEnemy(g.boss!, (g.boss!.def.hp * g.boss!.def.hex!.hurt * 1.01) / g.boss!.def.bodyMult, "body", g.boss!.pos);
  while (!g.boss!.shield) run(g, 0.1);
  g.shots = [];
  return { g, e: g.boss! };
};

test("the Spire plays from the garden to the final boss, and every gate opens on the way", () => {
  const g = new Game(SPIRE, "mission", seeded(8)), pilot = new Pilot();
  const kinds = new Set<EnemyKind>(), said: string[] = [];
  let falls = 0;
  for (let i = 0; i < 400 / LOOP.step && !g.over; i++) {
    g.health = HEALTH.max;
    g.step(LOOP.step, g.fight ? idle : pilot.input(g));
    for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) {
      kinds.add(e.kind);
      e.shield = 0;
      g.damageEnemy(e, 100, "body", e.pos);
    }
    for (const e of g.events) {
      if (e.type === "fight" || e.type === "cleared") said.push(`${e.type} ${e.area.id}`);
      if (e.type === "fell") falls++;
    }
    g.events.length = 0;
  }
  assert.equal(g.over, "won", `stopped at ${g.deck.id}`);
  assert.ok(falls <= 2, `${falls} falls`);
  assert.deepEqual(said, SPIRE.areas.flatMap((a) => [`fight ${a.id}`, `cleared ${a.id}`]));
  assert.deepEqual([...kinds].sort(), ["brute", "drone", "giant", "lurker", "rusher", "sniper", "torus", "trooper"]);
});

test("each area can be crossed by walkers and has clear places to appear", () => {
  const walls = SPIRE.blocks.filter((b) => b.solid).map(toBox);
  for (const { id, bounds, ground, perches, air, boss } of SPIRE.areas) {
    const field = new FlowField(walls, bounds, 0.95), c = SPIRE.checkpoints.find((c) => c.id === id)!;
    field.aim(id === "crown" ? { x: 0, y: 50, z: 17 } : c);
    const clear = (kind: EnemyKind, x: number, y: number, z: number) =>
      assert.equal(new Enemy(kind, walls, { x, y, z }, Math.random).overlaps(), false, `${kind} in ${id} at ${x}, ${z}`);
    for (const [x, z] of ground) {
      clear("brute", x, bounds.top, z);
      assert.ok(field.direction(x, z), `route in ${id} from ${x}, ${z}`);
    }
    for (const p of perches) clear("sniper", ...p);
    for (const p of air) clear("drone", ...p);
    if (boss) clear(boss.base === "axiom" ? "giant" : "torus", ...boss.at);
  }
});

test("falling puts you back on the last platform for a fifth of your health", () => {
  const g = new Game(SPIRE, "mission", seeded(5));
  g.player.teleport({ x: -33.5, y: 4.51, z: 34 });
  run(g, 0.3);
  assert.equal(g.deck.id, "A.2");
  for (let i = 0; i < 4 / LOOP.step && g.health === HEALTH.max; i++) g.step(LOOP.step, { ...idle, forward: 1 });
  run(g, 0.2, {}, false);
  assert.equal(g.health, 80);
  assert.equal(g.deck.id, "A.2");
  assert.equal(g.player.grounded, true);
});

test("a fight locks its doors, and dying returns you to its checkpoint with full health and ammo", () => {
  const g = at("court");
  run(g, 0.2);
  assert.equal(g.isClosed("court.in"), true);
  assert.equal(g.isClosed("court.out"), true);
  g.player.teleport({ x: -157, y: -12, z: 178 });
  run(g, 3);
  assert.ok(g.enemies.length > 0);
  g.arms.ammo[0] = { magazine: 1, reserve: 2 };
  g.health = 1;
  g.shield = 0;
  g.hurtPlayer(50, g.player.pos);
  run(g, 1);
  assert.ok(g.down > 0);
  assert.ok(g.orb, "the revive orb is out");
  run(g, FIGHT.respawn - 0.95);
  assert.deepEqual([g.down, g.health, g.deaths, g.enemies.length], [0, HEALTH.max, 1, 0]);
  assert.deepEqual(g.arms.ammo[0], { magazine: 30, reserve: 120 });
  assert.ok(Math.hypot(g.player.pos.x + 155.8, g.player.pos.z - 172) < 0.1);
  g.hurtPlayer(50, g.player.pos);
  assert.ok(g.rising > 0 && g.shield === SHIELD.max, "nothing hurts you while you get up");
  run(g, FIGHT.rise);
  assert.deepEqual([g.rising, g.orb], [0, null]);
  const told = g.events.map((e) => e.type).filter((t) => ["lost", "orb", "respawn", "revive", "risen"].includes(t));
  assert.deepEqual(told, ["lost", "orb", "respawn", "revive", "risen"]);
});

test("the energy shields stay up until the mid boss dies", () => {
  const g = at("shieldHall");
  const shields = ["shield.1", "shield.2", "shield.3"];
  run(g, 2.5);
  assert.equal(g.boss?.kind, "giant");
  for (let phase = 0; phase < 3; phase++) {
    assert.ok(shields.every((s) => g.isClosed(s)));
    g.damageEnemy(g.boss!, 9999, "body", g.boss!.pos);
  }
  assert.ok(shields.every((s) => !g.isClosed(s)));
  assert.equal(g.enemies.length, 0, "its helpers go with it");
});

test("enemies stay inside the area while the player runs around", () => {
  for (const id of ["yard", "grove", "columnHall", "court", "vault", "hanging", "shieldHall", "crown"]) {
    const rnd = seeded(id.length * 77), g = at(id);
    run(g, 0.2, id === "crown" ? { forward: 1 } : {});
    if (id === "crown") g.player.teleport({ x: 6, y: 50, z: 17 });
    const b = area(id).bounds;
    let input: Partial<Input> = {};
    for (let i = 0; i < 40 / LOOP.step; i++) {
      if (rnd() < 0.01) input = { forward: 1, sprint: rnd() < 0.5, yaw: rnd() * 6.283 };
      run(g, LOOP.step, { ...input, jump: rnd() < 0.03, dash: rnd() < 0.01, slide: rnd() < 0.01 });
      for (const e of g.enemies) {
        const { x, y, z } = e.pos;
        if ((e.overlaps() && !e.surface?.lean) || x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || y < b.top - 0.01) assert.fail(`${id}: ${e.kind} ${e.state} at ${JSON.stringify(e.pos)}`);
      }
    }
    assert.ok(g.fight, "still fighting");
    assert.ok(g.player.pos.y > b.top - 0.01);
  }
});

test("Torus: a panel stops shots, a gap lets them through, and phase two adds a second ring", () => {
  const { g, e } = torusFight();
  const eye = { x: 0, y: 51.65, z: 18 };
  const share = () => {
    let open = 0;
    for (let i = 0; i < 720; i++) {
      e.age = i / 6;
      if (e.hit(eye, unit(sub(e.pointOn("hull", [0, 4.4, 0.7]), eye)))!.zone !== "shield") open++;
    }
    return open / 720;
  };
  const one = share();
  assert.ok(one > 0.2 && one < 0.3, `one ring is open ${one}`);
  g.damageEnemy(e, 99999, "head", e.pos);
  assert.equal(e.hp, ENEMIES.torus.hp * 0.66, "one blow can't skip a phase");
  g.damageEnemy(e, 500, "head", e.pos);
  assert.equal(e.hp, ENEMIES.torus.hp * 0.66, "invulnerable for a moment");
  const two = share();
  assert.ok(two > 0.02 && two < 0.12, `two rings are open ${two}`);
  run(g, 1.5);
  assert.equal(g.enemies.filter((o) => o.kind === "drone").length, 2);
});

test("Torus: breaking the shield stuns it, and the shield returns once it has recharged", () => {
  const { g, e } = torusFight(), { hp, recharge, raise } = e.def.hex!;
  g.damageEnemy(e, hp, "shield", e.pos);
  assert.deepEqual([e.shield, e.state], [0, "stunned"]);
  run(g, 3.9);
  assert.equal(e.state, "stunned");
  run(g, recharge - 4);
  assert.equal(e.shield, 0);
  g.damageEnemy(e, (e.def.hp * e.def.hex!.hurt * 1.01) / e.def.bodyMult, "body", e.pos);
  run(g, raise + 0.4);
  assert.equal(e.shield, hp);
});

test("Torus: the turning beams hit a player who stands still, and miss one who jumps or hides", () => {
  const hurts = (where: { x: number; z: number }, jumps: boolean) => {
    const { g, e } = torusFight();
    e.shield = 0;
    g.damageEnemy(e, 99999, "body", e.pos);
    run(g, 2.1);
    let hits = 0, swept = false;
    for (let i = 0; i < 60 / LOOP.step; i++) {
      if (!e.sweeping) {
        if (swept) return hits;
        g.player.teleport({ ...where, y: 50 });
      }
      swept ||= !!e.sweeping;
      g.enemies = [e];
      g.shots = [];
      g.mortars = [];
      g.health = HEALTH.max;
      g.events.length = 0;
      // Jump when a beam is about a fifth of a second away.
      const near = e.beams().some(({ from, to }) => {
        const beam = Math.atan2(to.x - from.x, to.z - from.z), me = Math.atan2(g.player.pos.x - from.x, g.player.pos.z - from.z);
        const gap = (me - beam) * e.sweeping!.turn;
        return Math.atan2(Math.sin(gap), Math.cos(gap)) > 0 && Math.atan2(Math.sin(gap), Math.cos(gap)) < 0.35;
      });
      g.step(LOOP.step, { ...idle, jump: jumps && near && g.player.grounded });
      hits += g.events.filter((v) => v.type === "hurt" && v.amount === e.def.sweep!.damage).length;
    }
    return assert.fail("no sweep");
  };
  assert.equal(hurts({ x: 6, z: 16 }, false), 2);
  assert.equal(hurts({ x: 6, z: 16 }, true), 0);
  assert.equal(hurts({ x: 0, z: 10.5 }, false), 0, "cover stops the beams");
});

test("Torus: its head comes off only in the last phase, then it fires blind, and its end wins the mission", () => {
  const { g, e } = torusFight();
  g.damageEnemy(e, 800, "head", e.pos);
  assert.equal(e.molted, false);
  for (let i = 0; i < 2; i++) {
    g.damageEnemy(e, 99999, "body", e.pos);
    run(g, 2.1);
  }
  g.damageEnemy(e, ENEMIES.torus.headHp, "head", e.pos);
  assert.deepEqual([e.molted, e.shield], [true, 0]);
  run(g, 1);
  assert.equal(e.state, "spray");
  g.damageEnemy(e, 99999, "body", e.pos);
  assert.equal(e.state, "dying");
  assert.equal(g.enemies.length, 1, "its helpers fall first");
  g.health = 40;
  run(g, 2.8, {}, false);
  assert.equal(g.over, null);
  run(g, 0.4, {}, false);
  assert.equal(g.over, "won");
  assert.ok(g.health >= 40, "no blast");
});

test("a shut gate leaves no way past it, and an open one lets you through", () => {
  const g = new Game(SPIRE, "explore"), set = (id: string, shut: boolean) => (g as unknown as { setGate(id: string, closed: boolean): void }).setGate(id, shut);
  const way = (gate: (typeof SPIRE.gates)[number]) => {
    const wide = gate.d > gate.w;
    for (let across = -6; across <= 6; across += 0.25) for (let up = 0; up <= 3.5; up += 0.5) {
      const at = (t: number) => ({ x: gate.x + (wide ? t : across), y: gate.y - gate.h / 2 + up + 0.01, z: gate.z + (wide ? across : t) });
      let clear = true;
      for (let t = -1.2; t <= 1.2 && clear; t += 0.1) clear = !g.player.overlaps(at(t));
      if (clear) return true;
    }
    return false;
  };
  for (const gate of SPIRE.gates) {
    assert.ok(way(gate), `${gate.id} open`);
    set(gate.id, true);
    // This one stands free across a floating slab.
    if (gate.id !== "shield.2") assert.ok(!way(gate), `${gate.id} shut`);
    set(gate.id, false);
  }
});

test("an enemy that gets out of a locked area is brought back", () => {
  const g = new Game(SPIRE), court = SPIRE.areas.find((a) => a.id === "court")!;
  g.player.teleport({ x: -161, y: -12, z: 172 });
  for (let i = 0; i < 3 / LOOP.step; i++) { g.health = HEALTH.max; g.step(LOOP.step, idle); }
  const e = g.enemies[0];
  e.teleport({ x: -141, y: -8, z: 172 });
  for (let i = 0; i < 2 / LOOP.step; i++) { g.health = HEALTH.max; g.step(LOOP.step, idle); }
  assert.ok(e.pos.x > court.bounds.x0 && e.pos.x < court.bounds.x1, `${e.pos.x}`);
});

test("taking too long brings backup and more pressure, in steps, and dying starts it over", () => {
  const g = new Game(SPIRE), yard = SPIRE.areas.find((a) => a.id === "yard")!, p = yard.pressure!;
  const wait = (seconds: number) => { for (let i = 0; i < seconds / LOOP.step; i++) { g.health = HEALTH.max; g.step(LOOP.step, idle); } };
  g.player.teleport(SPIRE.checkpoints.find((c) => c.id === "yard")!);
  g.player.teleport({ ...g.player.pos, x: g.player.pos.x - 1 });
  wait(p.after - 1);
  assert.equal(g.pressure, 0);
  const before = g.enemiesLeft;
  wait(2);
  assert.ok(Math.abs(g.pressure - p.urge) < 1e-9 && g.events.some((e) => e.type === "backup"));
  assert.equal(g.enemiesLeft, before + 2);
  wait(p.every * 5);
  assert.ok(g.enemiesLeft <= p.most + 3, `${g.enemiesLeft}`);
  assert.ok(g.pressure <= 1);
  g.shield = 0;
  g.health = 1;
  g.hurtPlayer(50, g.player.pos);
  g.step(LOOP.step, idle);
  for (let i = 0; i < 5 / LOOP.step; i++) g.step(LOOP.step, idle);
  assert.equal(g.pressure, 0);
});

test("a player who runs low gets drones that surely drop primary ammo, so a boss fight can't run dry", () => {
  const g = at("crown");
  g.player.teleport({ x: 0, y: 50, z: 24 });
  run(g, 4);
  assert.equal(g.boss?.kind, "torus");
  run(g, FIGHT.supply + 2);
  assert.equal(g.enemies.length, 1, "nobody comes while there is ammo");
  Object.assign(g.arms.ammo[0], { magazine: 0, reserve: 0 });
  run(g, FIGHT.supply + 1.5);
  assert.deepEqual(g.enemies.map((e) => e.kind), ["torus", "drone", "drone"]);
  g.drops.list = [];
  for (let i = 0; i < 20; i++) g.drops.roll("drone", { x: 0, y: 51, z: -20 });
  assert.equal(g.drops.list.length, 20);
});

test("no rock from the terrain stands inside a room or in front of a door", () => {
  const faces = terrainFaces(SPIRE.terrain!, SPIRE.platforms);
  for (const f of SPIRE.platforms) {
    const inside = faces.filter((t) => {
      const [x, y, z] = [0, 1, 2].map((n) => (t[0][n] + t[1][n] + t[2][n]) / 3);
      return x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1 && y > f.top && y < f.top + 3;
    });
    assert.equal(inside.length, 0, f.id);
  }
});

test("easy and medium are gentler than hard, and hard changes nothing", () => {
  assert.deepEqual({ ...DIFFICULTY.hard }, { name: "Hard", hurt: 1, power: 1, wait: 1, rush: 1 });
  const results = (["easy", "medium", "hard"] as const).map((difficulty) => {
    const g = new Game(SPIRE, "mission", seeded(3));
    g.difficulty = difficulty;
    g.shield = 0;
    g.hurtPlayer(40, g.player.pos);
    const e = g.place("brute", { x: 0, y: 0, z: 200 }), hp = e.hp;
    g.damageEnemy(e, 50, "body", e.pos);
    return { lost: HEALTH.max - g.health, dealt: hp - e.hp };
  });
  assert.ok(results[0].lost < results[1].lost && results[1].lost < results[2].lost);
  assert.equal(results[2].lost, 40);
  assert.ok(results[0].dealt > results[1].dealt && results[1].dealt > results[2].dealt);
});
