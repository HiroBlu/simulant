// Fluid tentacles for the enemies in enemies_v6.json. Needs only three.
//
//   const t = new Tentacles(design.tentacles, design.colors.frame, design.colors.glow);   // one per enemy
//   scene.add(t.mesh);                                   // add to the scene, NOT to the enemy's group
//   t.update(dt, enemyRoot, { floor, broken, phase, agitation });    // after moving the enemy's root
//   t.dispose();
//
// Each tentacle is a chain of points that is pulled towards a waving rest pose, keeps its own
// momentum and drags behind the body, so turning, dashing and dodging whip it around by itself.
// Position, yaw, lift, lean, arrival scaling and boss scale are all read from enemyRoot's matrix.
// Decoration only: no hit test, no damage.
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, MeshStandardMaterial, Sphere, Vector3 } from "three";

const POINTS = 16, SIDES = 6, RING = SIDES + 1;
const UP = new Vector3(0, 1, 0), SIDE = new Vector3(1, 0, 0);

/** Dark and wet, with a tip that glows. One material can be shared by every enemy. */
export function tentacleMaterial() {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.1 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * 0.8;");
  };
  return m;
}

let shared = null;

export class Tentacles {
  constructor(specs, frame = "#0E1514", glow = "#12F08A", material = (shared ??= tentacleMaterial())) {
    this.time = Math.random() * 20;
    this.last = new Vector3();
    this.fresh = true;
    this.arms = specs.flatMap((s) => (s.mirror ? [1, -1] : [1]).map((side) => ({ s, side }))).map(({ s, side }, i) => {
      const v = (a) => new Vector3(a[0] * side, a[1], a[2]);
      const dir = v(s.dir).normalize(), hang = v(s.hang).normalize();
      const a = new Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? SIDE : UP).normalize();
      return {
        s, from: v(s.from), dir, hang, a, b: new Vector3().crossVectors(dir, a), offset: i * 2.4,
        size: 0, // grows when it appears and shrinks when it goes
        p: Array.from({ length: POINTS }, () => new Vector3()), q: Array.from({ length: POINTS }, () => new Vector3()),
        rest: Array.from({ length: POINTS }, () => new Vector3()), len: new Float32Array(POINTS),
      };
    });

