import test from "node:test";
import assert from "node:assert/strict";
import { ARENA } from "./arena.ts";
import { Cloak } from "../src/behaviours/cloak.ts";
import { LOOP, type EnemyKind } from "../src/config.ts";
import { Game, type Input } from "../src/game.ts";
import { BUILT, ENEMIES } from "../src/models.ts";
import { makeup, PLATING } from "../src/plating.ts";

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
const alone = (kind: EnemyKind, z = -9) => {
  const g = new Game(ARENA, "explore", seeded(5)), p = g.player.pos, e = g.place(kind, { x: p.x, y: ENEMIES[kind].fly ? 3 : 0, z: p.z + z });
  e.state = "move";
  g.enemies = [e];
  run(g, 0.1);
  g.enemies = [e];
  g.shots = [];
  return { g, e };
};
const part = (kind: EnemyKind, from: string) => BUILT[kind].find((p) => p.from === from)!;

test("a plate dampens shots until it falls off, and the skeleton under it takes more", () => {
  const { g, e } = alone("trooper"), chest = part("trooper", "chest"), hp = makeup("trooper").plates.get("chest")!.hp;
  const hurt = (on: typeof chest, much: number) => { const was = e.hp; g.damageEnemy(e, much, "body", e.pos, on); return was - e.hp; };
  assert.ok(Math.abs(hurt(chest, hp / 2) - (hp / 2) * (1 - PLATING.damp)) < 1e-6);
  assert.ok(!e.lost.has(chest));
  hurt(chest, hp);
  assert.ok(e.lost.has(chest));
  assert.equal(g.wrecks.list.length, 1, "it lies on the floor");
  assert.ok(Math.abs(hurt(part("trooper", "torso"), 4) - 4 * PLATING.bare) < 1e-6);
});

test("shots at the front of a robot meet its plates, and pass where one is gone", () => {
  for (const kind of ["trooper", "brute", "sniper"]) {
    const { e } = alone(kind), { plateOf, plates } = makeup(kind), d = { x: Math.sin(e.yaw), y: 0, z: Math.cos(e.yaw) };
    const at = e.pointOn("torso", part(kind, "chest").pos), o = { x: at.x + d.x * 5, y: at.y, z: at.z + d.z * 5 }, back = { x: -d.x, y: 0, z: -d.z };
    if (e.shield) e.shield = 0;
    const hit = e.hit(o, back)!;
    assert.ok(hit.zone === "body" && hit.part && plateOf.has(hit.part), kind);
    for (const p of plates.values()) for (const q of p.parts) e.lost.add(q);
    const bare = e.hit(o, back);
    assert.ok(!bare?.part || !plateOf.has(bare.part), kind);
  }
});

test("without an arm a robot stays calm and only loses the weapon on it", () => {
  for (const [kind, arm] of [["trooper", "arm.R"], ["trooper", "arm.L"], ["brute", "low.R"], ["sniper", "back.L"], ["rusher", "arm.R"]] as const) {
    const { g, e } = alone(kind, -12);
    e.sever(arm);
    assert.ok(e.hp > 0 && !e.wild && !e.crippled, `${kind} ${arm}`);
    let fastest = 0;
    const seen: Game["events"] = [];
    for (let i = 0; i < 12; i++) {
      seen.push(...run(g, 0.5));
      fastest = Math.max(fastest, Math.hypot(e.vel.x, e.vel.z));
    }
    if (kind !== "rusher" && kind !== "sniper") assert.ok(fastest < ENEMIES[kind].walk * 1.3 || kind === "brute", `${kind} walks at ${fastest}`);
    const said = (...names: string[]) => seen.some((v) => v.type === "windup" && names.includes(v.weapon as string));
    if (arm === "arm.R" && kind === "trooper") assert.ok(!said("bolts"), "its gun is gone");
    if (arm === "arm.L") assert.ok(said("bolts"), "its gun is still there");
  }
});

test("without any gun a robot walks up and strikes, and a drone only circles", () => {
  for (const kind of ["trooper", "brute", "sniper", "lurker"]) {
    const { g, e } = alone(kind, -9);
    for (const [name, l] of makeup(kind).limbs) if (l.what === "arm") e.sever(name);
    assert.ok(e.unarmed && !e.wild, kind);
    const seen = run(g, 6);
    assert.ok(!g.shots.length && seen.some((v) => v.type === "slash"), kind);
  }
  const { g, e } = alone("drone");
  e.sever("gun");
  run(g, 5);
  assert.ok(g.enemies.includes(e) && !g.shots.length && Math.hypot(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z) > 2);
});

