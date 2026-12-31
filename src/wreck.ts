// What is left of a destroyed robot: a few large pieces that fall, tumble and come to rest.
// They are only for show. Nothing collides with them, and they are removed when the player moves on.
import { Matrix4, Quaternion, Vector3 } from "three";
import type { Vec } from "./body.ts";
import type { EnemyKind } from "./config.ts";
import type { Drop } from "./drops.ts";
import type { Enemy } from "./enemy.ts";
import type { Area, Box } from "./map.ts";
import { BUILT, ENEMIES, type BuiltPart } from "./models.ts";

/** GUESS: metres and seconds. */
export const WRECK = {
  gravity: 19, bounce: 0.28, grip: 0.65,
  /** A piece that is still moving after this long is stopped. */
  settle: 6,
  /** How far the player goes from the area before its wrecks sink into the ground, and how long that takes. */
  leave: 6, sink: 1.2,
  /** More bodies than this never lie around. The oldest goes first. */
  most: 30,
  /** Ammo boxes and orbs keep this far from a piece. */
  clear: 0.4,
};

export type WreckEvent = { type: "debris"; at: Vec; kind: EnemyKind; size: "small" | "medium" | "big"; speed: number };

/** Joints that belong to the trunk. Everything that hangs from one of them is a piece of its own. */
const TRUNK = ["hips", "torso", "hull"];

/** The piece a part breaks off with, such as "head", "torso", "arm.R" or "thigh.L". */
export function pieceOf(kind: EnemyKind, p: BuiltPart): string {
  if (p.zone === "head" || p.molt) return "head";
  if (kind === "drone") return /^(fin|thruster|jet)/.test(p.id) ? (p.side > 0 ? "fin.R" : "fin.L") : /^gun/.test(p.id) ? "gun" : "head";
  const { joints, hinges = {} } = ENEMIES[kind].rig;
  let name = p.bone ?? "torso";
  while (!TRUNK.includes(name)) {
    const up = joints[name]?.[0] ?? hinges[name]?.parent;
    if (!up || TRUNK.includes(up)) return name;
    name = up;
  }
  return "torso";
}

/** The parts of each piece, and the corners of those parts in the design. */
const PIECES = new Map<EnemyKind, Map<string, { part: BuiltPart; corners: Vector3[] }[]>>();
function piecesOf(kind: EnemyKind) {
  let all = PIECES.get(kind);
  if (all) return all;
  PIECES.set(kind, (all = new Map()));
  for (const part of BUILT[kind]) {
    const out = part.toLocal.clone().invert(), corners: Vector3[] = [];
    const [w, h, d] = part.shape === "cyl" ? [2 * Math.max(part.size[0], part.size[1]), part.size[2], 2 * Math.max(part.size[0], part.size[1])] : part.size;
    const ends = part.shape === "slab" ? [...part.bottom!.map(([x, z]) => [x * part.side, -h / 2, z]), ...part.top!.map(([x, z]) => [x * part.side, h / 2, z])]
      : [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [(x * w) / 2, (y * h) / 2, (z * d) / 2])));
    for (const [x, y, z] of ends) corners.push(new Vector3(x, y, z).applyMatrix4(out));
    const name = pieceOf(kind, part);
    all.set(name, [...(all.get(name) ?? []), { part, corners }]);
  }
  return all;
}

/** Directions in which a piece is measured. Its farthest point in each is where it can touch the ground. */
const REACH = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => new Vector3(x, y, z)))).filter((v) => v.lengthSq() > 0);

for (const kind of Object.keys(BUILT)) piecesOf(kind as EnemyKind);

export class Piece {
  readonly name: string;
  readonly parts: BuiltPart[];
  /** How each joint was posed when it broke, and the middle of the piece in that pose. */
  readonly pose: Map<string | undefined, Matrix4 | null>;
  readonly middle = new Vector3();
  readonly radius: number;
  readonly pos = new Vector3();
  readonly quat = new Quaternion();
  readonly vel = new Vector3();
  readonly spin = new Vector3();
  resting = false;
  private points: Vector3[];
  private inertia: number;
  private age = 0;
  private calm = 0;
  private touching = false;
  private quiet = 0;
  private sounds = 0;

  constructor(e: Enemy, name: string, parts: { part: BuiltPart; corners: Vector3[] }[]) {
    this.name = name;
    this.parts = parts.map((p) => p.part);
    this.pose = new Map();
    const cloud: Vector3[] = [];
    for (const { part, corners } of parts) {
      if (!this.pose.has(part.bone)) this.pose.set(part.bone, e.rig.matrix(part.bone)?.clone() ?? null);
      const m = this.pose.get(part.bone);
      for (const c of corners) cloud.push(m ? c.clone().applyMatrix4(m) : c.clone());
    }
    for (const p of cloud) this.middle.addScaledVector(p, 1 / cloud.length);
    for (const p of cloud) p.sub(this.middle);
    this.points = [...new Set(REACH.map((d) => cloud.reduce((a, b) => (b.dot(d) > a.dot(d) ? b : a))))];
    this.radius = Math.max(...cloud.map((p) => p.length()));
    this.inertia = Math.max(0.01, cloud.reduce((n, p) => n + p.lengthSq(), 0) / cloud.length);
    this.quat.setFromAxisAngle(UP, e.yaw);
    this.pos.copy(this.middle).applyQuaternion(this.quat).add(A.set(e.pos.x, e.pos.y + e.lift, e.pos.z));
  }

