import * as THREE from "three";
import type { Palette } from "./palettes.ts";

// Rivers, waterfalls and the mist under them. Flat colours with crisp edges, like the sky, that move with the time.

const NOISE = `
uniform float waterTime;
uniform vec3 waterDeep, waterFoam;
varying vec3 vWater;
float waterHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float waterNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(waterHash(i), waterHash(i + vec2(1, 0)), f.x), mix(waterHash(i + vec2(0, 1)), waterHash(i + 1.), f.x), f.y);
}
float waterCut(float edge, float v){ float w = fwidth(v) + .004; return smoothstep(edge - w, edge + w, v); }`;

/** A river that drifts toward +z: two tones, with thin lines of foam that stretch along the flow. */
const RIVER = `
  vec2 p = vWater.xz * vec2(.42, .2) - vec2(0., waterTime * .34);
  p.x += .35 * sin(vWater.z * .23 + waterTime * .3);
  float swell = waterNoise(p) * .65 + waterNoise(p * 2.3 + 7.) * .35;
  float line = abs(waterNoise(p * 1.7 + vec2(3., waterTime * .12)) - .5);
  diffuseColor.rgb = mix(waterDeep, diffuseColor.rgb, waterCut(.46, swell));
  diffuseColor.rgb = mix(diffuseColor.rgb, waterFoam, (1. - waterCut(.018, line)) * waterCut(.52, swell) * .85);`;

/** Water that falls, in long streaks with holes between them. Level parts churn. */
const FALLS = `
  float across = vWater.x + vWater.z;
  bool level = abs(normalize(cross(dFdx(vWater), dFdy(vWater))).y) > .6;
  vec2 p = level ? vWater.xz * 1.1 + vec2(sin(waterTime * .9), waterTime * .8) : vec2(across * 1.5, vWater.y * .16 + waterTime * 1.25);
  float a = waterNoise(p) * .6 + waterNoise(p * vec2(2.6, 1.7) + 11.) * .4;
  if (a < (level ? .44 : .27)) discard;
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, waterFoam, .55), waterCut(.4, a));
  diffuseColor.rgb = mix(diffuseColor.rgb, waterFoam, waterCut(.56, a));`;

export class WaterLook {
  private time = { value: 0 };
  private deep = { value: new THREE.Color() };
  private foam = { value: new THREE.Color() };
  readonly river = this.material(RIVER, { roughness: 0.4 });
  readonly falls = this.material(FALLS, { roughness: 1, side: THREE.DoubleSide });
  readonly mist = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.26, depthWrite: false });

  private material(pattern: string, look: THREE.MeshStandardMaterialParameters) {
    const m = new THREE.MeshStandardMaterial(look);
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { waterTime: this.time, waterDeep: this.deep, waterFoam: this.foam });
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWater;").replace("#include <begin_vertex>", `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vWater = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;
        #else
          vWater = (modelMatrix * vec4(position, 1.)).xyz;
        #endif`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>${NOISE}`).replace("#include <color_fragment>", `#include <color_fragment>\n{${pattern}\n}`);
    };
    // Without a key of its own, Three.js would use the first of the two for both.
    m.customProgramCacheKey = () => pattern;
    return m;
  }

  paint(p: Palette) {
    const night = p.sky.stars > 0;
    this.river.color.set(p.roles.water);
    this.falls.color.set(p.roles.water);
    this.deep.value.set(p.roles.water).multiplyScalar(0.72);
    this.foam.value.set(p.roles.water).lerp(new THREE.Color("#ffffff"), night ? 0.4 : 0.88);
    this.mist.color.copy(this.foam.value);
    // The warm sun would make it look like sand.
    if (!night) this.foam.value.multiply(new THREE.Color(0.8, 0.98, 1.2));
  }

  animate(time: number) { this.time.value = time; }
}
