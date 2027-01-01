import type { Host } from "../arsenal.ts";
import type { Vec } from "../body.ts";
import type { Enemy, Hit } from "../enemy.ts";
import { along, castWalls, length, unit } from "../ray.ts";
import { damageOn, weapon, type WeaponId } from "../weapons.ts";
import { fade, isBoss, shieldOf } from "./ray.ts";

/** One bullet on its way. `shot` is shared by everything that left the barrel together, and counts as one hit. */
export interface Bullet {
  id: WeaponId;
  pos: Vec;
  vel: Vec;
  /** Metres from the barrel. */
  gone: number;
  shot: { landed: boolean };
  /** Those it has already gone through. */
  through: Set<Enemy>;
  /** Seconds since it stopped, or null while it flies. It stays in the list for a moment, so that its last stretch can be drawn. */
  over: number | null;
  /** It stopped at something solid. */
  wall: boolean;
}

/** GUESS: a bullet that hits nothing is forgotten after this many metres, and one that stopped after this many seconds. */
const REACH = 200, LINGER = 0.05;
/** How far each step looks back, so that an enemy who walks into a bullet between two steps is still hit. */
const BACK = 0.12;

/** Bullets take time to arrive, and fall on the way. They go on flying after their gun is put away. */
export class Bullets {
  list: Bullet[] = [];
  private host: Host;
  constructor(host: Host) { this.host = host; }

  /** Whether any can still hit something. */
  get flying() { return this.list.some((b) => b.over === null); }

  add(id: WeaponId, eye: Vec, d: Vec, shot: Bullet["shot"]) {
    this.list.push({ id, pos: { ...eye }, vel: along({ x: 0, y: 0, z: 0 }, d, weapon(id).bullet!.speed), gone: 0, shot, through: new Set(), over: null, wall: false });
  }

  /** Returns how many shots hit an enemy for the first time. */
  step(dt: number): number {
    if (!this.list.length) return 0;
    const walls = this.host.walls;
    let landed = 0;
    for (const b of this.list) {
      if (b.over !== null) b.over += dt;
      else if (this.fly(b, dt, walls)) landed++;
    }
    this.list = this.list.filter((b) => b.over === null || b.over < LINGER);
    return landed;
  }

  private fly(b: Bullet, dt: number, walls: Host["walls"]): boolean {
    const { host } = this, w = weapon(b.id);
    b.vel.y -= w.bullet!.gravity * dt;
    const d = unit(b.vel), way = length(b.vel) * dt, wall = castWalls(b.pos, d, way, walls);
    const back = Math.min(BACK, b.gone), from = along(b.pos, d, -back), struck: (Hit & { e: Enemy })[] = [];
    for (const e of host.enemies) {
      const hit = b.through.has(e) || e.hp <= 0 ? null : e.hit(from, d);
      if (hit && hit.distance - back < wall) struck.push({ e, ...hit, distance: Math.max(0, hit.distance - back) });
    }
    struck.sort((p, q) => p.distance - q.distance);
    host.glass?.shot(b.pos, d, Math.min(wall, struck[0]?.distance ?? wall), w.damage);
    let landed = false;
    for (const { e, distance, zone, part } of struck) {
      const at = along(b.pos, d, distance), share = fade(w, b.gone + distance);
      if (share > 0) {
        host.damageEnemy(e, share * damageOn(w, zone === "shield" ? shieldOf(e) : null, isBoss(e)), zone, at, part);
        landed ||= !b.shot.landed;
        b.shot.landed = true;
      }
      b.through.add(e);
      if (w.pierce && (zone === "body" || zone === "head")) continue; // only a shield stops it
      this.stop(b, at, distance);
      return landed;
    }
    const hitWall = wall < way;
    b.pos = along(b.pos, d, wall);
    b.gone += wall;
    if (hitWall) {
      b.wall = true;
      b.over = 0;
      host.emit({ type: "wallHit", at: { ...b.pos } });
    } else if (b.gone > REACH) b.over = 0;
    return landed;
  }

  private stop(b: Bullet, at: Vec, distance: number) {
    b.pos = at;
    b.gone += distance;
    b.over = 0;
  }
}
