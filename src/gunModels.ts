import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { WeaponId } from "./weapons.ts";

// Gun shapes, built from code. In this file a point is [x, y, f]: right, up and forward from the grip, in metres.
export type P3 = [x: number, y: number, f: number];
export type Tone = "shell" | "gray" | "dark" | "ink" | "trim" | "glow" | "cell";
/** Pieces that move on their own. */
export type Part = "body" | "slide" | "lid" | "mag";

export interface Gun {
  build(k: Kit): void;
  muzzle: P3;
  /** Where sparks of heat leave the gun after a shot. */
  vent: P3;
  /** Clamps along the rails that light up one after another. `at` is the rearmost one. */
  coils: { at: P3; step: number; count: number; size: P3; /** Frames that leave the middle free, instead of solid blocks. */ open?: boolean };
  /** Lit slots on the sides of the receiver, where you see them best: the middle one, and the width across the gun. */
  gills?: { at: P3; width: number };
  /** Height of the line of sight, and how far from your eye the gun is held when aiming. */
  sight: number;
  near: number;
  /** The ammo counter in the cut-off tail of the shell: the middle of its face, its width, and how far its hood runs forward. */
  counter: { at: P3; width: number; nose: number };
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
}

/** The counter's face, as parts of its width: a flat top, wide shoulders and a narrower chin, like the heads of the robots. */
export const COUNTER = {
  outline: [[-0.4, -0.3], [-0.5, -0.1], [-0.37, 0.3], [0.37, 0.3], [0.5, -0.1], [0.4, -0.3]] as [u: number, v: number][],
  /** Turned up toward the eye. */
  lean: 0.22,
};
const plus = ([x, y, f]: P3, back: number): P3 => [x, y + Math.sin(COUNTER.lean) * back, f - Math.cos(COUNTER.lean) * back];
const counterPoint = ([x, y, f]: P3, u: number, v: number, back: number): P3 => plus([x + u, y + v * Math.cos(COUNTER.lean), f + v * Math.sin(COUNTER.lean)], back);

/** Collects simple shapes and joins them, so a whole gun is only a few draw calls. */
export class Kit {
  private shapes = new Map<string, THREE.BufferGeometry[]>();
  private lines = new Map<Part, THREE.BufferGeometry[]>();
  part: Part = "body";
  /** Shapes in a part are stored around its pivot. */
  pivots: Partial<Record<Part, P3>> = {};

  private add(shape: THREE.BufferGeometry, tone: Tone, crease = 28) {
    const [x, y, f] = this.pivots[this.part] ?? [0, 0, 0];
    shape.translate(-x, -y, f);
    const flat = shape.index ? shape.toNonIndexed() : shape;
    if (flat.getAttribute("uv")) flat.deleteAttribute("uv");
    flat.computeVertexNormals();
    const key = `${this.part}/${tone}`;
    this.shapes.set(key, [...(this.shapes.get(key) ?? []), flat]);
    if (tone !== "glow") this.lines.set(this.part, [...(this.lines.get(this.part) ?? []), new THREE.EdgesGeometry(flat, crease)]);
  }

  /** A side outline of [forward, up] points, cut from a plate `width` thick with chamfered edges. */
  plate(tone: Tone, width: number, points: [f: number, y: number][], x = 0, chamfer = 0.006) {
    const c = Math.min(chamfer, width * 0.3);
    const outline = new THREE.Shape(points.map(([f, y]) => new THREE.Vector2(f, y)));
    const g = new THREE.ExtrudeGeometry(outline, { depth: width - 2 * c, bevelEnabled: c > 0, bevelThickness: c, bevelSize: c, bevelOffset: -c, bevelSegments: 1 });
    g.translate(0, 0, -(width - 2 * c) / 2);
    g.rotateY(Math.PI / 2);
    this.add(g.translate(x, 0, 0), tone);
    return this;
  }

  box(tone: Tone, w: number, h: number, l: number, [x, y, f]: P3, pitch = 0, roll = 0) {
    this.add(new THREE.BoxGeometry(w, h, l).rotateX(pitch).rotateZ(roll).translate(x, y, -f), tone);
    return this;
  }

  /** A many-sided tube from `f` forward to `f + l`. */
  tube(tone: Tone, r: number, l: number, [x, y, f]: P3, sides = 8, end = r) {
    this.add(new THREE.CylinderGeometry(end, r, l, sides).rotateY(Math.PI / sides).rotateX(-Math.PI / 2).translate(x, y, -f - l / 2), tone);
    return this;
  }

