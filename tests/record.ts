// Makes the recordings that tests/replay.test.ts plays back: npm run record
// Names after it record only those: npm run record -- grove hanging. Only run it when the rules are meant to change. A refactor has to pass with the recordings as they are.
import { mkdirSync, writeFileSync } from "node:fs";
import type { Enemy } from "../src/enemy.ts";
import type { Game, Input } from "../src/game.ts";
import { canSee, sub } from "../src/ray.ts";
import type { Loadout } from "../src/weapons.ts";
import { idle, Pilot } from "./pilot.ts";
import { play, replay, difference, seeded, type Change, type Recording, type Setup } from "./replay.ts";

const guns = (primary: Loadout["primary"], secondary: Loadout["secondary"], heavy: Loadout["heavy"]): Loadout => ({ primary, secondary, heavy });
const SETUPS: Setup[] = [
  { name: "yard", area: "yard", difficulty: "hard", loadout: guns("joyeuse", "durendal", "almace"), seed: 11, seconds: 60 },
  { name: "grove", area: "grove", difficulty: "medium", loadout: guns("tilida", "hauteclere", "balmung"), seed: 12, seconds: 60 },
  { name: "columnHall", area: "columnHall", difficulty: "hard", loadout: guns("colada", "durendal", "hrunting"), seed: 13, seconds: 60 },
  { name: "court", area: "court", difficulty: "easy", loadout: guns("curtana", "hauteclere", "almace"), seed: 14, seconds: 60 },
  { name: "vault", area: "vault", difficulty: "hard", loadout: guns("joyeuse", "hauteclere", "hrunting"), seed: 15, seconds: 60 },
  { name: "hanging", area: "hanging", difficulty: "medium", loadout: guns("tilida", "durendal", "balmung"), seed: 16, seconds: 60, immortal: true },
  { name: "shieldHall", area: "shieldHall", difficulty: "hard", loadout: guns("colada", "hauteclere", "almace"), seed: 17, seconds: 90, immortal: true },
  { name: "crown", area: "crown", difficulty: "easy", loadout: guns("curtana", "durendal", "balmung"), seed: 18, seconds: 240, immortal: true },
  // Nobody shoots back, so the player dies and gets up again.
  { name: "beaten", area: "court", difficulty: "hard", loadout: guns("joyeuse", "durendal", "almace"), seed: 21, seconds: 60 },
  { name: "ballistic", area: "yard", difficulty: "medium", loadout: guns("ascalon", "gaebolg", "tonbokiri"), seed: 22, seconds: 60, immortal: true },
  { name: "explore", mode: "explore", difficulty: "medium", loadout: guns("joyeuse", "durendal", "almace"), seed: 19, seconds: 90 },
];

/** Plays like a restless person: turns to the closest enemy it can see, keeps moving, and uses everything it has. */
class Player {
  private pilot = new Pilot();
  private random: () => number;
  private passive: boolean;
  private move: Partial<Input> = {};
  private aim = { yaw: 0, pitch: 0 };
  constructor(seed: number, passive: boolean) {
    this.random = seeded(seed * 7919);
    this.passive = passive;
  }

  input(g: Game, step: number): Input {
    if (!g.fight && !g.enemies.length) {
      const way = this.pilot.input(g);
      return { ...way, yaw: Math.round(way.yaw * 50) / 50, forward: Math.round(way.forward * 10) / 10, ultimate: g.mode === "explore" && step === 600 };
    }
    const chance = (perSecond: number) => this.random() < perSecond / 120;
    const eye = { ...g.player.pos, y: g.player.pos.y + g.player.eye };
    const middle = (e: Enemy) => ({ x: e.pos.x, y: e.pos.y + e.lift + e.height * 0.62, z: e.pos.z });
    const seen = g.enemies.filter((e) => e.presence === 1 && e.hp > 0 && canSee(eye, middle(e), g.walls));
    const far = (e: Enemy) => Math.hypot(e.pos.x - eye.x, e.pos.z - eye.z);
    const target = seen.sort((a, b) => far(a) - far(b))[0];
    // The hand is not faster than this.
    if (target && step % 10 === 0) {
      const to = sub(middle(target), eye);
      this.aim = { yaw: Math.atan2(-to.x, -to.z), pitch: Math.atan2(to.y, Math.hypot(to.x, to.z)) };
    }
    if (chance(1.2)) {
      const pick = () => Math.floor(this.random() * 3) - 1;
      // Without a target it goes looking for one.
      if (!target) this.aim = { yaw: this.random() * 6.283, pitch: 0 };
      this.move = { forward: target ? pick() : 1, strafe: pick(), sprint: this.random() < 0.3, aim: !!target && this.random() < 0.4 };
    }
    if (this.passive) return idle;
    const held = { ...this.move, jump: chance(0.7), dash: chance(0.3), slide: chance(0.3) };
    return {
      ...idle, ...held, ...this.aim, fire: !!target && step % 90 < 75, reload: !target && chance(0.5),
      grenade: !!target && chance(0.15), melee: !!target && far(target) < 9 && chance(0.6), ultimate: g.charge === 1 && g.shield < 30,
      select: chance(0.12) ? Math.floor(this.random() * 3) : g.arms.ammo[g.arms.slot].magazine + g.arms.ammo[g.arms.slot].reserve === 0 && chance(2) ? "next" : null,
    };
  }
}

const dir = new URL("./replays/", import.meta.url), round = (v: unknown) => (typeof v === "number" ? Math.round(v * 1000) / 1000 + 0 : v);
const every = new Set<string>();
mkdirSync(dir, { recursive: true });
const only = process.argv.slice(2);
for (const setup of SETUPS.filter((s) => !only.length || only.includes(s.name))) {
  const bot = new Player(setup.seed, setup.name === "beaten"), input: Change[] = [];
  let last: Record<string, unknown> = { ...idle };
  const { game, steps, seconds } = play(setup, setup.seconds * 120, (g, step) => {
    const now = Object.fromEntries(Object.entries({ grenade: false, melee: false, ultimate: false, ...bot.input(g, step) }).map(([k, v]) => [k, round(v)]));
    const changed = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== (last[k] ?? false)));
    if (Object.keys(changed).length) input.push([step, changed as Partial<Input>]);
    last = now;
    return now as unknown as Input;
  });
  const again = difference(seconds, play(setup, steps, replay(input)).seconds);
  if (again) throw new Error(`${setup.name} does not play back: ${again}`);
  const recording: Recording = { setup, steps, input, seconds };
  const lines = (list: unknown[]) => `[\n${list.map((l) => JSON.stringify(l)).join(",\n")}\n]`;
  writeFileSync(new URL(`${setup.name}.json`, dir), `{"setup":${JSON.stringify(recording.setup)},"steps":${steps},\n"input":${lines(input)},\n"seconds":${lines(seconds)}}\n`);
  const seen = new Set(seconds.flatMap((s) => [...Object.keys(s.events)]));
  console.log(`${setup.name}: ${steps / 120} s, ${game.kills} kills, ${game.deaths} deaths, won ${[...game.cleared].length}, ${game.over ?? `at ${game.deck.id}`}, ${seen.size} kinds of events`);
  for (const s of seen) every.add(s);
}
console.log([...every].sort().join(" "));