test("a Stalker that loses its rail gun while it hides comes out, runs at the player and uses what it has left", () => {
  const { g, e } = alone("sniper", -20);
  e.enter("cloak");
  run(g, 1);
  e.sever("arms");
  run(g, 1.5);
  const p = g.player.pos, far = () => Math.hypot(e.pos.x - p.x, e.pos.z - p.z), before = far();
  const used = new Set<string>();
  for (let i = 0; i < 20; i++) {
    for (const v of run(g, 1)) if (v.type === "windup" && v.kind === "sniper") used.add(v.weapon);
    assert.notEqual(e.state, "cloak");
    assert.ok(e.find(Cloak)!.much < 0.01, "in plain sight");
  }
  assert.ok(far() < 4 && far() <= before, `${far().toFixed(1)} m away`);
  assert.deepEqual([...used].sort(), ["blade", "needles"]);
});

test("without a leg a robot crawls slowly, and one with a gun goes on shooting", () => {
  for (const kind of ["trooper", "brute", "sniper", "lurker", "rusher"]) {
    const { g, e } = alone(kind, -12), [name] = [...makeup(kind).limbs].find(([, l]) => l.what === "leg")!;
    e.sever(name);
    assert.ok(e.hp > 0 && e.crawls && !e.wild, kind);
    run(g, 0.7);
    const from = { ...e.pos }, seen = run(g, 3);
    const way = Math.hypot(e.pos.x - from.x, e.pos.z - from.z);
    assert.ok(way > 0.8 && way < ENEMIES[kind].walk * 3 * 0.7, `${kind} crawled ${way}`);
    if (kind !== "rusher") assert.ok(g.shots.length || seen.some((v) => v.type === "windup"), `${kind} shoots`);
    if (ENEMIES[kind].rig.kind === "biped") assert.ok(e.pointOn("head", part(kind, "globe").pos).y < e.pos.y + e.height * 0.5, `${kind} is on the floor`);
  }
});

test("a drone falls without a rotor, breaks apart where it lands, and smokes for a while", () => {
  const { g, e } = alone("drone");
  g.damageEnemy(e, makeup("drone").limbs.get("rotorF.R")!.hp + 1, "body", e.pos, part("drone", "motorF"));
  assert.equal(g.enemies.length, 0);
  const w = g.wrecks.list.find((w) => w.whole)!;
  assert.ok(w.fragile && w.links.length && w.smoke > 0);
  run(g, 2.5);
  assert.ok(!w.fragile && !w.links.length && w.smoke > 0);
  run(g, 5);
  assert.ok(w.resting && w.smoke === 0);
  assert.ok(Math.max(...w.pieces.map((p) => p.pos.distanceTo(w.pieces[0].pos))) > 0.6, "its pieces lie apart");
});

test("a blast takes plates off on the side it came from", () => {
  const { g, e } = alone("brute");
  e.shield = 0;
  g.damageEnemy(e, 300, "body", e.pointOn("torso", part("brute", "chest").pos), "blast");
  assert.ok(e.lost.has(part("brute", "chest")) && !e.lost.has(part("brute", "shin")));
});

test("a Giant Knight loses a leg at any point in the fight, and crawls and fights on", () => {
  const { g, e } = alone("giant", -14), leg = [...makeup("giant").limbs].find(([, l]) => l.what === "leg")![1];
  e.shield = 0;
  for (let i = 0; i < 60 && !e.crawls; i++) g.damageEnemy(e, leg.hp / 20, "body", e.pos, leg.parts.find((p) => !e.lost.has(p) && makeup("giant").bare.has(p))!);
  assert.ok(e.crawls && e.hp > e.def.hp * 0.5 && e.phase === 0, `${e.hp} left in phase ${e.phase}`);
  run(g, 1.5);
  const from = { ...e.pos }, seen = run(g, 6);
  assert.ok(Math.hypot(e.pos.x - from.x, e.pos.z - from.z) > 1, "it crawls");
  assert.ok(e.pointOn("head", part("giant", "globe").pos).y < e.pos.y + e.height * 0.5, "it is on the floor");
  assert.ok(seen.some((v) => v.type === "windup"), "it goes on fighting");
});

test("a hit says whether a plate took it, so white chips only fly from armor", () => {
  const { g, e } = alone("trooper"), chest = part("trooper", "chest"), bare = [...makeup("trooper").bare][0];
  const armor = (on: typeof chest) => { g.events.length = 0; g.damageEnemy(e, 1, "body", e.pos, on); return g.events.flatMap((v) => (v.type === "hit" ? [v.armor] : [])); };
  assert.deepEqual([armor(chest), armor(bare)], [[true], [false]]);
});

test("the Sentry only loses plates", () => {
  const { g, e } = alone("torus");
  e.shield = 0;
  for (const p of BUILT.torus.filter((p) => p.zone !== "head").slice(0, 60)) g.damageEnemy(e, 60, "body", e.pos, p);
  assert.ok(!e.arms && !e.crawls);
});
