import type { Vec } from "../body.ts";
import { canSee, castWalls, length, sub, unit, type Ground } from "../ray.ts";
import { Behaviour, type Sight, type Wish } from "./behaviour.ts";

export interface FlyData { speed: number; altitude: number[]; orbit: number[]; changeEvery: number[] }

/** GUESS: metres it keeps above a hill, and how far ahead it looks for one. */
const CLEAR = 2.2, AHEAD = 5;

/** Flies around the player and stops to fire. */
export class Fly extends Behaviour<FlyData> {
  /** Where it is heading, relative to the player. */
  private orbit: Vec | null = null;
  private untilTurn = 0;
  private up = 0;
  /** Seconds since it last saw the player. */
  private blind = 0;

  override react() { this.up = 0; }

  override wish(dt: number, { game }: Sight): Wish {
    const { e, d } = this, p = game.player.pos;
    this.untilTurn -= dt;
    this.blind = e.sees ? 0 : this.blind + dt;
    if (!this.orbit || this.untilTurn <= 0) {
      this.untilTurn = d.changeEvery[0] + game.random() * (d.changeEvery[1] - d.changeEvery[0]);
      for (let i = 0; i < 16; i++) {
        const a = game.random() * Math.PI * 2, r = d.orbit[0] + game.random() * (d.orbit[1] - d.orbit[0]);
        const at = { x: p.x + Math.cos(a) * r, y: p.y + d.altitude[0] + game.random() * (d.altitude[1] - d.altitude[0]), z: p.z + Math.sin(a) * r };
        at.y = Math.max(at.y, (game.ground?.(at.x, at.z) ?? -Infinity) + CLEAR);
        const v = sub(at, e.pos), l = length(v);
        if (!game.inBounds(at.x, at.z, 0.8) || castWalls(e.middle(), unit(v), l, e.walls, 0.6) < l || !canSee(at, game.playerChest(), e.walls)) continue;
        this.orbit = sub(at, p);
        break;
      }
    }
    // Without a clear way to any place around the player it follows the path of those that walk, until it sees them.
    const path = !this.orbit || this.blind > 1 ? game.route(e.halfWidth, e.pos.x, e.pos.z) : null;
    if (path) {
      this.up = this.climb(game.ground, path, e.pos.y);
      return { x: path.x * d.speed, z: path.z * d.speed };
    }
    this.up = this.orbit ? Math.max(-4, Math.min(4, (p.y + this.orbit.y - e.pos.y) * 3)) : 0;
    if (!this.orbit) {
      // It hangs in the air above a hill, never on it.
      this.up = this.climb(game.ground, { x: 0, z: 0 }, e.pos.y);
      return { x: 0, z: 0 };
    }
    const x = p.x + this.orbit.x - e.pos.x, z = p.z + this.orbit.z - e.pos.z, l = Math.hypot(x, z) || 1;
    if (game.ground) this.up = Math.max(this.up, this.climb(game.ground, { x: x / l, z: z / l }, e.pos.y, -4));
    const speed = Math.min(d.speed, l * 3);
    return { x: (x / l) * speed, z: (z / l) * speed };
  }

  /** How fast it has to rise to stay clear of the ground below and just ahead. */
  private climb(ground: Ground | undefined, way: Wish, y: number, least = 0) {
    if (!ground) return 0;
    const { x, z } = this.e.pos, floor = Math.max(ground(x, z), ground(x + way.x * AHEAD, z + way.z * AHEAD));
    return Math.max(least, Math.min(6, (floor + CLEAR - y) * 3));
  }

  override propel(dt: number, wish: Wish) {
    const { vel } = this.e, k = 1 - Math.exp(-5 * dt);
    vel.x += (wish.x - vel.x) * k;
    vel.z += (wish.z - vel.z) * k;
    vel.y += (this.up - vel.y) * k;
    return true;
  }

  override hang() { this.e.vel.y = 0; }
}
