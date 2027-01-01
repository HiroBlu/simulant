import test from "node:test";
import assert from "node:assert/strict";
import { LOOP, type EnemyKind } from "../src/config.ts";
import { Game } from "../src/game.ts";
import { MAPS } from "../src/map.ts";
import { FlowField } from "../src/nav.ts";
import { WRECK } from "../src/wreck.ts";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A robot on the trail between two areas, shot from some way off. */
function shot(kind: EnemyKind, away: number, lift = 0, area: Game["area"] = null) {
  const g = new Game(MAPS.jungle, "explore", seeded(3)), at = { x: 20, z: 30 };
  const e = g.place(kind, { x: at.x, y: g.ground!(at.x, at.z) + lift, z: at.z });
  e.state = "move";
  const from = { x: at.x, z: at.z + away };
  g.player.teleport({ x: from.x, y: g.ground!(from.x, from.z), z: from.z });
  g.enemies = [e];
  g.area = area;
  g.damageEnemy(e, 1e6, "body", e.pos);
  if (g.enemies.length) { e.shield = 0; g.damageEnemy(e, 1e6, "body", e.pos); }
  return { g, w: g.wrecks.list.find((w) => w.whole)! };
}
const wait = (g: Game, seconds: number) => { for (let i = 0; i < seconds / LOOP.step; i++) { g.enemies = []; g.wrecks.step(LOOP.step); } };
/** How high the highest piece is above the ground. */
const top = (g: Game, w: ReturnType<typeof shot>["w"]) => Math.max(...w.pieces.map((p) => p.pos.y - g.ground!(p.pos.x, p.pos.z)));

test("a robot shot from far away on a hill still falls over before it is cleared away", () => {
  for (const away of [10, 50, 90]) for (const kind of ["trooper", "drone"] as const) {
    const { g, w } = shot(kind, away, kind === "drone" ? 5 : 0);
    wait(g, 2.5);
    assert.ok(g.wrecks.list.includes(w), `${kind} from ${away} m is still there`);
    assert.ok(top(g, w) < 1.1, `${kind} from ${away} m lies down: ${top(g, w)}`);
  }
});

test("walking into the next area does not freeze a falling body", () => {
  const { g, w } = shot("trooper", 10, 0, MAPS.jungle.areas[0]);
  wait(g, 0.1);
  g.area = MAPS.jungle.areas[1];
  wait(g, 2.5);
  assert.ok(g.wrecks.list.includes(w) && top(g, w) < 1.1, `${top(g, w)}`);
});

test("a body goes once it lies still and the player is far away", () => {
  const { g, w } = shot("trooper", 10);
  wait(g, WRECK.settle + 1);
  assert.ok(w.resting && !w.sinking);
  g.player.pos.z += 150;
  wait(g, WRECK.sink + 0.2);
  assert.equal(g.wrecks.list.length, 0);
});

test("working out the paths of an area does not hold up the game", () => {
  const g = new Game(MAPS.jungle, "explore", seeded(3)), times = MAPS.jungle.areas.map((a) => {
    const from = performance.now();
    new FlowField(g.walls, a.bounds, 0.4);
    return performance.now() - from;
  });
  // It took about 190 ms each before, and there are two for every area.
  assert.ok(Math.min(...times) < 30, `${times}`);
});
