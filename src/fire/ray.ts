import type { Host } from "../arsenal.ts";
import type { Vec } from "../body.ts";
import type { Enemy, Hit } from "../enemy.ts";
import { along, castWalls } from "../ray.ts";
import { damageOn, type Weapon } from "../weapons.ts";

export const isBoss = (e: Enemy) => !!e.def.phases?.length;
export const shieldOf = (e: Enemy) => ({ hp: e.def.hex!.hp, shots: e.def.hex!.energyShots });

/** The share of full damage that is left at this distance. */
export const fade = ({ range: [full, end], far }: Weapon, distance: number) => 1 - (1 - far) * Math.min(1, Math.max(0, (distance - full) / (end - full)));

/** What leaves the barrel. Every weapon file names one of `SHOTS` in index.ts. Returns whether it hit an enemy at once. */
export type Shot = (host: Host, w: Weapon, eye: Vec, d: Vec, first: boolean, ends: Vec[]) => boolean;

/** Reaches whatever it is pointed at in the same moment. */
export const ray: Shot = (host, w, eye, d, first, ends) => {
  const wall = castWalls(eye, d, 200, host.walls);
  let struck: (Hit & { e: Enemy })[] = [];
  for (const e of host.enemies) {
    const hit = e.hit(eye, d);
    if (hit && hit.distance < wall) struck.push({ e, ...hit });
  }
  struck.sort((a, b) => a.distance - b.distance);
  // Most shots stop at the first enemy. A railgun goes on until a shield or a wall.
  const stop = w.pierce ? struck.findIndex((s) => s.zone === "shield" || s.zone === "visor") : 0;
  const through = stop >= 0 && struck.length > 0;
  if (through) struck = struck.slice(0, stop + 1);
  const distance = through ? struck[struck.length - 1].distance : wall;
  // Drones and spiders dart aside when a shot passes close.
  if (first) for (const e of host.enemies) if (!struck.some((s) => s.e === e) && e.nearMiss(eye, d, distance)) host.emit({ type: "dodge", at: { ...e.pos }, kind: e.kind });
  const at = along(eye, d, distance);
  ends.push(at);
  host.glass?.shot(eye, d, distance, w.damage);
  if (!through && wall < 200) host.emit({ type: "wallHit", at });
  let landed = false;
  for (const s of struck) {
    const share = fade(w, s.distance);
    if (share <= 0 || s.e.hp <= 0) continue;
    host.damageEnemy(s.e, share * damageOn(w, s.zone === "shield" ? shieldOf(s.e) : null, isBoss(s.e)), s.zone, along(eye, d, s.distance), s.part);
    landed = true;
  }
  return landed;
};
