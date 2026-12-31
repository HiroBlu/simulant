import type { Trigger } from "../arsenal.ts";
import type { Vec } from "../body.ts";
import { FireMode } from "./mode.ts";

/** Barrels that have to get up to speed. The first shot comes at once, and the gaps shrink from `slow` times the interval to the interval itself. */
export class Spin extends FireMode {
  private speed = 0;

  override get turning() { return this.speed; }

  step(dt: number, t: Trigger, eye: Vec, ready: boolean, pressed: boolean) {
    const { guns } = this, { interval, spin } = guns.now, on = t.fire && ready;
    this.speed = Math.min(1, Math.max(0, this.speed + (on ? dt : -dt) / spin!.time));
    if (!on || !guns.cooled(0) || !guns.loaded(pressed)) return;
    guns.heat(interval * (1 + (spin!.slow - 1) * (1 - this.speed)));
    guns.shoot(t, eye);
  }

  override stop() { this.speed = 0; }
}
