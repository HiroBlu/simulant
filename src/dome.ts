// The half sphere of the energy grenade: a net of triangles that stands on the floor, with a ring at its foot.
import * as THREE from "three";

/** The upper half of a ball of triangles, with its lowest corners pulled down to the floor. */
const half = (() => {
  const all = new THREE.IcosahedronGeometry(1, 3).getAttribute("position"), out: number[] = [];
  for (let i = 0; i < all.count; i += 3) {
    if (all.getY(i) + all.getY(i + 1) + all.getY(i + 2) <= 0) continue;
    for (let k = i; k < i + 3; k++) {
      const y = Math.max(0, all.getY(k)), flat = Math.hypot(all.getX(k), all.getZ(k)) || 1, wide = Math.sqrt(1 - Math.min(1, y * y)) / flat;
      out.push(all.getX(k) * wide, y, all.getZ(k) * wide);
    }
  }
  return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
})();
const net = new THREE.EdgesGeometry(half, 1);
const ring = new THREE.RingGeometry(0.975, 1, 56).rotateX(-Math.PI / 2).translate(0, 0.01, 0);

export class Dome {
  root = new THREE.Group();
  age = 0;
  radius = 1;
  private skin: THREE.MeshBasicMaterial;
  private lines: THREE.LineBasicMaterial;
  private foot: THREE.MeshBasicMaterial;
  private shell = new THREE.Group();

  constructor(color: THREE.Color) {
    const plain = { color, transparent: true, depthWrite: false };
    this.skin = new THREE.MeshBasicMaterial({ ...plain, side: THREE.DoubleSide });
    this.lines = new THREE.LineBasicMaterial(plain);
    this.foot = new THREE.MeshBasicMaterial({ ...plain, side: THREE.DoubleSide });
    this.shell.add(new THREE.Mesh(half, this.skin), new THREE.LineSegments(net, this.lines));
    this.root.add(this.shell, new THREE.Mesh(ring, this.foot));
  }

  /** Radius in metres, height as a share of the radius, and how strong the skin and the lines are. */
  show(radius: number, height: number, skin: number, lines: number) {
    this.root.scale.setScalar(radius);
    this.shell.scale.y = height;
    this.skin.opacity = skin;
    this.lines.opacity = lines * 0.7;
    this.foot.opacity = lines;
  }

  dispose() {
    for (const m of [this.skin, this.lines, this.foot]) m.dispose();
  }
}
