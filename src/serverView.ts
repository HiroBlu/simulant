// Draws the servers in the racks and what comes off them (servers.ts), all in one mesh, the boxes that other machines fall into, and the
// glass plates on the shelves (glassRows.ts).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Game } from "./game.ts";
import type { Role } from "./map.ts";
import type { Palette } from "./palettes.ts";
import { CELLS, type Bit, type Cell, type Server } from "./servers.ts";

/** Paint of the faces. The tone of the theme goes over it, so white is plain metal. Under the plates all is dark, so a server that was hit stands out from afar. */
const INK = { metal: "#FFFFFF", edge: "#B4BEC2", case: "#4B555A", dark: "#2A3236", hole: "#161B1E", board: "#8A3A3D", chip: "#7C8A90" };
/** The light that shows power, seen from its own side: how far left of the middle, and its size. */
const LIGHT = { x: -0.44, w: 0.28, h: 0.11 };
const MOST = 1400;
/** Six pieces at most, two plates and the box itself. */
const SLOTS = 9;

const painted = (g: THREE.BufferGeometry, pick: (x: number, y: number, z: number) => string) => {
  const flat = g.index ? g.toNonIndexed() : g, n = flat.attributes.normal, color = new THREE.Color(), list = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) color.set(pick(n.getX(i), n.getY(i), n.getZ(i))).toArray(list, i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(list, 3));
  flat.deleteAttribute("uv");
  return flat;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), () => color);

/** The plate at the front: drives beside the light, and a grip at each end. All servers look the same. */
const frontPlate = (s: THREE.Vector3) => mergeGeometries([box(s.x, s.y, s.z, 0, 0, 0, INK.metal), ...Array.from({ length: 4 }, (_, i) => [box(0.17, s.y * 0.64, 0.02, -0.13 + i * 0.205, 0, s.z / 2, INK.edge), box(0.11, 0.035, 0.03, -0.13 + i * 0.205, -s.y * 0.16, s.z / 2, INK.dark)]).flat(), ...[-1, 1].map((k) => box(0.04, s.y * 0.6, 0.05, k * (s.x / 2 - 0.035), 0, s.z / 2 + 0.02, INK.dark))]);
/** The plate at the back: a vent beside the light. */
const backPlate = (s: THREE.Vector3) => mergeGeometries([box(s.x, s.y, s.z, 0, 0, 0, INK.metal), box(0.78, s.y * 0.64, 0.02, -0.17, 0, -s.z / 2, INK.edge), ...[-1, 0, 1].map((k) => box(0.68, 0.03, 0.03, -0.17, k * s.y * 0.19, -s.z / 2, INK.dark))]);

/** What you see of the insides at an open end: drives and a board. `k` is 1 at the front. */
const insides = (w: number, h: number, z: number, k: number, x = 0) => {
  const count = Math.max(1, Math.round(w / 0.3)), each = w / count;
  return [box(w, h * 0.9, 0.012, x, 0, z, INK.hole), ...Array.from({ length: count }, (_, i) => box(each * 0.76, h * 0.56, 0.03, x + (i + 0.5) * each - w / 2, -h * 0.1, z + k * 0.012, i % 3 === 1 ? INK.board : INK.chip))];
};
const wholeBox = (s: THREE.Vector3) => mergeGeometries([box(s.x, s.y, s.z, 0, 0, 0, INK.case), ...insides(s.x * 0.94, s.y, s.z / 2, 1), ...insides(s.x * 0.94, s.y, -s.z / 2, -1)]);

/** A piece of a broken box. Its cut sides are dark, and a torn board sticks out of them. x is along the width, y to the front and z is its height. */
function pieceOf(c: Cell, s: THREE.Vector3) {
  const outline = (grow: number) => new THREE.Shape(c.points.map((p) => new THREE.Vector2(p.x * s.x * grow, p.y * s.z * grow)));
  const rim = (x: number, y: number) => Math.abs(x) > 0.999 || Math.abs(y) > 0.999;
  // A side that is straight and at the edge of the box was its outside.
  const g = new THREE.ExtrudeGeometry(outline(1), { depth: s.y, bevelEnabled: false }).translate(0, 0, -s.y / 2);
  const shell = painted(g, (x, y, z) => (Math.abs(z) > 0.9 || rim(x, y) ? INK.case : INK.dark));
  const list = [shell];
  for (const [at, grow, color] of [[-0.06, 1.05, INK.board], [0.07, 1.03, INK.chip]] as const) list.push(painted(new THREE.ExtrudeGeometry(outline(grow), { depth: 0.018, bevelEnabled: false }).translate(0, 0, s.y * at * 2), () => color));
  // Pieces from an end show its insides there.
  for (const k of [1, -1]) if (Math.abs(c.at.y + (k * c.d) / 2 - k * 0.5) < 0.001) {
    const end = c.points.filter((p) => Math.abs(p.y + c.at.y - k * 0.5) < 1e-6).map((p) => p.x), w = (Math.max(...end) - Math.min(...end)) * s.x * 0.9, x = ((Math.max(...end) + Math.min(...end)) / 2) * s.x;
    for (const part of insides(w, s.y, (k * c.d * s.z) / 2, k, x)) list.push(part.rotateX(-Math.PI / 2));
  }
  return mergeGeometries(list);
}