  /** Moves it. Returns how hard it struck something this time, if that can be heard. */
  step(dt: number, walls: Box[]): number {
    this.age += dt;
    this.quiet -= dt;
    this.vel.y -= WRECK.gravity * dt;
    this.pos.addScaledVector(this.vel, dt);
    const turn = this.spin.length();
    if (turn > 1e-5) this.quat.premultiply(Q.setFromAxisAngle(A.copy(this.spin).divideScalar(turn), turn * dt)).normalize();
    let hardest = 0, deepest = 0;
    this.touching = false;
    for (const p of this.points) {
      const r = A.copy(p).applyQuaternion(this.quat), x = r.x + this.pos.x, y = r.y + this.pos.y, z = r.z + this.pos.z;
      for (const b of walls) {
        if (x <= b.minX || x >= b.maxX || y <= b.minY || y >= b.maxY || z <= b.minZ || z >= b.maxZ) continue;
        // Out through the nearest side.
        const out = [x - b.minX, b.maxX - x, y - b.minY, b.maxY - y, z - b.minZ, b.maxZ - z], side = out.indexOf(Math.min(...out));
        const n = N.set(side === 0 ? -1 : side === 1 ? 1 : 0, side === 2 ? -1 : side === 3 ? 1 : 0, side === 4 ? -1 : side === 5 ? 1 : 0);
        this.touching = true;
        if (out[side] > deepest) {
          deepest = out[side];
          PUSH.copy(n).multiplyScalar(deepest * 0.6);
        }
        const v = V.copy(this.spin).cross(r).add(this.vel), into = v.dot(n);
        if (into >= 0) continue;
        hardest = Math.max(hardest, -into);
        const push = (-(1 + (into < -1 ? WRECK.bounce : 0)) * into) / (1 + C.copy(r).cross(n).lengthSq() / this.inertia);
        this.kick(r, n, push);
        const slide = V.copy(this.spin).cross(r).add(this.vel);
        slide.addScaledVector(n, -slide.dot(n));
        const speed = slide.length();
        if (speed < 1e-4) continue;
        slide.divideScalar(-speed);
        this.kick(r, slide, Math.min(push * WRECK.grip, speed / (1 + C.copy(r).cross(slide).lengthSq() / this.inertia)));
      }
    }
    if (deepest) this.pos.add(PUSH);
    if (this.touching) {
      this.spin.multiplyScalar(Math.exp(-2.5 * dt));
      this.vel.multiplyScalar(Math.exp(-0.8 * dt));
    }
    this.calm = this.touching && this.vel.length() < 0.35 && turn < 0.45 ? this.calm + dt : 0;
    if (this.calm > 0.3 || (this.touching && this.age > WRECK.settle)) this.resting = true;
    if (hardest < 1.8 || this.quiet > 0 || this.sounds > 1) return 0;
    this.quiet = 0.18;
    this.sounds++;
    return hardest;
  }

  private kick(at: Vector3, dir: Vector3, amount: number) {
    this.vel.addScaledVector(dir, amount);
    this.spin.addScaledVector(C.copy(at).cross(dir), amount / this.inertia);
  }

  /** Whether something lying here would be hard to see, or to tell from this piece. */
  covers(p: Vec): boolean {
    const x = p.x - this.pos.x, z = p.z - this.pos.z;
    if (Math.hypot(x, z) > this.radius + WRECK.clear || Math.abs(p.y - this.pos.y) > this.radius + 0.5) return false;
    return this.points.some((c) => {
      const r = A.copy(c).applyQuaternion(this.quat);
      // The nearest point on the line from its middle to this corner, seen from above.
      const l = r.x * r.x + r.z * r.z, k = l > 1e-6 ? Math.max(0, Math.min(1, (x * r.x + z * r.z) / l)) : 0;
      return Math.hypot(x - r.x * k, z - r.z * k) < WRECK.clear;
    });
  }
}

export interface Wreck {
  kind: EnemyKind;
  pieces: Piece[];
  /** Where it broke, and the area it belongs to. */
  at: Vec;
  area: Area | null;
  /** Seconds it has been sinking, or 0 while it stays. */
  sinking: number;
  walls: Box[];
  resting: boolean;
}

export interface WreckHost {
  area: Area | null;
  walls: Box[];
  player: { pos: Vec };
  drops: { list: Drop[] };
  emit(e: WreckEvent): void;
}

const UP = new Vector3(0, 1, 0), A = new Vector3(), C = new Vector3(), N = new Vector3(), V = new Vector3(), PUSH = new Vector3(), Q = new Quaternion();

export class Wrecks {
  list: Wreck[] = [];
  private host: WreckHost;
  private odd = false;
  private seed = 1;

  constructor(host: WreckHost) { this.host = host; }

