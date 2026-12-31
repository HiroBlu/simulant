import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PLAYER_FILE, WEAPON_FILES } from "../content/index.ts";
import { blockShape, crease, pieceShape, placement, type Piece } from "./shapes.ts";
import type { Clips, GUN_MOMENTS } from "./clips.ts";
import type { WeaponId } from "./weapons.ts";

// Builds the guns in content/weapons, and the hands in content/player.json.
// In this file a point is [x, y, f]: right, up and forward from the grip, in metres. The asset files use Three.js coordinates, where forward is -z.
export type P3 = [x: number, y: number, f: number];
export type Tone = "shell" | "gray" | "dark" | "ink" | "trim" | "glow" | "cell";
export const GUN_TONES: Tone[] = ["shell", "gray", "dark", "ink", "trim", "glow", "cell"];
/** Pieces that move on their own. */
export type Part = "body" | "slide" | "lid" | "mag" | "rotor";
export const GUN_PARTS: Part[] = ["body", "slide", "lid", "mag", "rotor"];

export interface Gun {
  pieces: Piece[];
  /** Moving parts turn about these points. */
  pivots: Partial<Record<Part, P3>>;
  muzzle: P3;
  /** Where sparks of heat leave the gun after a shot. */
  vent: P3;
  /** Height of the line of sight, and how far from your eye the gun is held when aiming. */
  sight: number;
  near: number;
  /** The ammo counter: the middle of its face and its width. `face` puts a dark face behind the number. Decided by Blu: guns have none. */
  counter: { at: P3; width: number; face?: boolean };
  /**
   * Where the reserve lies on the left side: the middle of the picture on the surface, and its width in metres.
   * `lean` is how far that surface looks up, in radians. `plate` adds a dark plate under it, where the side is open or white.
   */
  reserve: { at: P3; width: number; lean?: number; plate?: boolean; stretch?: number };
  right: P3;
  left: P3;
  /** Moves the left elbow this far out, so the display on the arm stays in view. */
  elbow: number;
  /** Where the left hand holds a magazine, and which way the magazine comes from. */
  mag?: { hold: P3; from: P3; drops: boolean };
  /** Handle that is pulled back by `travel`. `kicks` moves it with every shot. */
  slide?: { hold: P3; travel: number; hand: "left" | "right"; kicks: number };
  lid?: { pivot: P3; axis: "x" | "y" | "z"; open: number };
  /** How the gun is held up to be reloaded. */
  tilt: { pitch: number; yaw: number; roll: number; move: P3 };
  /** Keyframes on top of all that, for each moment that has some. */
  clips: Clips<keyof typeof GUN_MOMENTS>;
}

type File = (typeof WEAPON_FILES)[WeaponId];
const turn = ([x, y, z]: number[]): P3 => [x, y, -z];
/** Turns the named points of a group around, from the asset files' coordinates to the ones used here. */
const turned = <T>(o: object | undefined, ...keys: string[]) => o && ({ ...o, ...Object.fromEntries(keys.map((k) => [k, turn((o as Record<string, number[]>)[k])])) }) as T;

/** The shape of a gun, and how it is held, from its file. */
export function readGun(file: File): Gun {
  const f = file as File & { mag?: object; slide?: object; lid?: object; pivots?: object; clips?: Gun["clips"] };
  return {
    pieces: f.parts as Piece[], pivots: turned(f.pivots, ...Object.keys(f.pivots ?? {})) ?? {}, muzzle: turn(f.muzzle), vent: turn(f.vent), sight: f.sight, near: f.near,
    counter: turned<Gun["counter"]>(f.counter, "at")!, reserve: turned<Gun["reserve"]>(f.reserve, "at")!, right: turn(f.right), left: turn(f.left), elbow: f.elbow,
    mag: turned(f.mag, "hold", "from"), slide: turned(f.slide, "hold"), lid: turned(f.lid, "pivot"), tilt: turned<Gun["tilt"]>(f.tilt, "move")!, clips: f.clips ?? {},
  };
}
export const GUNS = Object.fromEntries(Object.entries(WEAPON_FILES).map(([id, file]) => [id, readGun(file)])) as Record<WeaponId, Gun>;

