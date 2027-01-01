import test from "node:test";
import assert from "node:assert/strict";
import { Arsenal, type Host, type Trigger, type WeaponEvent } from "../src/arsenal.ts";
import type { Box } from "../src/map.ts";
import { GRENADE, MELEE } from "../src/abilities/index.ts";
import { DEFAULT_LOADOUT } from "../src/weapons.ts";

const DT = 1 / 120, eye = { x: 0, y: 1.65, z: 0 };
const idle: Trigger = { yaw: 0, pitch: 0, fire: false, aim: false, reload: false, grenade: false, melee: false, select: null };
const FLOOR: Box = { minX: -50, maxX: 50, minY: -1, maxY: 0, minZ: -50, maxZ: 50 };

function robot(x: number, z: number, y = 0) {
  return {
    kind: "trooper", pos: { x, y, z }, hp: 100, shield: 0, covers: () => false, presence: 1, lift: 0, height: 2, tall: 2, halfWidth: 0.4, def: { solid: 0 }, stunned: 0, hurt: 0,
    nearMiss: () => false, hit: () => null as { distance: number; zone: string } | null,
    shock(seconds: number) { this.stunned = Math.max(this.stunned, seconds); return seconds; },
  };
}
type Robot = ReturnType<typeof robot>;

function setup(robots: Robot[], walls: Box[] = [FLOOR]) {
  const events: WeaponEvent[] = [];
  const host = {
    enemies: robots, walls, noise: null, random: () => 0.5, emit: (e: WeaponEvent) => events.push(e),
    damageEnemy: (e: Robot, n: number) => { e.hurt += n; e.hp -= n; }, hurtPlayer: () => assert.fail("your own gear hurt you"), playerChest: () => ({ x: 0, y: 1.2, z: 0 }),
  } as unknown as Host;
  const a = new Arsenal(host, DEFAULT_LOADOUT);
  const run = (seconds: number, t: Partial<Trigger> = {}) => { for (let i = 0; i < Math.round(seconds / DT); i++) a.step(DT, { ...idle, ...t }, eye); };
  return { a, run, events, count: (type: string) => events.filter((e) => e.type === type).length };
}

/** One press, then nothing until the blast has flown for a while. */
const blast = (s: ReturnType<typeof setup>, flight = 1) => { s.run(DT, { melee: true }); s.run(MELEE.release + flight); };

test("the blast charges, goes where you look then, bends to a close enemy, and stuns only that one without damage", () => {
  const near = robot(1, -12), other = robot(-4, -12), s = setup([near, other]);
  s.run(DT, { melee: true, yaw: 2 });
  s.run(MELEE.release - 0.05, { yaw: 2 });
  assert.equal(s.count("armBlast"), 0);
  s.run(1);
  assert.deepEqual([near.hurt, near.stunned, other.hurt, other.stunned], [0, MELEE.stun, 0, 0]);
  assert.deepEqual([s.count("stunned"), s.count("armBlast")], [1, 1]);
  assert.ok(Math.abs(s.a.gear.get("melee")!.wait - (MELEE.cooldown - MELEE.release - 0.95 - DT)) < 0.03);
});

test("the blast has no range limit, does not pull far to the side, and stops at walls", () => {
  const far = robot(1, -150), s = setup([far]);
  blast(s, 3);
  assert.deepEqual([far.hurt, far.stunned], [0, MELEE.stun]);
  const aside = robot(9, -100), m = setup([aside]);
  blast(m, MELEE.life + 0.1);
  assert.deepEqual([aside.stunned, m.a.gear.thrown.length], [0, 0]);
  const hidden = robot(0, -8), w = setup([hidden], [FLOOR, { minX: -5, maxX: 5, minY: 0, maxY: 5, minZ: -5, maxZ: -4 }]);
  blast(w);
  assert.deepEqual([hidden.stunned, w.count("shock")], [0, 1]);
});

test("a charge is lost when you start again", () => {
  const s = setup([]);
  s.run(DT, { melee: true });
  s.run(0.5);
  s.a.refill();
  s.run(2);
  assert.deepEqual([s.count("armLost"), s.count("armBlast")], [1, 0]);
});

/** Throws a grenade level and runs until it has discharged. */
const grenade = (s: ReturnType<typeof setup>) => { s.run(DT, { grenade: true }); s.run(GRENADE.release + GRENADE.air + 0.1); };
const at = (s: ReturnType<typeof setup>, type: string) => s.events.find((e) => e.type === type) as unknown as { at: { x: number; y: number; z: number }; time: number };

