import type { MoveInput, Player } from "../player.ts";

type Flat = { x: number; z: number };

/** What the player asks for in this step. */
export interface Wish {
  input: MoveInput;
  /** Whether a direction is held. */
  moving: boolean;
  /** The wanted velocity on foot. */
  want: Flat;
  /** Where the keys point, or straight ahead with none held. Its length is 1. */
  keys: Flat;
}

/**
 * One way of moving. The player is always in exactly one, and `Player.states` lists them all.
 * A new one, such as running along a wall, is a class of its own and one line in that list.
 *
 * Each step goes: `tick` for every state, then `asks`, then `steer` for the current one, then `grabs`, the jump, gravity and collisions, and `after`.
 */
export abstract class MoveState {
  protected readonly p: Player;
  constructor(player: Player) { this.p = player; }

  /** Moves the body all by itself: no keys, no gravity, no collisions. */
  readonly alone: boolean = false;
  /** Whether a jump can be started from it. */
  readonly canJump: boolean = true;

  /** Timers, in every step and whatever state the player is in. */
  tick(_dt: number, _input: MoveInput) {}
  /** The player stands on something, so whatever is limited in the air comes back. */
  restore() {}
  /** Whether it takes over now, before the player is steered. */
  asks(_wish: Wish): boolean { return false; }
  /** The same, but once the speed of this step is known, and only in the air with a direction held. */
  grabs(_wish: Wish): boolean { return false; }
  /** It takes over. */
  begin(_wish: Wish) {}
  /** Sets the velocity, or with `alone` the position. */
  abstract steer(dt: number, wish: Wish): void;
  /** A jump starts from it. */
  leave() {}
  /** Jump was pressed. Returns whether it did a jump of its own, in place of the usual one. */
  jumps(): boolean { return false; }
  /** After collisions. */
  after() {}
  /** Something else put an end to it, such as a teleport. */
  stop() {}
}
