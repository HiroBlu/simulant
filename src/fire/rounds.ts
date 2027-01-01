import type { Host } from "../arsenal.ts";
import type { Vec } from "../body.ts";
import { bounce, toBody } from "../throwing.ts";
import { along, canSee, castWalls, length, sub, unit } from "../ray.ts";
import { SELF_DAMAGE, damageOn, weapon, type WeaponId } from "../weapons.ts";
import { isBoss, shieldOf } from "./ray.ts";

export interface Round { id: WeaponId; pos: Vec; vel: Vec; age: number }

/** Grenades and rockets on their way. They go on flying after their gun is put away. */
export class Rounds {
  list: Round[] = [];
  private host: Host;
  constructor(host: Host) { this.host = host; }

  add(id: WeaponId, eye: Vec, d: Vec) {
    this.list.push({ id, pos: along(eye, d, 0.3), vel: along({ x: 0, y: 0, z: 0 }, d, weapon(id).shell!.speed), age: 0 });
  }

  /** Returns how many went off with an enemy in reach. */
  step(dt: number): number {
    const { host } = this;
    if (!this.list.length) return 0;
    const walls = host.walls, done: Round[] = [];
    for (const r of this.list) {
      const s = weapon(r.id).shell!;
      r.age += dt;
      r.vel.y -= s.gravity * dt;
      const speed = length(r.vel), d = unit(r.vel), reach = speed * dt;
      const wall = castWalls(r.pos, d, reach + 0.2, walls);
      const struck = host.glass?.shot(r.pos, d, Math.min(wall, reach), weapon(r.id).damage) || host.enemies.some((e) => {
        if (s.proximity && e.presence === 1 && e.hp > 0 && toBody(e, r.pos).distance < s.proximity && canSee(r.pos, toBody(e, r.pos).point, walls)) return true;
        const hit = e.hit(r.pos, d);
        return hit && hit.distance <= Math.min(wall, reach + 0.1);
      });
      if (struck || r.age >= s.fuse) done.push(r);
      else if (wall <= reach + 0.05) {
        r.pos = along(r.pos, d, Math.max(0, wall - 0.06));
        if (s.bounces) {
          bounce(r, d, walls);
          if (speed > 4) host.emit({ type: "bounce", at: { ...r.pos } });
        } else done.push(r);
      } else r.pos = along(r.pos, d, reach);
    }
    if (!done.length) return 0;
    this.list = this.list.filter((r) => !done.includes(r));
    return done.filter((r) => this.explode(r)).length;
  }

  private explode(r: Round): boolean {
    const { host } = this, w = weapon(r.id), { radius } = w.shell!, at = { ...r.pos }, walls = host.walls;
    host.emit({ type: "blast", at, radius, weapon: r.id });
    const strength = (d: number) => (d >= radius ? 0 : d < 1 ? 1 : 1 - 0.7 * ((d - 1) / (radius - 1)));
    host.glass?.blast(at, radius, w.damage);
    let landed = false;
    for (const e of [...host.enemies]) {
      if (e.presence < 1 || e.hp <= 0) continue;
      // Measured to the nearest point of the body, so big enemies are easy to catch.
      const { point, distance } = toBody(e, at), share = strength(distance);
      if (!share || !canSee(at, point, walls)) continue;
      landed = true;
      const covered = e.covers(at);
      host.damageEnemy(e, share * damageOn(w, covered ? shieldOf(e) : null, isBoss(e)), covered ? "shield" : "body", point, "blast");
    }
    const chest = host.playerChest(), own = strength(length(sub(chest, at)));
    if (own && canSee(at, chest, walls)) host.hurtPlayer(w.damage * own * SELF_DAMAGE, at);
    return landed;
  }
}
