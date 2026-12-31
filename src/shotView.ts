import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Vec } from "./body.ts";
import { shellAt, type Mortar, type Shot } from "./game.ts";

// What enemies fire. The body of each is built like something real, and all that burns on it is crimson, so that it still reads as danger.

type Kind = "bolt" | "needle" | "cannon" | "seeker" | "mortar";
type Tone = "threat" | "core" | "shell" | "dark" | "flame";
const PUFFS = 180, PUFF = { every: 0.035, lasts: 0.55 }, UP = new THREE.Vector3(0, 1, 0);

/** A round piece from height a to b, with its radius at both. */
const tube = (ra: number, rb: number, a: number, b: number, sides = 8) => new THREE.CylinderGeometry(rb, ra, b - a, sides).translate(0, (a + b) / 2, 0);
/** Flat fins around the body: how many, how far out they reach, and from which height to which. */
const fins = (count: number, r: number, a: number, b: number, thick: number) => Array.from({ length: count }, (_, i) => {
  const g = new THREE.BoxGeometry(r, b - a, thick).translate(r / 2, (a + b) / 2, 0), p = g.getAttribute("position");
  for (let k = 0; k < p.count; k++) if (p.getX(k) > r / 2 && p.getY(k) > (a + b) / 2) p.setY(k, a + (b - a) * 0.45); // swept back
  g.computeVertexNormals();
  return g.rotateY((i / count) * Math.PI * 2);
});

/** They fly along +y, and 0 is where the shot is. `flame` pieces start at their top end, which is where they flicker from. */
const SHAPES: Record<Kind, Partial<Record<Tone, THREE.BufferGeometry[]>> & { smoke?: number }> = {
  // A tracer: a hot tip with a tail.
  bolt: { core: [tube(0.03, 0.012, -0.12, 0.34, 6)], threat: [tube(0.055, 0.03, -0.1, 0.24, 6), tube(0.004, 0.055, -1.15, -0.1, 6)] },
  // A thin missile.
  needle: { shell: [tube(0.032, 0.032, -0.18, 0.2), tube(0.032, 0.004, 0.2, 0.36)], dark: [...fins(4, 0.09, -0.24, -0.08, 0.008), tube(0.022, 0.034, -0.24, -0.18)], threat: [tube(0.035, 0.035, 0.1, 0.15)], core: [tube(0.016, 0.02, -0.26, -0.24)], flame: [tube(0.004, 0.036, -0.75, -0.25, 6)], smoke: 0.05 },
  // A heavy shell with a glowing driving band.
  cannon: { dark: [tube(0.15, 0.15, -0.26, 0.12, 10), tube(0.15, 0.09, 0.12, 0.34, 10), tube(0.09, 0.02, 0.34, 0.48, 10)], shell: [tube(0.157, 0.157, 0.0, 0.07, 10)], threat: [tube(0.168, 0.168, -0.2, -0.08, 10), tube(0.095, 0.075, 0.33, 0.38, 10)], core: [tube(0.1, 0.11, -0.3, -0.26, 10)], flame: [tube(0.01, 0.15, -1.1, -0.28, 8)] },
  // A winged missile, wide and flat, so that it can be told apart and shot down.
  seeker: { shell: [tube(0.065, 0.065, -0.3, 0.25), tube(0.065, 0.035, 0.25, 0.42)], dark: [...fins(2, 0.26, -0.3, 0.12, 0.018), ...fins(4, 0.13, -0.38, -0.24, 0.014), tube(0.045, 0.067, -0.38, -0.3)], threat: [tube(0.036, 0.008, 0.42, 0.52), tube(0.069, 0.069, 0.1, 0.17)], core: [tube(0.036, 0.04, -0.41, -0.38)], flame: [tube(0.006, 0.075, -1.05, -0.4, 6)], smoke: 0.085 },
  // A bomb with a ring around its tail.
  mortar: { dark: [tube(0.06, 0.15, -0.28, 0.0, 10), tube(0.15, 0.15, 0.0, 0.14, 10), tube(0.15, 0.03, 0.14, 0.42, 10), ...fins(4, 0.17, -0.44, -0.16, 0.016), tube(0.035, 0.06, -0.44, -0.28)], threat: [tube(0.156, 0.156, 0.04, 0.1, 10), tube(0.032, 0.01, 0.42, 0.47)], flame: [tube(0.005, 0.06, -0.85, -0.44, 6)], smoke: 0.08 },
};
const shapes = new Map<string, THREE.BufferGeometry>();
function shape(kind: Kind, tone: Tone): THREE.BufferGeometry | null {
  const key = kind + tone, parts = SHAPES[kind][tone];
  if (!parts) return null;
  if (!shapes.has(key)) {
    const made = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
    if (tone === "flame") { made.computeBoundingBox(); made.translate(0, -made.boundingBox!.max.y, 0); }
    made.computeVertexNormals();
    shapes.set(key, made);
  }
  return shapes.get(key)!;
}
const flameAt = (kind: Kind) => Math.max(...SHAPES[kind].flame!.map((g) => { g.computeBoundingBox(); return g.boundingBox!.max.y; }));
export const kindOf = (s: Pick<Shot, "splash" | "weapon">): Kind => s.splash ? "cannon" : s.weapon === "needles" ? "needle" : s.weapon === "seeker" ? "seeker" : "bolt";

