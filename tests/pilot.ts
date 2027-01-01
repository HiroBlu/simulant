// Travels the Spire the way a careful player would: sprint to the edge, jump, jump again in the air, steer to the next slab.
import type { Game, Input } from "../src/game.ts";
import { over, SPIRE, type Deck } from "../src/map.ts";

export const idle: Input = { forward: 0, strafe: 0, sprint: false, jump: false, dash: false, slide: false, yaw: 0, pitch: 0, fire: false, aim: false, reload: false, select: null };

/** The way across a deck, around what stands on it, to where you leave it. */
const ACROSS: Record<string, [number, number][]> = {
  field: [[-30, 192], [-47, 182], [-52, 182]], pass: [[-60, 182]], yard: [[-64, 181], [-70, 177], [-88, 175.5], [-99.5, 186], [-99.8, 200], [-98, 207]], lane: [[-98, 215]],
  grove: [[-98.5, 229], [-93, 236], [-92.5, 248], [-100, 252], [-103, 252], [-115, 252]], link: [[-123, 252]],
  columnHall: [[-128.7, 249], [-128.7, 241], [-130.5, 232], [-132, 226], [-132, 221]],
  "descent.1": [[-132, 205]], "descent.2": [[-132, 193]], "descent.3": [[-132, 180], [-132, 174]], "descent.4": [[-136, 171.5], [-154.5, 172]],
  court: [[-161, 172], [-166, 168], [-177.8, 167], [-177.8, 158]],
  gallery: [[-177.8, 132], [-175, 125.8]], vault: [[-147.5, 79], [-146, 68], [-143, 64], [-142, 56.5], [-130, 56], [-123, 56]], "undercroft.1": [[-108.5, 56]], "undercroft.2": [[-96, 52]],
  "undercroft.3": [[-46, 56]], "ascent.1": [[-34, 56]], "ascent.2": [[-22, 56]], "ascent.3": [[-10, 56], [0, 56]], rim: [[6, 52.5]], foot: [[0, 33], [-11, 33]],
  terrace: [[-26, 9], [-26, 4], [-30, 4.2], [-38, 3], [-38, -7], [-33, -9], [-33, -12.5]],
  hanging: [[-19, -43], [-8, -45], [4, -45], [12, -47], [18, -44], [21.6, -40]], shieldHall: [[38, -16], [36.5, 12], [38, 23.5]], porch: [[0, 25]],
};
const DOORS: Record<string, [number, number]> = {
  yard: [-61, 182], lane: [-98, 210], grove: [-98, 217], link: [-118, 252], columnHall: [-125, 252], court: [-155, 172], vault: [-151.8, 81.5], hanging: [-21, -40], shieldHall: [38, -22], porch: [-3, 34], terrace: [-33, 12], foot: [5, 37],
};
const STAIRS = new Set(["field", "pass", "yard", "lane", "grove", "link", "columnHall", "descent.1", "descent.2", "descent.3", "descent.4", "court", "vault", "undercroft.3", "ascent.1", "ascent.2", "ascent.3"]);
/** Walls to run along from a deck: where the face is, where to let go, and where to land. */
const WALLS: Record<string, [[at: number, until: number][], [number, number]]> = {
  "bridge.1": [[[-166, 98]], [-151.8, 87.5]], "undercroft.2": [[[51.3, -76]], [-66, 54]], "C.3": [[[-41.8, 42.5]], [37, -34.5]], "D.5": [[[10.5, 37.5]], [1, 32]],
};
/** One step of a run over walls, each given by its face and where to jump off it, and then to a landing. */
export function runWalls(g: Game, walls: [at: number, until: number][], [lx, lz]: [number, number], axis: "x" | "z" = "x"): Input {
  const { player } = g, p = player.pos, on = player.wallRunning, along = axis === "x" ? "z" : "x";
  const to = axis === "x" ? lz : lx, way = Math.sign(to - p[along]), left = walls.filter(([, until]) => (until - p[along]) * way > 0);
  const wall = left[0], past = on && !walls.some(([at, until]) => Math.abs(at - p[axis]) < 1.2 && (until - p[along]) * way > 0);
  const toward = (x: number, z: number): Partial<Input> => ({ yaw: Math.atan2(p.x - x, p.z - z), forward: 1, sprint: true });
  const ahead = (side: number, far: number) => axis === "x" ? toward(side, p.z + way * far) : toward(p.x + way * far, side);
  if (past) return { ...idle, ...(wall ? ahead(wall[0], 7) : toward(lx, lz)), jump: true };
  if (on) return { ...idle, ...ahead(p[axis], 7) };
  if (!wall) return { ...idle, ...toward(lx, lz), jump: player.vel.y < -3 && player.vel.y > -3.3 };
  // Beside the wall, and not into its end.
  const face = wall[0] + Math.sign((walls[walls.indexOf(wall) + 1]?.[0] ?? (axis === "x" ? lx : lz)) - wall[0]) * 0.55, { vel } = player;
  return { ...idle, ...ahead(face, 5), jump: player.grounded && !over(g.deck, p.x + vel.x * 0.04, p.z + vel.z * 0.04, -0.3) };
}
/** Low bars on the way, by position. */
const BARS = SPIRE.blocks.filter((b) => b.id === "lintel");

