import type { V3 } from "../models.ts";
import { length } from "../ray.ts";
import { Behaviour, type Sight } from "./behaviour.ts";
import { Cloak } from "./cloak.ts";

/** A weapon with its own timer, used beside the main one. */
export type Extra = { muzzles: V3[]; bones: string[]; damage: number; windup: number; cooldown: number; range: number[]; /** Only from this phase of a boss fight, where 1 is the start. */ fromPhase?: number } & (
  /** Homing darts in a quick stream. `homing` is degrees a second. */
  | { name: "needles"; count: number; spacing: number; speed: number; homing: number }
  /** An instant beam. See `Rail`. */
  | { name: "rail"; lock: number; follow: number }
);

export class SideGuns extends Behaviour<Extra[]> {
  private arming = this.d.map((x) => ({ x, wait: 0, time: -1, shots: 0 }));
  private beams = 0;

  ready(random: () => number) { for (const a of this.arming) a.wait = a.x.cooldown * (0.3 + random() * 0.6); }

  /** One of them is about to fire or firing. */
  get busy() { return this.arming.some((a) => a.time >= 0); }

  /** 0 when idle, 1 when this one is about to fire or firing. */
  charge(name: Extra["name"]) {
    const a = this.arming.find((a) => a.x.name === name);
    return !a || a.time < 0 ? 0 : Math.min(1, a.time / a.x.windup);
  }

  stop() {
    if (this.arming.some((a) => a.x.name === "rail" && a.time >= 0)) this.e.rail.drop();
    for (const a of this.arming) a.time = -1;
  }

  override disarm() {
    for (const a of this.arming) {
      if (a.time >= 0) a.wait = Math.max(a.wait, 1.5);
      a.time = -1;
    }
  }

  override beside(dt: number, { game, target, to }: Sight) {
    const { e } = this, distance = length(to);
    // A sniper has one mind: it never uses both guns at once.
    const single = !!e.def.cloak, firing = e.state === "windup" || e.state === "fire";
    if (e.wild || e.presence < 1 || ["arrive", "slash", "stunned", "cloak"].includes(e.state) || (!e.def.cloak?.always && e.find(Cloak)?.much)) return this.stop();
    for (const a of this.arming) {
      const { x } = a, from = (n: number) => { const i = e.turn(n, x.bones); return e.pointOn(x.bones[i], x.muzzles[i]); };
      if (e.arms > 0 && !x.bones.some((b) => e.holds(b))) continue;
      if (a.time < 0) {
        a.wait -= dt;
        if (a.wait > 0 || !e.sees || e.phase + 1 < (x.fromPhase ?? 1) || distance < x.range[0] || distance > x.range[1]) continue;
        if ((single && firing) || this.busy) continue;
        a.time = 0;
        a.shots = 0;
        game.emit({ type: "windup", kind: e.kind, at: { ...e.pos }, weapon: x.name, time: x.windup + (x.name === "rail" ? x.lock : 0) });
      }
      a.time += dt;
      if (x.name === "rail") {
        const muzzle = from(this.beams);
        e.rail.follow(dt, muzzle, target, a.time < x.windup ? null : x.follow);
        if (a.time < x.windup + x.lock) continue;
        e.rail.fire(game, muzzle, x.damage);
        e.rig.recoil(x.bones[e.turn(this.beams++, x.bones)], 1.4);
      } else {
        if (a.time < x.windup + a.shots * x.spacing) continue;
        e.fireBolt(game, from(a.shots), target, { ...x, splash: 0, spread: 0.22, weapon: "needles" });
        e.rig.recoil(x.bones[e.turn(a.shots, x.bones)], 0.4);
        if (++a.shots < x.count) continue;
      }
      a.time = -1;
      a.wait = x.cooldown * e.pace * (0.8 + game.random() * 0.4);
    }
  }
}