/** The counter's face, as parts of its width: a flat top, wide shoulders and a narrower chin, like the heads of the robots. */
export const COUNTER = {
  outline: [[-0.4, -0.3], [-0.5, -0.1], [-0.37, 0.3], [0.37, 0.3], [0.5, -0.1], [0.4, -0.3]] as [u: number, v: number][],
  /** Turned up toward the eye. */
  lean: 0.22,
};

/** The materials of the guns and hands. */
export interface Look {
  tones: Record<Tone, THREE.MeshToonMaterial | THREE.MeshBasicMaterial>;
  outline: THREE.LineBasicMaterial;
  /** For a piece with its own colour, or one you can see through. */
  special(piece: Piece): THREE.Material;
}

/** Collects simple shapes and joins them, so a whole gun is only a few draw calls. */
export class Kit {
  private shapes = new Map<string, { group: string; look: Piece; list: THREE.BufferGeometry[] }>();
  private lines = new Map<string, THREE.BufferGeometry[]>();
  private lit = new Map<number, THREE.BufferGeometry[]>();
  private pivots: Partial<Record<string, P3>>;
  private mirror: boolean;

  /** Shapes in a part are stored around its pivot. `mirror` swaps left and right. */
  constructor(pivots: Partial<Record<string, P3>> = {}, mirror = false) {
    this.pivots = pivots;
    this.mirror = mirror;
  }

  private add(shape: THREE.BufferGeometry, look: Omit<Piece, "id" | "type" | "pos">, sharp = 28) {
    const group = look.group ?? "body", [x, y, f] = this.pivots[group] ?? [0, 0, 0];
    shape.translate(-x, -y, f);
    const flat = shape.index ? shape.toNonIndexed() : shape;
    if (flat.getAttribute("uv")) flat.deleteAttribute("uv");
    if (this.mirror) {
      // Two corners of every face change places too, or it would look inward.
      const p = flat.scale(-1, 1, 1).getAttribute("position");
      for (let i = 0; i < p.count; i += 3) {
        const [ax, ay, az] = [p.getX(i), p.getY(i), p.getZ(i)];
        p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)).setXYZ(i + 1, ax, ay, az);
      }
    }
    flat.computeVertexNormals();
    if (look.pulse !== undefined) {
      this.lit.set(look.pulse, [...(this.lit.get(look.pulse) ?? []), flat]);
      return this;
    }
    const key = [group, look.tone, look.color, look.opacity].join();
    if (!this.shapes.has(key)) this.shapes.set(key, { group, look: look as Piece, list: [] });
    this.shapes.get(key)!.list.push(flat);
    if (look.tone !== "glow") this.lines.set(group, [...(this.lines.get(group) ?? []), new THREE.EdgesGeometry(flat, sharp)]);
    return this;
  }

  /** A piece from an asset file. */
  piece(p: Piece) { return this.add(pieceShape(p).applyMatrix4(placement(p)), p, crease(p)); }

  box(tone: Tone, w: number, h: number, l: number, [x, y, f]: P3) { return this.add(new THREE.BoxGeometry(w, h, l).translate(x, y, -f), { tone }); }

  /** A many-sided tube from `f` forward to `f + l`. */
  tube(tone: Tone, r: number, l: number, [x, y, f]: P3, sides = 8, end = r) {
    return this.add(new THREE.CylinderGeometry(end, r, l, sides).rotateY(Math.PI / sides).rotateX(-Math.PI / 2).translate(x, y, -f - l / 2), { tone });
  }

  /**
   * A long folded paper plane: a needle nose, the widest point at `wide`, and a narrower tail.
   * White above and black below, like the head of the enemies. The flat strip on top is at tail height + `thick` + `rise`.
   */
  dart([nose, noseY]: [f: number, y: number], [tail, y]: [f: number, y: number], width: number, wide: number, { thick = 0.009, rise = 0.018, jaw = 0.022, end = 0.28, strip = 0.03 } = {}) {
    const ring = (n: number, m: number, t: number, up: [number, number], from = 0, back = 0): P3[] => {
      const a: P3[] = [[n, noseY + up[0], nose - from], [m, y + up[1], wide], [t, y + up[1], tail + back]];
      return [...a.map(([w, h, f]): P3 => [-w, h, f]), ...a.reverse().map(([w, h, f]): P3 => [w, h, f])];
    };
    const half = width / 2, s = Math.min(strip, width * 0.6) / 2;
    const rim = ring(0.003, half, half * end, [0, 0]), edge = ring(0.003, half, half * end, [thick * 0.5, thick]);
    this.block("shell", rim, edge);
    this.block("shell", edge, ring(0.0015, s, Math.min(s, half * end * 0.9), [thick * 0.5 + rise * 0.25, thick + rise], 0.02, 0.012));
    if (jaw) this.block("ink", ring(0.002, half * 0.5, half * end * 0.6, [-jaw * 0.25, -jaw], (nose - tail) * 0.14, 0.03), ring(0.002, half * 0.95, half * end * 0.95, [0, 0], 0.01, 0.004));
    return this;
  }

  private block(tone: Tone, low: P3[], high: P3[]) { this.add(blockShape(low, high), { tone }, 9); }

  /** The bands that light up with a shot, in order. Each is a mesh of its own, because they change one by one. */
  lights(glow: THREE.Material): THREE.Mesh[] {
    return [...this.lit].sort(([a], [b]) => a - b).map(([, shapes]) => new THREE.Mesh(mergeGeometries(shapes), glow));
  }

  finish<P extends string = "body">(look: Look, parts: P[] = ["body" as P]): Record<P, THREE.Group> {
    const out = {} as Record<P, THREE.Group>;
    for (const part of parts) {
      const g = out[part] = new THREE.Group();
      const [x, y, f] = this.pivots[part] ?? [0, 0, 0];
      g.position.set(this.mirror ? -x : x, y, -f);
      for (const { group, look: p, list } of this.shapes.values()) {
        if (group === part) g.add(new THREE.Mesh(mergeGeometries(list), p.color || p.opacity ? look.special(p) : look.tones[p.tone as Tone]));
      }
      const lines = this.lines.get(part);
      if (lines) g.add(new THREE.LineSegments(mergeGeometries(lines), look.outline));
    }
    return out;
  }
}

