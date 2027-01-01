import test from "node:test";
import assert from "node:assert/strict";
import { Arsenal, type Host, type Trigger, type WeaponEvent } from "../src/arsenal.ts";
import { BONUS, DEFAULT_LOADOUT, SETS, SLOTS, WEAPON_IDS, inSlot, readLoadout, weapon, type GunSet, type WeaponId } from "../src/weapons.ts";

const DT = 1 / 120, eye = { x: 0, y: 1.65, z: 0 };
const idle: Trigger = { yaw: 0, pitch: 0, fire: false, aim: false, reload: false, select: null };
const FLOOR = { minX: -50, maxX: 50, minY: -1, maxY: 0, minZ: -50, maxZ: 50 };
const WALL = { minX: -50, maxX: 50, minY: 0, maxY: 20, minZ: -21, maxZ: -20 };

/** One weapon in its own slot, on a floor in front of a wall, with an optional target. */
function setup(id: WeaponId, targetZ?: number, walls = [FLOOR, WALL]) {
  const events: WeaponEvent[] = [], hits: number[] = [], hurt: number[] = [];
  const target = targetZ === undefined ? null : {
    pos: { x: 0, y: 0, z: targetZ }, hp: 1e6, shield: 0, covers: () => false, presence: 1, lift: 0, height: 2, tall: 2, halfWidth: 0.4, def: { solid: 0 }, nearMiss() {},
    hit: (o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }) => {
      const t = (targetZ! - o.z) / d.z;
      return t > 0 && Math.abs(o.x + d.x * t) < 0.4 && o.y + d.y * t > 0 && o.y + d.y * t < 2 ? { distance: t, zone: "body" } : null;
    },
  };
  let seed = 7;
  const host = {
    enemies: target ? [target] : [], walls, noise: null, random: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    emit: (e: WeaponEvent) => events.push(e), damageEnemy: (_e: unknown, n: number) => hits.push(n), hurtPlayer: (n: number) => hurt.push(n), playerChest: () => ({ x: 0, y: 1.2, z: 0 }),
  } as unknown as Host;
  const a = new Arsenal(host, { ...DEFAULT_LOADOUT, [weapon(id).slot]: id });
  a.slot = SLOTS.indexOf(weapon(id).slot);
  const run = (seconds: number, t: Partial<Trigger> = {}) => { for (let i = 0; i < Math.round(seconds / DT); i++) a.step(DT, { ...idle, ...t }, eye); };
  return { a, run, events, hits, hurt, ammo: a.ammo[a.slot], count: (type: string) => events.filter((e) => e.type === type).length };
}

test("every slot has a choice, and reload steps happen in order inside the reload", () => {
  for (const s of SLOTS) assert.ok(inSlot(s).length >= 2);
  for (const id of WEAPON_IDS) {
    const { steps, reload } = weapon(id), times = steps.map(([, t]) => t);
    assert.deepEqual(times, [...times].sort((a, b) => a - b), id);
    assert.ok(times.at(-1)! < reload, id);
  }
});

test("each weapon fires at its own rate, empties, reloads by itself and keeps count of its rounds", () => {
  for (const id of WEAPON_IDS) {
    const w = weapon(id), s = setup(id);
    const seconds = Math.min(1.5, (w.magazine / w.burst) * w.interval - 0.01);
    s.run(seconds, { fire: true });
    const expected = Math.min(w.magazine, Math.ceil(seconds / w.interval) * w.burst);
    // One that has to get up to speed has its own test below.
    if (!w.spin) assert.ok(Math.abs(s.count("shot") - expected) <= Math.max(w.burst - 1, 1, expected * 0.05), `${id} fired ${s.count("shot")}, expected ${expected}`);
    assert.equal(s.ammo.magazine, w.magazine - s.count("shot"), id);

    s.ammo.magazine = 0;
    s.run(0.02);
    s.run(1.2, { fire: true });
    assert.ok(s.a.reload !== null || s.ammo.magazine > 0, `${id} reloads when empty`);
    s.run(8);
    assert.equal(s.ammo.magazine + s.ammo.reserve + 0, Math.min(w.reserve, w.magazine + s.ammo.reserve), id);
    assert.equal(s.ammo.magazine, w.magazine, `${id} is full`);
    assert.equal(s.count("loaded"), 1, id);
    for (const [step] of w.steps) assert.ok(s.events.some((e) => e.type === "reloadStep" && e.step === step), `${id} ${step}`);
  }
});

