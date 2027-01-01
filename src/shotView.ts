import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Vec } from "./body.ts";
import { shellAt, type Mortar, type Shot } from "./game.ts";
import { ELECTRIC } from "./palettes.ts";

// What enemies fire: energy, held together by what is left of the field that fired it. All of it is crimson around a hot, pale core, so that it reads as danger at once.
// Only the orb that stuns is blue.

type Kind = "bolt" | "needle" | "cannon" | "seeker" | "mortar" | "grenade" | "tracer";
type Tone = "threat" | "core" | "shell" | "dark" | "halo" | "tail";
const PUFFS = 200, PUFF = { every: 0.03, lasts: 0.4 }, UP = new THREE.Vector3(0, 1, 0);

/** A round piece from height a to b, with its radius at both. */
const tube = (ra: number, rb: number, a: number, b: number, sides = 6) => new THREE.CylinderGeometry(rb, ra, b - a, sides).translate(0, (a + b) / 2, 0);
/** A long drop: pointed at both ends, and thickest near its tip. */
const drop = (r: number, tip: number, end: number, sides = 6) => [tube(r, 0.001, 0, tip, sides), tube(0.001, r, end, 0, sides)];
const ball = (r: number, detail = 1) => new THREE.IcosahedronGeometry(r, detail);
/** A thin ring of plasma around the core. It lies across the way it flies, unless it is tipped. */
const loop = (r: number, thick: number, tip = 0, turn = 0) => new THREE.TorusGeometry(r, thick, 4, 18).rotateX(Math.PI / 2 + tip).rotateY(turn);
/** Splinters that circle the core. */
const splinters = (n: number, r: number, size: number) => Array.from({ length: n }, (_, i) => new THREE.OctahedronGeometry(size).scale(0.6, 2, 0.6).translate(r, 0, 0).rotateY((i / n) * Math.PI * 2));

/** They fly along +y, and 0 is where the shot is. A halo breathes around the middle, and a tail flickers from its top end. `spark` is the size of what it leaves behind. */
const SHAPES: Record<Kind, Partial<Record<Tone, THREE.BufferGeometry[]>> & { spark?: number; spin: number }> = {
  bolt: { spin: 0, core: drop(0.058, 0.1, -0.24), threat: drop(0.05, 0.27, -0.75), halo: drop(0.1, 0.34, -1.05) },
  needle: { spin: 0, core: drop(0.045, 0.08, -0.15), threat: drop(0.038, 0.2, -0.5), halo: drop(0.075, 0.24, -0.6), spark: 0.03 },
  // A heavy ball inside two rings.
  cannon: { spin: 6, core: [ball(0.12)], threat: [loop(0.21, 0.018, 0.5), loop(0.21, 0.018, -0.5, 1.57), ...splinters(4, 0.15, 0.03)], halo: [ball(0.27, 2)], tail: [tube(0.002, 0.17, -1.2, -0.05, 8)], spark: 0.07 },
  // From the gun of the solar tower: long and thick enough to be seen from far away.
  tracer: { spin: 0, core: drop(0.075, 0.3, -2.2), threat: drop(0.12, 0.5, -4.5), halo: drop(0.26, 0.7, -5.5) },
  // The one that stuns: a round orb with currents that run around it.
  seeker: { spin: 7, core: [ball(0.12, 2)], threat: [loop(0.2, 0.011, 0.35), loop(0.22, 0.009, -0.9, 1.1), loop(0.21, 0.009, 1.35, 2.3)], halo: [ball(0.29, 3)], spark: 0.045 },
  mortar: { spin: 4, core: [ball(0.1)], threat: [loop(0.17, 0.02), loop(0.17, 0.012, 1.57)], halo: [ball(0.24, 2)], tail: [tube(0.002, 0.13, -0.8, -0.04, 8)], spark: 0.06 },
  // Small enough to throw: two pale caps hold the charge.
  grenade: { spin: 14, core: [tube(0.045, 0.045, -0.035, 0.035, 8)], shell: [tube(0.062, 0.035, 0.035, 0.095, 8), tube(0.035, 0.062, -0.095, -0.035, 8)], threat: [loop(0.068, 0.012)], halo: [ball(0.14, 1)], spark: 0.035 },
};
const shapes = new Map<string, THREE.BufferGeometry>();
function shape(kind: Kind, tone: Tone): THREE.BufferGeometry | null {
  const key = kind + tone, parts = SHAPES[kind][tone];
  if (!parts) return null;
  if (!shapes.has(key)) {
    const made = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
    made.computeVertexNormals();
    shapes.set(key, made);
  }
  return shapes.get(key)!;
}
export const kindOf = (s: Pick<Shot, "splash" | "weapon" | "tracer">): Kind => s.tracer ? "tracer" : s.splash ? "cannon" : s.weapon === "needles" ? "needle" : s.weapon === "seeker" ? "seeker" : "bolt";
const TONES: Tone[] = ["threat", "core", "shell", "dark", "halo", "tail"];

