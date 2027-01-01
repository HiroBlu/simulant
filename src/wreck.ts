// What is left of a destroyed robot. The body goes limp and collapses in one piece, held together by its joints. Plates and limbs
// that were shot off in the fight lie on their own.
// They are only for show. Nothing collides with them, and they are removed when the player moves on.
import { Matrix3, Matrix4, Quaternion, Vector3 } from "three";
import type { Vec } from "./body.ts";
import type { EnemyKind } from "./config.ts";
import type { Drop } from "./drops.ts";
import type { Enemy } from "./enemy.ts";
import type { Area, Box } from "./map.ts";
import type { Walls } from "./ray.ts";
import { BUILT, ENEMIES, extent, type BuiltPart } from "./models.ts";
import { limbOf } from "./plating.ts";

/** GUESS: metres and seconds. */
export const WRECK = {
  gravity: 19, bounce: 0.28, grip: 0.65,
  /** A piece that is still moving after this long is stopped. */
  settle: 6,
  /** How far the player goes from the area before its wrecks sink into the ground, and how long that takes. */
  leave: 6, sink: 1.2,
  /** On hills you see much farther, so there a wreck stays until you are this far away, or this much farther than when it fell. */
  far: 70, farther: 20,
  /** More bodies than this never lie around. The oldest goes first. */
  most: 30,
  /** The same for plates and limbs that lie on their own. */
  loose: 60,
  /** How far the joints of a body can bend from how it stood when it died, in radians, and how stiff they are. */
  bend: { head: 0.7, torso: 0.8, limb: 1.5 }, stiff: 5,
  /** The shove a dying robot gets away from the player, in metres a second. */
  shove: 1.6,
  /** A flyer breaks apart when it hits something this fast, and smokes for this many seconds. */
  breaks: 2, smoke: 5,
  /** Ammo boxes and orbs keep this far from a piece. */
  clear: 0.4,
};

export type WreckEvent = { type: "debris"; at: Vec; kind: EnemyKind; size: "small" | "medium" | "big"; speed: number };

/** Small joints at the end of a limb, which stay stiff. */
const STIFF = /^(shoe|claw|tip|shield)/;

/** The part of the body that moves as one when it collapses: the name of its joint. */
export function bodyOf(kind: EnemyKind, bone: string | undefined): string {
  const { joints, hinges = {} } = ENEMIES[kind].rig, root = Object.keys(joints)[0];
  let name = bone ?? root;
  while (hinges[name] || STIFF.test(name)) name = hinges[name]?.parent ?? joints[name]?.[0] ?? root;
  return joints[name] ? name : root;
}

/** The corners of each part in the design. */
const CORNERS = new WeakMap<BuiltPart, Vector3[]>();
function cornersOf(part: BuiltPart): Vector3[] {
  let corners = CORNERS.get(part);
  if (corners) return corners;
  CORNERS.set(part, (corners = []));
  // Antennas and the like bend, so a piece never lies on them.
  if (part.ghost) return corners;
  const out = part.toLocal.clone().invert(), [w, h, d] = extent(part);
  const ends = part.shape === "slab" ? [...part.bottom!.map(([x, z]) => [x * part.side, -h / 2, z]), ...part.top!.map(([x, z]) => [x * part.side, h / 2, z])]
    : [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [(x * w) / 2, (y * h) / 2, (z * d) / 2])));
  for (const [x, y, z] of ends) corners.push(new Vector3(x, y, z).applyMatrix4(out));
  return corners;
}

/** Directions in which a piece is measured. Its farthest point in each is where it can touch the ground. */
const REACH = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => new Vector3(x, y, z)))).filter((v) => v.lengthSq() > 0);

for (const parts of Object.values(BUILT)) parts.forEach(cornersOf);

export class Piece {
  readonly name: string;
  readonly parts: BuiltPart[];
  /** How each joint was posed when it broke, and the middle of the piece in that pose. */
  readonly pose: Map<string | undefined, Matrix4 | null>;
  readonly middle = new Vector3();
  readonly radius: number;
  /** Heavier pieces drag the lighter ones along. */
  readonly mass: number;
  readonly pos = new Vector3();
  readonly quat = new Quaternion();
  readonly vel = new Vector3();
  readonly spin = new Vector3();
  resting = false;
  private points: Vector3[];
  readonly inertia: number;
  private age = 0;
  private calm = 0;
  private touching = false;
  private quiet = 0;
  private sounds = 0;