  /** Joins two outlines of equal length into a closed, flat-sided block. */
  private block(tone: Tone, low: P3[], high: P3[]) {
    const n = low.length, all = [...low, ...high], v: number[] = [];
    const mid = [0, 1, 2].map((i) => all.reduce((sum, p) => sum + p[i], 0) / all.length);
    const face = (...t: P3[]) => {
      const [p, q, r] = t, u = q.map((c, i) => c - p[i]), w = r.map((c, i) => c - p[i]);
      const out = (u[1] * w[2] - u[2] * w[1]) * (p[0] - mid[0]) + (u[2] * w[0] - u[0] * w[2]) * (p[1] - mid[1]) + (u[0] * w[1] - u[1] * w[0]) * (p[2] - mid[2]);
      // Forward is -z on screen, which turns every face around once more.
      for (const [x, y, f] of out > 0 ? [p, r, q] : t) v.push(x, y, -f);
    };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face(low[i], low[j], high[j]);
      face(low[i], high[j], high[i]);
      if (i > 0 && j > 0) { face(high[0], high[i], high[j]); face(low[0], low[i], low[j]); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    this.add(g, tone, 9);
  }

  /**
   * A long folded paper plane: a needle nose, the widest point at `wide`, and a narrower tail.
   * White above and black below, like the head of the enemies. The flat strip on top is at tail height + `thick` + `rise`.
   */
  dart([nose, noseY]: [f: number, y: number], [tail, y]: [f: number, y: number], width: number, wide: number, { thick = 0.009, rise = 0.018, jaw = 0.022, end = 0.28, strip = 0.03, x = 0, tone = "shell" as Tone } = {}) {
    const ring = (n: number, m: number, t: number, up: [number, number], from = 0, back = 0): P3[] => {
      const a: P3[] = [[n, noseY + up[0], nose - from], [m, y + up[1], wide], [t, y + up[1], tail + back]];
      return [...a.map(([w, h, f]): P3 => [x - w, h, f]), ...a.reverse().map(([w, h, f]): P3 => [x + w, h, f])];
    };
    const half = width / 2, s = Math.min(strip, width * 0.6) / 2;
    const rim = ring(0.003, half, half * end, [0, 0]), edge = ring(0.003, half, half * end, [thick * 0.5, thick]);
    this.block(tone, rim, edge);
    this.block(tone, edge, ring(0.0015, s, Math.min(s, half * end * 0.9), [thick * 0.5 + rise * 0.25, thick + rise], 0.02, 0.012));
    if (jaw) this.block("ink", ring(0.002, half * 0.5, half * end * 0.6, [-jaw * 0.25, -jaw], (nose - tail) * 0.14, 0.03), ring(0.002, half * 0.95, half * end * 0.95, [0, 0], 0.01, 0.004));
    return this;
  }

  /** Dark clamps around the rails. The lit bands on them are separate, because they change with every shot. */
  clamps({ at: [x, y, f], step, count, size: [w, h, l], open }: Gun["coils"]) {
    for (let i = 0; i < count; i++) {
      const at = f + i * step;
      if (!open) this.box("ink", w, h, l, [x, y, at]);
      else for (const s of [-1, 1]) this.box("ink", w, 0.006, l, [x, y + s * (h / 2 - 0.003), at]).box("ink", 0.005, h, l, [x + s * (w / 2 - 0.0025), y, at]);
    }
    return this;
  }

  /** The open tail of a dart, with a recessed face for the ammo counter that looks back at the player. */
  counter({ at, width, nose }: Gun["counter"]) {
    const ring = (size: number, back: number): P3[] => COUNTER.outline.map(([u, v]) => counterPoint(at, u * width * size, v * width * size, back));
    const outer = ring(1, 0), inner = ring(0.91, 0), n = outer.length;
    // The hood closes to a flat edge on the deck in front.
    this.block("shell", outer, COUNTER.outline.map(([u, v]): P3 => [at[0] + u * width * 0.45, at[1] + v * width * 0.12, at[2] + nose]));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, lip = (k: number) => (COUNTER.outline[k][1] > 0.2 ? 0.02 : 0.009);
      const back = (ends: P3[], a: number, b: number): P3[] => [ends[a], ends[b], plus(ends[b], lip(b)), plus(ends[a], lip(a))];
      this.block(i === n - 1 ? "ink" : "shell", back(outer, i, j), back(inner, i, j));
    }
    return this;
  }

  /** Two flat rails with a line of light between them, ending in a fork. It takes the place of a barrel. */
  rails(from: number, to: number, y: number, { gap = 0.009, w = 0.016, h = 0.009, tip = 0.06, x = 0, top = "ink" as Tone, low = "gray" as Tone } = {}) {
    const l = to - from, mid = (from + to) / 2, up = y + gap / 2, down = y - gap / 2;
    this.box(top, w, h, l, [x, up + h / 2, mid]).plate(top, w, [[to, up], [to, up + h], [to + tip, up + h * 0.35], [to + tip, up]], x, 0.001);
    this.box("glow", w * 0.4, gap, l * 0.98, [x, y, mid]);
    this.box(low, w, h, l, [x, down - h / 2, mid]).plate(low, w, [[to, down], [to + tip, down], [to + tip, down - h * 0.35], [to, down - h]], x, 0.001);
    return this;
  }

  /** The barrel of a railgun: a heavy rail on top and one below, with open air between them and light along their inner faces. */
  twinRails(from: number, to: number, y: number, { gap = 0.036, w = 0.026, h = 0.022, tip = 0.025 } = {}) {
    for (const [side, tone] of [[1, "shell"], [-1, "ink"]] as const) {
      const inner = y + side * gap / 2, outer = inner + side * h;
      this.plate(tone, w, [[from, inner], [from, outer], [to, outer], [to + tip, inner + side * h * 0.6], [to + tip, inner]], 0, 0.002);
      // The light stops before the open end.
      this.box("glow", w * 0.45, 0.003, (to - from) * 0.78, [0, inner - side * 0.001, from + (to - from) * 0.39]);
    }
    return this;
  }

  /** An energy cell: a dark frame around a window of light. Points are [forward, up], clockwise from the top at the back. */
  cell(width: number, [a, b, c, d]: [f: number, y: number][], bands = 2) {
    const at = (u: number, v: number): [number, number] => [0, 1].map((i) => (a[i] * (1 - u) + b[i] * u) * (1 - v) + (d[i] * (1 - u) + c[i] * u) * v) as [number, number];
    this.plate("dark", width, [a, b, c, d]);
    for (let i = 0; i < bands; i++) {
      const lo = 0.3 + (i * 0.58) / bands, hi = lo + 0.5 / bands;
      this.plate("glow", width + 0.004, [at(0.2, lo), at(0.8, lo), at(0.8, hi), at(0.2, hi)], 0, 0.001);
    }
    return this;
  }