const blue = (color: string, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
/** The orb that stuns. */
const ORB: Partial<Record<Tone, THREE.Material>> = { core: blue(ELECTRIC.core), threat: blue(ELECTRIC.bolt), halo: blue(ELECTRIC.halo, 0.38) };
/** The same orb for the player's grenade. */
export function orbModel(): THREE.Group {
  const root = new THREE.Group();
  for (const tone of ["threat", "core", "halo"] as const) root.add(new THREE.Mesh(shape("seeker", tone)!, ORB[tone]));
  return root;
}

interface Model { root: THREE.Group; halo: THREE.Mesh | null; tail: THREE.Mesh | null }

export class ShotView {
  private materials: Record<Tone, THREE.Material>;
  private threat: THREE.Color;
  private free: Record<Kind, Model[]> = { bolt: [], needle: [], cannon: [], seeker: [], mortar: [], grenade: [], tracer: [] };
  private shown = new Map<Shot | Mortar, { kind: Kind; model: Model; late: number }>();
  private sparks: THREE.InstancedMesh;
  private puffs: { at: THREE.Vector3; size: number; age: number; orb: boolean }[] = [];
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene, threat: THREE.MeshBasicMaterial) {
    this.scene = scene;
    const faint = (opacity: number) => {
      const m = new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false });
      m.color = threat.color; // follows the palette
      return m;
    };
    this.materials = {
      threat, halo: faint(0.28), tail: faint(0.45), core: new THREE.MeshBasicMaterial({ color: "#fff1ee" }),
      shell: new THREE.MeshStandardMaterial({ color: "#eef3f1", roughness: 1, flatShading: true }), dark: new THREE.MeshStandardMaterial({ color: "#1b2422", roughness: 1, flatShading: true }),
    };
    this.threat = threat.color;
    this.sparks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false }), PUFFS);
    this.sparks.frustumCulled = false;
    this.sparks.count = 0;
    scene.add(this.sparks);
  }

  reset() {
    for (const s of this.shown.keys()) this.drop(s);
    this.puffs = [];
    this.sparks.count = 0;
  }

  private make(kind: Kind): Model {
    const model: Model = { root: new THREE.Group(), halo: null, tail: null };
    for (const tone of TONES) {
      const g = shape(kind, tone);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, (kind === "seeker" && ORB[tone]) || this.materials[tone]);
      if (tone === "halo" || tone === "tail") model[tone] = mesh;
      model.root.add(mesh);
    }
    return model;
  }
  private drop(s: Shot | Mortar) {
    const { kind, model } = this.shown.get(s)!;
    this.scene.remove(model.root);
    this.free[kind].push(model);
    this.shown.delete(s);
  }

  private draw(s: Shot | Mortar, kind: Kind, at: Vec, way: THREE.Vector3, dt: number, time: number) {
    let own = this.shown.get(s);
    if (!own) {
      this.shown.set(s, (own = { kind, model: this.free[kind].pop() ?? this.make(kind), late: 0 }));
      this.scene.add(own.model.root);
    }
    const { root, halo, tail } = own.model, { spark, spin } = SHAPES[kind];
    root.position.set(at.x, at.y, at.z);
    root.quaternion.setFromUnitVectors(UP, way.normalize());
    if (kind === "grenade") root.rotateX(time * spin); // it tumbles
    else if (spin) root.rotateY(time * spin);
    const beat = Math.sin(time * (kind === "seeker" ? 16 : 40) + at.x * 3);
    halo?.scale.setScalar(1 + (kind === "seeker" ? 0.22 : 0.08) * beat);
    tail?.scale.set(1, 0.85 + 0.2 * beat, 1);
    if (!spark) return;
    own.late += dt;
    while (own.late > PUFF.every) {
      own.late -= PUFF.every;
      const off = () => (Math.random() - 0.5) * spark * 3;
      this.puffs.push({ at: root.position.clone().addScaledVector(way, -0.25).add(new THREE.Vector3(off(), off(), off())), size: spark, age: 0, orb: kind === "seeker" });
    }
  }

  update(shots: Shot[], mortars: Mortar[], dt: number, time: number) {
    const alive = new Set<Shot | Mortar>([...shots, ...mortars]);
    for (const s of this.shown.keys()) if (!alive.has(s)) this.drop(s);
    for (const s of shots) this.draw(s, kindOf(s), s.pos, new THREE.Vector3(s.dir.x, s.dir.y, s.dir.z), dt, time);
    for (const m of mortars) {
      const at = shellAt(m), next = shellAt({ ...m, time: m.time + 0.02 });
      this.draw(m, m.arc === undefined ? "mortar" : "grenade", at, new THREE.Vector3(next.x - at.x, next.y - at.y, next.z - at.z), dt, time);
    }
    this.puffs = this.puffs.filter((p) => (p.age += dt) < PUFF.lasts).slice(-PUFFS);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), size = new THREE.Vector3(), blue = new THREE.Color(ELECTRIC.spark);
    this.puffs.forEach((p, i) => {
      this.sparks.setMatrixAt(i, m.compose(p.at, q, size.setScalar(p.size * (1 - p.age / PUFF.lasts))));
      this.sparks.setColorAt(i, p.orb ? blue : this.threat);
    });
    if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true;
    this.sparks.count = this.puffs.length;
    this.sparks.instanceMatrix.needsUpdate = true;
  }
}
