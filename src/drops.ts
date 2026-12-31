// What enemies sometimes leave behind: a regen orb that fills health and shield, and ammo boxes: gray for the primary, green for the secondary, purple for the heavy weapon.
import type { Arsenal } from "./arsenal.ts";
import type { Vec } from "./body.ts";
import type { EnemyKind } from "./config.ts";
import { SLOTS, type Slot } from "./weapons.ts";

/**
 * Decided by Blu: small enemies drop primary ammo, the knight and up drop secondary, and only the stalker and bosses drop heavy.
 * The kinds are drone, lurker, soldier, spider, knight, stalker, giant knight and sentry.
 * GUESS: how often. Each number is a chance from 0 to 1, and every box is rolled for on its own.
 */
export const DROPS: Record<string, Partial<Record<Slot, number>>> = {
  drone: { primary: 0.5 },
  trooper: { primary: 0.6 },
  rusher: { primary: 0.6 },
  lurker: { primary: 0.6 },
  brute: { secondary: 0.4 },
  sniper: { secondary: 0.35, heavy: 0.2 },
  giant: { secondary: 0.7, heavy: 0.8 },
  torus: { secondary: 0.7, heavy: 0.8 },
};

/**
 * Decided by Blu: only the knight and up leave a regen orb, by chance. The Giant Knight counts as a knight.
 * GUESS: how often.
 */
export const REGEN: Partial<Record<EnemyKind, number>> = { brute: 0.35, sniper: 0.3, giant: 0.8, torus: 0.8 };

/** GUESS: metres and seconds. */
export const BOX = {
  /** Magazines in one box. */
  magazines: 1,
  /** Walk this close to take it. From `pull` away it flies to you. */
  radius: 1, pull: 3.2, pullSpeed: 13,
  /** How long it stays, and how long it blinks before it goes. */
  life: 40, blink: 6,
  gravity: 16, hop: 4,
};

export type DropKind = Slot | "regen";
export interface Drop { slot: DropKind; pos: Vec; vel: Vec; age: number; landed: boolean }
export type DropEvent = { type: "ammoDrop"; slot: Slot; at: Vec } | { type: "regenDrop"; at: Vec };

/** The parts of the game that boxes need. */
export interface DropHost {
  random(): number;
  /** Whether health or shield has room for more, and filling both. */
  readonly hurt: boolean;
  restore(): void;
  arms: Arsenal;
  playerChest(): Vec;
  floorBelow(x: number, y: number, z: number): number;
  emit(e: DropEvent | { type: "pickup"; slot: Slot } | { type: "regenOrb"; at: Vec }): void;
}

export class Drops {
  list: Drop[] = [];
  private host: DropHost;

  constructor(host: DropHost) { this.host = host; }

  /** Rolls for each box of a dead enemy. `at` is a point on its body with floor somewhere below. */
  roll(kind: EnemyKind, at: Vec) {
    for (const slot of SLOTS) {
      const usual = DROPS[kind]?.[slot];
      // Running out would end the fight, so the small ones always help a player who is low.
      const chance = usual && slot === "primary" && this.host.arms.low ? 1 : usual;
      if (!chance || this.host.random() >= chance) continue;
      this.add(slot, at);
      this.host.emit({ type: "ammoDrop", slot, at: { ...at } });
    }
    if (this.host.random() >= (REGEN[kind] ?? 0)) return;
    this.add("regen", at);
    this.host.emit({ type: "regenDrop", at: { ...at } });
  }

  /** A box that no enemy left. */
  give(slot: Slot, at: Vec) {
    this.add(slot, at);
    this.host.emit({ type: "ammoDrop", slot, at: { ...at } });
  }

  private add(slot: DropKind, at: Vec) {
    const turn = this.host.random() * Math.PI * 2;
    this.list.push({ slot, pos: { ...at }, vel: { x: Math.cos(turn) * 0.8, y: BOX.hop, z: Math.sin(turn) * 0.8 }, age: 0, landed: false });
  }

  step(dt: number) {
    if (!this.list.length) return;
    const { arms } = this.host, you = this.host.playerChest();
    this.list = this.list.filter((d) => {
      d.age += dt;
      if (d.age >= BOX.life) return false;
      const dx = you.x - d.pos.x, dy = you.y - d.pos.y, dz = you.z - d.pos.z, far = Math.hypot(dx, dy, dz), { slot } = d;
      // What you have no room for stays where it is, for later.
      if (d.age > 0.35 && far < BOX.pull && (slot === "regen" ? this.host.hurt : arms.needs(SLOTS.indexOf(slot)))) {
        if (far <= BOX.radius) {
          if (slot === "regen") {
            this.host.restore();
            this.host.emit({ type: "regenOrb", at: { ...d.pos } });
          } else {
            arms.take(SLOTS.indexOf(slot), BOX.magazines);
            this.host.emit({ type: "pickup", slot });
          }
          return false;
        }
        const k = Math.min(1, (BOX.pullSpeed * dt) / far);
        d.pos = { x: d.pos.x + dx * k, y: d.pos.y + dy * k, z: d.pos.z + dz * k };
        d.vel = { x: 0, y: 0, z: 0 };
        d.landed = false;
        return true;
      }
      if (d.landed) return true;
      d.vel.y -= BOX.gravity * dt;
      const x = d.pos.x + d.vel.x * dt, z = d.pos.z + d.vel.z * dt;
      let y = d.pos.y + d.vel.y * dt;
      const floor = this.host.floorBelow(x, d.pos.y + 0.1, z);
      if (d.pos.y - floor > 50) return false; // nothing below to land on
      if (y <= floor && d.vel.y < 0) {
        y = floor;
        d.landed = true;
      }
      d.pos = { x, y, z };
      return true;
    });
  }
}
