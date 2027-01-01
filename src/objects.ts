import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { Offsets, type Clips, type OBJECT_MOMENTS } from "./clips.ts";
import type { Bed, Block, Box, Gate, Role } from "./map.ts";
import type { Piece } from "./shapes.ts";
import type { Surface } from "./surfaces.ts";

// Objects that maps are built from: walls, doors, trees, turbines, tiles. Each file in content/objects is one class of object, and a map
// only says where it stands. Changing the file changes it in every map. This has the rules, without any drawing, so it can be tested.

type V3 = [number, number, number];
/** What is heard from a joint: machinery, falling water or a river. */
export const HUMS = ["small", "large", "falls", "stream"] as const;
export type Hum = (typeof HUMS)[number];
/** What an object can be made of besides the surfaces of a map: glass that is easier to see, and the light of an energy shield. */
export type ObjectTone = Role | "thickGlass" | "energy" | "falls" | "mist";
export const OBJECT_CLASSES = ["ground", "wall", "door", "plant", "machine", "cover", "decoration"] as const;

/** A box that stops the player, enemies and shots. */
export interface Solid {
  id: string;
  /** Its middle. */
  pos: V3;
  size: V3;
  /** What it looks like. Without `steps`, this also decides how it sounds underfoot. */
  surface?: Role;
  /** What it is made of underfoot. */
  steps?: Surface;
  /** Part of a stair, which enemies can use. */
  step?: boolean;
  /** The joint it moves with. It stays level, and carries who stands on it. */
  group?: string;
  /** Goes away while the object is open. */
  gate?: boolean;
  /** The player can run along its sides. Arrows should mark it. */
  run?: boolean;
  /** Stays as wide as it is when the object is made bigger, such as a trunk. */
  keepWidth?: boolean;
}
/** Something parts can turn about. A joint takes everything along that hangs from it. */
export interface Joint {
  parent?: string;
  at: V3;
  /** Never stops turning: degrees a second, about this axis. */
  spin?: number;
  axis?: "x" | "y" | "z";
  /** How many degrees it leans in a gust of wind. */
  sway?: number;
  /** The rules of the game turn it, about its axis. */
  aimed?: boolean;
  /** The sound of a machine, and how far it stretches from the joint. */
  hum?: Hum;
  reach?: number;
}
export interface Patch { id: string; pos: V3; size: [number, number]; wind?: number; height?: [number, number] }
export interface ObjectFile {
  id: string;
  order: number;
  name: string;
  class: (typeof OBJECT_CLASSES)[number];
  about?: string;
  basedOn?: string;
  /** Tiles land on a grid of this many metres, so that they fit together. */
  grid?: number;
  parts: Piece[];
  solids: Solid[];
  joints?: Record<string, Joint>;
  grass?: Patch[];
  clips?: Clips<keyof typeof OBJECT_MOMENTS>;
}
/** An object in a map. */
export interface Placement {
  /** Needed for doors, so that a fight can shut them. */
  id?: string;
  object: string;
  x: number; y: number; z: number;
  /** Degrees. */
  rot?: V3;
  scale?: V3;
  /** How fast it moves, against how it does by itself. Below 0 it moves backwards. */
  speed?: number;
  /** How many seconds ahead its movement is. Without this it depends on where it stands, so that no two move alike. */
  ahead?: number;
  /** A small plate with its name stands in front of it. */
  plate?: boolean;
}
/** Machinery that is heard. */
export interface Machine { id: string; x: number; y: number; z: number; speed: number; hum: Hum; reach: number }

const RAD = Math.PI / 180, AXES = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) };
const round = (v: number) => Math.round(v * 1000) / 1000 + 0;
/** Where the wind blows to, and the axis that things lean about. Grass bends the same way. */
const LEAN = new Vector3(0.47, 0, -0.88).normalize();
/** Solid boxes always stand along the axes of the map. One that is turned halfway is cut into slices no thicker than this. */
const SLICE = 0.5;

/** How strong the wind is at one place, from 0 to about 1. The same gusts cross the grass. */
export function gust(x: number, z: number, time: number): number {
  const roll = x * 0.1 + z * 0.055 - time * 1.15, v = Math.sin(roll + 0.8 * Math.sin(z * 0.09 + time * 0.21)) * 0.7 + 0.3 * Math.sin(roll * 2.3 + x * 0.06);
  const k = Math.min(1, Math.max(0, (v + 0.3) / 1.3));
  return 0.12 + k * k * (3 - 2 * k) * 0.75 + 0.07 * Math.sin(time * 2.3 + x * 2 + z * 1.3);
}

/** One class of object. */
export class MapObject {
  readonly file: ObjectFile;
  /** Joints that move by themselves or with the ones they hang from. */
  readonly moving = new Set<string>();
  /** All of it moves. */
  readonly wholeMoves: boolean;
  private offsets = new Offsets();

