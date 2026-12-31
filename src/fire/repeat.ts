import type { Trigger } from "../arsenal.ts";
import type { Vec } from "../body.ts";
import { FireMode } from "./mode.ts";

/** Fires while the trigger is held. With a `burst`, each pull fires that many. */
export class Repeat extends FireMode {
  /** Shots of the burst still to come, and the time until the next. */
  private left = 0;
  private wait = 0;

  override get busy() { return this.left > 0; }

  step(dt: number, t: Trigger, eye: Vec, ready: boolean, pressed: boolean) {
    const { guns } = this;
    if (this.left > 0) {
      this.wait -= dt;
      if (this.wait <= 0) guns.shoot(t, eye);
    } else if (t.fire && ready && guns.cooled(0) && guns.loaded(pressed)) {
      guns.heat();
      this.left = guns.now.burst;
      guns.shoot(t, eye);
    }
  }

  override shot(magazine: number) {
    this.left = magazine > 0 ? this.left - 1 : 0;
    this.wait = Math.max(0, this.wait + this.guns.now.burstGap);
  }

  override stop() { this.left = 0; }
}
