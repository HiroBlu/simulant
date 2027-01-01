import test from "node:test";
import assert from "node:assert/strict";
import { ARENA } from "./arena.ts";
import { Climb } from "../src/behaviours/climb.ts";
import { Dash } from "../src/behaviours/dash.ts";
import { Prowl } from "../src/behaviours/prowl.ts";
import { LOOP, STUN, type EnemyKind } from "../src/config.ts";
import { ENEMIES } from "../src/models.ts";
import { Enemy } from "../src/enemy.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import type { Box, GameMap } from "../src/map.ts";
import type { Vec } from "../src/body.ts";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const idle: Input = { forward: 0, strafe: 0, sprint: false, jump: false, dash: false, slide: false, yaw: 0, pitch: 0, fire: false, aim: false, reload: false, select: null };

/** A flat room with four blocks of different heights to stand on. */
const TOPS: [number, number, number][] = [[-12, 3, 17], [12, 3.6, 16], [-12, 4.8, -8], [12, 4, -9]];
const size = 5;
const room: GameMap = {
  ...ARENA,
  blocks: [
    { ...ARENA.blocks[0], x: 0, y: -0.5, z: 4, w: 60, h: 1, d: 60, solid: true },
    ...TOPS.map(([x, y, z]) => ({ ...ARENA.blocks[0], x, y: y / 2, z, w: size, h: y, d: size, solid: true })),
  ],
  areas: [{ ...ARENA.areas[0], bounds: { ...ARENA.areas[0].bounds, x0: -24, x1: 24, z0: -20, z1: 30, top: 0 }, perches: TOPS, ground: [[0, 0]], air: [[0, 3, 0]] }],
};

const start = (kind: EnemyKind, at: Vec, player: Vec, seed = 3, map = room) => {
  const g = new Game(map, "explore", seeded(seed));
  g.player.teleport(player);
  const e = new Enemy(kind, (g as unknown as { walls: Box[] }).walls, at, seeded(seed));
  g.enemies = [e];
  g.events.length = 0;
  return { g, e };
};
const run = (g: Game, seconds: number, each?: (events: GameEvent[]) => void, input: Partial<Input> = {}) => {
  const seen: GameEvent[] = [];
  for (let i = 0; i < seconds / LOOP.step; i++) {
    g.step(LOOP.step, { ...idle, ...input });
    seen.push(...g.events);
    each?.(g.events);
    g.events.length = 0;
  }
  return seen;
};
const flat = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);

test("a spider comes in unseen, jumps once from up high, and from then on chases the player in plain sight and keeps striking", () => {
  let ambushes = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const { g, e } = start("rusher", { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 14 }, seed * 7), dash = e.find(Dash)!, prowl = e.find(Prowl)!;
    let from = { ...e.pos }, hunting = false, since = 0, blows = 0;
    run(g, 20, (events) => {
      g.health = 100;
      if (!hunting && prowl.hunting) {
        ambushes++;
        assert.ok(dash.leaping && from.y > 2 && flat(from, g.player.pos) > 6, `from ${JSON.stringify(from)}`);
      }
      hunting = prowl.hunting;
      if (!hunting) assert.equal(e.cloaked, 1);
      else {
        since += LOOP.step;
        if (since > 0.3) assert.equal(e.cloaked, 0, `${since} s after its ambush`);
        blows += events.filter((v) => v.type === "slash").length;
        assert.ok(!e.find(Climb)!.wall && !e.find(Climb)!.next, "it stays down");
      }
      from = { ...e.pos };
    });
    assert.ok(hunting && flat(e.pos, g.player.pos) < 5 && blows >= 4, `${blows} blows from ${flat(e.pos, g.player.pos)} m`);
  }
  assert.equal(ambushes, 6);
});

/** It gave up on finding a way up. */
const fromTheGround = (e: Enemy) => { Object.assign(e.find(Prowl)!, { phase: "hunt" }); };
/** A room with nothing to jump onto. */
const bare = { ...room, areas: [{ ...room.areas[0], perches: [] }] };

test("a spider hits a player who walks away, but not one who sprints", () => {
  const hurt = (sprint: boolean) => {
    const { g, e } = start("rusher", { x: 0, y: 0, z: -17 }, { x: 0, y: 0, z: -13.5 });
    e.state = "move";
    fromTheGround(e);
    e.find(Dash)!.until = 0;
    return run(g, 3, undefined, { forward: 1, yaw: Math.PI, sprint }).some((v) => v.type === "hurt" || v.type === "shieldHit");
  };
  assert.ok(hurt(false));
  assert.ok(!hurt(true));
});

