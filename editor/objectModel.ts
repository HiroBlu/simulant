import * as THREE from "three";
import { Grass } from "../src/foliage.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MapLook, partGeometry } from "../src/mapLook.ts";
import { OBJECTS } from "../src/map.ts";
import { Placed } from "../src/objects.ts";
import { ObjectsView } from "../src/objectView.ts";
import { PALETTE } from "./hands.ts";

/** What surfaces look like, for everything in the editor that isn't a whole map. */
export const look = new MapLook();
look.paint(PALETTE);

/** Beds of grass as the game grows them. */
export function grassOf(placed: Placed) {
  const beds = placed.beds, grass = new Grass(beds);
  for (const b of beds) grass.group.add(new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.d).rotateX(-Math.PI / 2).translate(b.x, b.y + 0.012, b.z), look.soil));
  grass.applyPalette(PALETTE);
  return grass;
}

/** One object by itself, drawn and moved by the game's own code. */
export class ObjectModel {
  readonly root = new THREE.Group();
  readonly placed: Placed;
  private view: ObjectsView;
  private grass: Grass;

  constructor(id: string) {
    this.placed = new Placed({ object: id, x: 0, y: 0, z: 0 }, OBJECTS[id], id);
    this.view = new ObjectsView([this.placed], look);
    this.grass = grassOf(this.placed);
    this.root.add(this.view.root, this.grass.group);
    this.update(0, new THREE.Vector3());
  }
  /** `open` goes from 0 to 1. */
  update(time: number, eye: THREE.Vector3, open = 0) {
    this.view.update(time, eye, () => open);
    this.grass.update(time, eye);
  }
  dispose() { this.root.removeFromParent(); this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
}

// ---- Small pictures

let camera: THREE.PerspectiveCamera, scene: THREE.Scene, renderer: THREE.WebGLRenderer | null = null;
const shots = new Map<string, { of: object; url: string }>(), waiting: { id: string; img: HTMLImageElement }[] = [];

function shoot(id: string): string {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(176, 132, false);
    camera = new THREE.PerspectiveCamera(30, 4 / 3, 0.1, 2000);
    scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight("#ecfffb", 1.9);
    sun.position.set(0.35, 1, -0.55);
    scene.add(new THREE.HemisphereLight("#f4ffff", "#cfe0dd", 1.75), sun);
  }
  const model = new ObjectModel(id), box = boundsOf(id), at = box.getCenter(new THREE.Vector3()), far = box.getSize(new THREE.Vector3()).length() * 1.75 + 0.3;
  camera.position.copy(at).add(new THREE.Vector3(0.5, 0.42, -0.85).normalize().multiplyScalar(far));
  camera.lookAt(at);
  scene.add(model.root);
  renderer.render(scene, camera);
  model.dispose();
  return renderer.domElement.toDataURL();
}

/** A picture of an object, which appears when there is time to make it. */
export function thumb(id: string): HTMLImageElement {
  const img = new Image(88, 66), known = shots.get(id);
  img.alt = "";
  if (known) img.src = known.url;
  if (known?.of !== OBJECTS[id]) { waiting.push({ id, img }); if (waiting.length === 1) requestAnimationFrame(next); }
  return img;
}
function next() {
  const { id, img } = waiting[0], known = shots.get(id);
  if (OBJECTS[id] && img.isConnected) {
    if (known?.of !== OBJECTS[id]) try { shots.set(id, { of: OBJECTS[id], url: shoot(id) }); } catch { /* it can't be shown at the moment */ }
    img.src = shots.get(id)?.url ?? "";
  }
  waiting.shift();
  if (waiting.length) requestAnimationFrame(next);
}

// ---- Where it is

const shapes = new WeakMap<object, THREE.BufferGeometry>();
/** All parts of an object as one shape, to click on and to outline. */
export function outlineOf(id: string): THREE.BufferGeometry {
  const object = OBJECTS[id];
  let g = shapes.get(object);
  if (!g) shapes.set(object, (g = object.file.parts.length ? mergeGeometries(object.file.parts.map((p) => partGeometry(p))) : new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)));
  return g;
}
export function boundsOf(id: string): THREE.Box3 {
  const g = outlineOf(id);
  if (!g.boundingBox) g.computeBoundingBox();
  const box = g.boundingBox!.clone();
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
  return box;
}
