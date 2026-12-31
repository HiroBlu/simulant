import test from "node:test";
import assert from "node:assert/strict";
import { Arsenal, type Host } from "../src/arsenal.ts";
import type { EnemyKind } from "../src/config.ts";
import { ENEMIES } from "../src/models.ts";
import { Game } from "../src/game.ts";
import { SPIRE } from "../src/map.ts";
import { idle } from "./pilot.ts";
import { BOX, Drops } from "../src/drops.ts";
import { DEFAULT_LOADOUT, SLOTS } from "../src/weapons.ts";

const DT = 1 / 120;
function setup() {
  const events: { type: string; slot: string }[] = [], you = { x: 0, y: 1, z: 0 };
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const arms = new Arsenal({ random } as Host, DEFAULT_LOADOUT);
  const body = { hurt: false, restored: 0 };
  const drops = new Drops({ random, get hurt() { return body.hurt; }, restore: () => { body.restored++; body.hurt = false; }, arms, playerChest: () => you, floorBelow: () => 0, emit: (e) => events.push(e as (typeof events)[0]) });
  const run = (seconds: number) => { for (let i = 0; i < seconds / DT; i++) drops.step(DT); };
  return { body, drops, arms, events, you, run };
}

test("small enemies drop only primary ammo, heavy ammo comes from the stalker and bosses, and no box is certain", () => {
  for (const kind of Object.keys(ENEMIES) as EnemyKind[]) {
    const s = setup(), n = 2000;
    for (let i = 0; i < n; i++) s.drops.roll(kind, { x: 0, y: 1, z: 0 });
    for (const slot of SLOTS) {
      const share = s.drops.list.filter((d) => d.slot === slot).length / n;
      assert.ok(Math.abs(share - (ENEMIES[kind].drops[slot] ?? 0)) < 0.04, `${kind} ${slot} ${share}`);
      assert.ok(share < 1);
    }
  }
  const has = (slot: "primary" | "secondary" | "heavy") => Object.entries(ENEMIES).filter(([, d]) => d.drops[slot]).map(([k]) => k);
  assert.ok(["drone", "trooper"].every((k) => has("primary").includes(k)));
  assert.ok(!has("primary").includes("brute"));
  assert.deepEqual(has("secondary"), ["brute", "sniper", "giant", "torus"]);
  assert.deepEqual(has("heavy"), ["sniper", "giant", "torus"]);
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
  assert.deepEqual(Object.keys(ENEMIES).filter((k) => ENEMIES[k].drops.regen), ["brute", "sniper", "giant", "torus"]);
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