test("a spider jumps onto the block the player stands on", () => {
  for (const [i, [x, y, z]] of TOPS.entries()) {
   for (const at of [{ x: 0, y: 0, z: 4 }, { x: x - Math.sign(x) * 2.9, y: 0, z }]) { // from afar, and from the foot of it
    const { g, e } = start("rusher", at, { x, y, z }, i + 5);
    let up = false;
    const seen = run(g, 30, () => { g.health = 100; up ||= e.pos.y > y - 0.1; });
    assert.ok(up, `block ${i}: it stayed at ${JSON.stringify(e.pos)}`);
    assert.ok(seen.some((v) => v.type === "slash"), `block ${i}: never cut`);
   }
  }
});

test("a stalker changes place by leaping from block to block, cloaked", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const { g, e } = start("sniper", { x: -12, y: 3, z: 17 }, { x: 0, y: 0, z: 26 }, seed);
    const landed = new Set<number>();
    let leaps = 0;
    const seen = run(g, 30, (events) => {
      g.health = 100;
      for (const v of events) {
        if (v.type === "leap") { leaps++; assert.ok(e.cloaked > 0.9, "in plain sight"); }
        if (v.type === "land") landed.add(TOPS.findIndex((t) => flat(e.pos, { x: t[0], y: 0, z: t[2] }) < 0.7 && Math.abs(e.pos.y - t[1]) < 0.05));
      }
      if (e.grounded) assert.ok(e.pos.y > 2.9, `on the floor at ${JSON.stringify(e.pos)}`);
    });
    assert.ok(leaps >= 3, `${leaps} leaps`);
    assert.ok(!landed.has(-1), "missed a block");
    assert.ok(landed.size >= 2);
    assert.ok(seen.some((v) => v.type === "beam"), "never fired");
  }
});

test("two stalkers never share a block", () => {
  const { g, e } = start("sniper", { x: -12, y: 3, z: 17 }, { x: 0, y: 0, z: 26 }, 4);
  const o = new Enemy("sniper", (g as unknown as { walls: Box[] }).walls, { x: 12, y: 3.6, z: 16 }, seeded(8));
  g.enemies.push(o);
  run(g, 40, () => { g.health = 100; if (e.grounded && o.grounded) assert.ok(flat(e.pos, o.pos) > 2); });
});

test("a soldier under the player's block steps back until it can shoot", () => {
  for (const [i, [x, y, z]] of TOPS.entries()) {
    const { g } = start("trooper", { x: x * 0.7, y: 0, z: z + 3.5 }, { x, y, z }, i + 2);
    const shots = run(g, 12, () => { g.health = 100; }).filter((v) => v.type === "launch" || v.type === "windup").length;
    assert.ok(shots >= 3, `block ${i}: ${shots}`);
  }
});

test("a shot between the legs of a spider misses, and one at its head is a critical hit", () => {
  const { g, e } = start("rusher", { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 });
  e.state = "move";
  e.yaw = 0;
  e.update(LOOP.step, g);
  const from = { x: 0, y: 1.13, z: 10 };
  const shot = (x: number, y: number) => {
    const d = { x, y: y - from.y, z: 0.5 - from.z }, l = Math.hypot(d.x, d.y, d.z);
    return e.hit(from, { x: d.x / l, y: d.y / l, z: d.z / l })?.zone ?? null;
  };
  assert.equal(shot(0, 0.97), "head");
  assert.equal(shot(0.12, 0.65), "body");
  assert.equal(shot(0.3, 0.25), null);
  assert.equal(shot(-0.65, 0.25), null); // past its left arm
});

