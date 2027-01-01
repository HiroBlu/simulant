// Draws the small robots on the shelves, which carry glass plates around (shelfCrew.ts).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ShelfRow } from "./map.ts";
import { DARK, FRAME, SHELL, ShelfCrew, WHEELS } from "./shelfCrew.ts";

/** Metres from which they are too small to see. */
const FAR = 70;

interface Bot { root: THREE.Group; arm: THREE.Object3D; plate: THREE.Object3D }

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

export class ShelfBots {
  readonly root = new THREE.Group();
  /** The ones of the game once there is one. Until then, as in the editor, they work by themselves. */
  crew: ShelfCrew;
  private own: ShelfCrew;
  private bots: Bot[] = [];
  private last: number | null = null;

  constructor(rows: ShelfRow[]) {
    this.crew = this.own = new ShelfCrew(rows);
    // The robot faces the shelf along -z, and x is along the rail.
    const white = new THREE.MeshStandardMaterial({ color: SHELL, roughness: 1 }), dark = new THREE.MeshStandardMaterial({ color: DARK, roughness: 1 });
    const light = new THREE.MeshBasicMaterial({ color: "#FF4A4A" }), glass = new THREE.MeshBasicMaterial({ color: "#9AA0A5", transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
    const made = (list: number[][]) => mergeGeometries(list.map(([w, h, d, x, y, z]) => box(w, h, d, x, y, z))), shell = made(FRAME), wheels = made(WHEELS);
    const eyes = mergeGeometries([box(0.2, 0.05, 0.02, 0, 0.3, 0.11), box(0.06, 0.06, 0.02, 0.22, -0.3, 0.11)]);
    const fingers = mergeGeometries([box(0.05, 0.05, 0.34, 0, 0.24, -0.08), box(0.05, 0.05, 0.34, 0, -0.24, -0.08)]), sheet = box(0.025, 0.42, 0.42, 0, 0, -0.1);
    for (const row of rows) for (let i = 0; i < row.bots.length; i++) {
      const root = new THREE.Group(), arm = new THREE.Group(), plate = new THREE.Mesh(sheet, glass);
      for (const [g, m] of [[shell, white], [wheels, dark], [eyes, light]] as const) { const part = new THREE.Mesh(g, m); part.castShadow = m !== light; root.add(part); }
      arm.add(new THREE.Mesh(fingers, dark), plate);
      root.add(arm);
      root.rotation.y = row.nx > 0 ? Math.PI / 2 : -Math.PI / 2;
      this.root.add(root);
      this.bots.push({ root, arm, plate });
    }
  }

  /** `time` is the time of the game, so they stop in a menu. */
  update(time: number, eye: THREE.Vector3) {
    const dt = Math.min(0.1, Math.max(0, time - (this.last ?? time)));
    this.last = time;
    if (this.crew === this.own) this.own.step(dt, eye);
    this.bots.forEach(({ root, arm, plate }, i) => {
      const b = this.crew.all[i], at = this.crew.at(b);
      root.position.set(at.x, at.y, at.z);
      root.visible = !b.dead && root.position.distanceTo(eye) < FAR;
      arm.position.z = -0.42 * b.reach;
      plate.visible = b.holds;
    });
  }
}