test("a grenade rises off the ground where it lands, charges, and goes off once", () => {
  const s = setup([]);
  s.run(DT, { grenade: true });
  while (!s.count("grenadeLand")) s.run(DT);
  const land = at(s, "grenadeLand"), top = { ...land.at, y: GRENADE.hover };
  assert.ok(land.at.y > 0 && land.at.y < 0.15 && land.at.z < -9 && land.at.z > -17, JSON.stringify(land));
  assert.equal(land.time, GRENADE.wait);
  s.run(GRENADE.wait - 0.05);
  const { pos } = s.a.gear.thrown[0];
  assert.deepEqual([s.count("shock"), pos.x, pos.z], [0, top.x, top.z]);
  assert.ok(Math.abs(pos.y - top.y) < 0.01, String(pos.y));
  s.run(0.1);
  assert.deepEqual([s.count("shock"), s.a.gear.thrown.length], [1, 0]);
  s.run(3);
  assert.equal(s.count("shock"), 1);
});

test("its blast runs outward, stuns the near ones first and does no damage, and walls stop it", () => {
  const s = setup([]);
  grenade(s);
  const { z } = at(s, "shock").at;
  const close = robot(1.5, z), edge = robot(-7, z), out = robot(10, z), behind = robot(0, z - 3), above = robot(-1, z, 3.5);
  const wall: Box = { minX: -1.2, maxX: 1.2, minY: 0, maxY: 6, minZ: z - 1.7, maxZ: z - 1.4 };
  const all = [close, edge, out, behind, above], t = setup(all, [FLOOR, wall]);
  t.run(DT, { grenade: true });
  while (!t.count("shock")) t.run(DT);
  t.run(0.1);
  assert.deepEqual([close.stunned, edge.stunned], [GRENADE.stun, 0]);
  t.run(0.3);
  assert.deepEqual(all.map((r) => r.stunned), [GRENADE.stun, GRENADE.stun, 0, 0, GRENADE.stun]);
  assert.ok(all.every((r) => r.hurt === 0));
  assert.equal(t.count("stunned"), 3);
});

test("a grenade that hits a robot drops at its feet and waits there", () => {
  const r = robot(0, -8), s = setup([r]);
  r.hit = ((from: { z: number }, d: { z: number }) => d.z < 0 && from.z > -7.6 ? { distance: (from.z + 7.6) / -d.z, zone: "body" } : null) as typeof r.hit;
  s.run(DT, { grenade: true });
  while (!s.count("grenadeLand")) { assert.equal(s.count("shock"), 0); s.run(DT); }
  const land = at(s, "grenadeLand").at;
  assert.ok(land.z > -7.7 && land.z < -5.5 && land.y < 0.15, JSON.stringify(land));
  assert.deepEqual([s.count("grenadeBounce"), r.hurt], [1, 0]);
  s.run(GRENADE.wait + 0.2);
  assert.deepEqual([s.count("shock"), r.stunned], [1, GRENADE.stun]);
});

test("a grenade that never lands still goes off", () => {
  const s = setup([], []);
  grenade(s);
  assert.deepEqual([s.count("grenadeLand"), s.count("shock")], [0, 1]);
});

test("each one recharges, says when it is ready, and refuses until then", () => {
  const s = setup([]);
  s.run(DT, { grenade: true });
  s.run(1);
  s.run(DT, { grenade: true });
  assert.deepEqual([s.count("throw"), s.count("gearWait")], [1, 1]);
  s.run(DT, { melee: true });
  assert.equal(s.count("throw"), 2);
  s.run(GRENADE.cooldown);
  assert.deepEqual([s.count("gearReady"), s.a.gear.get("grenade")!.wait, s.a.gear.get("melee")!.wait], [2, 0, 0]);
  s.run(DT, { grenade: true });
  assert.equal(s.count("throw"), 3);
  s.a.refill();
  assert.deepEqual([s.a.gear.get("grenade")!.wait, s.a.gear.thrown.length, s.a.gear.hand], [0, 0, null]);
});

test("a throw breaks off a reload, and a reload waits for the hand to come back", () => {
  const s = setup([]);
  s.a.ammo[0].magazine = 5;
  s.run(DT, { reload: true });
  s.run(0.5);
  s.run(DT, { melee: true });
  assert.equal(s.a.reload, null);
  s.run(DT, { reload: true });
  assert.equal(s.a.reload, null);
  s.run(MELEE.time);
  s.run(DT, { reload: true });
  assert.notEqual(s.a.reload, null);
});
