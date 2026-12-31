import { PLAYER } from "../config.ts";
import { MoveState, type Wish } from "./state.ts";

/** A quick burst in the direction of the keys. A few are stored, and they come back one after another. */
export class Dash extends MoveState {
  override readonly canJump = false;
  /** Seconds left in the current dash, or 0. */
  left = 0;
  /** Dashes you could do now. */
  ready: number = PLAYER.dashes;
  /** Seconds until the next one comes back, or 0 with all of them ready. */
  wait = 0;
  private since = Infinity;
  private inAir: number = PLAYER.airDashes;
  private to = { x: 0, z: 0 };

  override tick(dt: number) {
    this.since += dt;
    if (this.wait <= 0) return;
    this.wait = Math.max(0, this.wait - dt);
    if (this.wait === 0 && ++this.ready < PLAYER.dashes) this.wait = PLAYER.dashCooldown;
  }

  override restore() { this.inAir = PLAYER.airDashes; }

  override asks({ input }: Wish) { return input.dash && this.ready > 0 && this.since > PLAYER.dashGap && this.inAir > 0 && this.p.standUp(); }

  override begin({ keys }: Wish) {
    this.left = PLAYER.dashTime;
    this.ready--;
    this.wait ||= PLAYER.dashCooldown;
    this.since = 0;
    if (!this.p.grounded) this.inAir--;
    this.to = keys;
    this.p.moves.push({ type: "dash" });
  }

  steer(dt: number) {
    this.left = Math.max(0, this.left - dt);
    // Leaves you with a sprint's worth of speed.
    const v = this.left > 0 ? PLAYER.dashSpeed : PLAYER.sprintSpeed;
    this.p.vel = { x: this.to.x * v, y: this.p.grounded ? 0 : PLAYER.gravity * dt, z: this.to.z * v };
    if (this.left === 0) this.p.run();
  }

  /** No falling during a dash. */
  override after() { this.p.vel.y = 0; }
  override stop() { this.left = 0; }
}
