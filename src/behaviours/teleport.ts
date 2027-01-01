import type { Vec } from "../body.ts";
import type { Game } from "../game.ts";
import { canSee } from "../ray.ts";
import { Behaviour, type Sight } from "./behaviour.ts";
import { Mortar } from "./mortar.ts";
import { SideGuns } from "./sideGuns.ts";

/** Teleports to another place again and again. For those that can't walk. */
export interface TeleportData {
  /** Seconds between two, the least and the most. Late in a fight they get shorter. */
  every: number[];
  /** How far from the player it comes back, in metres, and at least how far from where it was. */
  away: number[];
  least: number;
  /** Free floor around it, in metres. */
  clear: number;
}

export class Teleport extends Behaviour<TeleportData> {
  private until = this.d.every[1];

  override tick(dt: number) { this.until -= dt; }

  /** It gets away as soon as a stun is over. */
  override interrupt() { this.until = 0; }

  override decide(s: Sight): boolean {
    const { e, d } = this, { game } = s;
    // It ends what it has begun first, so that no warning is for nothing.
    if (this.until > 0 || e.molted || e.raising > 0 || e.find(SideGuns)?.busy || e.find(Mortar)?.left) return false;
    const to = this.spot(s);
    this.until = to ? (d.every[0] + game.random() * (d.every[1] - d.every[0])) * e.pace : 1;
    if (!to) return false;
    e.leaveFor(to, game);
    return true;
  }

  /** A cover may have begun to rise where it is going. Then it comes back somewhere else. */
  redirect(s: Sight) {
    const { e } = this, to = e.destination!;
    if (!this.fits(s.game, to.x, to.z)) e.destination = this.spot(s) ?? { ...e.pos };
  }

  /** A place on the same floor with room for all of it, that the player can see. */
  private spot({ game }: Sight): Vec | null {
    const { e, d } = this, p = game.player.pos, [min, max] = d.away;
    for (let i = 0; i < 60; i++) {
      const a = game.random() * Math.PI * 2, r = min + game.random() * (max - min), x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r, { y } = e.pos;
      if (Math.hypot(x - e.pos.x, z - e.pos.z) < d.least || !game.inBounds(x, z, d.clear) || Math.abs(game.floorBelow(x, y + 1, z) - y) > 0.2 || !this.fits(game, x, z)) continue;
      if (game.enemies.some((o) => o !== e && Math.hypot(x - o.pos.x, z - o.pos.z) < d.clear)) continue;
      const spot = { x, y, z };
      if (canSee({ x: p.x, y: p.y + 1.5, z: p.z }, { x, y: y + e.height * 0.7, z }, game.walls)) return spot;
    }
    return null;
  }

  /** Nothing solid is in the way there, not even a cover that has only just begun to rise. */
  private fits(game: Game, x: number, z: number) {
    const { e: { pos: { y }, height }, d } = this;
    return !game.walls.some((b) => b.maxY > y + 0.01 && b.minY < y + height && Math.hypot(x - Math.max(b.minX, Math.min(b.maxX, x)), z - Math.max(b.minZ, Math.min(b.maxZ, z))) < d.clear);
  }
}