  /** A straight bar between two points. */
  bar(tone: Tone, size: number, a: P3, b: P3, wide = size) {
    const from = new THREE.Vector3(a[0], a[1], -a[2]), to = new THREE.Vector3(b[0], b[1], -b[2]), d = to.clone().sub(from);
    const g = new THREE.BoxGeometry(wide, size, d.length());
    // `size` is up and down for bars along the gun, and front to back for bars across it.
    const z = d.clone().normalize(), up = Math.abs(z.z) > 0.2 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const x = up.cross(z).normalize();
    g.applyMatrix4(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
    const c = from.add(to).multiplyScalar(0.5);
    this.add(g.translate(c.x, c.y, c.z), tone);
    return this;
  }

  /** An open frame: two rails that close toward the front, with a zigzag of bars between them. */
  frame([f0, top0, low0]: P3, [f1, top1, low1]: P3, bays: number, size = 0.011, x = 0) {
    const at = (k: number, top: boolean): P3 => [x, top ? top0 + (top1 - top0) * k : low0 + (low1 - low0) * k, f0 + (f1 - f0) * k];
    this.bar("ink", size, at(0, true), at(1, true)).bar("gray", size, at(0, false), at(1, false));
    for (let i = 0; i < bays; i++) {
      const k = i / bays, m = (i + 0.5) / bays, e = (i + 1) / bays;
      this.bar("gray", size * 0.7, at(k, false), at(m, true)).bar("ink", size * 0.7, at(m, true), at(e, false));
    }
    return this;
  }

  /** An open triangular stock from the receiver at `f` back to `end`. */
  stock(f: number, end: number, top = 0.01, low = -0.035, drop = -0.115) {
    this.bar("ink", 0.013, [0, top, f], [0, top - 0.004, end], 0.018).bar("gray", 0.012, [0, low, f], [0, drop, end + 0.012], 0.016);
    this.bar("gray", 0.009, [0, top, f - (f - end) * 0.45], [0, drop + 0.012, end + 0.02]);
    return this.plate("ink", 0.03, [[end + 0.012, top + 0.012], [end - 0.012, top + 0.004], [end - 0.004, drop - 0.012], [end + 0.016, drop - 0.006]]);
  }

  /** A thin triangle to look through, with a dot in it. */
  reflex([x, y, f]: P3, size = 0.05) {
    const low = y - size * 0.36, l: P3 = [x - size * 0.6, low, f], r: P3 = [x + size * 0.6, low, f], top: P3 = [x, y + size * 0.62, f];
    this.bar("ink", 0.024, l, top, 0.004).bar("ink", 0.024, r, top, 0.004).box("ink", size * 1.24, 0.004, 0.03, [x, low, f]);
    this.box("dark", 0.014, 0.03, 0.05, [x, low - 0.016, f]);
    return this.box("glow", 0.0035, 0.0035, 0.001, [x, y, f]);
  }

  grip(f = 0) {
    this.plate("ink", 0.034, [[f + 0.028, -0.03], [f - 0.03, -0.03], [f - 0.075, -0.165], [f - 0.03, -0.175]]);
    return this.plate("gray", 0.039, [[f + 0.004, -0.05], [f - 0.02, -0.05], [f - 0.055, -0.145], [f - 0.042, -0.148]]);
  }

  guard(f = 0.075) {
    return this.bar("ink", 0.006, [0, -0.034, f + 0.05], [0, -0.09, f + 0.005], 0.011).bar("ink", 0.006, [0, -0.09, f + 0.005], [0, -0.085, f - 0.06], 0.011)
      .box("gray", 0.008, 0.03, 0.007, [0, -0.055, f - 0.005], 0.3);
  }

  finish(tones: Record<Tone, THREE.Material>, outline: THREE.Material): Record<Part, THREE.Group> {
    const out = {} as Record<Part, THREE.Group>;
    for (const part of ["body", "slide", "lid", "mag"] as const) {
      const g = out[part] = new THREE.Group();
      const [x, y, f] = this.pivots[part] ?? [0, 0, 0];
      g.position.set(x, y, -f);
      for (const [key, shapes] of this.shapes) {
        const [p, tone] = key.split("/") as [Part, Tone];
        if (p === part) g.add(new THREE.Mesh(mergeGeometries(shapes), tones[tone]));
      }
      const lines = this.lines.get(part);
      if (lines) g.add(new THREE.LineSegments(mergeGeometries(lines), outline));
    }
    return out;
  }
}

const REST = { pitch: 0.32, yaw: 0.1, roll: 0.5, move: [-0.05, 0.06, -0.02] as P3 };

/** A low cheek rest behind the counter. */
const REST_DART = { rise: 0.006, thick: 0.005, jaw: 0, end: 0.5, strip: 0.02 };

export const GUNS: Record<WeaponId, Gun> = {
  // Auto rifle: one long dart from the stock to the muzzle.
  joyeuse: {
    build(k) {
      k.dart([0.6, 0.02], [-0.02, 0.03], 0.09, 0.08, { end: 0.86 }).dart([-0.03, 0.014], [-0.33, 0.018], 0.05, -0.12, REST_DART);
      k.plate("dark", 0.034, [[-0.13, 0.02], [0.2, 0.02], [0.38, -0.02], [0.17, -0.038], [-0.1, -0.036]]).stock(-0.1, -0.4);
      k.rails(0.18, 0.56, -0.006).box("trim", 0.037, 0.006, 0.2, [0, 0.0, 0.05]).reflex([0, 0.098, 0.05]).grip().guard();
      k.part = "mag";
      k.cell(0.03, [[0.1, -0.02], [0.168, -0.02], [0.196, -0.15], [0.136, -0.156]], 3);
      k.part = "slide";
      k.box("gray", 0.026, 0.01, 0.03, [-0.03, 0.01, 0.12]);
    },
    muzzle: [0, -0.006, 0.62], vent: [0.02, 0.03, 0.14], coils: { at: [0, -0.006, 0.25], step: 0.085, count: 4, size: [0.026, 0.036, 0.022] }, gills: { at: [0, -0.018, -0.045], width: 0.038 }, sight: 0.098, near: 0.46,
    counter: { at: [0, 0.049, -0.03], width: 0.088, nose: 0.13 },
    right: [0, -0.1, -0.02], left: [0, -0.045, 0.34], elbow: 0.1,
    mag: { hold: [0, -0.15, 0.17], from: [-0.05, -0.36, -0.05], drops: true },
    slide: { hold: [-0.07, 0.02, 0.12], travel: 0.08, hand: "left", kicks: 0.035 }, tilt: REST,
  },

  // Hand cannon: a heavy revolver.
  tizona: {
    build(k) {
      k.pivots = { lid: [-0.045, -0.03, 0.09] };
      k.dart([0.5, 0.04], [-0.035, 0.034], 0.07, 0.05, { rise: 0.016, jaw: 0, end: 0.9 });
      k.plate("ink", 0.028, [[-0.06, 0.018], [-0.03, 0.03], [0.47, 0.04], [0.42, 0.026], [0.14, 0.024], [0.03, 0.028], [0.02, -0.034], [-0.06, -0.03]]);
      k.plate("dark", 0.03, [[0.02, -0.036], [0.155, -0.036], [0.155, 0.03], [0.175, 0.03], [0.175, -0.05], [0.02, -0.05]]);
      k.rails(0.17, 0.42, 0.008, { tip: 0.05 }).plate("dark", 0.026, [[0.17, -0.004], [0.3, -0.006], [0.2, -0.036], [0.17, -0.04]]);
      k.plate("ink", 0.004, [[0.36, 0.05], [0.42, 0.05], [0.37, 0.076]]).box("glow", 0.0045, 0.006, 0.002, [0, 0.074, 0.364]);
      k.box("ink", 0.01, 0.016, 0.012, [-0.012, 0.067, -0.03]).box("ink", 0.01, 0.016, 0.012, [0.012, 0.067, -0.03]);
      k.plate("ink", 0.036, [[0.03, -0.02], [-0.055, -0.01], [-0.085, -0.08], [-0.12, -0.17], [-0.07, -0.185], [-0.025, -0.1]]);
      k.plate("gray", 0.041, [[-0.02, -0.05], [-0.05, -0.05], [-0.095, -0.15], [-0.075, -0.155]]).guard(0.07);
      k.bar("ink", 0.01, [-0.045, -0.03, 0.158], [-0.008, -0.044, 0.158], 0.01);
      k.part = "slide"; // the hammer
      k.box("gray", 0.012, 0.034, 0.012, [0, 0.01, -0.075], -0.5);
      k.part = "lid"; // the cylinder
      k.tube("dark", 0.034, 0.115, [0, 0, 0.03], 6).tube("ink", 0.007, 0.16, [0, 0, 0.02], 6);
      k.bar("ink", 0.01, [0, 0, 0.158], [-0.045, -0.03, 0.158], 0.01); // the arm it swings on
      for (let i = 0; i < 6; i++) k.box("glow", 0.012, 0.004, 0.075, [Math.sin(i * 1.047) * 0.0305, Math.cos(i * 1.047) * 0.0305, 0.09], 0, -i * 1.047);
      k.part = "mag"; // six rounds on a loader
      for (let i = 0; i < 6; i++) k.tube("cell", 0.0075, 0.03, [Math.sin(i * 1.047 + 0.52) * 0.021, Math.cos(i * 1.047 + 0.52) * 0.021, 0.002], 6);
      k.tube("ink", 0.024, 0.008, [0, 0, -0.008], 6);
    },
    muzzle: [0, 0.008, 0.48], vent: [0.02, 0.05, 0.1], coils: { at: [0, 0.008, 0.235], step: 0.07, count: 3, size: [0.026, 0.034, 0.02] }, sight: 0.076, near: 0.5,
    counter: { at: [0, 0.044, -0.045], width: 0.07, nose: 0.1 },
    right: [0, -0.1, -0.055], left: [0, -0.06, 0.2], elbow: 0.34,
    mag: { hold: [-0.075, -0.012, -0.03], from: [-0.05, -0.2, -0.2], drops: true },
    lid: { pivot: [-0.045, -0.03, 0.09], axis: "z", open: 1.5 },
    tilt: { pitch: 0.55, yaw: -0.18, roll: -0.12, move: [-0.08, 0.05, -0.04] },
  },

  // Pulse rifle: two darts in a line, with the magazine behind the grip.
  colada: {
    build(k) {
      k.dart([0.68, 0.012], [0.01, 0.03], 0.09, 0.13, { rise: 0.014, end: 0.86 }).dart([0.0, 0.016], [-0.4, 0.016], 0.07, -0.16, { ...REST_DART, rise: 0.01 });
      k.plate("dark", 0.034, [[-0.34, 0.016], [0.18, 0.016], [0.4, -0.02], [0.14, -0.036], [-0.1, -0.034], [-0.24, -0.04]]);
      k.bar("gray", 0.012, [0, -0.034, -0.22], [0, -0.105, -0.37], 0.016).plate("ink", 0.03, [[-0.365, 0.03], [-0.385, 0.024], [-0.38, -0.12], [-0.36, -0.115]]);
      k.rails(0.18, 0.64, -0.01, { tip: 0.08 }).box("trim", 0.037, 0.006, 0.16, [0, -0.008, 0.04]);
      k.reflex([0, 0.108, 0.1]).grip(0.03).guard(0.105);
      k.part = "mag";
      k.cell(0.032, [[-0.21, -0.03], [-0.13, -0.02], [-0.11, -0.15], [-0.17, -0.165]], 3);
      k.part = "slide";
      k.box("gray", 0.024, 0.01, 0.034, [-0.028, 0.008, 0.13]);
    },
    muzzle: [0, -0.01, 0.72], vent: [0.02, 0.03, -0.02], coils: { at: [0, -0.01, 0.26], step: 0.12, count: 3, size: [0.028, 0.038, 0.04] }, gills: { at: [0, -0.016, -0.03], width: 0.038 }, sight: 0.108, near: 0.5,
    counter: { at: [0, 0.052, 0], width: 0.088, nose: 0.12 },
    right: [0, -0.1, 0.01], left: [0, -0.045, 0.35], elbow: 0.12,
    mag: { hold: [0, -0.15, -0.14], from: [-0.05, -0.34, 0.02], drops: true },
    slide: { hold: [-0.065, 0.025, 0.13], travel: 0.09, hand: "left", kicks: 0.03 },
    tilt: { pitch: 0.4, yaw: -0.1, roll: 0.95, move: [-0.1, 0.13, 0.16] },
  },

  // SMG: one short, wide dart.
  curtana: {
    build(k) {
      k.dart([0.33, 0.018], [-0.02, 0.024], 0.092, 0.06, { rise: 0.02, end: 0.86 });
      k.plate("dark", 0.034, [[-0.12, 0.014], [0.2, 0.014], [0.25, -0.012], [0.18, -0.036], [-0.09, -0.036]]);
      k.rails(0.17, 0.32, -0.004, { tip: 0.045, w: 0.02 }).box("trim", 0.037, 0.006, 0.12, [0, -0.004, 0.04]);
      k.bar("gray", 0.009, [-0.02, 0.006, -0.1], [-0.02, 0.006, -0.28]).bar("gray", 0.009, [0.02, 0.006, -0.1], [0.02, 0.006, -0.28]).bar("ink", 0.01, [0, 0.012, -0.285], [0, -0.075, -0.275], 0.05);
      k.reflex([0, 0.09, 0.05]).grip().guard(0.07);
      k.plate("ink", 0.022, [[0.18, -0.03], [0.235, -0.014], [0.26, -0.095], [0.235, -0.105]]);
      k.part = "mag";
      k.cell(0.028, [[0.1, -0.02], [0.145, -0.02], [0.17, -0.185], [0.132, -0.19]], 4);
      k.part = "slide";
      k.box("gray", 0.05, 0.01, 0.022, [-0.035, 0.008, 0.13]);
    },
    muzzle: [0, -0.004, 0.37], vent: [0.02, 0.03, 0.08], coils: { at: [0, -0.004, 0.255], step: 0.032, count: 3, size: [0.03, 0.034, 0.014] }, gills: { at: [0, -0.018, -0.045], width: 0.038 }, sight: 0.09, near: 0.4,
    counter: { at: [0, 0.046, -0.03], width: 0.086, nose: 0.1 },
    right: [0, -0.1, -0.02], left: [0, -0.07, 0.235], elbow: 0.34,
    mag: { hold: [0, -0.17, 0.14], from: [-0.05, -0.34, -0.04], drops: true },
    slide: { hold: [-0.02, 0.07, 0.13], travel: 0.07, hand: "left", kicks: 0.03 },
    tilt: { pitch: 0.38, yaw: 0.12, roll: 0.55, move: [-0.04, 0.08, 0] },
  },

  // Pump shotgun: a dart for each barrel.
  durendal: {
    build(k) {
      for (const x of [-0.031, 0.031]) k.dart([0.66, 0.036], [-0.02, 0.03], 0.058, 0.12, { rise: 0.014, x, strip: 0.012, jaw: 0.014 });
      k.dart([0.16, 0.034], [-0.03, 0.03], 0.092, 0.04, { rise: 0.02, end: 0.9 }).dart([-0.04, 0.014], [-0.33, 0.018], 0.05, -0.12, REST_DART);
      k.plate("dark", 0.04, [[-0.13, 0.02], [0.2, 0.02], [0.2, -0.036], [-0.1, -0.036]]).stock(-0.1, -0.4);
      // One wide mouth, for a fan of plasma.
      k.rails(0.2, 0.62, 0.01, { w: 0.056, gap: 0.012, tip: 0.055 }).box("ink", 0.012, 0.008, 0.34, [0, -0.02, 0.36]);
      k.box("ink", 0.005, 0.05, 0.012, [0, 0.058, 0.61]).box("glow", 0.005, 0.005, 0.002, [0, 0.085, 0.603]).box("trim", 0.043, 0.006, 0.18, [0, -0.002, 0.05]);
      k.box("glow", 0.028, 0.004, 0.09, [0, -0.037, 0.1]).grip().guard();
      k.part = "slide"; // the pump
      k.plate("dark", 0.046, [[0.26, -0.008], [0.48, -0.008], [0.45, -0.04], [0.28, -0.046]]);
      for (const f of [0.31, 0.35, 0.39, 0.43]) k.box("gray", 0.05, 0.02, 0.009, [0, -0.026, f], 0.4);
    },
    muzzle: [0, 0.01, 0.66], vent: [0.03, 0.03, 0.14], coils: { at: [0, 0.01, 0.51], step: 0.045, count: 3, size: [0.068, 0.036, 0.018] }, gills: { at: [0, -0.018, -0.045], width: 0.044 }, sight: 0.087, near: 0.5,
    counter: { at: [0, 0.047, -0.04], width: 0.09, nose: 0.12 },
    right: [0, -0.1, -0.02], left: [0, -0.052, 0.37], elbow: 0.1,
    slide: { hold: [0, -0.052, 0.37], travel: 0.11, hand: "left", kicks: 0 },
    tilt: { pitch: 0.42, yaw: 0.05, roll: 0.95, move: [-0.07, 0.1, 0.02] },
  },

  // Bolt-action sniper rifle: the longest dart.
  hauteclere: {
    build(k) {
      // A white shroud over the rear half, and two rails that run far out of it, one above the other with open air between.
      k.dart([0.42, 0.03], [-0.05, 0.028], 0.082, 0.06, { rise: 0.016, end: 0.88 }).dart([-0.06, 0.012], [-0.36, 0.018], 0.05, -0.14, REST_DART);
      k.plate("dark", 0.034, [[-0.13, 0.018], [0.24, 0.018], [0.21, -0.036], [-0.1, -0.036]]).stock(-0.1, -0.44, 0.012, -0.034, -0.12);
      k.twinRails(0.2, 0.97, -0.006).box("trim", 0.037, 0.006, 0.2, [0, -0.004, 0.06]);
      // The scope is a small dart of its own, on two bars.
      k.dart([-0.11, 0.09], [0.2, 0.09], 0.05, 0.13, { rise: 0.02, thick: 0.006, jaw: 0.02, end: 0.8, strip: 0.02 }).bar("gray", 0.009, [0, 0.055, 0.0], [0, 0.078, 0.02], 0.014).bar("gray", 0.009, [0, 0.055, 0.13], [0, 0.078, 0.11], 0.014);
      k.tube("glow", 0.016, 0.002, [0, 0.093, 0.2005], 3).grip().guard();
      k.part = "mag"; // the power cell
      k.cell(0.042, [[0.09, -0.024], [0.2, -0.024], [0.2, -0.1], [0.1, -0.1]], 2);
    },
    muzzle: [0, -0.006, 1.0], vent: [0, -0.006, 0.5], coils: { at: [0, -0.006, 0.46], step: 0.145, count: 4, size: [0.04, 0.092, 0.022], open: true }, gills: { at: [0, -0.018, -0.05], width: 0.038 }, sight: 0.095, near: 0.4,
    counter: { at: [0, 0.042, -0.06], width: 0.08, nose: 0.14 },
    right: [0, -0.1, -0.02], left: [0, -0.045, 0.32], elbow: 0.1,
    mag: { hold: [0, -0.1, 0.15], from: [-0.05, -0.34, -0.05], drops: true },
    tilt: { pitch: 0.25, yaw: 0.12, roll: 0.42, move: [-0.05, 0.05, -0.02] },
  },

  // Grenade launcher with a triangular cassette.
  almace: {
    build(k) {
      k.pivots = { lid: [0, 0.056, 0.2], mag: [0, -0.02, 0.12] };
      k.dart([0.52, 0.05], [0.2, 0.05], 0.086, 0.27, { rise: 0.014, end: 0.7 }).dart([-0.04, 0.014], [-0.32, 0.018], 0.054, -0.12, REST_DART);
      k.plate("dark", 0.034, [[-0.13, 0.02], [0.03, 0.03], [0.03, -0.036], [-0.1, -0.036]]).stock(-0.1, -0.36, 0.01, -0.034, -0.1);
      // Two rails carry the triangular cassette, and a three-sided barrel runs under the front dart.
      for (const x of [-0.036, 0.036]) k.bar("ink", 0.009, [x, -0.066, 0.0], [x, -0.05, 0.28]).bar("gray", 0.008, [x, -0.05, 0.28], [x * 0.5, 0.03, 0.42]);
      k.bar("gray", 0.01, [0, -0.034, 0.01], [0, -0.068, 0.01], 0.07).plate("dark", 0.05, [[0.205, 0.05], [0.24, 0.05], [0.26, -0.05], [0.215, -0.055]]);
      k.tube("ink", 0.032, 0.24, [0, 0.012, 0.24], 3).tube("glow", 0.026, 0.006, [0, 0.012, 0.478], 3).box("trim", 0.037, 0.006, 0.1, [0, 0.0, -0.05]);
      k.plate("ink", 0.004, [[0.27, 0.07], [0.33, 0.068], [0.29, 0.098]]).box("glow", 0.005, 0.005, 0.002, [0, 0.094, 0.283]);
      k.bar("ink", 0.018, [0, -0.05, 0.32], [0, -0.115, 0.34], 0.022).grip().guard(0.07);
      k.part = "lid";
      k.dart([0.21, 0.052], [0.03, 0.054], 0.07, 0.09, { rise: 0.01, thick: 0.006, jaw: 0, end: 0.8 });
      k.part = "mag"; // the cassette
      k.tube("dark", 0.062, 0.15, [0, -0.012, 0.045], 3);
      for (let i = 0; i < 3; i++) k.tube("cell", 0.014, 0.012, [Math.sin(i * 2.094 + 1.047) * -0.028, -0.012 + Math.cos(i * 2.094 + 1.047) * -0.028, 0.036], 6);
      for (const f of [0.075, 0.115, 0.155]) k.tube("glow", 0.0635, 0.014, [0, -0.012, f], 3);
    },
    muzzle: [0, 0.008, 0.5], vent: [0.03, 0.05, 0.22], coils: { at: [0, 0.016, 0.3], step: 0.07, count: 3, size: [0.062, 0.05, 0.022] }, gills: { at: [0, -0.018, -0.06], width: 0.038 }, sight: 0.094, near: 0.5,
    counter: { at: [0, 0.047, -0.04], width: 0.09, nose: 0.11 },
    right: [0, -0.1, -0.02], left: [0, -0.088, 0.33], elbow: 0.26,
    mag: { hold: [-0.06, -0.07, 0.12], from: [-0.24, -0.28, 0], drops: true },
    lid: { pivot: [0, 0.056, 0.2], axis: "x", open: 1.1 },
    tilt: { pitch: 0.35, yaw: 0.12, roll: 0.35, move: [-0.07, 0.08, -0.02] },
  },

  // Rocket launcher, loaded from the front.
  balmung: {
    build(k) {
      k.pivots = { lid: [0, 0.07, 0.36] };
      k.dart([0.34, 0.066], [-0.05, 0.058], 0.106, 0.04, { rise: 0.024, jaw: 0.012, end: 0.88 }).dart([-0.06, 0.05], [-0.34, 0.048], 0.084, -0.14, REST_DART);
      // An open cage of thin rails holds the rocket.
      for (const x of [-0.04, 0.04]) k.frame([-0.3, 0.05, -0.02], [0.36, 0.056, -0.012], 3, 0.011, x);
      k.box("ink", 0.088, 0.008, 0.012, [0, -0.02, -0.3]).box("ink", 0.088, 0.008, 0.012, [0, -0.012, 0.36]).box("gray", 0.088, 0.008, 0.012, [0, -0.016, 0.03]);
      k.plate("dark", 0.05, [[-0.26, 0.05], [-0.36, 0.06], [-0.4, 0.03], [-0.36, -0.02], [-0.26, -0.012]]).tube("glow", 0.018, 0.002, [0, 0.022, -0.4], 3);
      k.reflex([0, 0.128, 0.06], 0.056).box("trim", 0.008, 0.008, 0.14, [-0.047, 0.018, 0.24]).box("trim", 0.008, 0.008, 0.14, [0.047, 0.018, 0.24]);
      k.bar("ink", 0.018, [0, -0.016, 0.18], [0, -0.115, 0.205], 0.022).plate("dark", 0.034, [[-0.08, -0.014], [0.12, -0.014], [0.09, -0.04], [-0.05, -0.04]]).grip().guard();
      k.part = "lid";
      k.dart([0.42, 0.062], [0.33, 0.068], 0.06, 0.35, { rise: 0.008, thick: 0.006, jaw: 0 });
      k.part = "mag"; // the rocket is a dart too
      k.box("glow", 0.026, 0.022, 0.33, [0, 0.018, 0.16]).dart([0.5, 0.018], [0.27, 0.014], 0.06, 0.33, { rise: 0.016, jaw: 0.018 }); for (const f of [0.01, 0.09, 0.17, 0.25, 0.32]) k.box("dark", 0.036, 0.032, 0.022, [0, 0.018, f]);
      k.plate("gray", 0.004, [[0.0, 0.03], [0.09, 0.03], [0.0, 0.05]]).box("gray", 0.066, 0.004, 0.06, [0, 0.018, 0.03]);
    },
    muzzle: [0, 0.02, 0.42], vent: [0, 0.02, -0.38], coils: { at: [0, -0.02, -0.2], step: 0.14, count: 4, size: [0.1, 0.014, 0.03] }, gills: { at: [0, -0.027, 0.0], width: 0.038 }, sight: 0.128, near: 0.5,
    counter: { at: [0, 0.078, -0.06], width: 0.1, nose: 0.14 },
    right: [0, -0.1, -0.02], left: [-0.07, -0.05, 0.2], elbow: 0.34,
    mag: { hold: [0, -0.03, 0.34], from: [-0.06, -0.1, 0.34], drops: false },
    lid: { pivot: [0, 0.07, 0.36], axis: "x", open: 0.9 },
    tilt: { pitch: 0.2, yaw: 0.62, roll: -0.1, move: [-0.02, 0.02, -0.16] },
  },

  // Heavy machine gun: three thin barrels, a feed cover and an ammo box.
  hrunting: {
    build(k) {
      k.pivots = { lid: [0, 0.052, 0.2] };
      k.dart([0.66, 0.03], [0.2, 0.034], 0.1, 0.27, { rise: 0.016, end: 0.8 });
      for (const x of [-0.058, 0.058]) k.dart([0.5, -0.004], [-0.16, 0.006], 0.05, 0.06, { rise: 0.01, thick: 0.007, jaw: 0.012, x, strip: 0.01 });
      k.plate("dark", 0.056, [[-0.17, 0.01], [-0.06, 0.014], [-0.04, 0.036], [0.24, 0.04], [0.22, -0.046], [-0.13, -0.046]]).stock(-0.13, -0.38, 0.016, -0.036, -0.11);
      // Three thin barrels in a triangle.
      for (const [x, y] of [[-0.016, -0.01], [0.016, -0.01], [0, 0.017]]) k.box("ink", 0.011, 0.011, 0.5, [x, y, 0.47]);
      k.box("glow", 0.012, 0.012, 0.49, [0, -0.001, 0.47]);
      for (const f of [0.34, 0.46, 0.58]) k.tube("gray", 0.036, 0.01, [0, 0, f], 3);
      k.tube("gray", 0.036, 0.03, [0, 0, 0.7], 3).plate("dark", 0.03, [[0.22, -0.024], [0.46, -0.024], [0.4, -0.036], [0.24, -0.046]]).box("trim", 0.058, 0.006, 0.2, [0, -0.02, 0.03]);
      k.plate("ink", 0.004, [[0.5, 0.045], [0.58, 0.042], [0.52, 0.084]]).box("glow", 0.005, 0.005, 0.002, [0, 0.08, 0.512]);
      k.grip().guard().bar("ink", 0.016, [0, -0.02, 0.4], [-0.13, -0.02, 0.4], 0.02).bar("gray", 0.02, [-0.13, 0.0, 0.4], [-0.13, -0.1, 0.4], 0.02); // a handle on the side
      k.part = "lid"; // the feed cover
      k.dart([0.2, 0.04], [-0.045, 0.036], 0.092, 0.05, { rise: 0.018, thick: 0.008, jaw: 0, end: 0.9 });
      k.part = "mag"; // the ammo box and its belt
      k.plate("dark", 0.07, [[0.06, -0.03], [0.2, -0.03], [0.17, -0.15], [0.09, -0.15]], -0.075);
      for (const [y, l] of [[-0.06, 0.09], [-0.085, 0.076], [-0.11, 0.062]]) k.box("glow", 0.074, 0.012, l, [-0.075, y, 0.13]);
      for (let i = 0; i < 4; i++) k.tube("cell", 0.007, 0.06, [-0.095 + i * 0.022, -0.006 + i * 0.014, 0.1], 6);
      k.part = "slide";
      k.box("gray", 0.05, 0.012, 0.02, [0.05, 0.022, 0.09]);
    },
    muzzle: [0, 0, 0.75], vent: [0.055, -0.01, 0.06], coils: { at: [0, 0, 0.29], step: 0.1, count: 4, size: [0.05, 0.05, 0.02] }, gills: { at: [0, -0.03, -0.05], width: 0.06 }, sight: 0.08, near: 0.52,
    counter: { at: [0, 0.046, -0.06], width: 0.088, nose: 0.04 },
    right: [0, -0.1, -0.02], left: [-0.13, -0.045, 0.4], elbow: 0.4,
    mag: { hold: [-0.09, -0.15, 0.13], from: [-0.2, -0.3, -0.04], drops: true },
    slide: { hold: [0.085, -0.01, 0.09], travel: 0.1, hand: "right", kicks: 0.03 },
    lid: { pivot: [0, 0.052, 0.2], axis: "x", open: 1.15 },
    tilt: { pitch: 0.16, yaw: 0.2, roll: -0.32, move: [-0.06, 0.05, -0.05] },
  },
};

export interface Blaster { root: THREE.Group; plates: THREE.Group[]; core: THREE.Mesh; motes: THREE.Mesh[] }

/** What the left hand turns into: three long triangle plates around a core of energy, pointing forward from the wrist. */
export function buildBlaster(tones: Record<Tone, THREE.Material>, outline: THREE.Material): Blaster {
  const k = new Kit();
  k.tube("dark", 0.03, 0.07, [0, 0, -0.045], 6, 0.038).tube("ink", 0.026, 0.02, [0, 0, 0.025], 6).tube("glow", 0.0395, 0.007, [0, 0, 0.012], 6);
  const root = k.finish(tones, outline).body;
  // One below and one on each side, so none of them covers the display on the arm.
  const plates = [Math.PI, Math.PI / 3, -Math.PI / 3].map((turn) => {
    const p = new Kit(), arm = new THREE.Group();
    p.dart([0.17, 0], [-0.03, 0], 0.056, 0.035, { rise: 0.012, thick: 0.007, jaw: 0.01, end: 0.5 }).box("glow", 0.006, 0.004, 0.1, [0, -0.008, 0.07]);
    const plate = p.finish(tones, outline).body;
    arm.rotation.z = turn;
    arm.add(plate);
    root.add(arm);
    return plate;
  });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), tones.glow);
  // Sparks that are drawn into the core while it charges.
  const motes = Array.from({ length: 9 }, () => new THREE.Mesh(new THREE.OctahedronGeometry(0.01), tones.glow));
  root.add(core, ...motes);
  return { root, plates, core, motes };
}

