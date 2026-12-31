// The ultimate.
import { ABILITY_FILE } from "../../content/index.ts";
import type { Vec } from "../body.ts";
import { length, sub, unit } from "../ray.ts";
import { Ability } from "./ability.ts";

/**
 * Decided by Blu: it stands for 10 seconds, heals the player, and inside it only a melee blow or an enemy that fires from inside can hurt.
 * GUESS: all other numbers.
 */
export const WARD = ABILITY_FILE.ultimate.numbers;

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

/** What the dome needs of the game. */
export interface Shelter {
  readonly player: { pos: Vec };
  floorBelow(x: number, y: number, z: number): number;
  playerChest(): Vec;
  heal(amount: number): void;
  emit(e: WardEvent): void;
}

/** A dome that stands where it was opened. It heals the player inside and stops what is fired at it from outside. */
export class Dome extends Ability<Shelter> {
  readonly id = "ultimate";
  /** Where it stands and for how long already, or null. */
  up: Ward | null = null;
  /** From 0 to 1. It is kept after a death, and nothing charges it while the dome stands. */
  charge = 0;

  get ready() { return this.charge; }

  step(dt: number, t: { ultimate?: boolean }) {
    const { host } = this, p = host.player.pos;
    if (!this.up) this.fill(dt * (1 / WARD.fullAfter));
    if (t.ultimate && !this.up) {
      if (this.charge < 1) host.emit({ type: "ultWait" });
      else {
        this.charge = 0;
        // It stands on the floor, also when it is opened in the middle of a jump.
        const floor = Math.max(p.y - 6, host.floorBelow(p.x, p.y + 0.5, p.z));
        this.up = { at: { x: p.x, y: Math.max(floor, p.y - 2) + WARD.up, z: p.z }, time: 0 };
        host.emit({ type: "ward", at: { ...this.up.at }, radius: WARD.radius, time: WARD.time });
      }
    }
    if (!this.up) return;
    const { at, time } = this.up, warn = WARD.time - WARD.warn;
    this.up.time += dt;
    if (time < warn && this.up.time >= warn) host.emit({ type: "wardEnding", at: { ...at } });
    if (this.up.time >= WARD.time) this.reset();
    else if (inside(this.up, host.playerChest())) host.heal(WARD.heal * dt);
  }

  fill(share: number) {
    if (this.charge >= 1 || this.up) return;
    this.charge = Math.min(1, this.charge + share);
    if (this.charge === 1) this.host.emit({ type: "ultReady" });
  }

  /** An enemy was damaged. */
  fed(damage: number) { this.fill((1 / WARD.fullDamage) * damage); }

  reset() {
    if (this.up) this.host.emit({ type: "wardEnd", at: { ...this.up.at } });
    this.up = null;
  }
}