test("a spider's hit stuns the player for two seconds, and a pack can't keep them slow", () => {
  const g = new Game(room, "explore", seeded(2)), walls = (g as unknown as { walls: Box[] }).walls;
  g.player.teleport({ x: 0, y: 0, z: 0 });
  g.enemies = [0, 1, 2].map((i) => Object.assign(new Enemy("rusher", walls, { x: -3 + 3 * i, y: 0, z: 3 }, seeded(i + 1)), { state: "move" }));
  const at: number[] = [];
  let slow = 0, cuts = 0;
  for (let i = 0; i < 21 / LOOP.step; i++) {
    g.health = 100;
    g.step(LOOP.step, idle);
    for (const e of g.events) {
      if (e.type === "playerStunned") at.push(i * LOOP.step);
      if (e.type === "hurt") cuts++;
    }
    if (g.player.stunned > 0) slow += LOOP.step;
    g.events.length = 0;
  }
  assert.ok(cuts > 8 && at.length >= 3, `${cuts} hits, ${at.length} stuns`);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] > STUN.every - 0.1);
  assert.ok(slow < 21 * 0.35 && slow >= at.length * STUN.time - 1.9, `slow for ${slow} s`);
});

test("a lurker fires two homing shots, hides where the player can't see it, and shoots again from elsewhere", () => {
  const hides: [number, number, number][] = TOPS.map(([x, , z]) => [x, 0, z - 4]);
  for (let seed = 1; seed <= 4; seed++) {
    const { g, e } = start("lurker", { x: 0, y: 0, z: 4 }, { x: 0, y: 0, z: 26 }, seed, { ...room, areas: [{ ...room.areas[0], hides }] });
    const from: Vec[] = [];
    let cloaked = false, here = 0;
    const seen = run(g, 40, (events) => {
      g.health = 100;
      cloaked ||= e.cloaked === 1;
      for (const v of events) if (v.type === "launch") {
        assert.equal(v.weapon, "seeker");
        here = cloaked || !from.length ? 1 : here + 1;
        assert.ok(here <= 2, "cloaks after two shots");
        if (here === 1) from.push({ ...e.pos });
        cloaked = false;
      }
    });
    assert.ok(from.length >= 3, `seed ${seed}: ${from.length} shots`);
    assert.ok(from.slice(1).some((p, i) => flat(p, from[i]) > 3), "changes place");
    assert.ok(seen.some((v) => v.type === "windup" && v.weapon === "seeker"));
  }
});

test("a stalker and a knight strike whoever comes too close, after a warning and never in quick succession", () => {
  for (const kind of ["sniper", "brute", "giant"] as const) {
    const s = ENEMIES[kind].slash!, { g, e } = start(kind, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: s.range - 0.4 });
    const warned: number[] = [], struck: number[] = [], hit: number[] = [];
    let now = 0;
    e.state = "move";
    run(g, 12, (events) => {
      now += LOOP.step;
      g.health = 100;
      for (const v of events) {
        if (v.type === "windup" && v.weapon === s.weapon) warned.push(now);
        if (v.type === "slash") struck.push(now);
        if (v.type === "meleeHit") hit.push(now);
      }
    });
    assert.ok(hit.length >= (kind === "sniper" ? 1 : 2), `${kind} hit ${hit.length} times`);
    assert.ok(Math.abs(struck[0] - warned[0] - s.windup) < 0.05 && Math.abs(hit[0] - struck[0] - s.lands!) < 0.05, `${kind}: warning, swing, hit`);
    assert.ok(hit.every((t, i) => !i || t - hit[i - 1] > 2.4), `${kind} leaves time to get away: ${hit}`);
  }
});

test("stepping back or around a blow avoids it, and nobody is struck from further away", () => {
  for (const kind of ["sniper", "brute", "giant"] as const) for (const way of ["back", "around", "far"] as const) {
    const s = ENEMIES[kind].slash!, { g, e } = start(kind, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: way === "far" ? s.range + 0.5 : s.range - 0.4 });
    e.state = "move";
    let hits = 0, moving = 0;
    const seen: GameEvent[] = [];
    for (let i = 0; i < 1.5 / LOOP.step; i++) {
      // Reacts a quarter of a second after the warning, facing the enemy (yaw 0 looks towards -z).
      if (seen.some((v) => v.type === "windup" && v.weapon === s.weapon)) moving += LOOP.step;
      const go = moving > 0.25 && way !== "far";
      g.step(LOOP.step, { ...idle, forward: go && way === "back" ? -1 : 0, strafe: go && way === "around" ? 1 : 0, dash: go && way === "around" && moving < 0.5 });
      seen.push(...g.events);
      hits += g.events.filter((v) => v.type === "meleeHit").length;
      g.events.length = 0;
    }
    assert.equal(hits, 0, `${kind}, ${way}`);
    if (way === "far") assert.ok(!seen.some((v) => v.type === "slash"), `${kind} swung at nobody`);
  }
});

