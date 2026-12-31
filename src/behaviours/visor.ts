import type { Game } from "../game.ts";
import type { VisorDef } from "../hexShield.ts";
import { Behaviour } from "./behaviour.ts";

/**
 * A small pane of energy in front of the cameras, for robots that fight up close. It stops shots at the face, but the plate on top
 * of the head, the sides and the back stay open. It breaks after a few hits, or at once in a stun, and comes back later.
 */
export class Visor extends Behaviour<VisorDef> {
  /** What it can still take. */
  left = this.d.hp;
  /** Seconds until it is back. */
  wait = 0;
  /** Seconds since it was last struck. */
  since = 9;

  /** Whether it is lit. It goes out with the body behind a cloak. */
  get up() { return this.left > 0 && !this.e.molted && !this.e.cloaked && this.e.presence === 1 && this.e.state !== "dying"; }

  take(amount: number) {
    this.since = 0;
    this.left = Math.max(0, this.left - amount);
    if (!this.left) this.wait = this.d.recharge;
  }

  override before(dt: number, _game: Game) {
    this.since += dt;
    if (this.left > 0 || this.e.shocked > 0) return;
    this.wait -= dt;
    if (this.wait <= 0) this.left = this.d.hp;
  }

  override interrupt() { if (this.left) this.take(this.left); }
}