  constructor(file: ObjectFile) {
    this.file = file;
    const joints = Object.entries(file.joints ?? {}), tracks = new Set(Object.values(file.clips ?? {}).flatMap((c) => Object.keys(c.tracks)));
    this.wholeMoves = tracks.has("all");
    for (const [name] of joints) for (let j: string | undefined = name, n = 0; j && n < 20; j = file.joints![j]?.parent, n++) {
      const { spin, sway, aimed } = file.joints![j] ?? {};
      if (spin || sway || aimed || tracks.has(j) || this.wholeMoves) { this.moving.add(name); break; }
    }
  }
  /** The part that opens, if it can. */
  get gate(): Solid | undefined { return this.file.solids.find((s) => s.gate); }
  /** The solid boxes that move. */
  get carried(): Solid[] { return this.file.solids.filter((s) => s.group); }
  /** Seconds it takes to open. */
  get opening() { return this.file.clips?.open?.length ?? 0.35; }

  /** Where every moving joint is, as a matrix on top of the design. `open` goes from 0 to 1. */
  pose(at: Placement, turned: Quaternion, time: number, open: number, out: Map<string, Matrix4>, aims?: Record<string, number>) {
    const { joints = {}, clips } = this.file, o = this.offsets, t = time * (at.speed ?? 1) + (at.ahead ?? 0);
    o.clear();
    if (clips?.idle) { const { length } = clips.idle; o.add(clips.idle, ((((t + (at.ahead === undefined ? at.x * 0.37 + at.z * 0.53 : 0)) % length) + length) % length), true); }
    if (clips?.open && open > 0) o.add(clips.open, open * clips.open.length, false);
    out.clear();
    const whole = o.matrix("all", new Vector3()) ?? new Matrix4();
    out.set("", whole);
    const place = (name: string): Matrix4 => {
      const known = out.get(name);
      if (known) return known;
      const j = joints[name], m = (j.parent ? place(j.parent) : whole).clone(), pivot = new Vector3(...j.at), own = o.matrix(name, pivot);
      if (own) m.multiply(own);
      if (j.spin || j.sway || (j.aimed && aims?.[name])) {
        const q = new Quaternion();
        // The wind comes from one side of the map, whichever way the object stands.
        if (j.sway) q.setFromAxisAngle(LEAN.clone().applyQuaternion(turned.clone().invert()), j.sway * RAD * gust(at.x, at.z, time));
        if (j.spin) q.multiply(new Quaternion().setFromAxisAngle(AXES[j.axis ?? "y"], j.spin * RAD * t));
        if (j.aimed) q.multiply(new Quaternion().setFromAxisAngle(AXES[j.axis ?? "y"], aims?.[name] ?? 0));
        m.multiply(new Matrix4().makeTranslation(pivot)).multiply(new Matrix4().makeRotationFromQuaternion(q)).multiply(new Matrix4().makeTranslation(pivot.negate()));
      }
      out.set(name, m);
      return m;
    };
    for (const name of this.moving) place(name);
  }
}

/** One object where it stands in a map. */
export class Placed {
  readonly at: Placement;
  readonly object: MapObject;
  readonly name: string;
  readonly turned: Quaternion;
  readonly matrix: Matrix4;

  constructor(at: Placement, object: MapObject, name: string) {
    this.at = at;
    this.object = object;
    this.name = name;
    const [a, b, c] = at.rot ?? [0, 0, 0];
    this.turned = new Quaternion().setFromEuler(new Euler(a * RAD, b * RAD, c * RAD));
    this.matrix = new Matrix4().compose(new Vector3(at.x, at.y, at.z), this.turned, new Vector3(...(at.scale ?? [1, 1, 1])));
  }
  private get scale() { return this.at.scale ?? [1, 1, 1]; }
  /** Quarter turns about the upright axis, or null when it stands in any other way. */
  private get quarters(): number | null {
    const [a, b, c] = this.at.rot ?? [0, 0, 0];
    return a === 0 && c === 0 && b % 90 === 0 ? Math.abs(b / 90) : null;
  }