test("a cloaked stalker shows itself and cuts when the player walks into it", () => {
  const { g, e } = start("sniper", { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 2.5 });
  e.state = "cloak";
  e.cloaked = 1;
  const seen = run(g, 2);
  assert.ok(seen.some((v) => v.type === "meleeHit"));
});

test("a stun halves your pace, eases off at its end and leaves the dash alone", () => {
  const g = new Game(room, "explore", seeded(2)), p = g.player, pace = () => Math.hypot(p.vel.x, p.vel.z), run = { ...idle, forward: 1 };
  p.teleport({ x: 0, y: 0, z: 0 });
  const walk = (seconds: number) => { for (let i = 0; i < seconds / LOOP.step; i++) g.step(LOOP.step, run); };
  walk(0.6);
  const full = pace();
  g.stunPlayer();
  walk(1);
  assert.ok(Math.abs(pace() / full - STUN.speed) < 0.05, `${pace()} of ${full}`);
  walk(STUN.time - 1 - STUN.ease / 2);
  assert.ok(p.daze > 0.4 && p.daze < 0.6 && pace() > full * 0.6 && pace() < full * 0.9, `${pace()} of ${full}`);
  walk(1);
  assert.equal(p.daze, 0);
  assert.ok(pace() > full * 0.98);
  p.stunned = STUN.time;
  g.step(LOOP.step, { ...run, dash: true });
  assert.ok(pace() > full * 1.3, "a dash is as fast as ever");
});

test("a lurker climbs a wall, fires from it, and drops off when it is stunned", () => {
  // The side of a tall block that looks at the player.
  const tall = { ...ARENA.blocks[0], x: 0, y: 4, z: -1, w: 8, h: 8, d: 2, solid: true }, climbs = [{ x: 0, z: 0, nx: 0, nz: 1, w: 6, y0: 0, y1: 7 }];
  let fromWall = 0, highest = 0, dropped = false;
  for (let seed = 1; seed <= 4; seed++) {
    const { g, e } = start("lurker", { x: 6, y: 0, z: 6 }, { x: 0, y: 0, z: 14 }, seed, { ...room, blocks: [...room.blocks, tall], areas: [{ ...room.areas[0], climbs, hides: [[6, 0, 6]] }] });
    run(g, 25, (events) => {
      g.health = 100;
      highest = Math.max(highest, e.pos.y);
      if (e.surface!.lean < 1) return;
      assert.ok(Math.abs(e.pos.z) < 0.01 && Math.abs(e.pos.x) <= 3.01, "stays on its face");
      if (events.some((v) => v.type === "launch")) fromWall++;
      const m = e.muzzle();
      assert.ok(m.z > 0.3, "the rifle is out in front of the wall");
    });
    for (let i = 0; i < 20 / LOOP.step && e.surface!.lean < 1; i++) run(g, LOOP.step);
    if (e.surface!.lean < 1) continue;
    const high = e.pos.y;
    assert.ok(e.shock(3) > 0);
    run(g, 1.5);
    assert.ok(e.pos.y < 0.05 && high > 0.4 && e.surface!.lean === 0 && !e.overlaps(), `fell from ${high} to ${e.pos.y}`);
    dropped = true;
  }
  assert.ok(fromWall >= 4 && highest > 2, `${fromWall} shots, ${highest} m up`);
  assert.ok(dropped);
});

