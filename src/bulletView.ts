import * as THREE from "three";
import type { Vec } from "./body.ts";
import type { Bullet } from "./fire/bullets.ts";

/** Bullets, their flash and what they knock loose are warm, so that they are never mistaken for energy, or for the enemies' crimson. */
export const WARM = { tracer: "#ffd58a", flash: "#ffb03b", spark: "#ffc766", light: "#ffb347", idle: "#4a3416" };

const MOST = 220, SPARKS = 160;
/** A tracer is as long as the way it flies in this many seconds, and at most this many metres. */
const TRAIL = { time: 0.018, most: 6, width: 0.02 };
/** From the barrel to here, in metres, a tracer moves over from the gun's muzzle to the line it really flies along. */
const JOIN = 14;

interface Spark { pos: THREE.Vector3; vel: THREE.Vector3; life: number }

/** Draws bullets in flight as short, thin tracers, and sparks where they stop at a wall. */
export class BulletView {
  private tracers: THREE.InstancedMesh;
  private sparks: THREE.InstancedMesh;
  private bits: Spark[] = [];
  /** How far the muzzle was from the true line when each was fired. */
  private seen = new Map<Bullet, THREE.Vector3>();
  private struck = new WeakSet<Bullet>();

  constructor(scene: THREE.Scene) {
    const make = (color: string, count: number) => {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color }), count);
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    };
    this.tracers = make(WARM.tracer, MOST);
    this.sparks = make(WARM.spark, SPARKS);
  }

  reset() {
    this.seen.clear();
    this.bits = [];
    this.tracers.count = this.sparks.count = 0;
  }

  update(list: Bullet[], dt: number, muzzle: THREE.Vector3, eye: THREE.Vector3) {
    const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), forward = new THREE.Vector3(0, 0, 1);
    const at = (p: Vec) => new THREE.Vector3(p.x, p.y, p.z);
    for (const b of this.seen.keys()) if (!list.includes(b)) this.seen.delete(b);
    let n = 0;
    for (const b of list) {
      const d = at(b.vel).normalize(), head = at(b.pos);
      let off = this.seen.get(b);
      if (!off) this.seen.set(b, (off = muzzle.clone().sub(eye.clone().addScaledVector(d, 1))));
      // Once it has stopped, its tail runs up to that place.
      const long = Math.min(TRAIL.most, Math.hypot(b.vel.x, b.vel.y, b.vel.z) * TRAIL.time) * (b.over === null ? 1 : Math.max(0, 1 - b.over / 0.04)), tail = Math.max(1, b.gone - long);
      if (b.over !== null && b.wall && !this.struck.has(b)) {
        this.struck.add(b);
        for (let i = 0; i < 4; i++) this.bits.push({ pos: head.clone(), vel: d.clone().multiplyScalar(-2 - Math.random() * 4).add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(6)), life: 0.12 + Math.random() * 0.14 });
      }
      if (b.gone <= tail || n >= MOST) continue;
      const shift = (gone: number) => off!.clone().multiplyScalar(Math.max(0, 1 - (gone - 1) / JOIN));
      const from = head.clone().addScaledVector(d, tail - b.gone).add(shift(tail)), to = head.add(shift(b.gone)), way = to.clone().sub(from), length = way.length();
      if (length < 0.01) continue;
      // Thinner close by, so that your own shots never fill the view.
      const width = TRAIL.width * Math.min(1, 0.25 + from.distanceTo(eye) / 14);
      turn.setFromUnitVectors(forward, way.divideScalar(length));
      this.tracers.setMatrixAt(n++, matrix.compose(from.add(to).multiplyScalar(0.5), turn, size.set(width, width, length)));
    }
    this.tracers.count = n;
    this.tracers.instanceMatrix.needsUpdate = true;

    this.bits = this.bits.filter((s) => (s.life -= dt) > 0).slice(-SPARKS);
    this.bits.forEach((s, i) => {
      s.vel.y -= 14 * dt;
      s.pos.addScaledVector(s.vel, dt);
      const speed = s.vel.length() || 1, thin = 0.014 * Math.min(1, s.life * 10);
      turn.setFromUnitVectors(forward, s.vel.clone().divideScalar(speed));
      this.sparks.setMatrixAt(i, matrix.compose(s.pos, turn, size.set(thin, thin, Math.min(0.22, speed * 0.03))));
    });
    this.sparks.count = this.bits.length;
    this.sparks.instanceMatrix.needsUpdate = true;
  }
}
