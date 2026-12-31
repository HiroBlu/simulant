import { PLAYER } from "../config.ts";
import type { MoveInput } from "../player.ts";
import { MoveState, type Wish } from "./state.ts";

/** Low and fast over the ground, slowing down, with a little steering. */
export class Slide extends MoveState {
  /** Seconds since it began, or null. */
  time: number | null = null;
  private sincePress = Infinity;
  private since = Infinity;

  override tick(dt: number, input: MoveInput) {
    this.sincePress = input.slide ? 0 : this.sincePress + dt;
    this.since += dt;
  }

  override asks({ moving }: Wish) {
    const { p } = this;
    return this.sincePress <= PLAYER.slideBuffer && p.onFoot && p.grounded && !p.low && moving && this.since > PLAYER.slideCooldown;
  }

  override begin({ keys }: Wish) {
    const { p } = this;
    this.sincePress = Infinity;
    this.time = 0;
    p.height = PLAYER.slideHeight;
    p.vel.x = keys.x * PLAYER.slideSpeed;
    p.vel.z = keys.z * PLAYER.slideSpeed;
    p.moves.push({ type: "slide" });
  }

  steer(dt: number, { moving, keys }: Wish) {
    const { p } = this, { slideSpeed, slideEndSpeed, slideTime, slideTurn } = PLAYER;
    this.time! += dt;
    const now = Math.hypot(p.vel.x, p.vel.z);
    if (this.time! >= slideTime || !p.grounded || now < 3) return this.leave();
    let a = Math.atan2(p.vel.x, p.vel.z);
    if (moving) {
      const turn = Math.atan2(keys.x, keys.z) - a, most = (slideTurn * Math.PI * dt) / 180;
      a += Math.max(-most, Math.min(most, Math.atan2(Math.sin(turn), Math.cos(turn))));
    }
    const v = slideSpeed + (slideEndSpeed - slideSpeed) * (this.time! / slideTime);
    p.vel.x = Math.sin(a) * v;
    p.vel.z = Math.cos(a) * v;
  }

  /** Comes to its end. */
  override leave() {
    this.since = 0;
    this.p.run();
    this.p.moves.push({ type: "slideEnd" });
    this.p.standUp();
  }

  override stop() { this.time = null; }
}
