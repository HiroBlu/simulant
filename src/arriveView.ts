// How enemies teleport in: a curtain of light opens in thin air, the body is built inside it from the
// feet up, and then the curtain folds away. Going away plays the same thing backwards, faster.
import * as THREE from "three";
import { edgeInk } from "./edges.ts";
import type { Enemy } from "./enemy.ts";
import { tonesOf } from "./models.ts";

/** The body's noise, so its edge is made of small blocks. */
const BLOCKS = `
  float block(vec3 p) { p = floor(p * 8.0 + 0.01); return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`;

/** Makes a material appear from the feet up. The outlines run ahead of the body, as a drawing made of light. */
function built<M extends THREE.Material>(from: M, uniforms: Record<string, THREE.IUniform>, outline = false): M {
  const m = from.clone() as M;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBuilt;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvBuilt = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vBuilt; uniform float level, base, tall; uniform vec3 light;${BLOCKS}`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        float up = (vBuilt.y - base) / tall + (block(vBuilt) - 0.5) * ${outline ? "0.05" : "0.2"};
        if (up > level${outline ? " + 0.45" : ""}) discard;`)
      .replace("#include <tonemapping_fragment>", `gl_FragColor.rgb = mix(gl_FragColor.rgb, light, ${outline ? "step(level, up)" : "smoothstep(level - 0.13, level - 0.02, up)"});
        #include <tonemapping_fragment>`);
  };
  m.customProgramCacheKey = () => `built${outline}`;
  return m;
}

interface Looks { body: THREE.MeshStandardMaterial; off: THREE.MeshBasicMaterial; edge: THREE.LineBasicMaterial }

export class ArriveView {
  readonly body: THREE.MeshStandardMaterial;
  readonly glow: THREE.MeshBasicMaterial;
  readonly lines: THREE.LineBasicMaterial;
  /** Add it to the enemy's own group. */
  readonly curtain: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private uniforms = { level: { value: 0 }, base: { value: 0 }, tall: { value: 1 }, light: { value: new THREE.Color() } };
  private enemy: Enemy;
  private get key() { return this.enemy.faction + this.enemy.kind; }
  /** Flyers are drawn larger than the box they collide with. */
  private get height() { return this.enemy.def.fly ? 1.5 : this.enemy.height; }

  /** Finished ones wait here for the next enemy of their kind. Throwing them away would make the browser prepare the shaders again for every wave. */
  private static spare = new Map<string, ArriveView[]>();

  static take(enemy: Enemy, look: Looks): ArriveView {
    const view = ArriveView.spare.get(enemy.faction + enemy.kind)?.pop() ?? new ArriveView(enemy, look);
    view.enemy = enemy;
    return view;
  }

  private constructor(enemy: Enemy, look: Looks) {
    this.enemy = enemy;
    this.uniforms.light.value.set(tonesOf(enemy.kind, enemy.faction).glow);
    this.body = built(look.body, this.uniforms);
    this.glow = built(look.off, this.uniforms); // its lights are out until it wakes up
    this.lines = edgeInk(built(look.edge, this.uniforms, true));
    const { halfWidth, fly } = enemy.def, height = this.height, wide = Math.max(height * 0.8, halfWidth * (enemy.def.rig.kind === "spider" ? 6.5 : 4.5)), tall = height * 1.25;
    const shape = new THREE.PlaneGeometry(wide, tall, 40, 1).translate(0, fly ? 0 : tall / 2, 0);
    this.curtain = new THREE.Mesh(shape, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { open: { value: 0 }, close: { value: 0 }, time: { value: 0 }, level: { value: 0 }, wide: { value: wide }, light: this.uniforms.light },
      vertexShader: `
        uniform float open, time, wide; varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.z += (sin(uv.x * 15.0 + time * 2.3) + 0.6 * sin(uv.x * 27.0 - time * 3.1)) * 0.035 * wide * open;
          p.x *= max(open, 0.012);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform float open, close, time, level; uniform vec3 light; varying vec2 vUv;
        float hash(float n) { return fract(sin(n * 91.7) * 4375.85); }
        void main() {
          float strip = floor(vUv.x * 56.0), n = hash(strip), across = abs(fract(vUv.x * 56.0) - 0.5) * 2.0;
          // Every strip has its own height, and folds away at its own moment.
          float gone = smoothstep(n * 0.7, n * 0.7 + 0.3, close);
          float top = (0.8 + 0.2 * n) * smoothstep(0.0, 0.7, open + 0.25 * n), mid = 0.5;
          if (vUv.y > mix(top, mid, gone) || vUv.y < mix(0.0, mid, gone) || across > 1.0 - gone) discard;
          float rise = fract(vUv.y * (1.2 + n) - time * (0.8 + n) + n * 7.0), streak = smoothstep(0.75, 1.0, rise);
          float side = smoothstep(0.94, 1.0, abs(vUv.x - 0.5) * 2.0), tip = smoothstep(0.0, 0.3, top - vUv.y);
          float scan = smoothstep(0.035, 0.0, abs(vUv.y * 1.25 - level)) * step(0.01, level) * step(level, 1.02);
          float thread = 1.0 - open; // at first it is one bright line
          float fold = 0.5 + 0.5 * sin(vUv.x * 15.0 + time * 2.3 + 1.2); // the folds catch the light
          float a = 0.14 + 0.26 * fold + 0.12 * n + 0.4 * streak + 0.6 * side + 0.6 * scan + thread + 0.5 * gone;
          a *= mix(0.5, 1.0, smoothstep(0.0, 0.25, vUv.y)) * mix(0.08, 1.0, tip);
          gl_FragColor = vec4(mix(light, vec3(1.0), clamp(0.5 * scan + 0.6 * thread + 0.35 * streak, 0.0, 0.8)), clamp(a, 0.0, 0.95));
          #include <colorspace_fragment>
        }`,
    }));
    this.curtain.renderOrder = 1;
  }

  /** `at` is where the enemy's feet are, or the middle of one that flies. */
  update(at: number) {
    const e = this.enemy, p = e.passage!, { height } = this, { fly } = e.def, u = this.curtain.material.uniforms;
    const level = -0.12 + 1.35 * e.presence;
    this.uniforms.level.value = level;
    this.uniforms.tall.value = height;
    this.uniforms.base.value = fly ? at - height / 2 : at;
    u.level.value = level;
    u.open.value = p.open;
    u.close.value = p.close;
    u.time.value = e.age;
  }

  release() {
    this.curtain.removeFromParent();
    const list = ArriveView.spare.get(this.key) ?? [];
    ArriveView.spare.set(this.key, [...list, this]);
  }
}
