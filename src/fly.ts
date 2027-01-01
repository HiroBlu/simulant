import { PLAYER } from "./config.ts";
import type { Vec } from "./body.ts";
import type { Game, Input } from "./game.ts";
import { over, type Deck } from "./map.ts";

// Flying freely to look at a map or to get somewhere. Only for the test version, which loads it through dev.ts, so a build leaves it out.
// While you fly, the parts of the game that you would set off are replaced on that one game, and they come back when you land.

/** GUESS: metres a second, the same with the sprint key, how quickly you get there, and how far out you can go. */
const FLY = { speed: 14, fast: 45, ease: 10, far: 900, low: -120, high: 400 };

/** What holds still until you land: where you are in the mission, its waves, what there is to plant or to capture, and everything that can hurt you. */
const HELD = ["followPlayer", "updateFight", "hurtPlayer", "stunPlayer", "killPlayer"] as const;

export class Fly {
  private game: Game | null = null;
  private undo: (() => void)[] = [];
  private vel: Vec = { x: 0, y: 0, z: 0 };

  get on() { return !!this.game; }

  /** `down` tells whether the key to sink is held. Jump is up, and sprint is faster. Returns whether you fly now. */
  start(game: Game, down: () => boolean): boolean {
    if (game.over || game.down > 0 || game.rising > 0 || game.laser.controlling) return false;
    this.forget();
    this.game = game;
    const { player, bomb, laser } = game, at = { ...player.pos }, peace = game.peace;
    this.vel = { x: 0, y: 0, z: 0 };
    player.teleport(at);
    player.gliding = false;
    player.eye = PLAYER.eyeHeight;
    game.outOfBounds = bomb.progress = 0;
    bomb.near = laser.near = false;
    laser.progress = 0;
    for (const name of HELD) this.replace(game, name, () => {});
    // What was finished with the cheat keys meanwhile still ends as it should: the bomb goes off, and the tower has won.
    const step = bomb.step.bind(bomb), aim = laser.step.bind(laser);
    this.replace(laser, "step", (dt: number, input: Input) => { if (laser.state === "won" || (laser.state === "captured" && laser.destroyed >= laser.required)) aim(dt, { ...input, use: false }); });
    this.replace(bomb, "step", (dt: number, input: Input) => { if (bomb.state === "blown" || (bomb.state === "planted" && bomb.left <= Number.MIN_VALUE)) step(dt, input); });
    this.replace(player, "update", (dt: number, input: Input) => {
      // Robots stand and look.
      game.peace = true;
      this.move(at, dt, input, down());
      Object.assign(player.pos, at);
      Object.assign(player.vel, { x: 0, y: 0, z: 0 });
      player.grounded = false;
      player.stepped = 0;
      game.noise = null;
    });
    this.undo.push(() => { game.peace = peace; });
    return true;
  }

  /** Lets you down where you are, or on the nearest floor if there is no room or nothing below. */
  stop() {
    const { game } = this;
    if (!game) return;
    this.forget();
    if (!game.over) land(game);
  }

  /** Gives the game its parts back and leaves you where you are, for when something else puts you somewhere. */
  forget() {
    for (const back of this.undo.splice(0)) back();
    this.game = null;
  }

  private replace(owner: object, name: string, by: unknown) {
    Object.defineProperty(owner, name, { value: by, configurable: true, writable: true });
    this.undo.push(() => { delete (owner as Record<string, unknown>)[name]; });
  }

  private move(at: Vec, dt: number, { forward, strafe, yaw, pitch, sprint, glide }: Input, down: boolean) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw), ahead = Math.cos(pitch) * forward, up = Math.sin(pitch) * forward + Number(!!glide) - Number(down);
    const x = -sin * ahead + cos * strafe, z = -cos * ahead - sin * strafe, speed = (sprint ? FLY.fast : FLY.speed) / Math.max(1, Math.hypot(x, up, z)), k = 1 - Math.exp(-FLY.ease * dt);
    this.vel.x += (x * speed - this.vel.x) * k;
    this.vel.y += (up * speed - this.vel.y) * k;
    this.vel.z += (z * speed - this.vel.z) * k;
    const keep = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
    at.x = keep(at.x + this.vel.x * dt, -FLY.far, FLY.far);
    at.y = keep(at.y + this.vel.y * dt, FLY.low, FLY.high);
    at.z = keep(at.z + this.vel.z * dt, -FLY.far, FLY.far);
  }
}

