// Recorded runs of the game: the keys and mouse of a whole fight, and what the rules made of them once a second.
// Playing the same input again has to give the same fight, so a change to the code that alters the rules shows up here.
import { HEALTH, LOOP, type Difficulty } from "../src/config.ts";
import { Game, type Input, type Mode } from "../src/game.ts";
import { SPIRE } from "../src/map.ts";
import type { Loadout } from "../src/weapons.ts";
import { idle } from "./pilot.ts";

export interface Setup {
  name: string;
  /** The area the run starts in, with every area before it won. Without one it starts at the beginning. */
  area?: string;
  mode?: Mode;
  difficulty: Difficulty;
  loadout: Loadout;
  seed: number;
  /** At most this long. A run ends early when the mission is won. */
  seconds: number;
  /** Health is filled up at every step, so the run gets through long fights. */
  immortal?: boolean;
}
/** What changed in the input, and at which step. */
export type Change = [step: number, changed: Partial<Input>];
export interface Second {
  t: number;
  player: number[];
  /** Health, shield, charge of the ultimate, score, kills and deaths. */
  state: number[];
  /** Magazine and reserve of each slot, then the slot in use. */
  ammo: number[];
  /** Kind, state and shield, then position and health. */
  enemies: [string, ...number[]][];
  /** Shots, shells, rounds and ammo boxes in the world. */
  flying: number[];
  /** How often each event happened during this second. */
  events: Record<string, number>;
}
export interface Recording { setup: Setup; steps: number; input: Change[]; seconds: Second[] }

export const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function start({ area, mode = "mission", difficulty, loadout, seed }: Setup): Game {
  const g = new Game(SPIRE, mode, seeded(seed), loadout);
  g.difficulty = difficulty;
  if (!area) return g;
  const at = SPIRE.areas.findIndex((a) => a.id === area);
  for (const a of SPIRE.areas.slice(0, at)) {
    g.cleared.add(a.id);
    for (const gate of a.opens) (g as unknown as { setGate(id: string, closed: boolean): void }).setGate(gate, false);
  }
  g.player.teleport(SPIRE.checkpoints.find((c) => c.id === area)!);
  g.events.length = 0;
  return g;
}

const r = (v: number) => Math.round(v * 1000) / 1000 + 0;

/** Skeletons roll their own dice for twitches and glances, and a twitch can move a head out of a shot. So those dice are fixed here too. */
function fixed<T>(seed: number, run: () => T): T {
  const free = Math.random;
  Math.random = seeded(seed + 1000);
  try { return run(); } finally { Math.random = free; }
}

/** Plays a run, and tells what happened once a second. `press` gives the input for each step. */
export const play = (setup: Setup, steps: number, press: (g: Game, step: number) => Input) => fixed(setup.seed, () => {
  const g = start(setup), each = Math.round(1 / LOOP.step), seconds: Second[] = [];
  let events: Record<string, number> = {}, i = 0;
  while (i < steps && !g.over) {
    if (setup.immortal && !g.down) g.health = HEALTH.max;
    g.step(LOOP.step, press(g, i));
    for (const e of g.events) events[e.type] = (events[e.type] ?? 0) + 1;
    g.events.length = 0;
    if (++i % each && i < steps && !g.over) continue;
    const { pos, vel } = g.player;
    seconds.push({
      t: r(i / each),
      player: [pos.x, pos.y, pos.z, vel.x, vel.y, vel.z].map(r),
      state: [g.health, g.shield, g.charge, g.score, g.kills, g.deaths].map(r),
      ammo: [...g.arms.ammo.flatMap((a) => [a.magazine, a.reserve]), g.arms.slot],
      enemies: g.enemies.map((e) => [`${e.kind} ${e.state}`, ...[e.pos.x, e.pos.y, e.pos.z, e.hp, e.shield].map(r)]),
      flying: [g.shots.length, g.mortars.length, g.arms.rounds.length, g.drops.list.length],
      events: Object.fromEntries(Object.entries(events).sort(([a], [b]) => (a < b ? -1 : 1))),
    });
    events = {};
  }
  return { game: g, steps: i, seconds };
});

/** The input of a recording, step by step. */
export function replay(input: Change[]): (g: Game, step: number) => Input {
  let now = idle, next = 0;
  return (_, step) => {
    if (input[next]?.[0] === step) now = { ...now, ...input[next++][1] };
    return now;
  };
}

/** The first place where two runs differ, in words, or null. Numbers may differ by rounding. */
export function difference(want: Second[], got: Second[]): string | null {
  const find = (a: unknown, b: unknown, path: string): string | null => {
    if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 0.0021 ? null : `${path} was ${a}, now ${b}`;
    if (a && b && typeof a === "object" && typeof b === "object") {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const d = find((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
        if (d) return d;
      }
      return null;
    }
    return a === b ? null : `${path} was ${JSON.stringify(a)}, now ${JSON.stringify(b)}`;
  };
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    const d = find(want[i], got[i], `second ${want[i]?.t ?? got[i].t}`);
    if (d) return d;
  }
  return null;
}
