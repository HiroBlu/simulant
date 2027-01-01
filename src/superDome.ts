// The look of the ultimate: a sphere of hexagons that opens from the floor up, ripples where it stops a shot, and folds away.
import * as THREE from "three";
import type { Vec } from "./body.ts";
import { ELECTRIC, type Palette } from "./palettes.ts";

const OPEN = 0.4, CLOSE = 0.4, WARN = 2, RIPPLE = 0.7, HITS = 6;
/** Triangles along each edge of the ball that the cells are cut from. Makes 10 n² + 2 cells: hexagons, and 12 pentagons. */
const FINE = 6;

/** One cell for every corner of a fine ball of triangles. `rim` runs from 0 in the middle of a cell to 1 at its edge. */
export function cells(fine = FINE): THREE.BufferGeometry {
  const ball = new THREE.IcosahedronGeometry(1, fine - 1).getAttribute("position");
  const around = new Map<string, { center: THREE.Vector3; corners: THREE.Vector3[] }>();
  for (let i = 0; i < ball.count; i += 3) {
    const face = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(ball, i + k));
    const middle = face[0].clone().add(face[1]).add(face[2]).normalize();
    for (const v of face) {
      const key = v.toArray().map((n) => Math.round(n * 1e3) + 0).join();
      if (!around.has(key)) around.set(key, { center: v, corners: [] });
      around.get(key)!.corners.push(middle);
    }
  }
  const position: number[] = [], center: number[] = [], rim: number[] = [], late: number[] = [];
  let n = 0;
  for (const { center: c, corners } of around.values()) {
    const x = new THREE.Vector3(Math.abs(c.y) < 0.9 ? 0 : 1, Math.abs(c.y) < 0.9 ? 1 : 0, 0).cross(c).normalize(), y = c.clone().cross(x);
    const turn = (p: THREE.Vector3) => Math.atan2(p.dot(y), p.dot(x));
    corners.sort((a, b) => turn(a) - turn(b));
    const some = (n++ * 0.618) % 1;
    corners.forEach((a, i) => {
      position.push(...c.toArray(), ...a.toArray(), ...corners[(i + 1) % corners.length].toArray());
      rim.push(0, 1, 1);
      for (let k = 0; k < 3; k++) {
        center.push(...c.toArray());
        late.push(some);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("center", new THREE.Float32BufferAttribute(center, 3));
  g.setAttribute("rim", new THREE.Float32BufferAttribute(rim, 1));
  g.setAttribute("late", new THREE.Float32BufferAttribute(late, 1));
  return g;
}

export class SuperDome {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** Seconds since it opened, and since it began to fold away. */
  private age = 0;
  private closing = -1;
  private next = 0;

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.Mesh(cells(), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: {
        opened: { value: 0 }, closed: { value: 0 }, warn: { value: 0 }, time: { value: 0 }, inside: { value: 0 },
        /** Where each ripple starts, as a direction from the middle, and its age in w. */
        hits: { value: Array.from({ length: HITS }, () => new THREE.Vector4(0, 1, 0, 9)) },
        tone: { value: new THREE.Color() }, edge: { value: new THREE.Color() }, hot: { value: new THREE.Color("#FFFFFF") },
      },
      vertexShader: `
        attribute vec3 center; attribute float rim, late;
        uniform float opened, closed; uniform vec4 hits[${HITS}];
        varying float vRim, vNew, vWave, vLate; varying vec3 vSeen;
        void main() {
          // Cells grow from the floor to the top, and fall away in no order.
          float height = (center.y + 0.2) / 1.2;
          float k = clamp((opened * 1.35 - max(0.0, height) * 0.8 - late * 0.2) / 0.35, 0.0, 1.0);
          float gone = clamp((closed * 1.5 - late * 0.5), 0.0, 1.0);
          vNew = max(1.0 - k, gone); vRim = rim; vLate = late; vWave = 0.0;
          for (int i = 0; i < ${HITS}; i++) {
            // Whole cells light up, first where it was hit and then in a ring around it.
            float away = acos(clamp(dot(center, hits[i].xyz), -1.0, 1.0)), age = hits[i].w / ${RIPPLE.toFixed(2)};
            if (age < 1.0) vWave = max(vWave, (1.0 - age) * smoothstep(0.16, 0.0, abs(away - age * 0.75)));
          }
          vec3 at = mix(center, position, k * (1.0 - gone)) * (1.0 + 0.12 * gone + 0.25 * (1.0 - k) - 0.012 * vWave);
          vec4 seen = modelViewMatrix * vec4(at, 1.0);
          vSeen = seen.xyz;
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: `
        uniform float warn, time, inside; uniform vec3 tone, edge, hot;
        varying float vRim, vNew, vWave, vLate; varying vec3 vSeen;
        void main() {
          float px = fwidth(vRim) + 1e-4, line = smoothstep(0.93 - px, 0.93, vRim);
          // From inside, the cells in the middle of the view fade so that aiming stays clear.
          float middle = -normalize(vSeen).z, clear = inside * smoothstep(0.86, 0.985, middle);
          // Cells stutter in the last seconds.
          float weak = warn * step(0.55, fract(sin(vLate * 913.0 + floor(time * 9.0)) * 437.5));
          float shimmer = 0.03 * sin(time * 1.6 + vLate * 20.0);
          float alpha = mix(mix(0.2, 0.07, inside) + shimmer, mix(0.9, 0.55, inside), line);
          alpha *= (1.0 - 0.8 * clear) * (1.0 - 0.7 * weak);
          float glow = clamp(vWave * 1.2 + vNew * 0.8, 0.0, 1.0);
          alpha += vWave * mix(0.75, 0.5, inside) * (1.0 - 0.5 * clear) + 0.3 * vNew * step(vNew, 0.999);
          gl_FragColor = vec4(mix(mix(tone, edge, line), hot, glow * 0.75), min(alpha, 1.0));
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    // It is mostly seen from inside, so its own bounds say nothing.
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  applyPalette(p: Palette) {
    const { tone, edge } = this.mesh.material.uniforms, night = p.sky.stars > 0;
    tone.value.set(ELECTRIC.face);
    // Deeper lines, which still show against a bright sky.
    edge.value.set(ELECTRIC.bolt).lerp(new THREE.Color(ELECTRIC.halo), night ? 0 : 0.25);
  }

  /** It opens at the middle of the sphere. */
  open(at: Vec, radius: number) {
    this.mesh.position.set(at.x, at.y, at.z);
    this.mesh.scale.setScalar(radius);
    this.mesh.visible = true;
    this.age = 0;
    this.closing = -1;
    for (const h of this.mesh.material.uniforms.hits.value) h.w = 9;
  }

  /** A ripple from a point on the surface. */
  hit(at: Vec) {
    const h = this.mesh.material.uniforms.hits.value[this.next++ % HITS] as THREE.Vector4;
    const d = new THREE.Vector3(at.x, at.y, at.z).sub(this.mesh.position).normalize();
    h.set(d.x, d.y, d.z, 0);
  }

  close() { if (this.mesh.visible && this.closing < 0) this.closing = 0; }

  reset() { this.mesh.visible = false; }

  /** `left` is how many seconds it still stands. */
  update(dt: number, left: number, eye: Vec) {
    if (!this.mesh.visible) return;
    this.age += dt;
    if (this.closing >= 0) this.closing += dt;
    if (this.closing > CLOSE) return this.reset();
    const u = this.mesh.material.uniforms, { x, y, z } = this.mesh.position;
    u.opened.value = Math.min(1, this.age / OPEN);
    u.closed.value = Math.max(0, this.closing) / CLOSE;
    u.warn.value = this.closing < 0 && left < WARN ? 0.5 + 0.5 * (1 - left / WARN) : 0;
    u.time.value = this.age;
    const away = Math.hypot(eye.x - x, eye.y - y, eye.z - z) / this.mesh.scale.x;
    u.inside.value = THREE.MathUtils.smoothstep(1.06 - away, 0, 0.1);
    for (const h of u.hits.value) h.w += dt;
  }
}
