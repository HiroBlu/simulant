import { LOOP } from "./config.ts";
import { Game } from "./game.ts";
import { ENEMIES } from "./models.ts";
import { over, type Area, type GameMap } from "./map.ts";

// Ways to get to the part of a mission you want to test. Only for the test version, which loads it through dev.ts, so a build leaves it out.
// It reaches into the private parts of a game with game["…"], so that the game itself needs nothing for this.

/** Seconds after which everything that burned is out. */
const LONG_AGO = 99;

/** Where you can go: 0 is the start, and then each area in the order you play them. */
export function stops(map: GameMap): { name: string; area: Area | null; checkpoint: number }[] {
  const at = (a: Area) => map.checkpoints.findIndex((c) => c.id === a.id), word = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return [{ name: "Start", area: null, checkpoint: 0 }, ...map.areas.map((a) => ({ name: word(a.name) + (a.boss ? ` (boss, ${ENEMIES[a.boss.base].name})` : ""), area: a, checkpoint: at(a) }))];
}

/** Breaks everything that had to be destroyed in an area. */
function wreckRacks(game: Game, area: Area) {
  for (const r of game.racks.list) if (r.area === area.id && !r.broken) game.racks.blast(r.at, 2, 1e5);
}

/** Puts you at one of the stops, as if you had just played your way there: everything before it is done, and it and all after it are not. */
export function jump(game: Game, stop: number): boolean {
  const { map } = game, to = stops(map)[stop];
  if (!to || to.checkpoint < 0 || game.over) return false;
  const explore = game.mode === "explore", before = map.areas.slice(0, Math.max(0, stop - 1));
  game.cleared = new Set(explore ? [] : before.map((a) => a.id));
  game.checkpoint = to.checkpoint;
  game["respawn"]();
  game.bomb["told"] = game.laser["told"] = false;
  // Gates as they are at the start, and then as each area you won left them.
  const fresh = new Game(map, game.mode);
  for (const { id } of map.gates) game.setGate(id, fresh.isClosed(id));
  for (const a of before) for (const id of a.opens) game.setGate(id, false);
  if (!explore) for (const a of before) if (a.racks) {
    wreckRacks(game, a);
    // What breaks there comes to rest on the floor of that area, and the gas has long put the fires out.
    game.area = a;
    for (let t = 0; t < 4; t += LOOP.step * 2) game.racks.step(LOOP.step * 2);
    game.racks.alarms.set(a.id, LONG_AGO);
    for (const r of game.racks.list) if (r.area === a.id) for (const o of [r, ...r.servers]) Object.assign(o, { since: LONG_AGO, fire: 0 });
  }
  const { x, y, z, yaw } = game.home;
  game["enter"](null);
  // The floor there can be far below the one you were on, and that must not count as a fall.
  const under = map.platforms.filter((d) => over(d, x, z) && d.top < y + 0.6).sort((a, b) => b.top - a.top)[0];
  if (under) game.deck = under;
  game.noise = null;
  game.rising = 0;
  game.orb = null;
  // None of that is to be seen or heard.
  game.events.length = 0;
  game.emit({ type: "respawn", yaw });
  game.emit({ type: "risen" });
  return true;
}

/** Kills everyone here, with the waves still to come, and finishes what there is to do in this area. Returns whether there was anything. */
export function clear(game: Game): boolean {
  if (game.over || game.down > 0) return false;
  const { goal } = game, area = game.fight?.area ?? (game.mode === "mission" && goal && goal === game.area ? goal : null), any = !!area || game.enemies.length > 0;
  game["queue"] = [];
  game.shots = [];
  game.mortars = [];
  // The boss goes last, because that can end the mission.
  for (const e of [...game.enemies].sort((a, b) => Number(a === game.boss) - Number(b === game.boss))) if (game.enemies.includes(e)) game["remove"](e, false);
  if (!area || game.cleared.has(area.id)) return any;
  if (area.bomb) {
    // It goes off at once, and the area is won after the explosion as always.
    const { bomb } = game;
    if (bomb.state === "waiting") game.startFight(area);
    if (bomb.state !== "blown") Object.assign(bomb, { state: "planted", left: Number.MIN_VALUE, near: false });
  } else if (area.laser) {
    const { laser } = game;
    for (const m of laser["targets"]) if (laser.destroyed < laser.required) laser["hurtMirror"](m, 10, { x: 0, y: 0, z: -1 });
    if (laser.state === "waiting") {
      laser.state = "captured";
      game.startFight(area);
    }
  } else {
    const heard = game.events.length;
    if (area.racks) wreckRacks(game, area);
    // So many at once would be far too loud.
    game.events.push(...game.events.splice(heard).filter((e) => e.type === "rackBreak").slice(0, 3));
    game.winFight(area);
  }
  return true;
}
