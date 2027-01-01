import * as THREE from "three";
import type { Bed } from "./map.ts";
import type { Palette } from "./palettes.ts";
import { dice } from "./shapes.ts";

/** Grass tufts on each square metre: in planters, and on open fields. */
const DENSITY = 14, FIELD_DENSITY = 11;
/** Fields are drawn in squares of this size, and with fewer tufts far away. */
const TILE = 13;

/** One square of grass. Its tufts are in random order, so drawing only the first ones thins it evenly. */
interface Tile { mesh: THREE.InstancedMesh; tint: number[]; x: number; z: number }

/** Grass that bends as gusts of wind cross it. */
export class Grass {
  readonly group = new THREE.Group();
  private time = { value: 0 };
  private tiles: Tile[] = [];

  constructor(beds: Bed[], ground?: (x: number, z: number) => number) {
    const random = dice(4242), shape = this.tuft();
    const materials = new Map<number, THREE.Material>();
    for (const bed of beds) {
      const wind = bed.wind ?? 0.3, field = bed.w > 20, density = field ? FIELD_DENSITY : DENSITY;
      if (!materials.has(wind)) materials.set(wind, this.material(wind));
      const nx = Math.ceil(bed.w / TILE), nz = Math.ceil(bed.d / TILE), w = bed.w / nx, d = bed.d / nz;
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const cx = bed.x - bed.w / 2 + (i + 0.5) * w, cz = bed.z - bed.d / 2 + (j + 0.5) * d;
        const spots: [number, number][] = [];
        for (let n = 0; n < w * d * density; n++) {
          const dx = cx - bed.x + (random() - 0.5) * w, dz = cz - bed.z + (random() - 0.5) * d, turn = bed.turn ?? 0, c = bed.clear;
          const x = bed.x + dx * Math.cos(turn) + dz * Math.sin(turn), z = bed.z - dx * Math.sin(turn) + dz * Math.cos(turn);
          if (!c || Math.hypot(x - c.x, z - c.z) > c.r + 0.1) spots.push([x, z]);
        }
        const mesh = new THREE.InstancedMesh(shape, materials.get(wind)!, spots.length), tint: number[] = [];
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
        spots.forEach(([x, z], k) => {
          const [low, high] = bed.height ?? (field ? [0.4, 0.85] : [0.28, 0.6]), size = low + random() * (high - low), wide = bed.height ? size * 1.6 : 1.15;
          const y = ground ? ground(x, z) - 0.04 : bed.y;
          mesh.setMatrixAt(k, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(wide, size, wide)));
          tint.push(random());
        });
        mesh.computeBoundingSphere();
        mesh.raycast = () => {}; // the editor picks the ground under it
        this.tiles.push({ mesh, tint, x: cx, z: cz });
        this.group.add(mesh);
      }
    }
  }

  /** One tuft is three blades, each a single triangle. */
  private tuft() {
    const v: number[] = [], shade: number[] = [];
    for (let i = 0; i < 3; i++) {
      const a = i * 2.2, c = Math.cos(a), s = Math.sin(a), x = Math.cos(a * 1.7) * 0.08, z = Math.sin(a * 1.7) * 0.08;
      const top = [1, 0.75, 0.6][i];
      v.push(x - c * 0.045, 0, z - s * 0.045, x + c * 0.045, 0, z + s * 0.045, x + s * 0.12, top, z - c * 0.12);
      shade.push(...Array(6).fill(0.62), ...Array(3).fill(1.08));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(shade, 3));
    return g;
  }

  private material(wind: number) {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.time = this.time;
      shader.uniforms.wind = { value: wind };
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float time, wind;").replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 at = instanceMatrix[3].xyz;
        // Gusts roll over the field as wide, uneven waves, with a quick flutter on top.
        float roll = dot(at.xz, vec2(.10, .055)) - time * 1.15;
        float gust = smoothstep(-.3, 1., sin(roll + .8 * sin(at.z * .09 + time * .21)) * .7 + .3 * sin(roll * 2.3 + at.x * .06));
        float flutter = sin(time * 4.1 + at.x * 2. + at.z * 1.3);
        float bend = (.12 + gust * .75 + flutter * .07) * wind * position.y * position.y;
        // Tufts are turned at random, so bend along the wind in world space.
        transformed += vec3(dot(instanceMatrix[0].xyz, vec3(.88, 0., .47)), 0., dot(instanceMatrix[2].xyz, vec3(.88, 0., .47))) * bend * .7;
        transformed.y -= bend * .25;
        vColor.rgb *= 1. + gust * wind * .3 * position.y;`);
    };
    return material;
  }

  applyPalette(p: Palette) {
    const low = new THREE.Color(p.roles.leafA), high = new THREE.Color(p.roles.leafC), c = new THREE.Color();
    for (const { mesh, tint } of this.tiles) {
      tint.forEach((t, i) => mesh.setColorAt(i, c.lerpColors(low, high, 0.25 + t * 0.6)));
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  update(time: number, eye: THREE.Vector3) {
    this.time.value = time;
    for (const { mesh, tint, x, z } of this.tiles) {
      const away = Math.max(0, Math.hypot(x - eye.x, z - eye.z) - TILE), share = Math.max(0.3, Math.min(1, 1.25 - away / 45));
      mesh.count = Math.round(tint.length * share);
      mesh.visible = away < 160;
    }
  }
}
