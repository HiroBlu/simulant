// The ultimate: a dome that stands where it was opened. It heals the player inside and stops what is fired at it from outside.
import type { Vec } from "./body.ts";
import type { EnemyKind } from "./config.ts";
import { length, sub, unit } from "./ray.ts";

/**
 * Decided by Blu: it stands for 10 seconds, heals the player, and inside it only a melee blow or an enemy that fires from inside can hurt.
 * GUESS: all other numbers.
 */
export const WARD = {
  time: 10,
  radius: 5,
  /** Its centre is this far above the floor. */
  up: 1,
  /** Health and shield a second, while the player is inside. */
  heal: 20,
  /** `wardEnding` comes this long before the end. */
  warn: 2,
};

/** GUESS: shares of a full charge. It is kept after a death, and nothing charges it while the dome stands. */
export const CHARGE = {
  /** A second, always. */
  time: 1 / 240,
  /** For each point of damage to an enemy, its shield included. */
  damage: 1 / 16000,
  kill: { drone: 0.01, trooper: 0.015, rusher: 0.015, lurker: 0.02, brute: 0.04, sniper: 0.04, giant: 0.1, torus: 0 } satisfies Record<EnemyKind, number>,
};

export type WardEvent =
  /** The dome opens around `at`, its centre, and stays for `time` seconds. */
  | { type: "ward"; at: Vec; radius: number; time: number }
  /** Something from outside was stopped at this point of the surface. */
  | { type: "wardHit"; at: Vec }
  | { type: "wardEnding" | "wardEnd"; at: Vec }
  | { type: "ultReady" }
  /** Pressed while it is still charging. */
  | { type: "ultWait" };

export interface Ward { at: Vec; time: number }

export const inside = (ward: Ward | null, p: Vec) => !!ward && length(sub(p, ward.at)) < WARD.radius;

/** How far a straight path gets before it enters the dome. A path that starts inside is never stopped. */
export function wardStops(ward: Ward | null, from: Vec, dir: Vec): number {
  if (!ward || inside(ward, from)) return Infinity;
  const v = sub(from, ward.at), along = v.x * dir.x + v.y * dir.y + v.z * dir.z;
  const depth = along * along - (length(v) ** 2 - WARD.radius ** 2);
  return along < 0 && depth > 0 ? -along - Math.sqrt(depth) : Infinity;
}

/** The point of the surface that something coming from `from` toward `to` strikes, or null when nothing is in its way. */
export function wardBetween(ward: Ward | null, from: Vec, to: Vec): Vec | null {
  const v = sub(to, from), l = length(v);
  if (l < 1e-6) return null;
  const d = unit(v), at = wardStops(ward, from, d);
  return at < l ? { x: from.x + d.x * at, y: from.y + d.y * at, z: from.z + d.z * at } : null;
}
