// Draws what is left of destroyed robots. Each piece is one mesh, and a wreck that has come to rest is one mesh in all.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { EnemyKind } from "./config.ts";
import { BUILT, tonesOf, type BuiltPart } from "./models.ts";
import { partShape } from "./slab.ts";
import { WRECK, type Piece, type Wreck } from "./wreck.ts";

/** Its lights are out. */
const OUT = new THREE.Color("#0C4A30");
/** Beyond this many metres the thin outlines are left out. */
const LINES = 18;

/** Each part is prepared once. */
const shapes = new Map<BuiltPart, { solid: THREE.BufferGeometry; lines: THREE.BufferGeometry | null }>();
function shapeOf(p: BuiltPart, kind: EnemyKind) {
  let s = shapes.get(p);
  if (s) return s;
  const shape = partShape(p), place = p.toLocal.clone().invert();
  const solid = (shape.index ? shape.toNonIndexed() : shape.clone()).applyMatrix4(place);
  solid.computeVertexNormals();
  solid.deleteAttribute("uv");
  const c = p.color === "glow" ? OUT : new THREE.Color(tonesOf(kind)[p.color]), colors = new Float32Array(solid.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  solid.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  s = { solid, lines: p.color === "shell" ? new THREE.EdgesGeometry(shape, 20).applyMatrix4(place) : null };
  shapes.set(p, s);
  return s;
}

/** One piece in the pose it broke in, around its own middle. */
function shapePiece(p: Piece, kind: EnemyKind) {
  const back = new THREE.Matrix4().makeTranslation(-p.middle.x, -p.middle.y, -p.middle.z), solid: THREE.BufferGeometry[] = [], lines: THREE.BufferGeometry[] = [];
  for (const part of p.parts) {
    const pose = p.pose.get(part.bone), m = pose ? back.clone().multiply(pose) : back, s = shapeOf(part, kind);
    solid.push(s.solid.clone().applyMatrix4(m));
    if (s.lines) lines.push(s.lines.clone().applyMatrix4(m));
  }
  return { solid: mergeGeometries(solid), lines: lines.length ? mergeGeometries(lines) : null };
}

interface Drawn { solid: THREE.Mesh; lines: THREE.LineSegments | null; piece: Piece | null }

export class WreckView {
  private scene: THREE.Scene;
  private look: (kind: EnemyKind) => { body: THREE.Material; edge: THREE.Material };
  private drawn = new Map<Wreck, { root: THREE.Group; meshes: Drawn[]; whole: boolean }>();

  constructor(scene: THREE.Scene, look: (kind: EnemyKind) => { body: THREE.Material; edge: THREE.Material }) {
    this.scene = scene;
    this.look = look;
    // Prepared now, so that the first kill of a kind does not stutter.
    for (const [kind, parts] of Object.entries(BUILT)) for (const p of parts) shapeOf(p, kind);
  }

  update(wrecks: Wreck[], eye: THREE.Vector3) {
    for (const w of wrecks) {
      let d = this.drawn.get(w);
      if (!d) {
        const root = new THREE.Group();
        root.position.set(w.at.x, w.at.y, w.at.z);
        this.drawn.set(w, (d = { root, meshes: w.pieces.map((p) => this.mesh(w.kind, root, shapePiece(p, w.kind), p)), whole: false }));
        this.scene.add(root);
      }
      const { root, meshes } = d;
      if (!d.whole) {
        for (const { solid, lines, piece } of meshes) {
          solid.visible = w.pieces.includes(piece!); // some fall out of the world
          solid.position.copy(piece!.pos).sub(root.position);
          solid.quaternion.copy(piece!.quat);
          if (lines) lines.visible = solid.visible;
        }
        if (w.resting) this.join(w.kind, d);
      }
      const near = root.position.distanceTo(eye) < LINES;
      for (const { lines } of d.meshes) if (lines) lines.visible = near;
      if (w.sinking) root.position.y = w.at.y - (w.sinking / WRECK.sink) ** 2 * 1.4;
    }
    for (const [w, d] of this.drawn) if (!wrecks.includes(w)) {
      this.drop(d.meshes, d.root);
      this.scene.remove(d.root);
      this.drawn.delete(w);
    }
  }

  /** Everything lies still, so it becomes one mesh. */
  private join(kind: EnemyKind, d: { root: THREE.Group; meshes: Drawn[]; whole: boolean }) {
    const placed = (m: THREE.Mesh | THREE.LineSegments, at: THREE.Mesh) => {
      at.updateMatrix();
      return m.geometry.clone().applyMatrix4(at.matrix);
    };
    const here = d.meshes.filter((m) => m.solid.visible), lines = here.flatMap((m) => (m.lines ? [placed(m.lines, m.solid)] : []));
    const whole = { solid: mergeGeometries(here.map((m) => placed(m.solid, m.solid))), lines: lines.length ? mergeGeometries(lines) : null };
    this.drop(d.meshes, d.root);
    d.meshes = [this.mesh(kind, d.root, whole, null)];
    d.whole = true;
  }

  private mesh(kind: EnemyKind, root: THREE.Group, shape: { solid: THREE.BufferGeometry; lines: THREE.BufferGeometry | null }, piece: Piece | null): Drawn {
    const look = this.look(kind), solid = new THREE.Mesh(shape.solid, look.body), lines = shape.lines && new THREE.LineSegments(shape.lines, look.edge);
    solid.castShadow = solid.receiveShadow = true;
    if (lines) solid.add(lines);
    root.add(solid);
    return { solid, lines, piece };
  }

  private drop(meshes: Drawn[], root: THREE.Group) {
    for (const { solid, lines } of meshes) {
      root.remove(solid);
      solid.geometry.dispose();
      lines?.geometry.dispose();
    }
  }

  reset() { this.update([], new THREE.Vector3()); }
}
