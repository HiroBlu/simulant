import * as THREE from "three";
import type { Vec } from "./body.ts";
import type { Box } from "./map.ts";
import type { Palette } from "./palettes.ts";
import { castWalls, length, rayBox, sub, unit } from "./ray.ts";

// Dying: an orb of energy is left where the player stood, and the view pulls out to third person
// behind it. The orb then flies to the start of the area with the view following, and opens in a
// flash. The view moves in to where the player now stands.

/** How far back and up the view goes from the orb, in metres, and how high the orb floats. */
const BACK = 5, UP = 1.9, FLOAT = 1.1;
/** It never comes closer to the orb than this, even if that puts it inside a wall for a moment. */
const NEAREST = 2;
/** The parts of the time from dying to being back, as shares of it. */
const PULL = 0.3, LEAVE = 0.42, ARRIVE = 0.93;

/** What to show at one moment. The view moves from the player's own eyes at 0 to third person at 1. */
export interface ReviveView {
  out: number;
  /** The third-person place, and the direction it looks in. */
  eye: Vec; yaw: number; pitch: number;
  /** The flash as the orb opens, 0 to 1. */
  veil: number;
  orb: { at: Vec; size: number; open: number; light: number };
}

const clamp = (k: number) => Math.min(1, Math.max(0, k));
/** 0 before `from`, 1 after `to`, smooth between. */
const ease = (t: number, from: number, to: number) => { const k = clamp((t - from) / (to - from)); return k * k * (3 - 2 * k); };
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** The way from where the player fell to where they come back. Planned once, when they die. */
export class RevivePath {
  private from: Vec;
  private to: Vec;
  private yaw: number;
  private turn: number;
  private walls: Box[];
  /** How high the flight bends up to clear what is in between. */
  readonly arc: number;

  constructor(fell: Vec, yaw: number, home: Vec & { yaw: number }, walls: Box[]) {
    this.walls = [...walls];
    this.from = { x: fell.x, y: fell.y + FLOAT, z: fell.z };
    this.to = { x: home.x, y: home.y + FLOAT, z: home.z };
    // Behind the player if there is room, or else to the side with the most.
    const room = (turn: number) => this.reach(this.from, yaw + turn) - Math.abs(turn) * 0.35;
    const turns = [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.6, -2.6, Math.PI];
    this.yaw = yaw + turns.reduce((best, turn) => (room(turn) > room(best) + 0.01 ? turn : best), 0);
    this.turn = turnTo(this.yaw, home.yaw);
    this.arc = [1, 2.5, 4, 6, 8, 11].find((arc) => this.clear(arc)) ?? 2.5;
  }

  private spot(k: number, arc: number): Vec {
    const { from, to } = this;
    return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k + arc * 4 * k * (1 - k), z: from.z + (to.z - from.z) * k };
  }

  private clear(arc: number) {
    for (let i = 0; i < 16; i++) {
      const a = this.spot(i / 16, arc), way = sub(this.spot((i + 1) / 16, arc), a), far = length(way);
      if (far > 0.01 && castWalls(a, unit(way), far, this.walls, 0.3) < far) return false;
    }
    return true;
  }

  /** How far back the view can go from here without passing through a wall. */
  private reach(at: Vec, yaw: number) {
    const far = Math.hypot(BACK, UP), way = { x: (Math.sin(yaw) * BACK) / far, y: UP / far, z: (Math.cos(yaw) * BACK) / far };
    let best = far;
    // Something the orb itself is passing through doesn't count.
    for (const b of this.walls) { const d = rayBox(at, way, b, 0.25); if (d > 0) best = Math.min(best, d); }
    return best;
  }

  /** `down` counts from `fall` to 0 after dying, and `rising` from `rise` to 0 once back. */
  at(down: number, fall: number, rising: number, rise: number): ReviveView {
    const back = down <= 0, t = back ? 1 : clamp(1 - down / fall), r = back ? clamp(1 - rising / rise) : 0;
    const way = ease(t, LEAVE, ARRIVE), at = this.spot(way, this.arc), yaw = this.yaw + this.turn * ease(t, LEAVE, 0.85);
    // The least room on the stretch around each spot, then the average of that. It changes smoothly
    // and is never more than the room there is right here.
    const room = Array.from({ length: 9 }, (_, i) => this.reach(this.spot(clamp(way + (i - 4) * 0.03), this.arc), yaw));
    const near = [2, 3, 4, 5, 6].map((i) => Math.min(...room.slice(i - 2, i + 3)));
    const k = Math.max(NEAREST, near.reduce((sum, d) => sum + d, 0) / near.length) / Math.hypot(BACK, UP);
    return {
      out: back ? 1 - ease(r, 0.05, 0.9) : ease(t, 0, PULL),
      eye: { x: at.x + Math.sin(yaw) * BACK * k, y: at.y + UP * k, z: at.z + Math.cos(yaw) * BACK * k },
      yaw, pitch: -Math.atan2(UP, BACK),
      veil: back ? 1 - ease(r, 0, 0.45) : ease(t, 0.93, 1),
      orb: {
        at, size: back ? 1 - ease(r, 0.05, 0.4) : ease(t, 0, 0.14),
        open: back ? 1 : Math.max(ease(t, 0.08, 0.22) * (1 - ease(t, 0.34, 0.44)), ease(t, 0.86, 1)),
        light: back ? 1 : Math.max(ease(t, 0.03, 0.16) * (1 - 0.6 * ease(t, 0.3, 0.44)), ease(t, 0.86, 1)),
      },
    };
  }
}

