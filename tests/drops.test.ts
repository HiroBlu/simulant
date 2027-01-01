import test from "node:test";
import assert from "node:assert/strict";
import { Arsenal, type Host } from "../src/arsenal.ts";
import type { EnemyKind } from "../src/config.ts";
import { ENEMIES } from "../src/models.ts";
import { Game } from "../src/game.ts";
import { MAPS, SPIRE, type Box } from "../src/map.ts";
import { FlowField } from "../src/nav.ts";
import { idle } from "./pilot.ts";
import { BOX, Drops } from "../src/drops.ts";
import { SLOTS, weapon } from "../src/weapons.ts";

const DT = 1 / 120;
function setup() {
  const events: { type: string; slot: string }[] = [], you = { x: 0, y: 1, z: 0 };
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const arms = new Arsenal({ random } as Host, { primary: "joyeuse", secondary: "durendal", heavy: "almace" });
  const body = { hurt: false, restored: 0 };
  const drops = new Drops({ random, get hurt() { return body.hurt; }, restore: () => { body.restored++; body.hurt = false; }, arms, playerChest: () => you, floorBelow: () => 0, emit: (e) => events.push(e as (typeof events)[0]) });
  const run = (seconds: number) => { for (let i = 0; i < seconds / DT; i++) drops.step(DT); };
  return { body, drops, arms, events, you, run };
}

test("small enemies drop only primary ammo, and knights always drop secondary and heavy, and stalkers secondary and sometimes heavy", () => {
  for (const kind of Object.keys(ENEMIES) as EnemyKind[]) {
    const s = setup(), n = 2000;
    for (let i = 0; i < n; i++) s.drops.roll(kind, { x: 0, y: 1, z: 0 });
    for (const slot of SLOTS) {
      const share = s.drops.list.filter((d) => d.slot === slot).length / n;
      assert.ok(Math.abs(share - (ENEMIES[kind].drops[slot] ?? 0)) < 0.04, `${kind} ${slot} ${share}`);
      assert.equal(share === 1, (slot === "secondary" && kind === "sniper") || (slot !== "primary" && ["brute", "giant"].includes(kind)), `${kind} ${slot}`);
    }
  }
  const has = (slot: "primary" | "secondary" | "heavy") => Object.entries(ENEMIES).filter(([, d]) => d.drops[slot]).map(([k]) => k);
  assert.ok(["drone", "trooper"].every((k) => has("primary").includes(k)));
  assert.ok(!has("primary").includes("brute"));
  assert.deepEqual(has("secondary"), ["brute", "sniper", "giant", "torus", "titan"]);
  assert.deepEqual(has("heavy"), ["brute", "sniper", "giant", "torus", "titan"]);
});

test("a box lands, waits while that ammo is full, then fills only its own slot", () => {
  const s = setup();
  while (!s.drops.list.some((d) => d.slot === "heavy")) s.drops.roll("sniper", { x: 0, y: 2, z: -8 });
  s.drops.list = s.drops.list.filter((d) => d.slot === "heavy").slice(0, 1);
  s.run(2);
  assert.ok(s.drops.list[0].landed && s.drops.list[0].pos.y === 0);
  s.you.z = -8;
  s.run(1);
  assert.equal(s.drops.list.length, 1);
  for (const a of s.arms.ammo) a.reserve = 0;
  s.run(1);
  assert.equal(s.drops.list.length, 0);
  assert.deepEqual(s.arms.ammo.map((a) => a.reserve), [0, 0, 5]);
  assert.equal(s.events.at(-1)!.type, "pickup");
});

test("a box that nobody takes goes away", () => {
  const s = setup();
  while (!s.drops.list.length) s.drops.roll("trooper", { x: 0, y: 1, z: 20 });
  s.run(BOX.life + 0.1);
  assert.equal(s.drops.list.length, 0);
});

