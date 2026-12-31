import type { Host } from "../arsenal.ts";
import type { Vec } from "../body.ts";
import type { Enemy } from "../enemy.ts";
import { canSee } from "../ray.ts";
import { toBody } from "../throwing.ts";
import type { AbilityId } from "./files.ts";

/**
 * Something the player can do on a key of its own. Its numbers, key, icon and sounds are in content/abilities.json, under its `id`.
 * It waits after each use, unless it has a rule of its own for when it is ready.
 */
export abstract class Ability<H = Host> {
  abstract readonly id: AbilityId;
  protected readonly host: H;
  constructor(host: H) { this.host = host; }

  /** How ready it is, from 0 to 1. */
  abstract get ready(): number;
  /** Every step, while the player is alive. */
  abstract step(dt: number, t: Partial<Record<AbilityId, boolean>>): void;
  /** Back at a checkpoint. */
  abstract reset(): void;
}

/** Something in the air on its way to an enemy or a place. */
export interface Thrown {
  what: AbilityId; pos: Vec; vel: Vec; age: number; target: Enemy | null;
  /** Age when it touched a floor, and the height of that floor. */
  landed?: number;
  floor?: number;
  /** It already bounced off a robot, and falls past the others. */
  touched?: boolean;
}

/** An ability of the left hand. The hand leaves the gun, lets something go after `release` seconds, and is back after `time`. */
export abstract class HandAbility extends Ability {
  abstract readonly numbers: { cooldown: number; release: number; time: number };
  /** Seconds until it can be used again. 0 is ready. */
  wait = 0;
  /** In the air. */
  thrown: Thrown[] = [];

  get ready() { return 1 - this.wait / this.numbers.cooldown; }

  /** The wait goes on. */
  cool(dt: number) {
    if (!this.wait) return;
    this.wait = Math.max(0, this.wait - dt);
    if (!this.wait) this.host.emit({ type: "gearReady", what: this.id });
  }

  /** The key was pressed with the hand free. Returns whether it starts. */
  press(): boolean {
    if (this.wait > 0) {
      this.host.emit({ type: "gearWait", what: this.id });
      return false;
    }
    this.wait = this.numbers.cooldown;
    this.host.emit({ type: "throw", what: this.id, time: this.numbers.release });
    return true;
  }

  /** It leaves the hand at `from`, and the view points along `d`. */
  abstract release(from: Vec, d: Vec, eye: Vec): void;
  /** What it does once it has left the hand. */
  step(dt: number) { this.thrown = this.thrown.filter((r) => this.fly(r, dt)); }
  /** One step of something in the air. Returns whether it goes on. */
  protected fly(_r: Thrown, _dt: number): boolean { return false; }
  /** The hand was needed before it left. */
  lost() {}

  reset() {
    this.wait = 0;
    this.thrown = [];
  }

  // ---------- Used by several ----------

  /** Whether a blast reaches an enemy. */
  protected reaches(e: Enemy, at: Vec, radius: number) {
    const { point, distance } = toBody(e, at);
    return distance < radius && canSee(at, point, this.host.walls);
  }

  /** It does no damage. A raised shield stops the stun. */
  protected stun(e: Enemy, seconds: number, at: Vec) {
    if (e.presence < 1 || e.hp <= 0) return;
    if (e.covers(at)) this.host.emit({ type: "hexHit", at: toBody(e, at).point });
    else if (e.shock(seconds, at) > 0) this.host.emit({ type: "stunned", at: { ...e.pos }, kind: e.kind });
  }
}
