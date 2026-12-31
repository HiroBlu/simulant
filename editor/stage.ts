import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import type { Op } from "./store.ts";

export type Tool = "translate" | "rotate" | "scale";

/** Something in the picture that can be picked and moved. */
export interface Item {
  key: string;
  object: THREE.Object3D;
  /** What the mouse can hit. The object itself, unless that isn't in the picture. */
  can: Partial<Record<Tool, boolean>>;
  /** What to write in the file when it has been moved. `place` is where it is now in its parent, and `grown` how much bigger than before. */
  write(place: { pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3 }, grown: THREE.Vector3): Op[];
}

export interface View {
  root: THREE.Object3D;
  items: Item[];
  /** Where the camera looks from at first, and what the steps of the grid and of moving are, in metres. */
  look: { from: [number, number, number]; at: [number, number, number]; step: number };
  background: string;
  fog?: boolean;
  /** Height of the grid. */
  floor?: number;
  tick?(dt: number, camera: THREE.PerspectiveCamera): void;
  /** What the mouse finds when something is placed, and the height it is placed at where there is nothing. */
  ground?: THREE.Object3D;
  level?: number;
  /** Draws everything itself, as for the view through the eyes of the player. */
  render?(renderer: THREE.WebGLRenderer, wide: number, high: number): void;
}

/** Things stand on what faces up, not on the side of a wall. */
function up(h: THREE.Intersection): boolean {
  if (!h.face) return false;
  const all = h.object.matrixWorld.clone();
  if (h.instanceId !== undefined) { const own = new THREE.Matrix4(); (h.object as THREE.InstancedMesh).getMatrixAt(h.instanceId, own); all.multiply(own); }
  return h.face.normal.clone().transformDirection(all).y > 0.5;
}

/** Something that follows the mouse until it is put down. */
export interface Placing { ghost: THREE.Object3D; move(at: THREE.Vector3): void; drop(): void }

const ACCENT = "#00a868";
const edges = new THREE.LineBasicMaterial({ color: ACCENT, depthTest: false, transparent: true });