  constructor(e: Enemy, name: string, parts: BuiltPart[]) {
    this.name = name;
    this.parts = parts;
    this.pose = new Map();
    const cloud: Vector3[] = [];
    for (const part of parts) {
      if (!this.pose.has(part.bone)) this.pose.set(part.bone, e.rig.matrix(part.bone)?.clone() ?? null);
      const m = this.pose.get(part.bone);
      for (const c of cornersOf(part)) cloud.push(m ? c.clone().applyMatrix4(m) : c.clone());
    }
    for (const p of cloud) this.middle.addScaledVector(p, 1 / cloud.length);
    for (const p of cloud) p.sub(this.middle);
    this.points = [...new Set(REACH.map((d) => cloud.reduce((a, b) => (b.dot(d) > a.dot(d) ? b : a))))];
    this.radius = Math.max(...cloud.map((p) => p.length()));
    this.mass = Math.sqrt(parts.reduce((n, p) => { const [w, h, d] = extent(p); return n + (p.ghost ? 0 : w * h * d); }, 1e-4));
    this.inertia = Math.max(0.01, cloud.reduce((n, p) => n + p.lengthSq(), 0) / cloud.length);
    this.quat.setFromAxisAngle(UP, e.yaw);
    this.pos.copy(this.middle).applyQuaternion(this.quat).add(A.set(e.pos.x, e.pos.y + e.lift, e.pos.z));
  }

  /** Gravity pulls at it. */
  fall(dt: number) { this.vel.y -= WRECK.gravity * dt; }

  /** Whether it barely moves. */
  get still() { return this.vel.length() < 0.35 && this.spin.length() < 0.6; }
  get late() { return this.age; }