  private boxes({ pos, size, keepWidth }: Solid): { x: number; y: number; z: number; w: number; h: number; d: number }[] {
    const [sx, sy, sz] = this.scale, c = new Vector3(...pos).applyMatrix4(this.matrix), w = size[0] * (keepWidth ? 1 : sx), h = size[1] * sy, d = size[2] * (keepWidth ? 1 : sz), { quarters } = this;
    const box = (x: number, y: number, z: number, bw: number, bh: number, bd: number) => ({ x: round(x), y: round(y), z: round(z), w: round(bw), h: round(bh), d: round(bd) });
    if (quarters !== null) return [quarters % 2 ? box(c.x, c.y, c.z, d, h, w) : box(c.x, c.y, c.z, w, h, d)];
    const [a, turn, b] = this.at.rot!;
    if (a !== 0 || b !== 0) {
      // Leaning: the box around it.
      const e = new Matrix4().makeRotationFromQuaternion(this.turned).elements, reach = (i: number) => Math.abs(e[i]) * w + Math.abs(e[i + 4]) * h + Math.abs(e[i + 8]) * d;
      return [box(c.x, c.y, c.z, reach(0), reach(1), reach(2))];
    }
    // Something thin and upright, such as a trunk, is the same from all sides.
    if (keepWidth || Math.max(w, d) <= 1) return [box(c.x, c.y, c.z, w, h, d)];
    const cos = Math.abs(Math.cos(turn * RAD)), sin = Math.abs(Math.sin(turn * RAD)), wide = [w * cos + d * sin, w * sin + d * cos], along = wide[0] >= wide[1] ? 0 : 1;
    const n = Math.max(1, Math.ceil(wide[along] / Math.min(SLICE, Math.max(0.2, Math.min(w, d))))), step = wide[along] / n;
    // Corners of the turned rectangle, and where a line across it goes in and out.
    const q = new Quaternion().setFromEuler(new Euler(0, turn * RAD, 0)), corners = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => new Vector3(x / 2, 0, z / 2).applyQuaternion(q));
    return Array.from({ length: n }, (_, i) => {
      const at = -wide[along] / 2 + (i + 0.5) * step, cuts: number[] = [];
      corners.forEach((p, k) => {
        const r = corners[(k + 1) % 4], [pu, pv, ru, rv] = along ? [p.z, p.x, r.z, r.x] : [p.x, p.z, r.x, r.z];
        if ((pu - at) * (ru - at) <= 0 && pu !== ru) cuts.push(pv + ((rv - pv) * (at - pu)) / (ru - pu));
      });
      const low = Math.min(...cuts), high = Math.max(...cuts), mid = (low + high) / 2;
      return along ? box(c.x + mid, c.y, c.z + at, high - low, h, step) : box(c.x + at, c.y, c.z + mid, step, h, high - low);
    }).filter((b) => b.w > 0 && b.d > 0);
  }

  /** Puts one of the boxes that move where it is in this pose. */
  moveBox({ pos, size: [w, h, d], group }: Solid, pose: Map<string, Matrix4>, out: Box) {
    const [sx, sy, sz] = this.scale, c = new Vector3(...pos).applyMatrix4(pose.get(group!) ?? pose.get("")!).applyMatrix4(this.matrix);
    const odd = Math.round(this.at.rot?.[1] ?? 0) / 90 % 2 !== 0, x = (odd ? d * sz : w * sx) / 2, y = (h * sy) / 2, z = (odd ? w * sx : d * sz) / 2;
    out.minX = c.x - x; out.maxX = c.x + x; out.minY = c.y - y; out.maxY = c.y + y; out.minZ = c.z - z; out.maxZ = c.z + z;
  }
  /** What stops you, as blocks of the map. The object itself is drawn in their place. */
  get blocks(): Block[] {
    return this.object.file.solids.filter((s) => !s.gate && !s.group).flatMap((s) => this.boxes(s).map((b): Block => ({ id: s.step ? "step" : this.object.file.id, ...b, role: s.surface ?? "base", solid: true, hidden: true, ...(s.run && { run: true }), ...(s.steps && { steps: s.steps }) })));
  }
  get gate(): Gate | null {
    const { gate } = this.object;
    return gate ? { id: this.name, ...this.boxes(gate)[0] } : null;
  }
  get beds(): Bed[] {
    return (this.object.file.grass ?? []).map(({ pos, size, wind, height }): Bed => {
      const p = new Vector3(...pos).applyMatrix4(this.matrix), [sx, , sz] = this.scale, { quarters } = this, w = size[0] * sx, d = size[1] * sz, odd = quarters !== null && quarters % 2 === 1;
      return { x: round(p.x), y: round(p.y), z: round(p.z), w: round(odd ? d : w), d: round(odd ? w : d), ...(wind !== undefined && { wind }), ...(height && { height }), ...(quarters === null && { turn: this.at.rot![1] * RAD }) };
    });
  }
  get machines(): Machine[] {
    return Object.entries(this.object.file.joints ?? {}).flatMap(([joint, j]): Machine[] => {
      if (!j.hum) return [];
      const { x, y, z } = new Vector3(...j.at).applyMatrix4(this.matrix);
      return [{ id: `${this.name}.${joint}`, x: round(x), y: round(y), z: round(z), speed: (j.spin ?? 20) * (this.at.speed ?? 1), hum: j.hum, reach: (j.reach ?? 1) * Math.max(...this.scale) }];
    });
  }
}

/** Puts the objects of a map in their places. */
export function placeObjects(list: Placement[], objects: Record<string, MapObject>): Placed[] {
  return list.map((at, i) => {
    const object = objects[at.object];
    if (!object) throw new Error(`There is no object "${at.object}"`);
    return new Placed(at, object, at.id ?? `${at.object}#${i}`);
  });
}
