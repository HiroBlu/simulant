import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA } from "./arena.ts";
import { ENEMY_FILES } from "../content/index.ts";
import { BEHAVIOURS } from "../src/behaviours/index.ts";
import { LOOP } from "../src/config.ts";
import { FIRE_MODES, SHOTS } from "../src/fire/index.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import { BUILT, ENEMIES, SHELLS, build, readEnemies } from "../src/models.ts";
import { ENEMY_MOMENTS, GUN_MOMENTS, GUN_TARGETS, HAND_MOMENTS, HAND_TARGETS, OBJECT_MOMENTS } from "../src/clips.ts";
import * as checked from "../tools/check.ts";

const seeded = (n: number) => () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);

const idle: Input = { forward: 0, strafe: 0, sprint: false, jump: false, dash: false, slide: false, yaw: 0, pitch: 0, fire: false, aim: false, reload: false, select: null };

/** Adds an enemy for one test, as if there were a file for it. */
function withEnemy(id: string, file: object, act: () => void) {
  ENEMIES[id] = readEnemies({ ...ENEMY_FILES, [id]: { id, ...file } } as never)[id];
  BUILT[id] = build(ENEMIES[id]);
  SHELLS[id] = [];
  try { act(); } finally { delete ENEMIES[id]; delete BUILT[id]; delete SHELLS[id]; }
}
const run = (g: Game, seconds: number) => {
  const all: GameEvent[] = [];
  for (let i = 0; i < seconds / LOOP.step; i++) { g.health = 100; g.step(LOOP.step, idle); all.push(...g.events); g.events.length = 0; }
  return all;
};

test("the checker knows every behaviour and every way of firing", () => {
  assert.deepEqual([...checked.BEHAVIOURS].sort(), Object.keys(BEHAVIOURS).sort());
  assert.deepEqual(checked.FIRE_MODES, Object.keys(FIRE_MODES));
  assert.deepEqual(checked.SHOTS, Object.keys(SHOTS));
  assert.deepEqual(checked.MOMENTS_OF, { gun: Object.keys(GUN_MOMENTS), hands: Object.keys(HAND_MOMENTS), enemy: Object.keys(ENEMY_MOMENTS), object: Object.keys(OBJECT_MOMENTS) });
  assert.deepEqual(checked.TARGETS_OF, { gun: [...GUN_TARGETS], hands: [...HAND_TARGETS] });
});

test("a new enemy needs only a file that mixes behaviours", () => {
  // A soldier that also cloaks after each burst and lobs mortars.
  const { cloak } = ENEMY_FILES.lurker.behaviours, { mortar } = ENEMY_FILES.brute.behaviours;
  withEnemy("ghost", { basedOn: "trooper", name: "Ghost", behaviours: { cloak, mortar: { ...mortar, bones: ["fore.R", "fore.L"], cooldown: 1 } } }, () => {
    const g = new Game(ARENA, "explore", seeded(4)), e = g.place("ghost", { x: 0, y: 0, z: 8 });
    g.player.teleport({ x: 0, y: 0, z: 24 });
    let hidden = 0;
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) { for (const v of run(g, 1)) if ("kind" in v ? v.kind === "ghost" : v.type === "lob") seen.add(v.type); hidden = Math.max(hidden, e.cloaked); }
    assert.ok(seen.has("launch") && seen.has("lob"), [...seen].join(" "));
    assert.ok(hidden > 0.9, `cloaked ${hidden}`);
  });
});

test("an enemy based on another only changes what its file says", () => {
  withEnemy("smallKnight", { basedOn: "brute", scale: 0.5, hp: 90, behaviours: { slash: { damage: 5 } } }, () => {
    const small = ENEMIES.smallKnight, big = ENEMIES.brute;
    assert.equal(small.hp, 90);
    assert.equal(small.height, big.height / 2);
    assert.equal(small.slash!.damage, 5);
    assert.equal(small.slash!.range, big.slash!.range / 2);
    assert.equal(small.attack!.damage, big.attack!.damage);
    assert.equal(ENEMIES.brute.slash!.damage, 32);
  });
});

test("keyframes move the body, what hangs from it, and where it can be hit", () => {
  const up = { length: 1, tracks: { torso: [{ at: 0, move: [0, 1, 0] }] } };
  withEnemy("tall", { basedOn: "trooper", name: "Tall", clips: { idle: up, run: up } }, () => {
    const head = (kind: string) => {
      const g = new Game(ARENA, "explore", seeded(4)), e = g.place(kind, { x: 0, y: 0, z: 8 });
      g.peace = true;
      run(g, 4);
      const p = ENEMIES[kind].parts.find((p) => p.zone === "head")!, m = e.rig.matrix(p.bone)!, foot = e.rig.matrix("shoe.R")!;
      return { head: m.elements[13] + p.pos[1], foot: foot.elements[13] };
    };
    const plain = head("trooper"), tall = head("tall");
    assert.ok(Math.abs(tall.head - plain.head - 1) < 0.15, `${tall.head} ${plain.head}`);
    assert.ok(Math.abs(tall.foot - plain.foot) < 0.1, "the feet stay");
  });
});