  /** Moves it. Returns how hard it struck something this time, if that can be heard. */
  step(dt: number, walls: Walls): number {
    this.age += dt;
    this.quiet -= dt;
    this.pos.addScaledVector(this.vel, dt);
    const turn = this.spin.length();
    if (turn > 1e-5) this.quat.premultiply(Q.setFromAxisAngle(A.copy(this.spin).divideScalar(turn), turn * dt)).normalize();
    let hardest = 0, deepest = 0;
    this.touching = false;
    for (const p of this.points) {
      const r = A.copy(p).applyQuaternion(this.quat), x = r.x + this.pos.x, y = r.y + this.pos.y, z = r.z + this.pos.z;
      for (let i = walls.ground ? -1 : 0; i < walls.length; i++) {
        let deep: number;
        const n = N;
        if (i < 0) {
          // Straight out of the slope it is in.
          const ground = walls.ground!, h = ground(x, z);
          if (y >= h) continue;
          n.set((h - ground(x + SLOPE, z)) / SLOPE, 1, (h - ground(x, z + SLOPE)) / SLOPE).normalize();
          deep = (h - y) * n.y;
        } else {
          const b = walls[i];
          if (x <= b.minX || x >= b.maxX || y <= b.minY || y >= b.maxY || z <= b.minZ || z >= b.maxZ) continue;
          // Out through the nearest side.
          const out = [x - b.minX, b.maxX - x, y - b.minY, b.maxY - y, z - b.minZ, b.maxZ - z], side = out.indexOf(Math.min(...out));
          n.set(side === 0 ? -1 : side === 1 ? 1 : 0, side === 2 ? -1 : side === 3 ? 1 : 0, side === 4 ? -1 : side === 5 ? 1 : 0);
          deep = out[side];
        }
        this.touching = true;
        if (deep > deepest) {
          deepest = deep;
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

/** Two pieces of a body that hang together: where the joint is on each of them, and how they were turned to each other. */
interface Link { a: Piece; b: Piece; onA: Vector3; onB: Vector3; rest: Quaternion; most: number }

const RA = new Vector3(), RB = new Vector3(), GAP = new Vector3(), J = new Vector3(), W = new Vector3(), Q3 = new Quaternion(), K3 = new Matrix3();

/** Pulls a joint together and keeps it from bending too far. */
function hold({ a, b, onA, onB, rest, most }: Link, dt: number, pull: number) {
  const ma = 1 / a.mass, mb = 1 / b.mass, ia = ma / a.inertia, ib = mb / b.inertia;
  const ra = RA.copy(onA).applyQuaternion(a.quat), rb = RB.copy(onB).applyQuaternion(b.quat);
  GAP.copy(b.pos).add(rb).sub(a.pos).sub(ra).multiplyScalar(pull / dt).clampLength(0, 8);
  GAP.add(b.vel).add(V.copy(b.spin).cross(rb)).sub(a.vel).sub(V.copy(a.spin).cross(ra));
  // How much the joint gives way to a push in each direction.
  const give = (r: Vector3, i: number, p: number, q: number) => i * ((p === q ? r.lengthSq() : 0) - r.getComponent(p) * r.getComponent(q));
  const at = (p: number, q: number) => (p === q ? ma + mb : 0) + give(ra, ia, p, q) + give(rb, ib, p, q);
  K3.set(at(0, 0), at(0, 1), at(0, 2), at(1, 0), at(1, 1), at(1, 2), at(2, 0), at(2, 1), at(2, 2)).invert();
  J.copy(GAP).applyMatrix3(K3).negate();
  b.vel.addScaledVector(J, mb);
  b.spin.addScaledVector(C.copy(rb).cross(J), ib);
  a.vel.addScaledVector(J, -ma);
  a.spin.addScaledVector(C.copy(ra).cross(J), -ia);
  // Friction in the joint, and a stop.
  W.copy(b.spin).sub(a.spin).multiplyScalar(-Math.min(0.5, WRECK.stiff * dt));
  Q3.copy(a.quat).multiply(rest).invert().premultiply(b.quat);
  if (Q3.w < 0) Q3.set(-Q3.x, -Q3.y, -Q3.z, -Q3.w);
  const angle = 2 * Math.acos(Math.min(1, Q3.w));
  if (angle > most) {
    const axis = C.set(Q3.x, Q3.y, Q3.z).normalize(), out = V.copy(b.spin).sub(a.spin).dot(axis);
    W.addScaledVector(axis, -Math.max(0, out) - Math.min(6, (angle - most) * 8));
  }
  const share = ib / (ia + ib);
  b.spin.addScaledVector(W, share);
  a.spin.addScaledVector(W, share - 1);
}

export interface Wreck {
  kind: EnemyKind;
  faction: string;
  pieces: Piece[];
  /** The joints of a body. Something that lies on its own has none. */
  links: Link[];
  whole: boolean;
  /** A flyer on its way down. It breaks apart where it lands. */
  fragile: boolean;
  /** Seconds it still smokes. */
  smoke: number;
  /** Seconds a body has been lying still, and how often it was heard. */
  calm: number;
  knocks: number;
  /** Where it broke, and the area it belongs to. */
  at: Vec;
  area: Area | null;
  /** How far away the player was then. */
  from: number;
  /** Seconds it has been sinking, or 0 while it stays. */
  sinking: number;
  walls: Walls;
  resting: boolean;
}

export interface WreckHost {
  area: Area | null;
  walls: Walls;
  player: { pos: Vec };
  drops: { list: Drop[] };
  emit(e: WreckEvent): void;
}

/** Metres over which the slope of the ground is measured. */
const SLOPE = 0.2;
const UP = new Vector3(0, 1, 0), A = new Vector3(), C = new Vector3(), N = new Vector3(), V = new Vector3(), PUSH = new Vector3(), Q = new Quaternion();

export class Wrecks {
  list: Wreck[] = [];
  private host: WreckHost;
  private odd = false;
  private seed = 1;

  constructor(host: WreckHost) { this.host = host; }

  /** Its own dice, so that how a wreck falls never changes the fight. */
  private dice() { return (this.seed = (this.seed * 16807) % 2147483647) / 2147483647; }

  /** The body of a dead enemy goes limp and falls over. What it lost before is not there any more. */
  add(e: Enemy) {
    // A leftover of a teleport has no body.
    if (e.presence <= 0) return;
    const { joints } = ENEMIES[e.kind].rig, groups = new Map<string, BuiltPart[]>();
    for (const part of BUILT[e.kind]) {
      if (e.lost.has(part) || (part.phase ?? 1) > e.phase + 1 || (e.molted && (part.zone === "head" || part.molt))) continue;
      // The rotors and the head of a flyer are pieces of their own, for when it hits the ground.
      const limb = limbOf(e.kind, part), name = e.def.fly ? (part.zone === "head" ? "head" : limb.startsWith("rotor") ? limb : bodyOf(e.kind, part.bone)) : bodyOf(e.kind, part.bone);
      groups.set(name, [...(groups.get(name) ?? []), part]);
    }
    const pieces = new Map<string, Piece>(), links: Link[] = [], dice = () => this.dice() * 2 - 1;
    for (const [name, parts] of groups) if (parts.some((p) => !p.ghost)) pieces.set(name, new Piece(e, name, parts));
    const you = this.host.player.pos, away = new Vector3(e.pos.x - you.x, 0, e.pos.z - you.z).normalize(), tall = Math.sqrt(e.height / 2.2);
    for (const [name, b] of pieces) {
      const loose = !joints[name];
      let up = loose ? Object.keys(joints)[0] : joints[name][0];
      while (up && !pieces.has(bodyOf(e.kind, up))) up = joints[up]?.[0] ?? null;
      const a = up ? pieces.get(bodyOf(e.kind, up)) : undefined;
      b.vel.set(e.vel.x * 0.7, e.def.fly ? 0 : -0.5, e.vel.z * 0.7);
      if (a && a !== b) {
        const turn = new Quaternion().setFromAxisAngle(UP, e.yaw), at = loose ? b.pos.clone()
          : new Vector3(...e.rig.place(name, joints[name].slice(1) as [number, number, number])).applyQuaternion(turn).add(A.set(e.pos.x, e.pos.y + e.lift, e.pos.z));
        const on = (p: Piece) => at.clone().sub(p.pos).applyQuaternion(p.quat.clone().invert()), { head, torso, limb } = WRECK.bend;
        links.push({ a, b, onA: on(a), onB: on(b), rest: a.quat.clone().invert().multiply(b.quat), most: loose ? 0.02 : name === "head" ? head : name === "torso" ? torso : limb });
      }
      // The shove goes into the upper body, and the knees give way.
      const high = Math.max(0, Math.min(1, (b.pos.y - e.pos.y) / e.height));
      b.vel.addScaledVector(away, WRECK.shove * high * tall).add(A.set(dice(), 0, dice()).multiplyScalar(0.4));
      b.spin.set(dice(), dice(), dice()).multiplyScalar(e.def.fly ? 2.5 : 0.8);
    }
    if (pieces.size) this.lay(e, [...pieces.values()], links, !!e.def.fly);
  }

  /** Plates, a limb or the head fall off a robot that goes on. */
  drop(e: Enemy, parts: BuiltPart[]) {
    if (e.presence <= 0 || !parts.some((p) => !p.ghost)) return;
    const p = new Piece(e, parts[0].zone === "head" ? "head" : limbOf(e.kind, parts[0]), parts), dice = () => this.dice() * 2 - 1, head = p.name === "head" && e.molted;
    const out = V.set(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z);
    if (out.lengthSq() < 0.01) out.set(dice(), 0, dice());
    const force = Math.min(1.6, Math.sqrt(e.height / 2.2));
    p.vel.set(e.vel.x * 0.5, 0, e.vel.z * 0.5).addScaledVector(out.normalize(), (1.3 + this.dice() * 1.4) * force);
    p.vel.y = (head ? 3.4 : 1 + this.dice() * 1.4) * force;
    p.spin.set(dice(), dice(), dice()).multiplyScalar(head ? 6 : 5);
    this.lay(e, [p], []);
  }

  private lay(e: Enemy, pieces: Piece[], links: Link[], fragile = false) {
    const near = 9 + e.height, { x, y, z } = e.pos;
    const walls: Walls = this.host.walls.filter((b) => b.minX < x + near && b.maxX > x - near && b.minZ < z + near && b.maxZ > z - near && b.minY < y + near);
    walls.ground = this.host.walls.ground;
    const whole = pieces.length > 1 || !!links.length;
    this.list.push({ kind: e.kind, faction: e.faction, pieces, links, whole, fragile, smoke: fragile ? WRECK.smoke : 0, calm: 0, knocks: 0, at: { x, y, z }, area: this.host.area, from: this.away({ x, y, z }), sinking: 0, resting: false, walls });
    const same = this.list.filter((w) => !w.sinking && w.whole === whole);
    if (same.length > (whole ? WRECK.most : WRECK.loose)) same[0].sinking = 1e-6;
  }

  /** One step of a body that collapses. It comes to rest as a whole. */
  private collapse(w: Wreck, dt: number) {
    for (const p of w.pieces) p.fall(dt);
    for (let i = 0; i < 8; i++) for (const l of w.links) hold(l, dt, 0.25);
    const said = w.pieces.map((p) => [p, p.step(dt, w.walls)] as const), { late } = w.pieces[0];
    if (w.fragile && said.some(([, speed]) => speed > WRECK.breaks)) {
      w.fragile = false;
      w.links = [];
      const middle = w.pieces[0].pos.clone(), dice = () => this.dice() * 2 - 1;
      for (const p of w.pieces) {
        const out = V.copy(p.pos).sub(middle).setY(0);
        if (out.lengthSq() < 0.0025) out.set(dice(), 0, dice());
        p.vel.multiplyScalar(0.5).addScaledVector(out.normalize(), 2.4 + this.dice() * 2).add(A.set(0, 1 + this.dice() * 1.5, 0));
        p.spin.set(dice(), dice(), dice()).multiplyScalar(6);
      }
    }
    // It gets heavier the longer it lies, so nothing twitches for long.
    if (late > 1.6) for (const p of w.pieces) {
      p.vel.multiplyScalar(Math.exp(-3 * dt * (late - 1.6)));
      p.spin.multiplyScalar(Math.exp(-3 * dt * (late - 1.6)));
    }
    w.calm = w.pieces.every((p) => p.still) ? w.calm + dt : 0;
    if ((w.calm > 0.35 && late > 0.8) || late > WRECK.settle) for (const p of w.pieces) p.resting = true;
    return said;
  }

  /** Which way each box is sliding out. */
  private ways = new WeakMap<object, number[]>();

  clear() { this.list = []; }

  /** How far the player is from a place, seen from above. */
  private away(p: Vec) { return Math.hypot(p.x - this.host.player.pos.x, p.z - this.host.player.pos.z); }

  step(dt: number) {
    // Half the steps are enough for something that only falls.
    this.odd = !this.odd;
    if (this.odd || !this.list.length) return;
    dt *= 2;
    const you = this.host.player.pos;
    this.list = this.list.filter((w) => {
      // A body always falls down first. Sinking while it still stands would look frozen.
      if (w.sinking && w.resting) return (w.sinking += dt) < WRECK.sink;
      const b = w.area?.bounds;
      const gone = w.walls.ground ? this.away(w.at) > Math.max(WRECK.far, w.from + WRECK.farther) : b ? Math.hypot(Math.max(b.x0 - you.x, you.x - b.x1, 0), Math.max(b.z0 - you.z, you.z - b.z1, 0)) > WRECK.leave || (!!this.host.area && this.host.area !== w.area)
        : Math.hypot(w.at.x - you.x, w.at.z - you.z) > 45;
      if (gone) w.sinking ||= 1e-6;
      w.smoke = Math.max(0, w.smoke - dt);
      if (w.resting) return true;
      const said = w.whole ? this.collapse(w, dt) : w.pieces.filter((p) => !p.resting).map((p) => {
        p.fall(dt);
        return [p, p.step(dt, w.walls)] as const;
      });
      for (const [p, speed] of said) {
        // A body is heard a few times, not once for each of its parts.
        if (speed && w.knocks++ < 5) this.host.emit({ type: "debris", at: { x: p.pos.x, y: p.pos.y, z: p.pos.z }, kind: w.kind, size: p.radius < 0.45 ? "small" : p.radius < 1.1 ? "medium" : "big", speed });
      }
      if (w.pieces.some((p) => p.pos.y < w.at.y - 40)) return false;
      w.resting = w.pieces.every((p) => p.resting);
      return true;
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
  private free(p: Vec, walls: Walls) {
    const over = (b: Box, m: number) => p.x > b.minX - m && p.x < b.maxX + m && p.z > b.minZ - m && p.z < b.maxZ + m;
    return !walls.some((b) => over(b, 0.3) && b.maxY > p.y + 0.15 && b.minY < p.y + 0.4) 
      && (walls.some((b) => over(b, -0.3) && Math.abs(b.maxY - p.y) < 0.1) || (!!walls.ground && Math.abs(walls.ground(p.x, p.z) - p.y) < 0.4));
  }
}
