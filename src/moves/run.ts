import { PLAYER } from "../config.ts";
import { MoveState, type Wish } from "./state.ts";

/** On foot and in the air: what you do when you do nothing special. */
export class Run extends MoveState {
  steer(dt: number, { moving, want }: Wish) {
    const { p } = this;
    // In the air with no keys held, keep momentum.
    const accel = p.grounded ? PLAYER.groundAccel : moving ? (p.gliding ? PLAYER.glideAccel : PLAYER.airAccel) : 0;
    const k = 1 - Math.exp(-accel * dt);
    p.vel.x += (want.x - p.vel.x) * k;
    p.vel.z += (want.z - p.vel.z) * k;
  }
}