interface Model { root: THREE.Group; flame: THREE.Mesh | null }

export class ShotView {
  private materials: Record<Tone, THREE.Material>;
  private free: Record<Kind, Model[]> = { bolt: [], needle: [], cannon: [], seeker: [], mortar: [] };
  private shown = new Map<Shot | Mortar, { kind: Kind; model: Model; late: number }>();
  private smoke: THREE.InstancedMesh;
  private puffs: { at: THREE.Vector3; size: number; age: number }[] = [];
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene, threat: THREE.MeshBasicMaterial) {
    this.scene = scene;
    const flame = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false });
    flame.color = threat.color; // follows the palette
    this.materials = {
      threat, flame, core: new THREE.MeshBasicMaterial({ color: "#fff1ee" }),
      shell: new THREE.MeshStandardMaterial({ color: "#eef3f1", roughness: 1, flatShading: true }), dark: new THREE.MeshStandardMaterial({ color: "#1b2422", roughness: 1, flatShading: true }),
    };
    this.smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: "#7d8886", transparent: true, opacity: 0.38, depthWrite: false }), PUFFS);
    this.smoke.frustumCulled = false;
    this.smoke.count = 0;
    scene.add(this.smoke);
  }

  reset() {
    for (const s of this.shown.keys()) this.drop(s);
    this.puffs = [];
    this.smoke.count = 0;
  }

  private make(kind: Kind): Model {
    const root = new THREE.Group();
    let flame: THREE.Mesh | null = null;
    for (const tone of Object.keys(this.materials) as Tone[]) {
      const g = shape(kind, tone);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, this.materials[tone]);
      if (tone === "flame") { flame = mesh; mesh.position.y = flameAt(kind); }
      root.add(mesh);
    }
    return { root, flame };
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
    const { root, flame } = own.model, smoke = SHAPES[kind].smoke;
    root.position.set(at.x, at.y, at.z);
    root.quaternion.setFromUnitVectors(UP, way.normalize());
    if (kind === "seeker") root.rotateY(time * 9); // it rolls as it flies
    else if (kind !== "bolt") root.rotateY(time * 3);
    flame?.scale.set(1, 0.8 + 0.2 * Math.sin(time * 70 + at.x * 3) + 0.12 * Math.sin(time * 113), 1);
    if (!smoke) return;
    own.late += dt;
    while (own.late > PUFF.every) {
      own.late -= PUFF.every;
      this.puffs.push({ at: root.position.clone().addScaledVector(way, -0.6), size: smoke, age: 0 });
    }
  }

  update(shots: Shot[], mortars: Mortar[], dt: number, time: number) {
    const alive = new Set<Shot | Mortar>([...shots, ...mortars]);
    for (const s of this.shown.keys()) if (!alive.has(s)) this.drop(s);
    for (const s of shots) this.draw(s, kindOf(s), s.pos, new THREE.Vector3(s.dir.x, s.dir.y, s.dir.z), dt, time);
    for (const m of mortars) {
      const at = shellAt(m), next = shellAt({ ...m, time: m.time + 0.02 });
      this.draw(m, "mortar", at, new THREE.Vector3(next.x - at.x, next.y - at.y, next.z - at.z), dt, time);
    }
    this.puffs = this.puffs.filter((p) => (p.age += dt) < PUFF.lasts).slice(-PUFFS);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), size = new THREE.Vector3();
    this.puffs.forEach((p, i) => { const k = p.age / PUFF.lasts; this.smoke.setMatrixAt(i, m.compose(p.at, q, size.setScalar(p.size * (0.5 + 1.5 * k) * (1 - k * k)))); });
    this.smoke.count = this.puffs.length;
    this.smoke.instanceMatrix.needsUpdate = true;
  }
}
