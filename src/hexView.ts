// Draws the shield of hexagons that bigger enemies raise. The cells come from hexShield.ts.
import * as THREE from "three";
import type { Enemy } from "./enemy.ts";
import type { Shell } from "./hexShield.ts";
import { SHELLS, tonesOf, VISORS } from "./models.ts";
import { Visor } from "./behaviours/visor.ts";

const shapes = new Map<Shell, THREE.BufferGeometry>();

/** Every cell is a fan of triangles. `rim` runs from 0 in its middle to 1 at its edge. */
function shape(shell: Shell) {
  let g = shapes.get(shell);
  if (g) return g;
  const position: number[] = [], center: number[] = [], rim: number[] = [], order: number[] = [];
  shell.cells.forEach((c, n) => {
    const late = c.order * 0.8 + ((n * 0.618) % 1) * 0.2;
    c.rim.forEach((a, i) => {
      const b = c.rim[(i + 1) % c.rim.length];
      position.push(...c.center.toArray(), ...a.toArray(), ...b.toArray());
      rim.push(0, 1, 1);
      for (let k = 0; k < 3; k++) {
        center.push(...c.center.toArray());
        order.push(late);
      }
    });
  });
  g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("center", new THREE.Float32BufferAttribute(center, 3));
  g.setAttribute("rim", new THREE.Float32BufferAttribute(rim, 1));
  g.setAttribute("order", new THREE.Float32BufferAttribute(order, 1));
  shapes.set(shell, g);
  return g;
}

export class HexView {
  readonly group = new THREE.Group();
  private walls: { shell: Shell; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> }[];
  private enemy: Enemy;
  /** Set when this is the small pane over the cameras. */
  private visor: Visor | null;

  constructor(enemy: Enemy, visor: Visor | null = null) {
    this.enemy = enemy;
    this.visor = visor;
    this.walls = (visor ? [VISORS[enemy.kind]!] : SHELLS[enemy.kind]).map((shell) => {
      const mesh = new THREE.Mesh(shape(shell), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: {
          grown: { value: 0 }, strength: { value: 1 }, time: { value: 0 }, struck: { value: new THREE.Vector3() }, since: { value: 9 }, reach: { value: 0.5 + enemy.height * 0.22 },
          tone: { value: new THREE.Color(tonesOf(enemy.kind, enemy.faction).shield) }, edge: { value: new THREE.Color(tonesOf(enemy.kind, enemy.faction).shieldEdge) }, hot: { value: new THREE.Color("#FFFFFF") },
        },
        vertexShader: `
          attribute vec3 center; attribute float rim, order; uniform float grown; varying float vRim, vNew, vOrder; varying vec3 vCenter;
          void main() {
            float k = clamp((grown * 1.3 - order) / 0.3, 0.0, 1.0);
            vRim = rim; vNew = 1.0 - k; vOrder = order; vCenter = center;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(center, position, k * 0.97), 1.0);
          }`,
        fragmentShader: `
          uniform float strength, time, since, reach; uniform vec3 tone, edge, hot, struck; varying float vRim, vNew, vOrder; varying vec3 vCenter;
          void main() {
            float px = fwidth(vRim) + 1e-4, line = smoothstep(0.9 - px, 0.9, vRim);
            // A hit lights the cells around it, and the light runs outward.
            float away = distance(vCenter, struck) / reach, wave = max(0.0, 1.0 - since * 2.6) * smoothstep(1.0, 0.0, abs(away - since * 4.0) * 1.4);
            // Cells stutter when it is nearly gone.
            float weak = smoothstep(0.4, 0.05, strength) * step(0.4, fract(sin(vOrder * 913.0 + floor(time * 14.0)) * 437.5));
            float glow = clamp(wave + vNew, 0.0, 1.0);
            float alpha = mix(0.18 + 0.12 * strength + 0.05 * sin(time * 2.0 + vOrder * 9.0), 0.8, line) + glow * 0.5;
            gl_FragColor = vec4(mix(mix(tone, edge, line), hot, glow), alpha * (1.0 - 0.75 * weak));
            #include <colorspace_fragment>
          }`,
      }));
      mesh.renderOrder = 2;
      if (shell.bone) mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      return { shell, mesh };
    });
  }

  /** Bright when struck, and stuttering when it is nearly gone. */
  private updateVisor(v: Visor) {
    const e = this.enemy, [{ mesh }] = this.walls, u = mesh.material.uniforms;
    this.group.visible = v.up && e.cloaked < 0.35;
    if (!this.group.visible) return;
    mesh.matrix.copy(e.rig.matrix("head")!);
    mesh.matrixWorldNeedsUpdate = true;
    u.grown.value = 1;
    u.strength.value = v.left / v.d.hp;
    u.time.value = e.age;
    u.since.value = v.since;
    u.reach.value = v.d.height;
    u.struck.value.set(...v.d.at);
  }

  update() {
    if (this.visor) return this.updateVisor(this.visor);
    const e = this.enemy, raising = e.raising > 0;
    this.group.visible = e.shield > 0 || raising;
    if (!this.group.visible) return;
    for (const { shell, mesh } of this.walls) {
      const u = mesh.material.uniforms;
      mesh.visible = shell.fromPhase <= e.phase + 1;
      const held = shell.bone ? e.rig.matrix(shell.bone) : null;
      if (held) {
        mesh.matrix.copy(held);
        mesh.matrixWorldNeedsUpdate = true;
      } else mesh.rotation.y = shell.spin * e.age;
      u.grown.value = raising ? e.raising / e.def.hex!.raise : 1;
      u.strength.value = raising ? 1 : e.shield / e.def.hex!.hp;
      u.time.value = e.age;
      u.since.value = e.struck?.age ?? 9;
      if (!e.struck) continue;
      const { x, y, z } = e.struck.at;
      u.struck.value.set(x - e.pos.x, y - e.pos.y - e.lift, z - e.pos.z).applyAxisAngle(mesh.up, -e.yaw - mesh.rotation.y);
      if (held) u.struck.value.applyMatrix4(e.rig.inverse(shell.bone)!);
    }
  }

  dispose() { for (const { mesh } of this.walls) mesh.material.dispose(); }
}