  /** Its own dice, so that how a wreck falls never changes the fight. */
  private dice() { return (this.seed = (this.seed * 16807) % 2147483647) / 2147483647; }

  /** Breaks an enemy up. With `only`, just that piece falls off. */
  add(e: Enemy, only?: string) {
    // A leftover of a teleport has no body to break.
    if (e.presence <= 0) return;
    const pieces: Piece[] = [], force = Math.min(1.6, Math.sqrt(e.height / 2.2));
    for (const [name, parts] of piecesOf(e.kind)) {
      // The head may already lie somewhere.
      if (only ? name !== only : name === "head" && e.molted) continue;
      const here = parts.filter(({ part }) => (part.phase ?? 1) <= e.phase + 1);
      if (!here.length) continue;
      const p = new Piece(e, name, here), dice = () => this.dice() * 2 - 1;
      const out = V.set(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z);
      if (out.lengthSq() < 0.01) out.set(dice(), 0, dice());
      out.normalize();
      const loose = name === "torso" ? 0.5 : 1;
      p.vel.set(e.vel.x * 0.5, 0, e.vel.z * 0.5).addScaledVector(out, (1.3 + this.dice() * 1.4) * force * loose);
      p.vel.y = (name === "head" ? 3.4 : 1.2 + this.dice() * 1.6) * force * loose;
      p.spin.set(dice(), dice(), dice()).multiplyScalar((name === "head" ? 6 : 3.2) * loose);
      pieces.push(p);
    }
    const near = 9 + e.height, { x, y, z } = e.pos;
    this.list.push({
      kind: e.kind, pieces, at: { x, y, z }, area: this.host.area, sinking: 0, resting: false,
      walls: this.host.walls.filter((b) => b.minX < x + near && b.maxX > x - near && b.minZ < z + near && b.maxZ > z - near && b.minY < y + near),
    });
    const staying = this.list.filter((w) => !w.sinking && w.pieces.length > 1);
    if (staying.length > WRECK.most) staying[0].sinking = 1e-6;
  }

  /** Which way each box is sliding out. */
  private ways = new WeakMap<object, number[]>();

  clear() { this.list = []; }

  step(dt: number) {
    // Half the steps are enough for something that only falls.
    this.odd = !this.odd;
    if (this.odd || !this.list.length) return;
    dt *= 2;
    const you = this.host.player.pos;
    this.list = this.list.filter((w) => {
      if (w.sinking) return (w.sinking += dt) < WRECK.sink;
      const b = w.area?.bounds;
      const gone = b ? Math.hypot(Math.max(b.x0 - you.x, you.x - b.x1, 0), Math.max(b.z0 - you.z, you.z - b.z1, 0)) > WRECK.leave || (!!this.host.area && this.host.area !== w.area)
        : Math.hypot(w.at.x - you.x, w.at.z - you.z) > 45;
      if (gone) w.sinking = dt;
      if (w.resting) return true;
      for (const p of w.pieces) {
        if (p.resting) continue;
        const speed = p.step(dt, w.walls);
        if (speed) this.host.emit({ type: "debris", at: { x: p.pos.x, y: p.pos.y, z: p.pos.z }, kind: w.kind, size: p.radius < 0.45 ? "small" : p.radius < 1.1 ? "medium" : "big", speed });
      }
      w.pieces = w.pieces.filter((p) => p.pos.y > w.at.y - 40);
      w.resting = w.pieces.every((p) => p.resting);
      return w.pieces.length > 0;
    });
    this.uncover(dt);
  }

  /** Ammo boxes and orbs slide out from under the pieces, away from the middle of the wreck. */
  private uncover(dt: number) {
    for (const d of this.host.drops.list) {
      if (!d.landed) continue;
      const w = this.list.find((w) => Math.hypot(w.at.x - d.pos.x, w.at.z - d.pos.z) < 12 && w.pieces.some((p) => p.covers(d.pos)));
      if (!w) {
        this.ways.delete(d);
        continue;
      }
      const x = d.pos.x - w.at.x, z = d.pos.z - w.at.z, l = Math.hypot(x, z), [a, b] = l > 0.05 ? [x / l, z / l] : [1, 0];
      // It keeps its way until something stops it. Choosing again at every step would leave it swinging in a corner.
      for (const way of [this.ways.get(d), [a, b], [b, -a], [-b, a], [-a, -b]]) {
        if (!way) continue;
        const to = { x: d.pos.x + way[0] * 1.6 * dt, y: d.pos.y, z: d.pos.z + way[1] * 1.6 * dt };
        if (!this.free(to, w.walls)) continue;
        d.pos = to;
        this.ways.set(d, way);
        break;
      }
    }
  }

  /** Whether a box can lie here: not in a wall, and not over an edge. */
  private free(p: Vec, walls: Box[]) {
    const over = (b: Box, m: number) => p.x > b.minX - m && p.x < b.maxX + m && p.z > b.minZ - m && p.z < b.maxZ + m;
    return !walls.some((b) => over(b, 0.3) && b.maxY > p.y + 0.15 && b.minY < p.y + 0.4) && walls.some((b) => over(b, -0.3) && Math.abs(b.maxY - p.y) < 0.1);
  }
}