test("a spider jumps at the player after a flash, strikes in the air, and a stun stops it", () => {
  const { g, e } = start("rusher", { x: 0, y: 0, z: -3 }, { x: 0, y: 0, z: 5 }, 3);
  e.state = "move";
  fromTheGround(e);
  e.find(Dash)!.until = 0;
  let warned = -1, went = -1, now = 0, struck = -1;
  run(g, 2.6, (events) => {
    now += LOOP.step;
    for (const v of events) {
      if (v.type === "windup" && v.weapon === "dash") { if (warned < 0) warned = now; assert.ok(e.gathering); }
      if (v.type === "dash" && "kind" in v && went < 0) went = now;
      if (v.type === "slash" && struck < 0) { struck = now; assert.ok(!e.grounded && flat(e.pos, g.player.pos) < e.def.dash!.leaps!.reach + 0.5); }
    }
  });
  assert.ok(struck > went && struck - went < 0.8, `${went} ${struck}`);
  assert.ok(warned >= 0 && Math.abs(went - warned - e.def.dash!.warn) < 0.05, `${warned} ${went}`);
  const o = start("rusher", { x: 0, y: 0, z: -3 }, { x: 0, y: 0, z: 5 }, 3);
  o.e.state = "move";
  fromTheGround(o.e);
  o.e.find(Dash)!.until = 0;
  while (!o.e.gathering) run(o.g, LOOP.step);
  assert.ok(o.e.shock(2) > 0);
  const from = { ...o.e.pos };
  run(o.g, 1.5, (events) => assert.ok(!events.some((v) => v.type === "dash")));
  assert.ok(flat(from, o.e.pos) < 0.5);
});

test("a spider jumps aside from some shots, never from all of them, and never into a wall", () => {
  let near = 0, hits = 0;
  for (let seed = 1; seed <= 60; seed++) for (const missed of [true, false]) {
    const { g, e } = start("rusher", { x: 12 - 4, y: 0, z: 16 }, { x: 8, y: 0, z: -6 }, seed * 31); // a block stands on one side of it
    Object.assign(e, { state: "move", untilLunge: 9 });
    run(g, LOOP.step);
    const from = { ...e.pos };
    const aside = missed ? e.nearMiss({ x: 8.7, y: 0.8, z: -6 }, { x: 0, y: 0, z: 1 }, 60) : e.flinch(g.player.pos, seeded(seed));
    if (!aside) continue;
    if (missed) near++; else hits++;
    run(g, e.def.dodge!.time);
    assert.ok(e.pos.x < from.x - 1.5 && !e.overlaps(), `went from ${from.x} to ${e.pos.x}`);
    assert.equal(e.nearMiss({ x: e.pos.x, y: 0.8, z: -6 }, { x: 0, y: 0, z: 1 }, 60), false, "not twice in a row");
  }
  assert.ok(near > 20 && near < 45 && hits > 8 && hits < 30, `${near} of 60 near misses, ${hits} of 60 hits`);
});

test("a bigger enemy never has fewer tentacles, and they are always longer", () => {
  for (const k of ["drone", "lurker", "rusher", "trooper"] as const) assert.deepEqual(ENEMIES[k].tentacles, [], `${k} is too small for any`);
  const order = ["sniper", "brute", "giant"] as const; // gravity modules carry the Sentry
  const of = order.map((k) => ENEMIES[k].tentacles.filter((t) => t.when !== "broken"));
  const count = of.map((l) => l.reduce((n, t) => n + (t.mirror ? 2 : 1), 0)), longest = of.map((l) => Math.max(...l.map((t) => t.len)));
  for (let i = 1; i < order.length; i++) assert.ok(count[i] >= count[i - 1] && longest[i] > longest[i - 1], `${order[i]}: ${count[i]}, ${longest[i]} m`);
});

test("a spider climbs a wall, warns, and jumps at the player from it, and a stun knocks it off", () => {
  const tall = { ...ARENA.blocks[0], x: 0, y: 4, z: -1, w: 8, h: 8, d: 2, solid: true }, climbs = [{ x: 0, z: 0, nx: 0, nz: 1, w: 6, y0: 0, y1: 7 }];
  const map = { ...room, blocks: [...room.blocks, tall], areas: [{ ...room.areas[0], climbs, perches: [] }] };
  let leaps = 0, dropped = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const { g, e } = start("rusher", { x: 6, y: 0, z: 5 }, { x: 0, y: 0, z: 11 }, seed * 7, map);
    let warned = 0, now = 0, high = 0;
    run(g, 14, (events) => {
      now += LOOP.step;
      g.health = 100;
      const lean = e.find(Climb)!.wall ? e.surface!.lean : 0;
      if (lean === 1) { high = e.pos.y; assert.ok(Math.abs(e.pos.z) < 0.01 && Math.abs(e.pos.x) <= 2.61, "stays on its face"); }
      for (const v of events) {
        if (v.type === "windup" && v.weapon === "dash" && lean === 1) { warned = now; assert.ok(e.gathering); }
        if (v.type === "leap" && high > 0) {
          assert.ok(Math.abs(now - warned - e.def.climb!.pounce!.warn) < 0.05, "a flash first");
          assert.ok(high > 2.5, `from ${high} m`);
          leaps++;
        }
        if (v.type === "slash") { assert.ok(flat(e.pos, g.player.pos) < 3); high = 0; }
        if (v.type === "land" && high > 0) { assert.ok(flat(e.pos, g.player.pos) < 3 && !e.overlaps(), "lands beside the player"); high = 0; }
      }
    });
    const o = start("rusher", { x: 6, y: 0, z: 5 }, { x: 0, y: 0, z: 11 }, seed * 7, map);
    for (let i = 0; i < 14 / LOOP.step && !(o.e.surface!.lean === 1 && o.e.pos.y > 2); i++) { o.g.health = 100; run(o.g, LOOP.step); }
    if (o.e.surface!.lean < 1) continue;
    assert.ok(o.e.shock(2) > 0);
    run(o.g, 1.2, (events) => assert.ok(!events.some((v) => v.type === "leap")));
    assert.ok(o.e.pos.y < 0.05 && o.e.surface!.lean === 0 && !o.e.overlaps());
    dropped++;
  }
  assert.ok(leaps >= 4 && dropped >= 3, `${leaps} jumps, ${dropped} knocked off`);
});

