import type { Vec } from "../body.ts";
import type { WeaponName } from "../models.ts";
import { length, sub, unit } from "../ray.ts";
import { Behaviour, type Sight } from "./behaviour.ts";
import { Cloak } from "./cloak.ts";
import { SideGuns } from "./sideGuns.ts";

/** Its main weapon: a burst of bolts, a single bolt or shell, or a beam that locks on. */
export type Attack = { weapon: WeaponName; damage: number; windup: number; recover: number; cooldown: number; range: number[];
  /** It keeps walking while it fires, at this share of its pace. */
  walks?: number;
  /** Its shots burst this close to the player, and stun. */
  near?: number;
} & (
  | { kind: "burst"; count: number; spacing: number; speed: number; splash: number; homing: number }
  | { kind: "bolt"; speed: number; splash: number; homing: number }
  | { kind: "beam"; lock: number; follow: number }
);

export class Gun extends Behaviour<Attack> {
  override readonly states = ["windup", "fire", "recover"] as const;
  private shots = 0;
  /** Single shots fired, which take turns between the guns. */
  private volleys = 0;
  /** Where it shot from last, so the next shot comes from elsewhere. */
  firedAt: Vec = { x: 0, y: -99, z: 0 };

  override decide({ game, to }: Sight) {
    const { e, d: a } = this, far = length(to);
    // A sniper has one mind: it never uses both guns at once.
    if (e.wild || (e.arms > 0 && !e.def.muzzleBones.some((b) => e.holds(b))) || e.cooldown > 0 || !e.sees || (e.def.cloak && e.find(SideGuns)?.busy) || far < a.range[0] || far > a.range[1]) return false;
    this.shots = 0;
    game.emit({ type: "windup", kind: e.kind, at: { ...e.pos }, weapon: a.weapon, time: a.windup + (a.kind === "beam" ? a.lock : 0) });
    e.enter("windup");
    return true;
  }

  override during(dt: number, { game, target }: Sight) {
    const { e, d: a } = this, muzzle = e.muzzle(this.volleys);
    if (e.state === "windup") {
      if (a.kind === "beam") e.rail.follow(dt, muzzle, target, null);
      if (e.time >= a.windup) e.enter("fire");
    } else if (e.state === "fire") {
      if (a.kind === "beam") {
        e.rail.follow(dt, muzzle, target, a.follow);
        if (e.time < a.lock) return;
        e.rail.fire(game, muzzle, a.damage);
        e.kick(0, 1.6);
        e.enter("recover");
      } else if (a.kind === "burst") {
        if (e.time < this.shots * a.spacing) return;
        e.fireBolt(game, e.muzzle(this.shots), target, { ...a, spread: 0.05 });
        e.kick(this.shots, 0.55);
        if (++this.shots >= a.count) e.enter("recover");
      } else {
        game.launch(e.kind, muzzle, unit(sub(target, muzzle)), a.speed, a.damage, a.splash, a.homing, a.weapon, a.near);
        e.kick(this.volleys++, 1.3);
        this.firedAt = { ...e.pos };
        e.enter("recover");
      }
    } else if (e.time >= a.recover) {
      e.cooldown = a.cooldown * e.pace * (0.8 + game.random() * 0.4);
      if (!e.find(Cloak)?.afterShot(game)) e.enter("move");
    }
  }
}
