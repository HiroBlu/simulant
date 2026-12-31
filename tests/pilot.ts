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
  gallery: [[-177.8, 132], [-175, 125.8]], vault: [[-147.5, 79], [-146, 68], [-143, 64], [-142, 56.5], [-130, 56], [-123, 56]], "undercroft.1": [[-108.5, 56]], "undercroft.2": [[-81, 56]],
  "undercroft.3": [[-46, 56]], "ascent.1": [[-34, 56]], "ascent.2": [[-22, 56]], "ascent.3": [[-10, 56], [0, 56]], rim: [[6, 52.5]], foot: [[0, 33], [-11, 33]],
  terrace: [[-26, 9], [-26, 4], [-30, 4.2], [-38, 3], [-38, -7], [-33, -9], [-33, -12.5]],
  hanging: [[-19, -43], [-8, -45], [4, -45], [12, -47], [18, -44], [21.6, -40]], shieldHall: [[38, -16], [36.5, 12], [38, 23.5]], porch: [[0, 25]],
};
const DOORS: Record<string, [number, number]> = {
  yard: [-61, 182], lane: [-98, 210], grove: [-98, 217], link: [-118, 252], columnHall: [-125, 252], court: [-155, 172], vault: [-151.8, 81.5], hanging: [-21, -40], shieldHall: [38, -22], porch: [-3, 34], terrace: [-33, 12], foot: [5, 37],
};
const STAIRS = new Set(["field", "pass", "yard", "lane", "grove", "link", "columnHall", "descent.1", "descent.2", "descent.3", "descent.4", "court", "vault", "undercroft.3", "ascent.1", "ascent.2", "ascent.3"]);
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
