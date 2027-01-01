import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { partGeometry, type MapLook } from "./mapLook.ts";
import type { MapObject, Placed } from "./objects.ts";
import { crease } from "./shapes.ts";

// Draws the objects of a map. What stands still is merged into a few meshes. Every joint that moves is drawn once for all objects of
// its class together, so a whole wood costs as much as one tree.

type Lines = THREE.LineSegments & { isInstancedMesh: true; instanceMatrix: THREE.InstancedBufferAttribute; instanceColor: null; morphTexture: null; count: number };
interface Mover { joint: string; meshes: { instanceMatrix: THREE.InstancedBufferAttribute }[] }
/** Movement is not worked out further away than this, in metres. */
const FAR = 220;

/** Lines that are drawn many times, which Three.js only offers for meshes. */
function instancedLines(g: THREE.BufferGeometry, material: THREE.Material, count: number): Lines {
  const lines = new THREE.LineSegments(g, material) as unknown as Lines;
  Object.assign(lines, { isInstancedMesh: true, instanceMatrix: new THREE.InstancedBufferAttribute(new Float32Array(count * 16), 16), instanceColor: null, morphTexture: null, count });
  lines.raycast = () => {};
  return lines;
}

export class ObjectsView {
  readonly root = new THREE.Group();
  private kinds: { object: MapObject; all: Placed[]; movers: Mover[]; started: boolean }[] = [];
  /** How far the game has turned the joints it aims, by class of object, in radians. */
  readonly aims: Record<string, Record<string, number>> = {};
  private poses = new Map<string, THREE.Matrix4>();

  constructor(placed: Placed[], look: MapLook) {
    const still = new Map<THREE.Material, THREE.BufferGeometry[]>(), stillLines = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const push = <T>(m: Map<T, THREE.BufferGeometry[]>, k: T, g: THREE.BufferGeometry) => { const list = m.get(k); if (list) list.push(g); else m.set(k, [g]); };
    const kinds = new Map<MapObject, Placed[]>();
    for (const p of placed) kinds.set(p.object, [...(kinds.get(p.object) ?? []), p]);
    for (const [object, all] of kinds) {
      const movers = new Map<string, { bodies: Map<THREE.Material, THREE.BufferGeometry[]>; lines: Map<THREE.Material, THREE.BufferGeometry[]> }>();
      for (const part of object.file.parts) {
        const body = look.part(part), lines = look.lines(part), joint = part.group ?? "";
        const edges = (g: THREE.BufferGeometry) => new THREE.EdgesGeometry(g, crease(part));
        if (object.wholeMoves || object.moving.has(joint)) {
          let m = movers.get(joint);
          if (!m) movers.set(joint, (m = { bodies: new Map(), lines: new Map() }));
          const g = partGeometry(part);
          push(m.bodies, body, g);
          if (lines) push(m.lines, lines, edges(g));
        } else for (const { matrix } of all) {
          const g = partGeometry(part, matrix);
          push(still, body, g);
          if (lines) push(stillLines, lines, edges(g));
        }
      }
      if (movers.size) this.kinds.push({ object, all, started: false, movers: [...movers].map(([joint, { bodies, lines }]) => ({
        joint, meshes: [
          ...[...bodies].map(([material, list]) => { const m = new THREE.InstancedMesh(mergeGeometries(list), material, all.length); m.castShadow = m.receiveShadow = look.shades(material); return m; }),
          ...[...lines].map(([material, list]) => instancedLines(mergeGeometries(list), material, all.length)),
        ].map((m) => { m.frustumCulled = false; this.root.add(m as THREE.Object3D); return m; }),
      })) });
    }
    for (const [material, list] of still) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      mesh.castShadow = mesh.receiveShadow = look.shades(material);
      this.root.add(mesh);
    }
    for (const [material, list] of stillLines) this.root.add(new THREE.LineSegments(mergeGeometries(list), material));
  }

  /** Draws these joints of a class of object, or not: what would stand in front of the eye of whoever is up there. */
  show(object: string, joints: string[], on: boolean) {
    for (const k of this.kinds) if (k.object.file.id === object) {
      for (const { joint, meshes } of k.movers) if (joints.includes(joint)) for (const m of meshes) (m as unknown as THREE.Object3D).visible = on;
    }
  }

  /** `open` is how far each object has opened, from 0 to 1. What carries the player goes by the time of the game, `played`. */
  update(time: number, eye: THREE.Vector3, open: (name: string) => number, played = time) {
    const m = new THREE.Matrix4();
    for (const kind of this.kinds) {
      const now = kind.object.carried.length ? played : time;
      kind.all.forEach((p, i) => {
        if (kind.started && Math.hypot(p.at.x - eye.x, p.at.z - eye.z) > FAR) return;
        kind.object.pose(p.at, p.turned, now, open(p.name), this.poses, this.aims[kind.object.file.id]);
        for (const { joint, meshes } of kind.movers) {
          m.multiplyMatrices(p.matrix, this.poses.get(joint) ?? this.poses.get("")!);
          for (const { instanceMatrix } of meshes) m.toArray(instanceMatrix.array, i * 16);
        }
      });
      kind.started = true;
      for (const { meshes } of kind.movers) for (const { instanceMatrix } of meshes) instanceMatrix.needsUpdate = true;
    }
  }
}