    const n = this.arms.length * POINTS * RING;
    this.position = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage);
    this.normal = new BufferAttribute(new Float32Array(n * 3), 3).setUsage(DynamicDrawUsage);
    const color = new Float32Array(n * 3), index = [], dark = new Color(frame), light = new Color(glow), c = new Color();
    this.arms.forEach((_, k) => {
      for (let i = 0; i < POINTS; i++) for (let j = 0; j < RING; j++) {
        const v = (k * POINTS + i) * RING + j;
        c.copy(dark).lerp(light, Math.min(1, Math.max(0, (i / (POINTS - 1) - 0.62) / 0.3))).toArray(color, v * 3);
        if (i < POINTS - 1 && j < SIDES) index.push(v, v + 1, v + RING, v + 1, v + RING + 1, v + RING);
      }
    });
    const g = new BufferGeometry();
    g.setAttribute("position", this.position);
    g.setAttribute("normal", this.normal);
    g.setAttribute("color", new BufferAttribute(color, 3));
    g.setIndex(index);
    g.boundingSphere = new Sphere(new Vector3(), 1);
    this.mesh = new Mesh(g, material);
  }

  dispose() { this.mesh.geometry.dispose(); }

  /** agitation: 1 calm, about 2 while attacking or hurt, 3 without a head.
   *  limp: 0 alive, 1 shocked: they hang, drag and twitch. */
  update(dt, root, { floor = -Infinity, broken = false, phase = 1, agitation = broken ? 3 : 1, limp = 0 } = {}) {
    dt = Math.min(dt, 1 / 20);
    this.time += dt * (0.6 + 0.4 * agitation);
    root.updateWorldMatrix(true, false);
    const m = root.matrixWorld, origin = T0.setFromMatrixPosition(m);
    // A teleport must not stretch them across the map.
    if (origin.distanceToSquared(this.last) > 9) this.fresh = true;
    this.last.copy(origin);

    for (const t of this.arms) {
      const { s } = t;
      const shown = (s.when !== "broken" || broken) && (s.when !== "whole" || !broken) && phase >= (s.phase ?? 1);
      t.size = this.fresh && s.when !== "broken" ? +shown : Math.max(0, Math.min(1, t.size + (shown ? dt : -dt) / 0.35));

      // Where it would like to be: a curve from dir to hang, with a wave running down it.
      const step = (s.len * t.size) / (POINTS - 1), wave = (s.wave ?? 0.45) * (0.75 + 0.25 * agitation) * (1 - 0.85 * limp);
      t.rest[0].copy(t.from);
      for (let i = 1; i < POINTS; i++) {
        const u = i / (POINTS - 1), w = this.time * 2.6 - u * 5.5 + t.offset, d = T1;
        d.copy(t.dir).lerp(t.hang, Math.pow(u, 0.7)).normalize();
        d.addScaledVector(t.a, Math.sin(w) * wave * u * 1.6).addScaledVector(t.b, Math.cos(w * 0.73 + 1) * wave * u * 1.2).normalize();
        t.rest[i].copy(t.rest[i - 1]).addScaledVector(d, step);
      }
      for (const r of t.rest) r.applyMatrix4(m);
      for (let i = 1; i < POINTS; i++) t.len[i] = t.rest[i].distanceTo(t.rest[i - 1]);

      if (this.fresh) for (let i = 0; i < POINTS; i++) t.q[i].copy(t.p[i].copy(t.rest[i]));
      else {
        const keep = Math.exp(-3.2 * dt);
        for (let i = 1; i < POINTS; i++) {
          const u = i / (POINTS - 1), p = t.p[i], q = t.q[i], vel = T1.copy(p).sub(q).multiplyScalar(keep);
          q.copy(p);
          p.add(vel).lerp(t.rest[i], 1 - Math.exp(-(16 - 13 * u) * (1 - 0.88 * limp) * dt));
          p.y -= 9 * limp * dt * dt;
          // A spark runs through it now and then.
          if (limp > 0.3 && Math.random() < 0.9 * dt) p.addScaledVector(t.a, (Math.random() - 0.5) * 0.35 * u * m.getMaxScaleOnAxis());
        }
        t.p[0].copy(t.rest[0]);
        for (let i = 1; i < POINTS; i++) {
          const p = t.p[i], d = T1.copy(p).sub(t.p[i - 1]), l = d.length();
          if (l > 1e-6) p.copy(t.p[i - 1]).addScaledVector(d, t.len[i] / l);
          if (p.y < floor + 0.04) p.y = floor + 0.04;
        }
      }
      this.skin(t, origin, m.getMaxScaleOnAxis());
    }
    this.fresh = false;
    this.mesh.position.copy(origin);
    this.mesh.geometry.boundingSphere.radius = Math.max(...this.arms.map((t) => t.from.length() + t.s.len)) * m.getMaxScaleOnAxis() * 1.1;
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }

  /** Wraps a tube around the points. Swellings travel to the tip like fluid being pumped. */
  skin(t, origin, scale) {
    const k = this.arms.indexOf(t), [r0, r1] = t.s.r, P = this.position.array, N = this.normal.array;
    const x = T2.copy(t.a);
    for (let i = 0; i < POINTS; i++) {
      const u = i / (POINTS - 1), p = t.p[i];
      const d = T1.copy(t.p[Math.min(i + 1, POINTS - 1)]).sub(t.p[Math.max(i - 1, 0)]);
      if (d.lengthSq() < 1e-10) d.copy(UP); else d.normalize();
      // Carry the frame along, so the tube never twists.
      x.addScaledVector(d, -x.dot(d));
      if (x.lengthSq() < 1e-6) x.crossVectors(d, Math.abs(d.y) > 0.9 ? SIDE : UP);
      x.normalize();
      const y = T3.crossVectors(d, x);
      const swell = 1 + 0.38 * Math.sin(u * 13 - this.time * 5 + t.offset) * Math.sin(Math.PI * Math.min(1, u * 1.15));
      const r = i === POINTS - 1 ? 0 : (r0 + (r1 - r0) * u) * swell * scale * Math.min(1, t.size * 1.5);
      for (let j = 0; j < RING; j++) {
        const a = (j / SIDES) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), v = ((k * POINTS + i) * RING + j) * 3;
        for (let e = 0; e < 3; e++) {
          const n = x.getComponent(e) * c + y.getComponent(e) * s;
          N[v + e] = n;
          P[v + e] = p.getComponent(e) - origin.getComponent(e) + n * r;
        }
      }
    }
  }
}
const T0 = new Vector3(), T1 = new Vector3(), T2 = new Vector3(), T3 = new Vector3();
