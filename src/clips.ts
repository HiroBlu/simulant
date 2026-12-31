import { Euler, Matrix4, Quaternion, Vector3 } from "three";

// Animations with keyframes, from the asset files. The game moves guns, hands and enemies by itself. A clip adds to that motion, so
// it can shape a moment without having to redo all of it. A clip belongs to a moment, such as a shot, and plays each time that comes.

type P3 = [number, number, number];
export type Ease = "smooth" | "linear" | "in" | "out";
export interface Key {
  /** Seconds from the start. */
  at: number;
  /** How far it is moved, in metres, and turned, in degrees, away from where the game has it. */
  move?: P3;
  turn?: P3;
  /** For objects of a map: how big it is, against how it was made. */
  size?: P3;
  /** How it gets here from the key before. */
  ease?: Ease;
}
export interface Clip { length: number; tracks: Record<string, Key[]> }
export type Clips<M extends string = string> = Partial<Record<M, Clip>>;

/** The moments that a clip can belong to. Those that repeat go on for as long as the moment lasts. */
export const GUN_MOMENTS = { idle: "repeats", run: "repeats", shot: "once", reload: "once", draw: "once" } as const;
export const HAND_MOMENTS = { idle: "repeats", run: "repeats", grenade: "once", melee: "once" } as const;
/** An object that can open also has the moment in which it does. The game plays it backwards to close it. */
export const OBJECT_MOMENTS = { idle: "repeats", open: "once" } as const;
export const ENEMY_MOMENTS = { idle: "repeats", run: "repeats", aim: "once", shot: "once", blow: "once", stunned: "repeats" } as const;
/** What a clip can move: `all` is the gun with both hands, and `gun` the gun alone. An enemy has its joints, and `all`. */
export const GUN_TARGETS = ["all", "gun", "slide", "lid", "mag", "right", "left"] as const;
export const HAND_TARGETS = ["all", "right", "left"] as const;

const EASES: Record<Ease, (k: number) => number> = { smooth: (k) => k * k * (3 - 2 * k), linear: (k) => k, in: (k) => k * k, out: (k) => 1 - (1 - k) ** 2 };
const NONE: P3 = [0, 0, 0], ONE: P3 = [1, 1, 1];

/** Adds up what every clip does to each target at one instant. */
export class Offsets {
  readonly all = new Map<string, { move: Vector3; turn: Vector3; size: Vector3 }>();

  clear() { this.all.clear(); }

  /** `t` counts from the start of the moment. `weight` fades it, 0 to 1. */
  add(clip: Clip | undefined, t: number, repeats: boolean, weight = 1) {
    if (!clip || weight < 0.001 || t < 0 || (!repeats && t > clip.length)) return;
    const time = repeats ? t % clip.length : t;
    for (const [target, keys] of Object.entries(clip.tracks)) {
      if (!keys.length) continue;
      let i = keys.findIndex((k) => k.at > time);
      if (i < 0) i = keys.length;
      const a = keys[Math.max(0, i - 1)], b = keys[Math.min(i, keys.length - 1)];
      const k = b.at > a.at ? EASES[b.ease ?? "smooth"](Math.min(1, Math.max(0, (time - a.at) / (b.at - a.at)))) : 0;
      let o = this.all.get(target);
      if (!o) this.all.set(target, (o = { move: new Vector3(), turn: new Vector3(), size: new Vector3(1, 1, 1) }));
      const blend = (out: Vector3, from: P3, to: P3, unit: number) => {
        out.x += (from[0] + (to[0] - from[0]) * k) * unit;
        out.y += (from[1] + (to[1] - from[1]) * k) * unit;
        out.z += (from[2] + (to[2] - from[2]) * k) * unit;
      };
      blend(o.move, a.move ?? NONE, b.move ?? NONE, weight);
      blend(o.turn, a.turn ?? NONE, b.turn ?? NONE, (weight * Math.PI) / 180);
      if (a.size || b.size) { blend(o.size, a.size ?? ONE, b.size ?? ONE, weight); o.size.subScalar(weight); }
    }
  }

  /** The offset of one target as a matrix about its own pivot, or nothing when it stays where it is. */
  matrix(target: string, pivot: Vector3): Matrix4 | null {
    const o = this.all.get(target);
    if (!o) return null;
    const turned = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromEuler(new Euler(o.turn.x, o.turn.y, o.turn.z, "YXZ")));
    return new Matrix4().makeTranslation(pivot.x + o.move.x, pivot.y + o.move.y, pivot.z + o.move.z).multiply(turned).scale(o.size).multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
  }
}