export interface Blaster { root: THREE.Group; plates: THREE.Group[]; core: THREE.Mesh; motes: THREE.Mesh[] }

/** What the left hand turns into: three long triangle plates around a core of energy, pointing forward from the wrist. */
export function buildBlaster(look: Look): Blaster {
  const k = new Kit();
  k.tube("dark", 0.03, 0.07, [0, 0, -0.045], 6, 0.038).tube("ink", 0.026, 0.02, [0, 0, 0.025], 6).tube("glow", 0.0395, 0.007, [0, 0, 0.012], 6);
  const root = k.finish(look).body;
  // One below and one on each side, so none of them covers the display on the arm.
  const plates = [Math.PI, Math.PI / 3, -Math.PI / 3].map((turn) => {
    const p = new Kit(), arm = new THREE.Group();
    p.dart([0.17, 0], [-0.03, 0], 0.056, 0.035, { rise: 0.012, thick: 0.007, jaw: 0.01, end: 0.5 }).box("glow", 0.006, 0.004, 0.1, [0, -0.008, 0.07]);
    const plate = p.finish(look).body;
    arm.rotation.z = turn;
    arm.add(plate);
    root.add(arm);
    return plate;
  });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), look.tones.glow);
  // Sparks that are drawn into the core while it charges.
  const motes = Array.from({ length: 9 }, () => new THREE.Mesh(new THREE.OctahedronGeometry(0.01), look.tones.glow));
  root.add(core, ...motes);
  return { root, plates, core, motes };
}

/** A robotic glove and forearm, closed around something at the origin. The file has the left one, and `side` is 1 for the right hand. */
export function buildHand(side: 1 | -1, look: Look): THREE.Group {
  const { arm: { wrist, mount: at }, parts } = PLAYER_FILE, kit = new Kit({ arm: turn(wrist) }, side > 0);
  for (const p of parts) kit.piece(p as Piece);
  const { body, arm } = kit.finish(look, ["body", "arm"]);
  arm.name = "arm";
  body.add(arm);
  if (side < 0) {
    // For the status display: x across the arm, y out of it, z back toward the elbow.
    const mount = new THREE.Group();
    mount.name = "armMount";
    mount.position.set(at.pos[0] - wrist[0], at.pos[1] - wrist[1], at.pos[2] - wrist[2]);
    mount.rotation.set(at.rot[0], at.rot[1], at.rot[2]);
    mount.scale.setScalar(at.scale);
    arm.add(mount);
  }
  return body;
}