test("unused rounds are kept, and swapping cancels a reload", () => {
  const s = setup("joyeuse");
  s.run(0.25, { fire: true });
  assert.equal(s.ammo.magazine, 27);
  s.run(DT, { reload: true });
  s.run(0.5);
  s.run(DT, { select: 1 });
  s.run(3);
  assert.equal(s.ammo.magazine, 27);
  s.run(DT, { select: "last" });
  s.run(0.5);
  s.run(DT, { reload: true });
  s.run(1.8);
  assert.deepEqual(s.ammo, { magazine: 30, reserve: 117 });
});

test("a reload key pressed while the gun is busy is remembered, on every gun", () => {
  for (const id of WEAPON_IDS) {
    const w = weapon(id);
    // Right after a shot, in the middle of a burst or while a railgun charges, even with fire held down.
    for (const fire of [false, true]) {
      const s = setup(id);
      s.ammo.magazine = Math.max(s.ammo.magazine - 1, 1);
      s.run(DT, { fire: true });
      s.run(DT, { fire, reload: true });
      s.run((w.charge ?? 0) + w.interval + 0.05, { fire });
      assert.deepEqual([id, fire, s.count("reload"), s.count("shot")], [id, fire, 1, w.burst]);
    }
    // While it is drawn.
    const d = setup(id);
    d.ammo.magazine = 0;
    d.a.sinceSwap = 0;
    d.run(DT, { reload: true });
    d.run(w.draw + 0.02);
    assert.equal(d.count("reload"), 1, id);
  }
});

test("firing again or swapping forgets a remembered reload, and a full gun ignores the key", () => {
  const s = setup("durendal");
  s.run(DT, { fire: true });
  s.run(0.1, { reload: true });
  s.run(1, { fire: true });
  assert.deepEqual([s.count("reload"), s.count("shot")], [0, 2]);
  s.run(DT, { reload: true });
  s.run(DT, { select: "next" });
  s.run(2);
  assert.equal(s.count("reload"), 0);
  const full = setup("joyeuse");
  full.run(DT, { reload: true });
  full.run(0.2, { fire: true });
  assert.ok(full.count("shot") > 0);
});

test("the shotgun loads shell by shell, and firing stops it", () => {
  const s = setup("durendal");
  s.ammo.magazine = 1;
  s.run(DT, { reload: true });
  s.run(1.4);
  assert.deepEqual([s.ammo.magazine, s.count("reloadStep")], [3, 3]);
  s.run(DT, { fire: true });
  s.run(0.5);
  assert.deepEqual([s.a.reload, s.ammo.magazine], [null, 3]);
  s.run(DT, { fire: true });
  assert.equal(s.count("shot"), 1);
});

test("damage falls with distance", () => {
  const near = setup("curtana", -8), far = setup("curtana", -28);
  for (const s of [near, far]) s.run(1, { fire: true, aim: true });
  assert.equal(Math.max(...near.hits), 15);
  assert.ok(Math.max(...far.hits) < 7);
});

test("the sniper is exact when aimed and wild from the hip", () => {
  const spread = (aim: boolean) => {
    const s = setup("hauteclere", undefined, [WALL]);
    s.run(0.5, { aim });
    s.run(3.5, { aim, fire: true });
    return Math.max(...s.events.flatMap((e) => (e.type === "shot" ? e.ends.map((p) => Math.abs(p.x)) : [])));
  };
  assert.ok(spread(true) < 0.1);
  assert.ok(spread(false) > 0.2);
});

