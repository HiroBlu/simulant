import test from "node:test";
import assert from "node:assert/strict";
import { Shield } from "../src/behaviours/shield.ts";
import { HEALTH, LOOP } from "../src/config.ts";
import { Game } from "../src/game.ts";
import { MAPS, toBox } from "../src/map.ts";
import { idle } from "./pilot.ts";

const MAP = MAPS.arctic;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** The last fight, with the boss awake and nobody helping it. */
function fight(seed = 11) {
  const g = new Game(MAP, "mission", seeded(seed)), start = MAP.checkpoints.find((c) => c.id === "dome")!;
  for (const a of MAP.areas) if (a.id !== "dome") g.cleared.add(a.id);
  g.player.teleport({ x: start.x, y: start.y, z: start.z - 6 });
  run(g, 6);
  const e = g.boss!;
  return { g, e, shield: e.find(Shield)!, hex: e.def.hex! };
}
function run(g: Game, seconds: number, each = () => {}) {
  for (let i = 0; i < seconds / LOOP.step; i++) {
    g.health = HEALTH.max;
    g.step(LOOP.step, idle);
    g.events.length = 0;
    each();
  }
}
const hurt = (g: Game, share: number) => { const e = g.boss!; e.invulnerable = 0; g.damageEnemy(e, (e.def.hp * share) / e.def.mult.body, "body", e.pos); };

test("Raised energy ports refill the shield of the last boss, and the more are broken the slower", () => {
  const { g, e, hex } = fight(), gain = (seconds: number) => { e.shield = 200; run(g, seconds); return e.shield - 200; };
  run(g, 5);
  const all = gain(8);
  assert.ok(all > hex.feed! * 8 && all < hex.feed! * 8 * 6, `${all} in 8 s`);
  for (const p of g.ports.list.slice(1)) p.broken = true;
  assert.ok(g.ports.powered && gain(18) < all * 2, "one port gives less");
  g.ports.list[0].broken = true;
  assert.ok(!g.ports.powered);
  assert.equal(gain(8), 0, "and none gives nothing");
});

test("A broken shield comes back while a port is left, and never again once all are broken", () => {
  for (const left of [1, 0]) {
    const { g, e, shield, hex } = fight();
    hurt(g, hex.hurt + 0.01);
    run(g, 2);
    assert.ok(e.shield > 0, "it is up at first");
    shield.take(9999);
    for (const p of g.ports.list.slice(left)) p.broken = true;
    hurt(g, hex.hurt + 0.01);
    let back = false;
    run(g, hex.recharge + hex.stagger + 6, () => { back ||= e.shield > 0; });
    assert.equal(back, left > 0);
    // Nor at the next phase, and the fight still goes on.
    hurt(g, 1);
    run(g, 3);
    assert.equal(e.phase, 1);
    assert.equal(e.shield > 0, left > 0);
  }
});

test("The last boss never stands in a raised port, and comes back where there is room", () => {
  for (const seed of [5, 8, 23]) {
  const { g, e } = fight(seed), walls = MAP.blocks.filter((b) => b.solid).map(toBox);
  let moves = 0, last = { ...e.pos };
  run(g, 90, () => {
    if (e.pos.x !== last.x) moves++;
    last = { ...e.pos };
    for (const p of g.ports.list) if (p.up > 0 && !p.broken) assert.ok(Math.hypot(p.at.x - e.pos.x, p.at.z - e.pos.z) > 6, `port at ${p.at.x}, ${p.at.z}`);
    assert.ok(!walls.some((b) => b.maxY > e.pos.y + 0.3 && b.minY < e.pos.y + 12 && e.pos.x > b.minX - 4 && e.pos.x < b.maxX + 4 && e.pos.z > b.minZ - 4 && e.pos.z < b.maxZ + 4));
  });
  assert.ok(moves >= 5, `${moves} times`);
  }
});

test("The Stalkers that the last boss calls fight from the tops of the cooling towers", () => {
  const { g, e, shield } = fight(), tops = g.area!.perches!, used = new Set<number>();
  shield.take(9999);
  hurt(g, 0.35);
  run(g, 90, () => {
    for (const s of g.enemies) if (s.kind === "sniper" && s.state !== "arrive") tops.forEach(([x, y, z], i) => { if (Math.hypot(s.pos.x - x, s.pos.y - y, s.pos.z - z) < 1.5) used.add(i); });
  });
  assert.equal(e.phase, 1);
  assert.equal(g.enemies.filter((s) => s.kind === "sniper").length, 2);
  assert.ok(used.size >= 3, `they stood on ${used.size} of ${tops.length}`);
});
