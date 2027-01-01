// The servers in a rack: metal boxes that lie on trays, each with a plate at the front and one at the back.
// One hit destroys a server: both plates fall off, its light goes out, and the box breaks into 2, 4 or 6 pieces that stay on its tray, smoke
// and burn. Now and then the piece next to you slides out and falls to the floor.
import { Matrix4, Quaternion, Vector3 } from "three";
import type { Vec } from "./body.ts";
import type { Box } from "./map.ts";
import type { Placed } from "./objects.ts";
import { fall, type Shard } from "./shards.ts";

/** GUESS: how often a piece slides out, seconds it waits at most, and how long it slides. */
const SERVER = { slides: 0.4, wait: 1.1, slide: 0.55 };
/** How a box breaks: pieces along its width and its depth, and the two ways each of these looks. */
export const CUTS = [[1, 2], [2, 2], [2, 3]] as const;
export const WAYS = 2;

/** A plate or a piece of a box. It rests in the rack until it falls. */
export interface Bit {
  size: Vector3; pos: Vector3; quat: Quaternion;
  /** Set once it is off, and then it is what moves it. */
  loose: Shard | null;
  slide: { wait: number; t: number; way: Vector3; from: Vector3; far: number } | null;
  /** Whether it still hangs where it was made. */
  put: boolean;
}
export interface Server {
  size: Vector3; pos: Vector3; quat: Quaternion;
  /** Destroyed: no plates, no power. */
  off: boolean;
  /** Seconds since then, and how high it burns, from 0 to 1. */
  since: number; fire: number;
  /** Its whole row in the rack, so that no shot goes between two. */
  box: Box;
  front: Bit; back: Bit;
  /** Empty until it breaks. `cut` is its place in CUTS and `way` one of the two looks of that. */
  pieces: Bit[]; cut: number; way: number;
  /** Goes up whenever something about it changes, so that the picture only changes then. */
  version: number;
}

export interface Point { x: number; y: number }
/** The outline of every piece seen from above, in parts of the box from -0.5 to 0.5, about the middle of the piece. `y` is toward the front. */
export interface Cell { points: Point[]; at: Point; w: number; d: number }

/** Ragged cuts that always look the same. Two pieces share every point of the cut between them. */
function cells(nx: number, ny: number, seed: number): Cell[] {
  const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647, off = (a: number) => (dice() - 0.5) * a, all: Cell[] = [];
  const node = Array.from({ length: nx + 1 }, (_, i) => Array.from({ length: ny + 1 }, (_, j) => ({ x: i / nx - 0.5 + (i % nx ? off(0.16) : 0), y: j / ny - 0.5 + (j % ny ? off(0.22) : 0) })));
  const teeth = (a: Point, b: Point, inner: boolean, along: "x" | "y") => (inner ? [0.3, 0.62].map((k) => ({ x: a.x + (b.x - a.x) * k + (along === "y" ? off(0.09) : 0), y: a.y + (b.y - a.y) * k + (along === "x" ? off(0.14) : 0) })) : []);
  const across = Array.from({ length: nx }, (_, i) => Array.from({ length: ny + 1 }, (_, j) => teeth(node[i][j], node[i + 1][j], j % ny > 0, "x")));
  const down = Array.from({ length: nx + 1 }, (_, i) => Array.from({ length: ny }, (_, j) => teeth(node[i][j], node[i][j + 1], i % nx > 0, "y")));
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const ring = [node[i][j], ...across[i][j], node[i + 1][j], ...down[i + 1][j], node[i + 1][j + 1], ...[...across[i][j + 1]].reverse(), node[i][j + 1], ...[...down[i][j]].reverse()];
    const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y), at = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    all.push({ at, w: Math.max(...xs) - Math.min(...xs), d: Math.max(...ys) - Math.min(...ys), points: ring.map((p) => ({ x: p.x - at.x, y: p.y - at.y })) });
  }
  return all;
}
/** By cut and way. */
export const CELLS: Cell[][][] = CUTS.map(([nx, ny], i) => Array.from({ length: WAYS }, (_, k) => cells(nx, ny, 911 + i * 77 + k * 1301)));

/** Lies down: what is up in the outline of a piece is the front of the box, and its thickness is the height. */
const LIE = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
const Q = new Quaternion(), X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), V = new Vector3();

/** Metres between the plates of two rows. */
const GAP = 0.05;
type Part = { id: string; pos: number[]; scale?: number[] };