/** A robotic glove and forearm, closed around something at the origin. `side` is 1 for the right hand. */
export function buildHand(side: 1 | -1, tones: Record<Tone, THREE.Material>, outline: THREE.Material): THREE.Group {
  const k = new Kit(), s = side;
  // Fingers wrap from the outside, so the palm sits on the side of its own arm.
  k.box("shell", 0.026, 0.078, 0.07, [s * 0.036, -0.002, -0.012], 0, s * 0.12);
  for (let i = 0; i < 4; i++) {
    const y = 0.026 - i * 0.02;
    k.box("dark", 0.04, 0.015, 0.018, [s * 0.016, y, 0.034]).box("shell", 0.015, 0.016, 0.034, [-s * 0.026, y, 0.022 - i * 0.002]);
  }
  k.box("shell", 0.018, 0.02, 0.05, [-s * 0.018, 0.04, -0.018], 0.25, s * 0.3);
  k.box("trim", 0.028, 0.007, 0.05, [s * 0.04, 0.03, -0.014], 0, s * 0.12);
  const g = k.finish(tones, outline).body;
  const arm = new Kit();
  arm.tube("ink", 0.026, 0.05, [0, 0, 0], 6).tube("shell", 0.062, 0.62, [0, 0, -0.63], 6, 0.032).tube("dark", 0.049, 0.04, [0, 0, -0.24], 6, 0.046);
  // Trim runs along the sides, because the player's status display sits on top of the left arm.
  for (const x of [-0.034, 0.034]) arm.box("trim", 0.008, 0.01, 0.13, [x, 0, -0.12]);
  const fore = arm.finish(tones, outline).body;
  fore.name = "arm";
  fore.position.set(s * 0.04, -0.03, 0.05);
  g.add(fore);
  if (side < 0) {
    // For the status display: x across the arm, y out of it, z back toward the elbow.
    const mount = new THREE.Group();
    mount.name = "armMount";
    mount.position.set(0, 0.037, 0.13);
    mount.rotation.x = -0.05;
    fore.add(mount);
  }
  return g;
}
