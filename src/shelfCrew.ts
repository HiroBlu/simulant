// What the small robots on the shelves do all day: carry glass plates between the shelves and the boxes where glass comes in and goes out.
// They only know rails and plates here. shelfBots.ts draws them, and racks.ts lets you shoot them.
import { Matrix4, Quaternion, Vector3 } from "three";
import type { Vec } from "./body.ts";
import type { ShelfRow } from "./map.ts";
import { looseBox, type Shard } from "./shards.ts";

/** GUESS: metres a second along and up, seconds to take or leave a plate, and how far from you they still work. */
const WORK = { along: 0.75, up: 0.45, hand: 1.5, near: 70 };
/** Metres from the shelf front to the middle of the robot. */
const OFF = 0.24;

interface Step { z?: number; y?: number; hand?: "take" | "leave"; wait?: number }
export interface Carrier {
  row: ShelfRow; own: ShelfRow["bots"][number];
  /** The boxes it still can use. */
  in?: number; out?: number;
  z: number; y: number; done: number; steps: Step[];
  /** Whether it carries a plate, and how far its arm is out, from 0 to 1. */
  holds: boolean; reach: number;
  dead: boolean;
}

/** The boxes one is made of: size and place, with x along its rail and z away from the shelf. */
export const FRAME = [[0.62, 0.2, 0.2, 0, 0.3, 0], [0.62, 0.2, 0.2, 0, -0.3, 0], [0.1, 0.5, 0.16, -0.3, 0, 0], [0.1, 0.5, 0.16, 0.3, 0, 0]];
export const WHEELS = [...[-0.24, 0.24].flatMap((x) => [-0.43, 0.43].map((y) => [0.14, 0.14, 0.14, x, y, -0.06])), [0.5, 0.05, 0.06, 0, 0.17, 0.03], [0.5, 0.05, 0.06, 0, -0.17, 0.03]];
export const SHELL = "#5B6167", DARK = "#1B1E21";

/** What falls when one is shot: its boxes, and both halves of the plate it held. */
export function wreck(b: Carrier, at: Vec, dice: () => number): { bits: Shard[]; glass: Shard[] } {
  const turned = new Matrix4().makeRotationY(b.row.nx > 0 ? Math.PI / 2 : -Math.PI / 2).setPosition(at.x, at.y, at.z), out = new Vector3(b.row.nx, 0, 0), spread = () => dice() * 2 - 1;
  const vel = (speed: number) => out.clone().multiplyScalar(speed * (0.6 + dice() * 0.6)).add(new Vector3(spread() * 0.4, 0.4 + dice() * 1.1, spread() * 1.1));
  const bits = [...FRAME.map((f) => [f, SHELL] as const), ...WHEELS.map((f) => [f, DARK] as const)].map(([[w, h, d, x, y, z], color]) => looseBox(new Matrix4().makeTranslation(x, y, z).premultiply(turned), new Vector3(w, h, d), vel(1.5), 5, { color }, dice));
  const quat = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(turned)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)), half = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
  const glass = b.holds ? [0, 1].map((i): Shard => ({ glass: true, size: new Vector3(0.42, 0.42, 0.025), pos: new Vector3(at.x, at.y + (i - 0.5) * 0.14, at.z), quat: i ? quat.clone().multiply(half) : quat.clone(), vel: vel(1.2), spin: new Vector3(spread(), spread(), spread()).multiplyScalar(5), resting: false, down: null })) : [];
  return { bits, glass };
}

export class ShelfCrew {
  readonly all: Carrier[] = [];
  private seed = 733;
  private dice = () => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647;

  constructor(rows: ShelfRow[]) {
    for (const row of rows) for (const own of row.bots) {
      const b: Carrier = { row, own, z: 0, y: 0, done: 0, steps: [], holds: false, reach: 0, dead: false };
      this.start(b);
      this.all.push(b);
    }
  }

  /** As it was before anything happened to it. */
  start(b: Carrier) {
    Object.assign(b, { in: b.own.in, out: b.own.out, z: b.own.z0 + (b.own.z1 - b.own.z0) * this.dice(), y: this.pick(b.row.levels), done: 0, steps: [], holds: false, reach: 0, dead: false });
  }

  at = (b: Carrier): Vec => ({ x: b.row.x + b.row.nx * OFF, y: b.row.y + b.y, z: b.z });

  /** A box broke, so nobody brings anything there any more. */
  closed(at: Vec) {
    for (const b of this.all) for (const k of ["in", "out"] as const) if (b[k] !== undefined && Math.abs(b.row.x - at.x) < 2 && Math.abs(b[k] - at.z) < 0.6) {
      delete b[k];
      b.steps = [];
      b.done = b.reach = 0;
    }
  }

  private pick<T>(list: T[]): T { return list[Math.floor(this.dice() * list.length)]; }

  /** One plate from the box to a shelf, or from a shelf to the other box. Without boxes it only moves plates around. */
  private plan(b: Carrier) {
    const { own: { z0, z1 }, in: from, out, row: { levels, posts } } = b, port = (z: number) => ({ z, y: levels[1] ?? levels[0] });
    const shelf = () => ({ z: z0 + 0.4 + (z1 - z0 - 0.8) * this.dice(), y: this.pick(levels) });
    const way = from === undefined && out === undefined ? [shelf(), shelf()] : from !== undefined && (out === undefined || this.dice() < 0.5) ? [port(from), shelf()] : [shelf(), port(out!)];
    // With a plate still in its hands it goes straight to where that belongs.
    if (b.holds) way.shift();
    let z = b.z, y = b.y;
    way.forEach((to, i) => {
      // Up and down only at a post.
      if (to.y !== y) {
        const post = posts.filter((p) => p >= z0 - 0.3 && p <= z1 + 0.3).reduce((a, p) => (Math.abs(p - z) + Math.abs(p - to.z) < Math.abs(a - z) + Math.abs(a - to.z) ? p : a));
        b.steps.push({ z: post }, { y: to.y });
      }
      b.steps.push({ z: to.z }, { hand: i === way.length - 1 ? "leave" : "take" });
      ({ z, y } = to);
    });
    b.steps.push({ wait: 0.4 + this.dice() * 1.6 });
  }

  private work(b: Carrier, dt: number) {
    if (!b.steps.length) this.plan(b);
    const s = b.steps[0];
    let over = false;
    b.reach = 0;
    b.done += dt;
    for (const [k, pace] of [["z", WORK.along], ["y", WORK.up]] as const) if (s[k] !== undefined) {
      const left = s[k] - b[k], speed = pace * Math.min(1, 0.15 + b.done * 1.4, 0.15 + Math.abs(left) * 2.5) * dt;
      b[k] = Math.abs(left) <= speed ? s[k] : b[k] + Math.sign(left) * speed;
      over = b[k] === s[k];
    }
    if (s.wait) over = b.done > s.wait;
    if (s.hand) {
      const t = b.done / WORK.hand;
      b.reach = Math.sin(Math.min(1, t) * Math.PI);
      if (t > 0.5) b.holds = s.hand === "take";
      over = t >= 1;
    }
    if (over) { b.steps.shift(); b.done = 0; }
  }

  step(dt: number, { x, y, z }: Vec) {
    for (const b of this.all) if (!b.dead && Math.hypot(b.row.x - x, b.row.y - y, b.z - z) < WORK.near) this.work(b, dt);
  }
}
