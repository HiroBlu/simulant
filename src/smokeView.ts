// A little smoke: thin gray puffs that rise from badly damaged robots and from a drone that came down. Kept faint on purpose.
import * as THREE from "three";
import type { Enemy } from "./enemy.ts";
import type { Wreck } from "./wreck.ts";

/** GUESS: below this share of its health a robot smokes. Puffs a second at first and right before it falls, seconds a puff lasts, and how solid it is. */
export const SMOKING = { below: 0.35, rate: [3, 7], lasts: 1.6, opacity: 0.3, most: 120 };

/** A soft round spot, so that a puff has no edge. */
export function spot() {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = c.height = 64;
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, "rgba(255,255,255,1)");
  fade.addColorStop(0.5, "rgba(255,255,255,0.45)");
  fade.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const UP = new THREE.Vector3(0, 1, 0);

interface Puff { at: THREE.Vector3; drift: THREE.Vector3; size: number; age: number }

export class SmokeView {
  private puffs: Puff[] = [];
  private mesh: THREE.InstancedMesh;
  private late = new WeakMap<object, number>();
  private m = new THREE.Matrix4();
  private v = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ map: spot(), color: "#4a5457", transparent: true, opacity: SMOKING.opacity, depthWrite: false }), SMOKING.most);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  /** Lets puffs out of something at a steady pace. */
  private puff(from: object, rate: number, size: number, at: () => THREE.Vector3, dt: number) {
    let late = (this.late.get(from) ?? Math.random()) + rate * dt;
    for (; late >= 1; late--) this.puffs.push({ at: at(), drift: new THREE.Vector3(Math.random() - 0.5, 1.6 + Math.random(), Math.random() - 0.5).multiplyScalar(0.35), size: size * (0.7 + Math.random() * 0.6), age: 0 });
    this.late.set(from, late);
  }

  update(enemies: Enemy[], wrecks: Wreck[], eye: THREE.Vector3, dt: number) {
    for (const e of enemies) {
      const hurt = 1 - e.hp / (e.def.hp * SMOKING.below);
      if (hurt <= 0 || e.hp <= 0 || e.presence < 1 || e.cloaked > 0.3) continue;
      const { bone, pos } = e.chest, size = 0.12 * Math.sqrt(e.height / 2.2 + 0.2);
      this.puff(e, SMOKING.rate[0] + (SMOKING.rate[1] - SMOKING.rate[0]) * hurt, size, () => { const p = e.pointOn(bone, pos); return new THREE.Vector3(p.x, p.y + size, p.z); }, dt);
    }
    for (const w of wrecks) if (w.smoke > 0 && !w.sinking) this.puff(w, w.fragile ? 14 : 4 * Math.min(1, w.smoke / 2), 0.1, () => w.pieces[0].pos.clone(), dt);
    this.puffs = this.puffs.filter((p) => (p.age += dt) < SMOKING.lasts).slice(-SMOKING.most);
    let n = 0;
    for (const p of this.puffs) {
      p.at.addScaledVector(p.drift, dt);
      // Right in front of the eyes it would only be in the way.
      if (p.at.distanceTo(eye) < 1.5) continue;
      const k = p.age / SMOKING.lasts, s = p.size * (0.5 + 1.8 * k) * Math.min(1, (1 - k) * 2.5);
      this.mesh.setMatrixAt(n++, this.m.lookAt(eye, p.at, UP).scale(this.v.set(s, s, s)).setPosition(p.at));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  reset() { this.puffs = []; }
}
