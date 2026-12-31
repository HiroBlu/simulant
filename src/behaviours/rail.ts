import type { Vec } from "../body.ts";
import type { Enemy } from "../enemy.ts";
import type { Game } from "../game.ts";
import { wardStops } from "../abilities/dome.ts";
import { along, castWalls, length, rayBox, sub, unit } from "../ray.ts";

/** An instant beam. It sits on the player until it locks. Then it follows no faster than `speed`, so a walk doesn't dodge it but a sprint, a dash or cover does. */
export class Rail {
  /** Where it is pointing while it aims, and the gun it comes from. */
  aim: Vec | null = null;
  from: Vec | null = null;
  /** It no longer follows perfectly and is about to fire. */
  locked = false;
  /** What it is pointed at, which trails behind a fast player. */
  private point: Vec | null = null;
  private e: Enemy;
  constructor(e: Enemy) { this.e = e; }

  follow(dt: number, muzzle: Vec, target: Vec, speed: number | null) {
    if (speed === null || !this.point) this.point = { ...target };
    else {
      const v = sub(target, this.point), l = length(v), step = Math.min(l, speed * dt);
      if (l > 1e-6) this.point = along(this.point, unit(v), step);
    }
    const d = unit(sub(this.point, muzzle));
    this.from = muzzle;
    this.locked = speed !== null;
    this.aim = along(muzzle, d, castWalls(muzzle, d, 90, this.e.walls));
  }

  fire(game: Game, muzzle: Vec, damage: number) {
    const d = unit(sub(this.point!, muzzle)), dome = wardStops(game.ward, muzzle, d), wall = Math.min(castWalls(muzzle, d, 90, this.e.walls), dome);
    if (wall === dome) game.emit({ type: "wardHit", at: along(muzzle, d, dome) });
    if (rayBox(muzzle, d, game.playerBox()) < wall) game.hurtPlayer(damage, this.e.pos);
    game.emit({ type: "beam", from: muzzle, to: along(muzzle, d, wall), weapon: "rail" });
    this.drop();
  }

  drop() {
    this.aim = this.from = this.point = null;
    this.locked = false;
  }
}
