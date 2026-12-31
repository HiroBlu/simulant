import type { Trigger } from "../arsenal.ts";
import type { Vec } from "../body.ts";
import { FireMode } from "./mode.ts";

/** Pulling the trigger starts a charge, and the shot follows after `charge` seconds. */
export class Charge extends FireMode {
  /** Seconds into the charge, or null. */
  private time: number | null = null;

  override get busy() { return this.time !== null; }
  override get charge() { return this.time === null ? 0 : Math.min(1, this.time / this.guns.now.charge!); }

  step(dt: number, t: Trigger, eye: Vec, ready: boolean, pressed: boolean) {
    const { guns } = this, full = guns.now.charge!;
    if (this.time !== null) {
      this.time += dt;
      if (this.time < full) return;
      this.time = null;
      guns.rest();
      guns.shoot(t, eye);
    } else if (t.fire && ready && guns.cooled(full) && guns.loaded(pressed)) {
      // The end of the last cycle overlaps the charge, so the rate stays the same.
      this.time = 0;
      guns.host.emit({ type: "charge", weapon: guns.id, time: full });
    }
  }

  override drop() {
    if (this.time === null) return;
    this.time = null;
    this.guns.host.emit({ type: "chargeEnd", weapon: this.guns.id });
  }
}
