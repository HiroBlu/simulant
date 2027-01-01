import { length } from "../ray.ts";
import type { V3 } from "../models.ts";
import { Behaviour, type Sight } from "./behaviour.ts";

/** Arms on its back that fire shells on their own timer, whatever the main gun is doing. */
export interface MortarData {
  muzzles: V3[]; bones: string[]; count: number; spacing: number; flight: number; radius: number; damage: number; windup: number; cooldown: number; range: number[];
  /** How high it flies, in metres. */
  arc?: number;
}

export class Mortar extends Behaviour<MortarData> {
  /** Seconds left before a shell leaves the raised arm, or 0. */
  left = 0;
  private until = Infinity;
  private fired = 0;

  ready(random: () => number) { this.until = this.d.cooldown * (0.4 + random() * 0.6); }

  override beside(dt: number, { game, to }: Sight) {
    const { e, d: m } = this, distance = length(to);
    if (e.wild || (e.arms > 0 && !m.bones.some((b) => e.holds(b))) || e.presence < 1 || e.state === "arrive" || e.shocked > 0) return;
    this.until -= dt;
    if (this.left > 0) {
      this.left -= dt;
      if (this.left > 0) return;
      const i = e.turn(this.fired, m.bones);
      game.lob(e.pointOn(m.bones[i], m.muzzles[i]), m);
      e.rig.recoil(m.bones[i], 1.2);
      // The next shell of the pair follows from the other shoulder.
      this.left = ++this.fired < m.count ? m.spacing : 0;
      this.until = m.cooldown * e.pace - m.windup;
    } else if (this.until <= 0 && e.state !== "slash" && distance >= m.range[0] && distance <= m.range[1]) {
      this.fired = 0;
      this.left = m.windup;
    }
  }

  override disarm() { this.left = 0; }
  override interrupt() { this.until = Math.max(this.until, 1); }
}
