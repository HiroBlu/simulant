import * as THREE from "three";
import type { Weapon } from "./weapons.ts";

/** An empty case: how long and thick it is, in metres, and its colour. */
const CASES: Record<NonNullable<Weapon["look"]["casing"]>, { size: [thick: number, long: number]; color: string }> = {
  pistol: { size: [0.007, 0.016], color: "#d8a84a" },
  rifle: { size: [0.008, 0.032], color: "#d8a84a" },
  shell: { size: [0.015, 0.045], color: "#4b5254" },
  large: { size: [0.016, 0.075], color: "#c9963c" },
};
const LIFE = 0.75, GRAVITY = 4.5;

/** The empty cases that a gun throws out. They fly in the gun's own scene, so they never cross the world behind it. */
export class Casings {
  private pool: { mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshToonMaterial>; vel: THREE.Vector3; spin: THREE.Vector3; life: number }[] = [];
  private next = 0;

  constructor(scene: THREE.Scene, steps: THREE.Texture | null) {
    const shape = new THREE.CylinderGeometry(1, 1, 1, 7).rotateX(Math.PI / 2);
    for (let i = 0; i < 18; i++) {
      const mesh = new THREE.Mesh(shape, new THREE.MeshToonMaterial({ gradientMap: steps }));
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
  }

  /** Throws one out to the right of the gun. `from` is in the scene. */
  eject(kind: keyof typeof CASES, from: THREE.Vector3, gun: THREE.Quaternion) {
    const c = this.pool[this.next++ % this.pool.length], { size: [thick, long], color } = CASES[kind], some = () => Math.random() - 0.5;
    c.mesh.position.copy(from);
    c.mesh.quaternion.copy(gun);
    c.mesh.scale.set(thick, thick, long);
    c.mesh.material.color.set(color);
    c.vel.set(0.95 + some() * 0.4, 0.75 + some() * 0.4, 0.15 + some() * 0.4).applyQuaternion(gun);
    c.spin.set(some() * 14, 16 + some() * 14, some() * 14);
    c.life = LIFE;
  }

  clear() { for (const c of this.pool) c.life = 0; }

  update(dt: number) {
    for (const c of this.pool) {
      c.life -= dt;
      if (!(c.mesh.visible = c.life > 0)) continue;
      c.vel.y -= GRAVITY * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
    }
  }
}