/** Puts the camera where the view says, starting from the player's own eyes. */
export function placeCamera(camera: THREE.PerspectiveCamera, { out, eye, yaw, pitch }: ReviveView) {
  camera.position.lerp(new THREE.Vector3(eye.x, eye.y, eye.z), out);
  const r = camera.rotation;
  r.set(r.x + (pitch - r.x) * out, r.y + turnTo(r.y, yaw) * out, r.z * (1 - out));
}

/** Eight white shards around a ball of energy, with a thin ring that turns the other way. */
export class ReviveOrb {
  /** Built at 10 cm, and drawn at this size in the world. */
  private static SIZE = 3.4;
  private root = new THREE.Group();
  private body = new THREE.Group();
  private shards: { mesh: THREE.Group; out: THREE.Vector3 }[] = [];
  private ring: THREE.Mesh;
  private core: THREE.Mesh;
  private rays = new THREE.Group();
  private halo: THREE.Mesh;
  private glow = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false });
  private shell = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 });
  private line = new THREE.LineBasicMaterial();
  private lit = new THREE.MeshBasicMaterial();
  private mint = new THREE.MeshBasicMaterial();
  private beam = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });

  constructor(scene: THREE.Scene) {
    const solid = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const group = new THREE.Group();
      group.add(new THREE.Mesh(g, m), new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), this.line));
      return group;
    };
    const R = 0.1;
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      // One face of an octahedron, thickened toward the core and cut back so that the core shows between shards.
      const out = new THREE.Vector3(x, y, z).normalize();
      const corners = [new THREE.Vector3(x * R, 0, 0), new THREE.Vector3(0, y * R * 1.25, 0), new THREE.Vector3(0, 0, z * R)];
      const mid = corners.reduce((sum, c) => sum.add(c), new THREE.Vector3()).divideScalar(3);
      const top = corners.map((c) => c.clone().lerp(mid, 0.14)), low = corners.map((c) => c.clone().lerp(mid, 0.4).multiplyScalar(0.62));
      const quad = (i: number, j: number) => [top[i], low[i], top[j], top[j], low[i], low[j]];
      const faces = [top[0], top[1], top[2], low[0], low[2], low[1], ...quad(0, 1), ...quad(1, 2), ...quad(2, 0)];
      // Mirrored corners wind the other way round.
      if (x * y * z < 0) for (let i = 0; i < faces.length; i += 3) [faces[i + 1], faces[i + 2]] = [faces[i + 2], faces[i + 1]];
      const g = new THREE.BufferGeometry().setFromPoints(faces);
      g.computeVertexNormals();
      const mesh = solid(g, this.shell);
      this.shards.push({ mesh, out });
      this.body.add(mesh);
    }
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.036, 0), this.lit);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.0035, 4, 6), this.mint);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, wide = 0.11;
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(Math.cos(a - wide), Math.sin(a - wide), 0), new THREE.Vector3(Math.cos(a + wide), Math.sin(a + wide), 0)]);
      this.rays.add(new THREE.Mesh(g, this.beam));
    }
    this.rays.position.z = -0.12;
    this.root.add(this.body, this.core, this.ring, this.rays);
    this.halo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 2), this.glow);
    this.root.add(this.halo);
    this.root.visible = false;
    scene.add(this.root);
  }

  applyPalette(p: Palette) {
    this.shell.color.set(p.gunShell);
    this.line.color.set(p.ink);
    this.lit.color.set(p.core);
    this.mint.color.set(p.mint);
    this.beam.color.set(p.core);
    this.glow.color.set(p.core);
  }

  update(view: ReviveView | null, camera: THREE.Camera, seconds: number) {
    this.root.visible = !!view && view.orb.size > 0.01;
    if (!view || !this.root.visible) return;
    const { at, size, open, light } = view.orb;
    this.root.position.set(at.x, at.y + Math.sin(seconds * 2.4) * 0.05, at.z);
    this.root.quaternion.copy(camera.quaternion);
    this.root.scale.setScalar(size * ReviveOrb.SIZE);
    this.body.rotation.set(Math.sin(seconds * 1.3) * 0.12, seconds * 1.1, open * 0.6);
    for (const { mesh, out } of this.shards) mesh.position.copy(out).multiplyScalar(0.012 + open * (0.05 + 0.008 * Math.sin(seconds * 7)));
    this.core.scale.setScalar(1.1 + light * 0.8 + Math.sin(seconds * 9) * 0.06);
    this.core.rotation.set(seconds, seconds * 1.4, 0);
    this.halo.scale.setScalar(1 + light * 0.9 + Math.sin(seconds * 5) * 0.08);
    this.ring.scale.setScalar(0.95 + open * 0.55);
    this.ring.rotation.set(0.5, 0.3, -seconds * 1.6);
    this.rays.visible = light > 0.01;
    this.rays.scale.setScalar(0.1 + light * 0.3);
    this.rays.rotation.z = seconds * 0.5;
    this.beam.opacity = light * 0.35;
  }
}