export class ServerView {
  readonly root = new THREE.Group();
  private mesh: THREE.BatchedMesh | null = null;
  private shapes = { whole: 0, front: 0, back: 0, pieces: [] as number[][][] };
  /** What is drawn for a server now. After a death there are new ones, which are then drawn afresh. */
  private drawn: { server: Server; version: number }[] = [];
  private lights: THREE.InstancedMesh | null = null;
  private debris = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 1 }), MOST);
  private debrisVersion = -1;
  private plates: THREE.InstancedMesh | null = null;
  private glassVersion = -1;
  private palette: Palette | null = null;
  private m = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private c = new THREE.Color();

  constructor() {
    this.debris.castShadow = this.debris.receiveShadow = true;
    this.debris.frustumCulled = false;
    this.debris.count = 0;
    this.debris.setColorAt(0, this.c);
    this.root.add(this.debris);
  }

  applyPalette(p: Palette) {
    this.palette = p;
    (this.lights?.material as THREE.MeshBasicMaterial | undefined)?.color.set(p.roles.door);
    this.tint();
    this.debrisVersion = -1;
  }

  private tint() {
    const { mesh, palette } = this;
    if (!mesh || !palette) return;
    for (let i = 0; i < this.drawn.length * SLOTS; i++) mesh.setColorAt(i, this.c.set(palette.roles.base));
  }

  private build(first: Server, count: number) {
    const all: THREE.BufferGeometry[] = [], add = (g: THREE.BufferGeometry) => all.push(g) - 1, { shapes } = this;
    shapes.whole = add(wholeBox(first.size));
    shapes.front = add(frontPlate(first.front.size));
    shapes.back = add(backPlate(first.back.size));
    shapes.pieces = CELLS.map((ways) => ways.map((list) => list.map((c) => add(pieceOf(c, first.size)))));
    const mesh = new THREE.BatchedMesh(count * SLOTS, all.reduce((n, g) => n + g.attributes.position.count, 0), 0, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    const ids = all.map((g) => mesh.addGeometry(g));
    for (let i = 0; i < count * SLOTS; i++) { mesh.addInstance(ids[0]); mesh.setVisibleAt(i, false); }
    all.forEach((g) => g.dispose());
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.sortObjects = false;
    this.mesh = mesh;
    this.lights = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: this.palette?.roles["door" as Role] ?? "#00D27A" }), count * 2);
    this.lights.frustumCulled = false;
    this.root.add(mesh, this.lights);
    this.tint();
  }

  private put(slot: number, shape: number, b: Pick<Bit, "pos" | "quat">) {
    this.mesh!.setGeometryIdAt(slot, shape);
    this.mesh!.setMatrixAt(slot, this.m.compose(b.pos, b.quat, this.one));
    this.mesh!.setVisibleAt(slot, true);
  }

  /** The light on both plates that shows a server has power. */
  private light(i: number, s: Server) {
    for (const [k, plate] of [[0, s.front], [1, s.back]] as const) {
      const side = k ? -1 : 1;
      this.v.set(side * LIGHT.x, 0, side * (Math.abs(plate.size.z) / 2 + 0.01)).applyQuaternion(s.quat).add(plate.pos);
      this.m.compose(this.v, s.quat, s.off ? this.at.setScalar(0) : this.at.set(LIGHT.w, LIGHT.h, 0.03));
      this.lights!.setMatrixAt(i * 2 + k, this.m);
    }
    this.lights!.instanceMatrix.needsUpdate = true;
  }
  private at = new THREE.Vector3();

  /** Every row that still stands. */
  private glass({ list, glassVersion }: Game["racks"]) {
    if (this.glassVersion === glassVersion) return;
    this.glassVersion = glassVersion;
    const rows = list.flatMap((r) => r.rows), count = rows.reduce((n, r) => n + r.plates.length, 0);
    if (!count) return;
    if (!this.plates) {
      this.plates = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false }), count);
      this.plates.frustumCulled = false;
      this.root.add(this.plates);
    }
    let n = 0;
    for (const r of rows) if (r.hp > 0) for (const p of r.plates) {
      this.plates.setMatrixAt(n, this.m.compose(p.pos, p.quat, p.size));
      this.plates.setColorAt(n++, this.c.set(p.color));
    }
    this.plates.count = n;
    this.plates.instanceMatrix.needsUpdate = this.plates.instanceColor!.needsUpdate = true;
  }

  update(game: Game) {
    const { racks } = game;
    this.glass(racks);
    if (!this.mesh) {
      const all = racks.list.flatMap((r) => r.servers);
      if (all.length) { this.drawn = all.map((server) => ({ server, version: -1 })); this.build(all[0], all.length); }
    }
    let i = 0;
    for (const r of racks.list) for (const s of r.servers) {
      const d = this.drawn[i], n = i++ * SLOTS;
      if (d.server === s && d.version === s.version) continue;
      Object.assign(d, { server: s, version: s.version });
      const { shapes, mesh } = this;
      if (s.pieces.length) mesh!.setVisibleAt(n, false); else this.put(n, shapes.whole, s);
      this.put(n + 1, shapes.front, s.front);
      this.put(n + 2, shapes.back, s.back);
      for (let k = 0; k < SLOTS - 3; k++) if (s.pieces[k]) this.put(n + 3 + k, shapes.pieces[s.cut][s.way][k], s.pieces[k]); else mesh!.setVisibleAt(n + 3 + k, false);
      this.light(i - 1, s);
    }
    if (this.debrisVersion === racks.debrisVersion || !this.palette) return;
    this.debrisVersion = racks.debrisVersion;
    const list = racks.debris.slice(-MOST), { roles, mint } = this.palette;
    list.forEach((s, k) => {
      this.debris.setMatrixAt(k, this.m.compose(s.pos, s.quat, s.size));
      this.debris.setColorAt(k, this.c.set(s.color ?? (s.tone === "energy" ? mint : roles[s.tone as Role] ?? roles.base)));
    });
    this.debris.count = list.length;
    this.debris.instanceMatrix.needsUpdate = this.debris.instanceColor!.needsUpdate = true;
  }
}
