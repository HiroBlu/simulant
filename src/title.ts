// What you see when you open the game: its name over a valley that the robots hold. Any key or click leads to the menu.
import { Mesh, OctahedronGeometry, Vector3, type MeshBasicMaterial } from "three";
import { showEnemy } from "./combatView.ts";
import { Enemy } from "./enemy.ts";
import { lensMaterial } from "./lens.ts";
import { tonesOf } from "./models.ts";
import type { Palette } from "./palettes.ts";
import { MapView } from "./scene.ts";
import { terrainHeight } from "./terrain.ts";
import { DRONES, GUARD, OUTPOST, titleMap } from "./titleScene.ts";

const SKIP = "simulant.skipTitle";
/** The next load goes straight to the menu, because the player only picked another map. */
export function skipTitleOnce() { try { sessionStorage.setItem(SKIP, "1"); } catch { /* blocked */ } }
/** Links that open a map, or a tool to test with, go there at once. */
export function titleWanted(): boolean {
  const asked = new URLSearchParams(location.search);
  try {
    const skip = sessionStorage.getItem(SKIP);
    sessionStorage.removeItem(SKIP);
    if (skip) return false;
  } catch { /* blocked */ }
  return !["map", "weapon", "enemy", "object", "tools", "debug"].some((k) => asked.has(k));
}

/** A robot in the scene, that only looks around. */
class Extra {
  readonly enemy: Enemy;
  private model: ReturnType<typeof showEnemy>;
  private home: Vector3;
  private floor: number;
  private turn: number;

  constructor(kind: string, view: MapView, p: Palette, at: Vector3, floor: number, turn: number) {
    this.home = at;
    this.floor = floor;
    this.turn = turn;
    this.enemy = new Enemy(kind, [], { ...at }, Math.random);
    Object.assign(this.enemy, { state: "move", grounded: true, yaw: turn, age: at.x });
    this.model = showEnemy(this.enemy, view.scene, p);
  }
  update(time: number, dt: number, camera: Vector3) {
    const { enemy: e, home } = this;
    e.age += dt;
    if (e.def.fly) { // drifts around its place, and leans into the way it goes
      const t = time * 0.32 + home.x * 2, x = home.x + Math.sin(t) * 1.5, z = home.z + Math.sin(t * 0.8 + 1) * 1.2;
      if (dt > 0) e.vel = { x: (x - e.pos.x) / dt, y: 0, z: (z - e.pos.z) / dt };
      e.pos = { x, y: home.y + Math.sin(t * 0.6) * 0.5, z };
      e.yaw = this.turn + Math.sin(t * 0.5) * 0.7;
    }
    const far = e.yaw + Math.sin(time * 0.25 + home.x) * 0.5;
    e.rig.update(dt, e, { x: e.pos.x + Math.sin(far) * 20, y: e.pos.y + e.height * 0.6, z: e.pos.z + Math.cos(far) * 20 });
    this.model.update(camera, this.floor, dt);
  }
  dispose() { this.model.dispose(); }
}

/** Shows the title until the player goes on. What it returns fades it out, once what comes next is ready. */
export async function showTitle(p: Palette): Promise<() => void> {
  const box = document.getElementById("title")!, map = titleMap(), view = new MapView(box.querySelector("canvas")!, map);
  view.applyPalette(p);
  const land = (x: number, z: number) => terrainHeight(map.terrain!, x, z), foot = land(OUTPOST.x, OUTPOST.z);
  const extras = [
    new Extra("trooper", view, p, new Vector3(GUARD.x, land(GUARD.x, GUARD.z), GUARD.z), land(GUARD.x, GUARD.z), GUARD.yaw),
    ...DRONES.map(([x, y, z], i) => new Extra("drone", view, p, new Vector3(x, foot + y, z), -50, -0.5 + i * 0.35)),
  ];
  const eye = new Mesh(new OctahedronGeometry(1, 1).toNonIndexed(), lensMaterial(tonesOf("trooper").lens));
  eye.geometry.computeVertexNormals();
  const outpost = map.objects.find((o) => o.object.file.id === "titleOutpost")!;
  eye.position.set(...OUTPOST.eye).applyMatrix4(outpost.matrix);
  eye.quaternion.copy(outpost.turned);
  eye.rotateX(0.35); // down at whoever comes, so that it mirrors less of the bright sky
  eye.scale.set(1.3, 1.15, 0.6).multiplyScalar(OUTPOST.size);
  view.scene.add(eye);

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches, { camera } = view, aim = new Vector3();
  let running = true, last = performance.now();
  const from = last;
  const frame = (now: number) => {
    if (!running) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)), time = (now - from) / 1000, sway = still ? 0 : 1;
    last = now;
    // Wide enough for the whole scene on a narrow screen too.
    view.fov = Math.min(80, Math.max(46, (2 * Math.atan(Math.tan(0.63) / camera.aspect) * 180) / Math.PI));
    view.setRush(0);
    camera.position.set(0.5 + Math.sin(time * 0.11) * 1.3 * sway, 4.2 + Math.sin(time * 0.17) * 0.25 * sway, 25);
    camera.lookAt(aim.set(0.5 + Math.sin(time * 0.11) * 0.4 * sway, 9.9, -14));
    camera.updateMatrixWorld();
    for (const e of extras) e.update(time, Math.max(dt, 0.001), camera.position);
    view.render(time);
  };
  requestAnimationFrame(frame);
  box.classList.add("ready");

  await new Promise<void>((go) => {
    const key = (e: KeyboardEvent) => {
      // Keys of the browser stay its own.
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|Shift|Control|Alt|AltGraph|Meta|CapsLock|Tab)$/.test(e.key)) return;
      e.preventDefault();
      done();
    };
    const done = () => {
      removeEventListener("keydown", key);
      box.removeEventListener("click", done);
      go();
    };
    addEventListener("keydown", key);
    box.addEventListener("click", done);
  });
  box.classList.add("leaving");
  // The words go before the next map takes all the time there is.
  await new Promise((go) => setTimeout(go, 220));
  return () => {
    box.classList.add("gone");
    setTimeout(() => {
      running = false;
      for (const e of extras) e.dispose();
      eye.geometry.dispose();
      (eye.material as MeshBasicMaterial).dispose();
      view.dispose();
      box.remove();
    }, 700);
  };
}