test("the railgun charges before it fires, goes through a line of enemies, and stops at a shield", () => {
  const s = setup("hauteclere", -5), host = (s.a as unknown as { host: { enemies: object[] } }).host;
  const at = (z: number, zone: string) => ({ ...host.enemies[0], def: { solid: 0, hex: { hp: 400, energyShots: 2 } }, hit: () => ({ distance: -z, zone }) });
  host.enemies.push(at(-8, "body"), at(-11, "shield"), at(-14, "body"));
  s.run(0.5, { aim: true });
  s.run(DT, { aim: true, fire: true });
  s.run(0.2, { aim: true });
  assert.deepEqual([s.count("charge"), s.count("shot"), s.a.charge > 0.5], [1, 0, true]);
  s.run(0.12, { aim: true });
  assert.equal(s.count("shot"), 1);
  assert.deepEqual(s.hits.map(Math.round), [170, 170, 200]);
  s.run(1);
  s.run(DT, { fire: true });
  s.run(DT, { select: 0 });
  s.run(1);
  assert.deepEqual([s.count("shot"), s.count("chargeEnd")], [1, 1]);
});

test("a rocket bursts on an enemy, and close to a wall it hurts you", () => {
  const s = setup("balmung", -10);
  s.run(0.5, { fire: true });
  assert.deepEqual([s.count("blast"), s.a.rounds.length], [1, 0]);
  assert.ok(s.hits[0] > 300);
  assert.equal(s.hurt.length, 0);
  const close = setup("balmung", undefined, [{ ...WALL, minZ: -3, maxZ: -2 }]);
  close.run(0.3, { fire: true });
  assert.ok(close.hurt[0] > 20 && close.hurt[0] < 85, String(close.hurt[0]));
});

test("a grenade bounces, stays in the room and goes off on time", () => {
  const s = setup("almace", undefined, [FLOOR, WALL]);
  s.run(DT, { fire: true, pitch: -0.2 });
  for (let i = 0; i < 1.5 / DT; i++) {
    s.run(DT);
    for (const r of s.a.rounds) assert.ok(r.pos.y > 0 && r.pos.z > -20, JSON.stringify(r.pos));
  }
  assert.ok(s.count("bounce") > 0);
  s.run(0.2);
  assert.equal(s.count("blast"), 1);
});

test("two full energy shots break a shield of any strength, and heavy weapons do more to bosses only", () => {
  const first = (id: WeaponId, shield: number, boss: boolean) => {
    const s = setup(id, -6), e = s.a["host"].enemies[0] as unknown as { shield: number; def: object; hit: unknown };
    e.def = { solid: 0, phases: boss ? [{}] : [], hex: { hp: 2 * shield, energyShots: 2 } };
    e.shield = shield;
    const hit = e.hit as (o: object, d: object) => { distance: number } | null;
    if (shield) e.hit = (o: object, d: object) => { const h = hit(o, d); return h && { ...h, zone: "shield" }; };
    s.run(1, { aim: true });
    s.run(DT, { aim: true, fire: true });
    s.run(0.4);
    return s.hits[0];
  };
  for (const id of WEAPON_IDS) {
    const { slot } = weapon(id), plain = first(id, 0, false), near = (a: number, b: number) => assert.ok(Math.abs(a / b - 1) < 0.01, `${id} ${a} ${b}`);
    // Seven of nine pellets are a full blast.
    for (const hp of [200, 500]) near(first(id, hp, false), slot === "secondary" ? hp / ((weapon(id).shieldShots ?? 1) * (weapon(id).pellets > 1 ? 7 : 1)) : plain);
    near(first(id, 0, true), plain * (slot === "heavy" ? BONUS.heavyOnBoss : 1));
  }
});

test("a damaged saved loadout falls back to the default", () => {
  assert.deepEqual(readLoadout(null), DEFAULT_LOADOUT);
  assert.deepEqual(readLoadout("{oops"), DEFAULT_LOADOUT);
  assert.deepEqual(readLoadout("null"), DEFAULT_LOADOUT);
  assert.deepEqual(readLoadout('{"primary":"balmung","heavy":"hrunting"}'), { ...DEFAULT_LOADOUT, heavy: "hrunting" });
});

