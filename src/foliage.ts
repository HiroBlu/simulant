import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Bed, Role, Tree } from "./map.ts";
import type { Palette } from "./palettes.ts";

/** Grass tufts on each square metre: in planters, and on open fields. */
const DENSITY = 14, FIELD_DENSITY = 11;
/** Fields are drawn in squares of this size, and with fewer tufts far away. */
const TILE = 13;

/** The same "random" numbers every time, so plants never move between visits. */
function dice(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** A squashed ball of leaves with uneven flat faces. */
function clump(random: () => number, radius: number, squash: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, 1);
  const p = g.attributes.position, moved = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    // Corners shared by several faces must move together.
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join();
    const k = moved.get(key) ?? 0.8 + random() * 0.35;
    moved.set(key, k);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * squash, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

function limb(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number) {
  const d = to.clone().sub(from), l = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, l, 5).toNonIndexed();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(l)));
  g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  g.computeVertexNormals();
  return g;
}

/** Every tree in the map, merged into one mesh for each colour. */
export function buildTrees(trees: Tree[], material: (role: Role) => THREE.Material): THREE.Mesh[] {
  const parts: Partial<Record<Role, THREE.BufferGeometry[]>> = {};
  const add = (role: Role, g: THREE.BufferGeometry) => (parts[role] ??= []).push(g);
  trees.forEach(({ x, y, z, height: h, crown, crownWidth = h * 0.6 }, n) => {
    const random = dice(n * 7919 + 13);
    if (crown === "discs") {
      // Six-sided plates stacked on a straight stem.
      add("mullion", limb(new THREE.Vector3(x, y - 0.1, z), new THREE.Vector3(x, y + h * 0.95, z), h * 0.035, h * 0.014));
      ([["leafA", 0.56, 0.5], ["leafB", 0.74, 0.37], ["leafC", 0.92, 0.23]] as const).forEach(([role, up, wide], i) => {
        const r = crownWidth * wide, plate = new THREE.CylinderGeometry(r * 0.86, r, h * 0.035, 6).toNonIndexed();
        plate.rotateY(random() * 6.28);
        plate.rotateX((random() - 0.5) * 0.24);
        plate.rotateZ((random() - 0.5) * 0.24);
        plate.computeVertexNormals();
        add(role, plate.translate(x + (random() - 0.5) * r * 0.3 * i, y + h * up, z + (random() - 0.5) * r * 0.3 * i));
      });
      return;
    }
    const base = new THREE.Vector3(x, y - 0.1, z), lean = () => (random() - 0.5) * h * 0.12;
    const fork = new THREE.Vector3(x + lean(), y + h * 0.5, z + lean());
    add("mullion", limb(base, fork, h * 0.04, h * 0.026));
    const start = random() * 6.28;
    for (let i = 0; i < 4; i++) {
      // Three branches around the trunk and one that carries on up.
      const a = start + i * 2.1, out = i === 3 ? 0 : h * (0.2 + random() * 0.07), up = i === 3 ? 0.86 : 0.62 + random() * 0.12;
      const tip = new THREE.Vector3(fork.x + Math.cos(a) * out, y + h * up, fork.z + Math.sin(a) * out);
      add("mullion", limb(fork, tip, h * 0.022, h * 0.012));
      const leaves = clump(random, h * (i === 3 ? 0.21 : 0.19), 0.62);
      leaves.translate(tip.x, tip.y + h * 0.04, tip.z);
      add((["leafA", "leafB", "leafB", "leafC"] as const)[i], leaves);
    }
  });
  return Object.entries(parts).map(([role, list]) => {
    const mesh = new THREE.Mesh(mergeGeometries(list), material(role as Role));
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
}

/** One square of grass. Its tufts are in random order, so drawing only the first ones thins it evenly. */
interface Tile { mesh: THREE.InstancedMesh; tint: number[]; x: number; z: number }

/** Grass that bends as gusts of wind cross it. */
export class Grass {
  readonly group = new THREE.Group();
  private time = { value: 0 };
  private tiles: Tile[] = [];

  constructor(beds: Bed[]) {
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
          const x = cx + (random() - 0.5) * w, z = cz + (random() - 0.5) * d, c = bed.clear;
          if (!c || Math.hypot(x - c.x, z - c.z) > c.r + 0.1) spots.push([x, z]);
        }
        const mesh = new THREE.InstancedMesh(shape, materials.get(wind)!, spots.length), tint: number[] = [];
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
        spots.forEach(([x, z], k) => {
          const [low, high] = bed.height ?? (field ? [0.4, 0.85] : [0.28, 0.6]), size = low + random() * (high - low), wide = bed.height ? size * 1.6 : 1.15;
          mesh.setMatrixAt(k, m.compose(new THREE.Vector3(x, bed.y, z), q.setFromAxisAngle(up, random() * 6.28), new THREE.Vector3(wide, size, wide)));
          tint.push(random());
        });
        mesh.computeBoundingSphere();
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