/** Puts the player on their feet: right here if they can fall to a floor from here, and otherwise on the nearest one. */
export function land(game: Game) {
  const { map, player, walls, ground } = game, from = { ...player.pos }, r = player.halfWidth, area = map.playArea;
  const allowed = (x: number, z: number) => !area || (x > area.x0 + 1 && x < area.x1 - 1 && z > area.z0 + 1 && z < area.z1 - 1);
  const free = (p: Vec) => allowed(p.x, p.z) && !player.overlaps(p) && (!ground || ground(p.x, p.z) < p.y + 0.01);
  /** The height of what is under these feet. */
  const floor = (p: Vec) => walls.reduce((top, b) => (b.maxY <= p.y + 0.05 && b.maxY > top && p.x + r > b.minX && p.x - r < b.maxX && p.z + r > b.minZ && p.z - r < b.maxZ ? b.maxY : top), ground?.(p.x, p.z) ?? -Infinity);
  const put = (p: Vec, deck: Deck) => {
    player.teleport(p);
    game.deck = deck;
  };
  /** Falls are measured from a deck, so it must not be one far above. */
  const nearest = (p: Vec, y: number) => {
    const far = (d: Deck) => Math.hypot(Math.max(d.x0 - p.x, 0, p.x - d.x1), Math.max(d.z0 - p.z, 0, p.z - d.z1), d.top - y), fit = map.platforms.filter((d) => d.top - map.fall.below + 1 < y);
    return (fit.length ? fit : [map.platforms.reduce((a, b) => (b.top < a.top ? b : a))]).reduce((a, b) => (far(b) < far(a) ? b : a));
  };

  if (free(from)) {
    const y = floor(from), deck = map.platforms.filter((d) => over(d, from.x, from.z) && d.top < from.y + 0.5).sort((a, b) => b.top - a.top)[0];
    if (deck && y > deck.top - 0.6) return put(from, deck);
    if (ground) return put(from, nearest(from, y));
  }

  let best: Vec | null = null, least = Infinity, on: Deck | null = null;
  const offer = (x: number, y: number, z: number, deck: Deck | null) => {
    const p = { x, y, z }, far = Math.hypot(x - from.x, y - from.y, z - from.z);
    if (far >= least || !free(p) || floor(p) < y - 0.6) return;
    [best, least, on] = [p, far, deck];
  };
  for (const d of map.platforms) {
    const w = d.x1 - d.x0 - 1.6, l = d.z1 - d.z0 - 1.6, nx = Math.max(1, Math.min(60, Math.ceil(w))), nz = Math.max(1, Math.min(60, Math.ceil(l)));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      const x = d.x0 + 0.8 + (w * i) / nx, z = d.z0 + 0.8 + (l * j) / nz;
      offer(x, Math.max(d.top, ground?.(x, z) ?? -Infinity) + 0.02, z, d);
    }
  }
  if (ground) {
    // The hills are a floor as well, from the edge of the map inward.
    const x = area ? Math.max(area.x0 + 2, Math.min(area.x1 - 2, from.x)) : from.x, z = area ? Math.max(area.z0 + 2, Math.min(area.z1 - 2, from.z)) : from.z;
    for (let far = 0; far <= 60; far += 2) for (let i = 0; i < 16; i++) {
      const px = x + Math.cos((i / 8) * Math.PI) * far, pz = z + Math.sin((i / 8) * Math.PI) * far;
      offer(px, ground(px, pz) + 0.02, pz, null);
    }
  }
  const p: Vec = best ?? game.home;
  put(p, on ?? nearest(p, p.y));
}