/** The 3D picture in the middle of the editor. There is one, and every tab shows its own view in it. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);
  readonly scene = new THREE.Scene();
  view: View | null = null;
  onpick: (key: string | null, add: boolean) => void = () => {};
  onmove: (ops: Op[]) => void = () => {};
  private orbit: OrbitControls;
  private gizmo: TransformControls;
  private pivot = new THREE.Group();
  private grid: THREE.GridHelper | null = null;
  private marks: THREE.LineSegments[] = [];
  private selected: Item[] = [];
  private start = new THREE.Matrix4();
  private starts: THREE.Matrix4[] = [];
  private last = performance.now();
  private box: HTMLElement;
  private sun = new THREE.DirectionalLight("#ecfffb", 1.9);

  constructor(box: HTMLElement) {
    this.box = box;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.autoClear = false;
    box.append(this.renderer.domElement);
    this.sun.position.set(0.35, 1, 0.55);
    this.scene.add(new THREE.HemisphereLight("#f4ffff", "#cfe0dd", 1.75), this.sun, this.pivot);
    const { domElement } = this.renderer;
    domElement.tabIndex = 0;
    this.orbit = new OrbitControls(this.camera, domElement);
    this.orbit.zoomToCursor = true;
    this.gizmo = new TransformControls(this.camera, domElement);
    this.gizmo.setSize(0.8);
    this.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener("dragging-changed", ({ value }) => { this.orbit.enabled = !value; if (value) this.grab(); else this.drop(); });
    this.gizmo.addEventListener("objectChange", () => this.carry());
    let down = { x: 0, y: 0 };
    domElement.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; domElement.focus({ preventScroll: true }); });
    domElement.addEventListener("pointerup", (e) => { if (e.button === 0 && !this.dragged && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) { if (this.placing) { this.aim = e; this.point(); this.placing.drop(); } else this.pick(e); } this.dragged = false; });
    domElement.addEventListener("pointermove", (e) => { if (this.placing && !e.buttons) this.aim = e; });
    new ResizeObserver(() => this.resize()).observe(box);
    this.resize();
    requestAnimationFrame(this.frame);
  }
  private dragged = false;
  private placing: Placing | null = null;
  private aim: PointerEvent | null = null;

  /** Lets something follow the mouse over the ground. Each click puts one down. Null ends it. */
  place(p: Placing | null) {
    this.placing?.ghost.removeFromParent();
    this.placing = p;
    this.aim = null;
    if (!p) return;
    p.ghost.visible = false;
    this.scene.add(p.ghost);
  }
  private ray(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    ray.params.Line.threshold = 0;
    return ray;
  }
  private point() {
    if (!this.aim || !this.placing || !this.view) return;
    const ray = this.ray(this.aim), hit = this.view.ground && ray.intersectObject(this.view.ground, true).find((h) => (h.object as THREE.Mesh).isMesh && up(h));
    const at = hit?.point ?? ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(this.view.level ?? 0)), new THREE.Vector3());
    this.aim = null;
    this.placing.ghost.visible = !!at;
    if (at) this.placing.move(at);
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.box;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Shows another view. With `stay` the camera keeps its place, as after a change to the same thing. */
  show(view: View, stay = false) {
    this.select([]);
    if (this.view) {
      this.view.root.removeFromParent();
      // What the game still uses is sent to the graphics card again when it is next drawn.
      this.view.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    this.view = view;
    this.scene.add(view.root);
    this.scene.background = new THREE.Color(view.background);
    this.scene.fog = view.fog ? new THREE.Fog(view.background, 150, 900) : null;
    view.root.updateMatrixWorld(true);
    this.orbit.enabled = !view.render;
    if (stay) return;
    this.grid?.removeFromParent();
    this.grid?.dispose();
    const { step, from, at } = view.look, cell = step * 10;
    this.grid = new THREE.GridHelper(cell * 40, 40, "#9fb3ae", "#d3deda");
    this.grid.position.y = view.floor ?? 0;
    this.scene.add(this.grid);
    this.camera.near = Math.max(0.005, step * 0.5);
    this.camera.position.set(...from);
    this.camera.updateProjectionMatrix();
    this.orbit.target.set(...at);
    if (view.items.length && !view.fog) this.frameSelection();
    this.orbit.update();
    this.snap = this.snapping;
  }

  private snapping = false;
  get snap() { return this.snapping; }
  set snap(on) {
    this.snapping = on;
    const step = this.view?.look.step ?? 0.01;
    this.gizmo.setTranslationSnap(on ? step : null);
    this.gizmo.setRotationSnap(on ? Math.PI / 36 : null);
    this.gizmo.setScaleSnap(on ? 0.05 : null);
  }
  get tool() { return this.gizmo.getMode() as Tool; }
  set tool(tool) { this.gizmo.setMode(tool); this.attach(); }
  set gridOn(on: boolean) { if (this.grid) this.grid.visible = on; }

  select(keys: string[]) {
    for (const m of this.marks) { m.removeFromParent(); m.geometry.dispose(); }
    this.marks = [];
    this.selected = (this.view?.items ?? []).filter((i) => keys.includes(i.key));
    for (const { object } of this.selected) object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 20), edges);
      line.renderOrder = 9;
      line.raycast = () => {};
      this.marks.push(line);
      line.userData.of = mesh;
      line.matrixAutoUpdate = false;
      this.scene.add(line);
    });
    this.attach();
  }

  private attach() {
    const able = this.selected.length > 0 && this.selected.every((i) => i.can[this.tool]) && !this.view?.render;
    if (!able) return void this.gizmo.detach();
    const one = this.selected.length === 1 ? this.selected[0].object : null;
    this.pivot.scale.set(1, 1, 1);
    this.pivot.quaternion.identity();
    if (one) {
      one.updateWorldMatrix(true, false);
      one.matrixWorld.decompose(this.pivot.position, this.pivot.quaternion, new THREE.Vector3());
    } else {
      this.pivot.position.set(0, 0, 0);
      for (const { object } of this.selected) this.pivot.position.add(new THREE.Vector3().setFromMatrixPosition(object.matrixWorld));
      this.pivot.position.divideScalar(this.selected.length);
    }
    this.pivot.updateMatrixWorld(true);
    this.gizmo.setSpace(one && this.tool !== "translate" ? "local" : "world");
    this.gizmo.attach(this.pivot);
  }

  private grab() {
    this.dragged = true;
    this.pivot.updateMatrixWorld(true);
    this.start.copy(this.pivot.matrixWorld).invert();
    this.starts = this.selected.map((i) => i.object.matrixWorld.clone());
  }
  private carry() {
    if (!this.starts.length) return;
    // Several at once only grow evenly, because a turned one would be skewed.
    if (this.selected.length > 1 && this.tool === "scale") { const { x, y, z } = this.pivot.scale; this.pivot.scale.setScalar([x, y, z].reduce((a, b) => (Math.abs(b - 1) > Math.abs(a - 1) ? b : a))); }
    this.pivot.updateMatrixWorld(true);
    const change = this.pivot.matrixWorld.clone().multiply(this.start);
    this.selected.forEach(({ object }, i) => {
      const local = change.clone().multiply(this.starts[i]);
      if (object.parent) local.premultiply(object.parent.matrixWorld.clone().invert());
      local.decompose(object.position, object.quaternion, object.scale);
      object.updateMatrixWorld(true);
    });
  }
  private drop() {
    const ops = this.selected.flatMap(({ object, write }, i) => {
      const before = new THREE.Vector3().setFromMatrixScale(this.starts[i]), now = new THREE.Vector3().setFromMatrixScale(object.matrixWorld), abs = (v: number) => Math.max(0.0001, Math.abs(v));
      object.scale.set(abs(object.scale.x), abs(object.scale.y), abs(object.scale.z));
      return write({ pos: object.position, rot: new THREE.Euler().setFromQuaternion(object.quaternion), scale: object.scale }, new THREE.Vector3(abs(now.x / before.x), abs(now.y / before.y), abs(now.z / before.z)));
    });
    this.starts = [];
    if (ops.length) this.onmove(ops);
  }

  private pick(e: PointerEvent) {
    if (!this.view || this.view.render) return;
    const ray = this.ray(e);
    let best: { key: string; at: number } | null = null;
    for (const { key, object } of this.view.items) {
      if (object.userData.hidden) continue;
      // A point lies on top of the parts, so that it can always be reached.
      const hit = ray.intersectObject(object, true).find((h) => (h.object as THREE.Mesh).isMesh), at = hit && hit.distance - (object.userData.above ? 1000 : 0);
      if (at !== undefined && (!best || at < best.at)) best = { key, at };
    }
    this.onpick(best?.key ?? null, e.shiftKey || e.ctrlKey || e.metaKey);
  }

  /** Moves the camera so that the selection, or everything, fills the picture. */
  frameSelection() {
    const box = new THREE.Box3(), items = this.selected.length ? this.selected : this.view?.items ?? [];
    for (const { object } of items) if (!object.userData.above || this.selected.length) box.expandByObject(object);
    if (box.isEmpty()) return;
    const at = box.getCenter(new THREE.Vector3()), far = Math.max(box.getSize(new THREE.Vector3()).length(), (this.view?.look.step ?? 0.01) * 8) * 1.5, way = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(at);
    this.camera.position.copy(at).addScaledVector(way, far);
  }
  /** Looks along an axis at the same distance. */
  lookFrom(way: [number, number, number]) {
    const far = this.camera.position.distanceTo(this.orbit.target);
    this.camera.position.copy(this.orbit.target).addScaledVector(new THREE.Vector3(...way).normalize(), far);
  }

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.last) / 1000), { view, renderer } = this;
    this.last = now;
    if (!view || !this.box.clientWidth) return;
    view.tick?.(dt, this.camera);
    this.point();
    renderer.clear();
    if (view.render) return view.render(renderer, this.box.clientWidth, this.box.clientHeight);
    this.orbit.update();
    for (const m of this.marks) { m.matrix.copy((m.userData.of as THREE.Object3D).matrixWorld); m.matrixWorldNeedsUpdate = true; }
    renderer.render(this.scene, this.camera);
  };
}