export class Pilot {
  private leg = 0;
  private from: Deck | null = null;
  private air = 0;
  private ready = false;
  private frame = 0;

  /** What to press to get to the next platform. */
  input(g: Game): Input {
    const { player } = g, p = player.pos, route = g.map.platforms, here = g.deck;
    if (here !== this.from) {
      this.from = here;
      this.leg = 0;
      this.ready = false;
    }
    this.air = player.grounded ? 0 : this.air + 1;
    const run = WALLS[here.id];
    if (run && (this.ready || !player.grounded)) return runWalls(g, run[0], run[1], here.id === "undercroft.2" || here.id === "C.3" ? "z" : "x");
    const next = route[route.indexOf(here) + 1], legs = ACROSS[here.id] ?? [];
    while (player.grounded && this.leg < legs.length && Math.hypot(legs[this.leg][0] - p.x, legs[this.leg][1] - p.z) < 0.8) this.leg++;
    const landing = next && (DOORS[next.id] ?? [(next.x0 + next.x1) / 2, (next.z0 + next.z1) / 2]);
    let [x, z] = legs[this.leg] ?? landing ?? [p.x, p.z];
    // Step back on a slab for a run-up.
    if (!legs.length && player.grounded && !this.ready) {
      const mx = (here.x0 + here.x1) / 2, mz = (here.z0 + here.z1) / 2, l = Math.hypot(x - mx, z - mz), back = (here.x1 - here.x0) / 2 - 0.8;
      const bx = mx - ((x - mx) / l) * back, bz = mz - ((z - mz) / l) * back;
      if (Math.hypot(bx - p.x, bz - p.z) < 0.5) this.ready = true;
      else [x, z] = [bx, bz];
    }
    const dx = x - p.x, dz = z - p.z, away = Math.hypot(dx, dz), { vel } = player;
    // Stairs are walked, everything else is a jump.
    const joined = STAIRS.has(here.id) || !!next && Math.abs(next.top - here.top) < 0.1 && over(next, p.x + vel.x * 0.05, p.z + vel.z * 0.05, -0.6);
    const leaving = player.grounded && !joined && !over(here, p.x + vel.x * 0.04, p.z + vel.z * 0.04, -0.3);
    const ahead = { x: p.x + (dx / (away || 1)) * 2, z: p.z + (dz / (away || 1)) * 2 };
    const bar = BARS.some((b) => Math.abs(b.y - p.y) < 3 && ahead.x > b.x - b.w / 2 - 1.5 && ahead.x < b.x + b.w / 2 + 1.5 && ahead.z > b.z - b.d / 2 - 1.5 && ahead.z < b.z + b.d / 2 + 1.5
      && (b.x - p.x) * dx + (b.z - p.z) * dz > 0);
    return {
      ...idle, sprint: legs.length ? this.leg >= legs.length : this.ready || !player.grounded, forward: Math.min(1, away * 0.24), yaw: Math.atan2(-dx, -dz),
      jump: leaving || (!STAIRS.has(here.id) && this.air > 40 && vel.y < -1 && away > 1), dash: this.air > 90 && vel.y < -2 && away > 5, slide: bar && player.grounded && this.frame++ % 30 === 0,
    };
  }
}