test("only the knight and up sometimes leave a regen orb, and it waits until you are hurt", () => {
  assert.deepEqual(Object.keys(ENEMIES).filter((k) => ENEMIES[k].drops.regen), ["brute", "sniper", "giant", "torus", "titan"]);
  for (const kind of Object.keys(ENEMIES) as EnemyKind[]) {
    const s = setup(), n = 2000;
    for (let i = 0; i < n; i++) s.drops.roll(kind, { x: 0, y: 1, z: 0 });
    const share = s.drops.list.filter((d) => d.slot === "regen").length / n;
    assert.ok(Math.abs(share - (ENEMIES[kind].drops.regen ?? 0)) < 0.04 && share < 1, `${kind} ${share}`);
  }
  const s = setup();
  while (!s.drops.list.some((d) => d.slot === "regen")) s.drops.roll("brute", { x: 0, y: 1, z: 0 });
  s.drops.list = s.drops.list.filter((d) => d.slot === "regen");
  s.run(2);
  assert.equal(s.drops.list.length, 1);
  s.body.hurt = true;
  s.run(1);
  assert.equal(s.drops.list.length, 0);
  assert.equal(s.body.restored, 1);
  assert.equal(s.events.at(-1)!.type, "regenOrb");
});

test("with every gun empty in a fight, one box of primary ammo drops nearby", () => {
  const g = new Game(SPIRE, "mission", () => 0.5), c = SPIRE.checkpoints.find((c) => c.id === "yard")!;
  g.player.teleport(c);
  const run = (seconds: number) => {
    for (let i = 0; i < seconds / DT; i++) {
      g.health = 100;
      g.step(DT, idle);
    }
  };
  for (let i = 0; i < 40 && !g.fight; i++) {
    const { x0, x1, z0, z1 } = SPIRE.areas[0].bounds;
    g.player.teleport({ x: (x0 + x1) / 2, y: SPIRE.areas[0].bounds.top, z: (z0 + z1) / 2 });
    run(0.1);
  }
  assert.ok(g.fight);
  run(5);
  assert.equal(g.drops.list.length, 0);
  for (const a of g.arms.ammo) a.magazine = a.reserve = 0;
  run(5);
  const boxes = g.drops.list.filter((d) => d.slot === "primary");
  const got = g.arms.ammo[0].magazine + g.arms.ammo[0].reserve;
  assert.ok(boxes.length === 1 || got > 0, `${boxes.length} boxes`);
  for (const d of boxes) assert.ok(Math.hypot(d.pos.x - g.player.pos.x, d.pos.z - g.player.pos.z) < 7);
});

test("what a stalker leaves on a high place comes down to where the player can walk, in the Arctic and elsewhere", () => {
  for (const id of ["arctic", "spire", "dunes", "falls", "jungle"] as const) for (const a of MAPS[id].areas) for (const [x, y, z] of a.perches ?? []) {
    const g = new Game(MAPS[id], "explore"), { bounds: b } = a, mid = { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 }, floor = (x: number, z: number) => g.ground?.(x, z) ?? b.top;
    g.area = a;
    g.player.teleport({ ...mid, y: floor(mid.x, mid.z) });
    g.player.pos.y = floor(mid.x, mid.z);
    (g as unknown as { small: FlowField }).small = new FlowField((g as unknown as { walls: Box[] }).walls, b, 0.5); // as in a fight, before anyone has looked for a way
    const e = g.place("sniper", { x, y, z });
    g.enemies.push(e);
    for (let i = 0; i < 20 && g.enemies.includes(e); i++) { e.invulnerable = 0; g.damageEnemy(e, 9999, "body", e.pos); }
    const green = g.drops.list.filter((d) => d.slot === "secondary");
    assert.equal(green.length, 1, `${id} ${a.id} at ${x}, ${z}`);
    for (let i = 0; i < 360 && !green[0].landed; i++) g.drops.step(DT);
    const { pos } = green[0], high = pos.y - floor(pos.x, pos.z);
    assert.ok(green[0].landed || !g.drops.list.includes(green[0]), "it lands or is taken");
    assert.ok(high < 1.5, `${id} ${a.id} at ${x}, ${z}: ${high.toFixed(1)} m up`);
  }
});

test("one green box holds two magazines, and one of a heavy weapon holds one", () => {
  const s = setup();
  for (const a of s.arms.ammo) a.reserve = 0;
  s.drops.give("secondary", { x: 0, y: 1, z: 0 });
  s.drops.give("heavy", { x: 0, y: 1, z: 0 });
  s.run(2);
  assert.deepEqual(s.arms.ammo.map((a, i) => a.reserve / weapon(s.arms.ids[i]).magazine), [0, 2, 1]);
});
