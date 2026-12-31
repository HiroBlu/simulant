// The blast of the energy grenade: a low wall of energy that runs outward over the ground, and the ring that gathers before it.
import * as THREE from "three";

const SIDES = 48;
const wall = new THREE.CylinderGeometry(1, 1, 1, SIDES, 1, true).translate(0, 0.5, 0);
const crest = new THREE.TorusGeometry(1, 0.008, 4, SIDES).rotateX(Math.PI / 2).translate(0, 0, 0);
const trail = new THREE.RingGeometry(0.72, 1, SIDES, 1).rotateX(-Math.PI / 2);
const line = new THREE.RingGeometry(0.975, 1, SIDES, 1).rotateX(-Math.PI / 2);

export class Pulse {
  root = new THREE.Group();
  age = 0;
  private wall: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private crest: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private trail: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private reach: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private gather: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  constructor(color: THREE.Color) {
    const part = (shape: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      this.root.add(m);
      return m;
    };
    [this.wall, this.crest, this.trail, this.reach, this.gather] = [wall, crest, trail, line, line].map(part);
    this.trail.position.y = this.reach.position.y = this.gather.position.y = 0.04;
  }

  /** While it charges: a faint ring shows how far it reaches, and brighter rings run inward, faster and faster. `k` is 0 to 1. */
  charge(k: number, radius: number) {
    this.wall.visible = this.crest.visible = this.trail.visible = false;
    this.reach.scale.set(radius, 1, radius);
    this.reach.material.opacity = 0.25 + 0.35 * k;
    const run = (k * 2 + k * k * 3) % 1, size = Math.max(0.05, radius * (1 - run));
    this.gather.scale.set(size, 1, size);
    this.gather.material.opacity = 0.75 * run * (0.4 + 0.6 * k);
  }

  /** The wave: `r` is how far it has run, `k` from 0 to 1 how far that is of its life, and `rise` its height in metres. */
  blast(r: number, k: number, rise: number) {
    this.reach.visible = this.gather.visible = false;
    const fade = 1 - k * k;
    this.wall.scale.set(r, rise, r);
    this.crest.scale.set(r, r, r);
    this.crest.position.y = rise;
    this.trail.scale.set(r, 1, r);
    this.wall.material.opacity = 0.42 * fade;
    this.crest.material.opacity = 0.95 * fade;
    this.trail.material.opacity = 0.3 * fade;
  }

  dispose() { for (const m of [this.wall, this.crest, this.trail, this.reach, this.gather]) m.material.dispose(); }
}