test("a spider comes in from the side of whoever looks at it", () => {
  const off = (yaw: number) => {
    const { g, e } = start("rusher", { x: 0, y: 0, z: -14 }, { x: 0, y: 0, z: 12 }, 5, bare);
    e.find(Dash)!.until = 9;
    let most = 0;
    run(g, 2.6, () => { most = Math.max(most, Math.abs(e.pos.x)); }, { yaw });
    return most;
  };
  assert.ok(off(0) > 3, `looked at ${off(0)}`); // yaw 0 looks along -z, at the spider
  assert.ok(off(Math.PI) < 1, "from behind it comes straight");
});

test("a spider that has just grabbed a wall doesn't start a dash and turn into it", () => {
  const tall = { ...ARENA.blocks[0], x: 0, y: 4, z: -1, w: 8, h: 8, d: 2, solid: true }, climbs = [{ x: 0, z: 0, nx: 0, nz: 1, w: 6, y0: 0, y1: 7 }];
  const map = { ...room, blocks: [...room.blocks, tall], areas: [{ ...room.areas[0], climbs }] };
  let grabbed = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const { g, e } = start("rusher", { x: 6, y: 0, z: 5 }, { x: 0, y: 0, z: 11 }, seed * 7, map), climb = e.find(Climb)!, dash = e.find(Dash)!;
    run(g, 14, () => {
      g.health = 100;
      dash.until = climb.next || climb.wall ? 0 : 9; // ready to dash the moment it arrives
      if (!climb.wall) return;
      grabbed++;
      assert.ok(Math.abs(Math.sin(e.yaw)) < 0.01 && Math.cos(e.yaw) < 0, `faces the wall, not ${e.yaw}`);
    });
  }
  assert.ok(grabbed > 0);
});

test("a knight rushes at the player behind its shield, throws them back, and only a giant one stuns with it", () => {
  for (const kind of ["brute", "giant"] as const) {
    const { g, e } = start(kind, { x: 0, y: 0, z: 2 }, { x: 0, y: 0, z: 10 }), dash = e.find(Dash)!;
    e.state = "move";
    dash.until = 0;
    assert.ok(!run(g, 1.5, () => { g.shots = []; }).some((v) => v.type === "windup" && v.weapon === "bash"), "not without a shield");
    g.player.teleport({ x: 0, y: 0, z: 10 });
    Object.assign(e, { state: "move", pos: { x: 0, y: 0, z: 2 } });
    e.shield = e.def.hex!.hp;
    dash.until = 0;
    let warned = 0, hit = 0, now = 0, far = 0;
    const seen = run(g, 4, (events) => {
      now += LOOP.step;
      g.shots = [];
      g.mortars = [];
      for (const v of events) {
        if (v.type === "windup" && v.weapon === "bash") warned ||= now;
        if (v.type === "meleeHit") { hit ||= now; far = flat(e.pos, g.player.pos); }
      }
    });
    assert.ok(warned && hit - warned > dash.d.warn, `${kind}: ${warned} ${hit}`);
    assert.equal(seen.some((v) => v.type === "playerStunned"), kind === "giant");
    assert.ok(far < dash.d.bash!.reach + 0.5 && flat(e.pos, g.player.pos) > 1);
  }
});

