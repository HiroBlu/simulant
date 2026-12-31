import { Behaviour, type Sight } from "./behaviour.ts";
import { Mortar } from "./mortar.ts";

/** Whoever comes within `range` of a boss makes it gather a wave, and `warning` seconds later it stuns all within `radius`. */
export interface PulseData { range: number; warning: number; radius: number; damage: number; cooldown: number }

export class Pulse extends Behaviour<PulseData> {
  private time: number | null = null;
  private until = 2;

  /** How far it has gathered, from 0 to 1, or null. */
  get now() { return this.time === null ? null : Math.min(1, this.time / this.d.warning); }

  /** Returns true while it gathers. */
  gather(dt: number, { game, flat }: Sight): boolean {
    const { e, d } = this;
    this.until -= dt;
    if (this.time === null) {
      if (this.until > 0 || flat > d.range || e.state !== "move" || e.find(Mortar)?.left) return false;
      this.time = 0;
      game.emit({ type: "pulseAim", at: { ...e.pos }, time: d.warning, radius: d.radius });
    }
    this.time += dt;
    if (this.time < d.warning) return true;
    this.time = null;
    this.until = d.cooldown * e.pace;
    game.pulse({ ...e.pos }, d.radius, d.damage);
    return false;
  }

  override disarm() { this.time = null; }
}
