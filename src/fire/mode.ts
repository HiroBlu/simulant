import type { Arsenal, Trigger } from "../arsenal.ts";
import type { Vec } from "../body.ts";

/**
 * When a gun fires: once for each pull, in bursts, after a charge, and so on. Every weapon file names one of `FIRE_MODES` in index.ts.
 * Each gun you carry has its own, so what it keeps between shots is never mixed up with another gun's.
 */
export abstract class FireMode {
  protected readonly guns: Arsenal;
  constructor(guns: Arsenal) { this.guns = guns; }

  /** In the middle of something that a reload has to wait for. */
  get busy(): boolean { return false; }
  /** How far it has charged, from 0 to 1. */
  get charge(): number { return 0; }
  /** How fast its barrels turn, from 0 to 1. */
  get turning(): number { return 0; }
  /** Every step while its gun is held. `ready` is whether it may start to fire, and `pressed` is true only on the step of the press. */
  abstract step(dt: number, t: Trigger, eye: Vec, ready: boolean, pressed: boolean): void;
  /** The hands are needed for something else for a moment. */
  drop() {}
  /** The gun is put away. */
  stop() { this.drop(); }
  /** After each shot. `left` is what the magazine still holds. */
  shot(_left: number) {}
}
