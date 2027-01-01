// What a panel breaks into: its real panes and bars, which fall from where they hung and stay on the ground.
// They are only for show, and simpler than the pieces of a robot, because there can be thousands of them.
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { Vec } from "./body.ts";
import type { Placed } from "./objects.ts";

/** GUESS: metres and seconds. `settle` is how long after the first touch a piece lies still at the latest. */
const FALL = { gravity: 19, bounce: 0.3, settle: 1.6 };

export interface Shard {
  /** Glass is half a pane, cut from corner to corner. Everything else is a plain plate or bar. */
  glass: boolean;
  size: Vector3;
  pos: Vector3;
  quat: Quaternion;
  vel: Vector3;
  spin: Vector3;
  resting: boolean;
  /** What a whole piece is painted with: a tone of the theme, or a colour. */
  tone?: string;
  color?: string;
  /** Seconds since it first touched the ground, or null before that. */
  down: number | null;
}

/** The tilted face of a panel: into its own space, where it lies across z, and how far it reaches to each side. */
export interface Face { into: Matrix4; halfW: number; halfH: number }

const local = new Matrix4(), turn = new Matrix4(), A = new Vector3(), B = new Vector3(), Q = new Quaternion();
const flat = ({ type, scale }: { type: string; scale?: number[] }) => type === "box" && !!scale && Math.min(...scale) <= 0.13;

/** Where a flat part of this object is, without its size. */
function placed(p: Placed, part: Placed["object"]["file"]["parts"][number]) {
  local.makeRotationFromEuler(new Euler(...((part.rot ?? [0, 0, 0]) as [number, number, number]))).setPosition(new Vector3(...part.pos));
  return new Matrix4().multiplyMatrices(p.matrix, local);
}

/** The panes and bars of a panel: every thin plate that hangs from the joint `group`. */
const partsOf = (p: Placed, group: string) => p.object.file.parts.filter((x) => x.group === group && flat(x as never));

/** The largest plate is the face. */
export function faceOf(p: Placed, group: string): Face {
  const area = (x: { scale?: number[] }) => x.scale![0] * x.scale![1];
  const back = partsOf(p, group).reduce((a, b) => (area(b as never) > area(a as never) ? b : a)), [w, h] = (back as { scale: number[] }).scale;
  return { into: placed(p, back).invert(), halfW: w / 2, halfH: h / 2 };
}

/** Distance along the ray to the face, or Infinity. */
export function hitFace({ into, halfW, halfH }: Face, o: Vec, d: Vec): number {
  A.set(o.x, o.y, o.z).applyMatrix4(into);
  B.set(d.x, d.y, d.z).transformDirection(into);
  const t = -A.z / B.z;
  return t >= 0 && Math.abs(A.x + B.x * t) <= halfW && Math.abs(A.y + B.y * t) <= halfH ? t : Infinity;
}

/** Breaks a panel. `push` is the way the shot went. */
export function shatter(p: Placed, group: string, push: Vec, dice: () => number): Shard[] {
  const all: Shard[] = [], spread = () => dice() * 2 - 1;
  const add = (m: Matrix4, x: number, y: number, size: Vector3, glass: boolean, half: boolean) => {
    const quat = new Quaternion().setFromRotationMatrix(turn.extractRotation(m));
    if (half) quat.multiply(Q.setFromAxisAngle(A.set(0, 0, 1), Math.PI));
    const strength = glass ? 1 : 0.55;
    all.push({
      glass, size, quat, pos: new Vector3(x, y, 0).applyMatrix4(m), resting: false, down: null,
      vel: new Vector3(push.x * 2.4 + spread() * 2.6, 0.6 + dice() * 2.6 + Math.max(0, push.y) * 2, push.z * 2.4 + spread() * 2.6).multiplyScalar(strength),
      spin: new Vector3(spread(), spread(), spread()).multiplyScalar(6 * strength),
    });
  };
  const parts = partsOf(p, group), sizes = parts.map((x) => (x as unknown as { scale: [number, number, number] }).scale);
  const big = sizes.map(([w, h]) => w * h), plate = big.indexOf(Math.max(...big));
  parts.forEach((part, i) => {
    const m = placed(p, part), [w, h, t] = sizes[i];
    if (part.id.startsWith("pane")) {
      // Two triangles, each about its own middle.
      add(m, -w / 6, -h / 6, new Vector3(w, h, t), true, false);
      add(m, w / 6, h / 6, new Vector3(w, h, t), true, true);
    } else if (i === plate) for (const x of [-1, 1]) for (const y of [-1, 1]) add(m, (x * w) / 4, (y * h) / 4, new Vector3(w / 2, h / 2, t), false, false);
    else if (Math.min(w, h) < 0.2 && Math.max(w, h) > 2) add(m, 0, 0, new Vector3(w, h, t), false, false);
  });
  return all;
}