/** The servers of a rack, from the boxes `server0`, `front0`, `back0` and so on of its object. Empty for anything else. */
export function serversOf(p: Placed): Server[] {
  const parts = p.object.file.parts as unknown as Part[], quat = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(p.matrix));
  const bit = (part: Part): Bit => ({ size: new Vector3(...(part.scale as [number, number, number])), pos: new Vector3(...(part.pos as [number, number, number])).applyMatrix4(p.matrix), quat: quat.clone(), loose: null, slide: null, put: true });
  return parts.filter((x) => /^server\d+$/.test(x.id)).map((box) => {
    const n = box.id.slice(6), { size, pos } = bit(box);
    const front = bit(parts.find((x) => x.id === `front${n}`)!), half = V.set(front.size.x, front.size.y + GAP, 2 * front.pos.distanceTo(pos) + front.size.z).multiplyScalar(0.5).applyQuaternion(quat), [x, y, z] = half.toArray().map(Math.abs);
    return { size, pos, quat: quat.clone(), off: false, since: 0, fire: 0, box: { minX: pos.x - x, maxX: pos.x + x, minY: pos.y - y, maxY: pos.y + y, minZ: pos.z - z, maxZ: pos.z + z }, front, back: bit(parts.find((x) => x.id === `back${n}`)!), pieces: [], cut: 0, way: 0, version: 0 };
  });
}

/** Knocks a plate off. `side` is 1 at the front and -1 at the back. */
function drop(s: Server, side: number, dice: () => number) {
  const b = side > 0 ? s.front : s.back;
  if (!b.put) return;
  b.put = false;
  const out = Z.clone().applyQuaternion(s.quat).multiplyScalar(side), spread = () => dice() * 2 - 1;
  b.loose = { glass: false, size: b.size, pos: b.pos, quat: b.quat, resting: false, down: null, vel: out.clone().multiplyScalar(1 + dice() * 1.3).add(V.set(spread() * 0.5, 0.3 + dice() * 0.9, spread() * 0.5)), spin: new Vector3(spread(), spread(), spread()).multiplyScalar(2.6) };
}

function split(s: Server, side: number, dice: () => number) {
  s.cut = Math.floor(dice() * CUTS.length);
  s.way = Math.floor(dice() * WAYS);
  const list = CELLS[s.cut][s.way], spread = (a: number) => (dice() * 2 - 1) * a;
  s.pieces = list.map((c) => {
    const w = c.w * s.size.x, d = c.d * s.size.z, size = new Vector3(w, d, s.size.y);
    // It sags toward the break, as far as the next tray allows.
    const roll = (c.at.x > 0.05 ? 1 : c.at.x < -0.05 ? -1 : spread(1) > 0 ? 1 : -1) * (0.03 + dice() * 0.045) * Math.min(1.5, 0.9 / w), pitch = spread(0.05), yaw = spread(0.15);
    const lift = (Math.abs(Math.sin(roll)) * w + Math.abs(Math.sin(pitch)) * d) / 2;
    const pos = new Vector3(c.at.x * s.size.x * 1.06 + spread(0.025), lift - 0.005, c.at.y * s.size.z + spread(0.04) + side * dice() * 0.1).applyQuaternion(s.quat).add(s.pos);
    const quat = s.quat.clone().multiply(Q.setFromAxisAngle(Y, yaw)).multiply(Q.setFromAxisAngle(Z, roll)).multiply(Q.setFromAxisAngle(X, pitch)).multiply(LIE);
    return { size, pos, quat, loose: null, slide: null, put: true };
  });
  if (dice() > SERVER.slides) return;
  // One of those next to you.
  const near = s.pieces.filter((_, i) => side * list[i].at.y > 0.12), b = near[Math.floor(dice() * near.length)];
  b.slide = { wait: 0.12 + dice() * SERVER.wait, t: 0, way: Z.clone().applyQuaternion(s.quat).multiplyScalar(side), from: b.pos.clone(), far: b.size.y * 0.62 };
}

/** Destroys a server. `at` is where it was hit. */
export function strike(s: Server, at: Vec, dice: () => number) {
  const side = V.set(at.x, at.y, at.z).sub(s.pos).applyQuaternion(Q.copy(s.quat).invert()).z >= 0 ? 1 : -1;
  s.off = true;
  s.version++;
  drop(s, side, dice);
  drop(s, -side, dice);
  split(s, side, dice);
}

/** Moves what slides or falls. `landed` is called when something first touches the floor. */
export function settle(s: Server, dt: number, top: number, dice: () => number, landed: (b: Bit) => void) {
  for (const b of s.pieces.length ? [s.front, s.back, ...s.pieces] : [s.front, s.back]) {
    if (b.slide) {
      const { slide } = b;
      if ((slide.wait -= dt) > 0) continue;
      s.version++;
      slide.t += dt;
      const k = Math.min(1, slide.t / SERVER.slide);
      b.pos.copy(slide.from).addScaledVector(slide.way, slide.far * k * k);
      if (k < 1) continue;
      // It tips over the edge of its tray.
      b.loose = { glass: false, size: b.size, pos: b.pos, quat: b.quat, resting: false, down: null, vel: slide.way.clone().multiplyScalar(1.1), spin: new Vector3().crossVectors(Y, slide.way).multiplyScalar(2.2) };
      b.slide = null;
      b.put = false;
    } else if (b.loose && !b.loose.resting) {
      s.version++;
      const before = b.loose.down;
      fall(b.loose, dt, () => top, dice);
      if (before === null && b.loose.down !== null) landed(b);
    }
  }
}
