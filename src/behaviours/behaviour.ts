import type { Vec } from "../body.ts";
import type { Enemy, State } from "../enemy.ts";
import type { Game } from "../game.ts";

/** How near a runner comes to the player, in metres. Closer than this its body fills the view. */
export const NEAREST = 1.8;
/** Places nearer to the middle of the player's view than this are in plain sight. */
export const VIEW = 0.5;
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** What an enemy knows in this step: the player's chest, the way there, and how far that is over the ground. */
export interface Sight { game: Game; target: Vec; to: Vec; flat: number }
export type Wish = { x: number; z: number };

/**
 * One thing an enemy can do. Its file in content/enemies names it with its numbers, and `BEHAVIOURS` in index.ts makes one from them.
 * What it has to remember is its own, so enemies can mix them freely. Another one is a class like these and a line in that list.
 *
 * Every method here is a moment in a step, in the order in which they come.
 */
export abstract class Behaviour<Data> {
  protected readonly e: Enemy;
  readonly d: Data;
  /** While the enemy is in one of these states, `during` runs instead of its usual moves. */
  readonly states: readonly State[] = [];

  constructor(e: Enemy, data: Data) {
    this.e = e;
    this.d = data;
  }

  /** Always, even while it is stunned. */
  before(_dt: number, _game: Game) {}
  /** Timers that stand still while it is stunned. */
  tick(_dt: number) {}
  /** Moves the enemy all by itself in this step, and then returns true. */
  takes(_dt: number, _s: Sight): boolean { return false; }
  /** Something that goes on beside everything else, such as a second gun. */
  beside(_dt: number, _s: Sight) {}
  /** Before it turns to the player and moves. */
  react(_dt: number, _s: Sight) {}
  /** What it does in its own states. Returns where it wants to go, if anywhere. */
  during(_dt: number, _s: Sight): Wish | void {}
  /** Where it wants to go while it is free to move, or null to leave that to the others. */
  wish(_dt: number, _s: Sight): Wish | null { return null; }
  /** Whether it starts something now. The first one that does wins. */
  decide(_s: Sight): boolean { return false; }
  /** Sets the velocity in its own way, and then returns true. */
  propel(_dt: number, _wish: Wish): boolean { return false; }
  /** The last word on the velocity. */
  brake(_s: Sight) {}

  /** It has just come in, and is about to move for the first time. */
  arrived(_game: Game) {}
  /** It was hit. */
  noticed() {}
  /** Its weapons stop, because it is stunned, lost its head or is dying. */
  disarm() {}
  /** A stun begins: whatever it was doing is lost. */
  interrupt() {}
  /** Every step of a stun. */
  hang(_dt: number) {}
  /** It has to stand still, as in a test map. */
  calm() {}
}