test("bullets take time to arrive, fall on the way, and each trigger pull lands once", () => {
  const { bullet, interval } = weapon("failnot"), away = 21;
  const s = setup("failnot", -away, [FLOOR]);
  s.run(DT, { fire: true, aim: true });
  assert.equal(s.count("shot"), 1);
  s.run(away / bullet!.speed - 3 * DT, { aim: true });
  assert.equal(s.hits.length, 0, "still in the air");
  s.run(5 * DT, { aim: true });
  assert.equal(s.hits.length, 1);
  assert.ok(interval > away / bullet!.speed);
  // Nothing in the way but the floor and a far wall.
  const far = setup("framea", undefined, [{ ...WALL, minZ: -101, maxZ: -100, minY: -50 }]);
  far.run(1, { aim: true });
  far.run(DT, { fire: true, aim: true });
  far.run(100 / weapon("framea").bullet!.speed + 0.03, { aim: true });
  const at = far.events.flatMap((e) => (e.type === "wallHit" ? [e.at] : []));
  assert.equal(at.length, 1);
  assert.ok(at[0].y < eye.y - 0.8, `fell to ${at[0].y}`);
  const pellets = setup("gaebolg", -4);
  pellets.run(DT, { fire: true });
  pellets.run(0.1);
  assert.ok(pellets.hits.length >= 7);
});

test("the anti-materiel round goes through everyone in line, and a rifle round stops at the first", () => {
  for (const [id, many] of [["gungnir", 2], ["failnot", 1]] as const) {
    const s = setup(id, -8), first = s.a["host"].enemies[0], behind = setup(id, -12).a["host"].enemies[0];
    s.a["host"].enemies.push(behind);
    assert.notEqual(first, behind);
    s.run(1, { aim: true });
    s.run(DT, { aim: true, fire: true });
    s.run(0.2, { aim: true });
    assert.equal(s.hits.length, many, id);
  }
});

test("the rotary gun starts slowly, speeds up, and slows down again when let go", () => {
  const s = setup("tonbokiri"), { spin, interval } = weapon("tonbokiri");
  s.run(DT, { fire: true });
  assert.equal(s.count("shot"), 1, "the first round comes at once");
  s.run(0.5, { fire: true });
  const early = s.count("shot");
  s.run(spin!.time, { fire: true });
  const before = s.count("shot");
  s.run(0.5, { fire: true });
  assert.ok(Math.abs(s.count("shot") - before - 0.5 / interval) <= 1);
  assert.ok(early < 0.75 * (s.count("shot") - before));
  assert.equal(s.a.turning, 1);
  s.run(spin!.time + 0.1);
  assert.equal(s.a.turning, 0);
});

test("an airburst shell goes off beside a target that it misses", () => {
  const s = setup("brionac", -10);
  // Aimed a metre to the side of it, with nothing else near.
  s.run(DT, { fire: true, yaw: 0.1, pitch: 0.03 });
  s.run(0.5, { yaw: 0.1 });
  const blast = s.events.find((e) => e.type === "blast");
  assert.ok(blast && "at" in blast && Math.abs((blast.at as { z: number }).z + 10) < 1.6, JSON.stringify(blast));
  assert.ok(s.hits[0] > 20);
});

test("both sets fill every slot, and a saved gun that is gone gives its replacement", () => {
  for (const s of SLOTS) for (const set of Object.keys(SETS) as GunSet[]) assert.ok(inSlot(s, set).length >= 2, `${set} ${s}`);
  assert.ok(inSlot("primary").every((id) => weapon(id).slot === "primary"));
  for (const id of WEAPON_IDS) assert.equal(!!weapon(id).bullet || !!weapon(id).shell?.proximity, weapon(id).set === "ballistic", id);
  assert.deepEqual(readLoadout('{"primary":"tizona","heavy":"tonbokiri"}'), { ...DEFAULT_LOADOUT, primary: "tilida", heavy: "tonbokiri" });
});