/** A box that comes off in one piece. Its thinnest side ends up on the floor, which is what `fall` turns z to. */
export function looseBox(m: Matrix4, size: Vector3, vel: Vector3, spin: number, paint: { tone?: string; color?: string }, dice: () => number): Shard {
  const quat = new Quaternion().setFromRotationMatrix(turn.extractRotation(m)), { x, y, z } = size, spread = () => dice() * 2 - 1;
  let s = size.clone();
  if (y < z && y <= x) { quat.multiply(Q.setFromAxisAngle(A.set(1, 0, 0), Math.PI / 2)); s = new Vector3(x, z, y); }
  else if (x < z && x < y) { quat.multiply(Q.setFromAxisAngle(A.set(0, 1, 0), Math.PI / 2)); s = new Vector3(z, y, x); }
  return { glass: false, ...paint, size: s, quat, pos: new Vector3().setFromMatrixPosition(m), vel, spin: new Vector3(spread(), spread(), spread()).multiplyScalar(spin), resting: false, down: null };
}

/** Lets every box on a joint of a machine fall off whole. */
export function release(p: Placed, group: string, dice: () => number): Shard[] {
  const middle = new Vector3().setFromMatrixPosition(p.matrix), spread = () => dice() * 2 - 1;
  return p.object.file.parts.filter((x) => x.group === group && x.type === "box").map((part) => {
    const m = placed(p, part), { scale, tone, color } = part as unknown as { scale: [number, number, number]; tone?: string; color?: string };
    const vel = new Vector3().setFromMatrixPosition(m).sub(middle).setY(0).normalize().multiplyScalar(1.1 + dice() * 0.9).add(A.set(spread() * 0.4, 0.3 + dice() * 0.8, spread() * 0.4));
    return looseBox(m, new Vector3(...scale), vel, 2.4, { tone, color }, dice);
  });
}

/** Moves a shard until it lies flat on the ground. */
export function fall(s: Shard, dt: number, ground: (x: number, z: number) => number, dice: () => number) {
  s.vel.y -= FALL.gravity * dt;
  s.pos.addScaledVector(s.vel, dt);
  const speed = s.spin.length();
  if (speed > 1e-4) s.quat.premultiply(Q.setFromAxisAngle(A.copy(s.spin).divideScalar(speed), speed * dt)).normalize();
  if (s.down !== null) s.down += dt;
  const { x, z } = s.pos, h = ground(x, z);
  // How far it reaches down in the way it is turned.
  let reach = 0;
  for (const [i, half] of [s.size.x / 2, s.size.y / 2, s.size.z / 2].entries()) reach += Math.abs(A.set(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(s.quat).y) * half * (s.glass && i < 2 ? 0.7 : 1);
  if (s.pos.y > h + reach) return;
  s.pos.y = h + reach;
  s.down ??= 0;
  if (s.vel.y < -1.6) {
    s.vel.set(s.vel.x * 0.6, -s.vel.y * FALL.bounce, s.vel.z * 0.6);
    s.spin.multiplyScalar(0.5);
  } else {
    s.vel.y = 0;
    const k = Math.exp(-7 * dt);
    s.vel.multiplyScalar(k);
    s.spin.multiplyScalar(k);
  }
  // It tips over until its broad side lies on the slope.
  B.set(h - ground(x + 0.3, z), 0.3, h - ground(x, z + 0.3)).normalize();
  A.set(0, 0, 1).applyQuaternion(s.quat);
  if (A.dot(B) < 0) B.negate();
  const off = A.angleTo(B), done = off < 0.02 && s.vel.length() < 0.2, late = s.down > FALL.settle;
  const tip = Q.setFromUnitVectors(A, B);
  if (done || late) {
    s.quat.premultiply(tip).normalize();
    // Never quite the same height, so that pieces on top of each other don't flicker.
    s.pos.y = h + s.size.z / 2 + dice() * 0.025;
    s.resting = true;
  } else s.quat.slerp(tip.multiply(s.quat), 1 - Math.exp(-9 * dt));
}