test("a soldier hardly ever stops shooting, and throws grenades", () => {
  const { g, e } = start("trooper", { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 });
  e.state = "move";
  let last = 0, now = 0, longest = 0, moved = 0;
  const seen = run(g, 20, (events) => {
    now += LOOP.step;
    g.health = 100;
    if (e.state === "fire") moved = Math.max(moved, Math.hypot(e.vel.x, e.vel.z));
    if (events.some((v) => v.type === "launch")) { longest = Math.max(longest, now - last); last = now; }
  });
  assert.ok(longest < 2, `${longest} s without a shot`);
  assert.ok(moved > 1, "it walks while it fires");
  assert.ok(seen.filter((v) => v.type === "lob").length >= 2);
});

test("a lurker's shot stuns when it comes close, and it fires each one from another place", () => {
  const { g, e } = start("lurker", { x: 0, y: 0, z: -6 }, { x: 0, y: 0, z: 10 });
  const from: Vec[] = [];
  const seen = run(g, 16, (events) => { g.health = 100; for (const v of events) if (v.type === "launch") { from.push({ ...e.pos }); assert.ok(e.cloaked < 0.1); } });
  assert.ok(from.length >= 3);
  assert.ok(from.every((p, i) => !i || flat(p, from[i - 1]) > 2), JSON.stringify(from));
  assert.ok(seen.some((v) => v.type === "stunBurst") && seen.some((v) => v.type === "playerStunned"));
});

test("a lurker can live on a wall above nothing: it fires from there and crawls to another place", () => {
  const face = { x: 0, z: -4, nx: 0, nz: 1, w: 8, y0: 0, y1: 7 };
  const map = { ...room, blocks: [...room.blocks, { ...ARENA.blocks[0], x: 0, y: 4, z: -5, w: 10, h: 8, d: 2, solid: true }] };
  const { g, e } = start("lurker", { x: 0, y: 1, z: 2 }, { x: 0, y: 0, z: 10 }, 3, map);
  (g as unknown as { area: null }).area = null;
  e.find(Climb)!.cling(face);
  const from: Vec[] = [];
  run(g, 16, (events) => {
    g.health = 100;
    assert.ok(e.surface!.lean === 1 && Math.abs(e.pos.z - face.z) < 0.6 && Math.abs(e.pos.x) <= 4 && e.pos.y >= 0 && e.pos.y <= 7, JSON.stringify(e.pos));
    for (const v of events) if (v.type === "launch") from.push({ ...e.pos });
  });
  assert.ok(from.length >= 3 && from.some((p, i) => i && Math.hypot(p.x - from[i - 1].x, p.y - from[i - 1].y) > 1.5), JSON.stringify(from));
  e.shock(2);
  run(g, 1);
  assert.ok(e.pos.y < 0.2, "a stun knocks it off");
});

test("spiders and lurkers come in on a wall, unseen, and one that loses a leg drops off", () => {
  const tall = { ...ARENA.blocks[0], x: 0, y: 4, z: -1, w: 8, h: 8, d: 2, solid: true }, climbs = [{ x: 0, z: 0, nx: 0, nz: 1, w: 6, y0: 0, y1: 7 }];
  const map = { ...room, blocks: [...room.blocks, tall], areas: [{ ...room.areas[0], climbs }] };
  for (const [kind, z] of [["rusher", 11], ["lurker", 13]] as const) for (let seed = 1; seed < 6; seed++) {
    const { g } = start(kind, { x: 9, y: 0, z: 9 }, { x: 0, y: 0, z }, seed, map);
    g.enemies = [];
    (g as unknown as { enter(a: unknown): void }).enter(map.areas![0]);
    const e = g.spawn(kind), wall = e.find(Climb)!;
    assert.ok(wall.wall && e.pos.y > 1.5 && e.surface!.lean === 1 && e.cloaked === 1, kind);
    run(g, 2);
    if (kind === "lurker") assert.ok(wall.wall, "it stays up");
    if (!wall.wall) continue;
    e.sever("femurF.R");
    run(g, 1.5);
    assert.ok(!wall.wall && e.pos.y < 0.1 && e.crawls, `${kind} at ${e.pos.y}`);
  }
});
