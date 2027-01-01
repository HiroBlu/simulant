// Draws the covers that power the boss (ports.ts): hexagons of the floor that rise with a copper coil behind glass, the light that jumps
// from them to the boss, and the cold that pours out of the tops of the cooling towers.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Game, GameEvent } from "./game.ts";
import { hexGrid } from "./hexRoom.ts";
import { partGeometry } from "./mapLook.ts";
import { OBJECTS, type GameMap } from "./map.ts";
import { ELECTRIC } from "./palettes.ts";
import { spot } from "./smokeView.ts";

/** GUESS: where the light meets the boss above its feet, how many jagged parts it has and how often it changes, how far bits fly, and the mist. */
const LOOK = { chest: 8.5, parts: 9, beat: 0.05, mist: 75, near: 75 };
const COPPER = "#B8622A", GOLD = "#D9A338", DARK = "#1B1F22", GRAY = "#56616E";

interface One { root: THREE.Group; works: THREE.Group; glass: THREE.MeshStandardMaterial; copper: THREE.MeshStandardMaterial; core: THREE.Mesh; arc: THREE.InstancedMesh; until: number; flash: number }
interface Bit { at: THREE.Vector3; vel: THREE.Vector3; turn: THREE.Quaternion; spin: THREE.Vector3; size: THREE.Vector3; color: THREE.Color; floor: number; age: number; life: number }
interface Puff { at: THREE.Vector3; vel: THREE.Vector3; sinks: number; size: number; age: number; life: number }

const rnd = (a = 1, b = -a) => b + Math.random() * (a - b);

export class PortView {
  private root = new THREE.Group();
  private ones: One[] = [];
  private towers: THREE.Vector3[] = [];
  private bits: Bit[] = [];
  private puffs: Puff[] = [];
  private bitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 500);
  private mist = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: spot(), color: "#EAF6FC", transparent: true, opacity: 0.3, depthWrite: false }), 260);
  private glow = new THREE.PointLight(ELECTRIC.spark, 0, 18, 1.3);
  private owed = 0;
  private height = 1;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private v = new THREE.Vector3();

  constructor(scene: THREE.Scene, map: GameMap) {
    const site = map.areas.find((a) => a.ports)?.ports;
    if (!site || !map.hexRoom) return;
    const h = (this.height = site.height), { plate } = hexGrid(map.hexRoom), wide = plate - 0.06;
    // Its shapes are those of the object, made as wide as a plate of this floor and as high as the map says.
    const { parts, solids: [whole] } = OBJECTS.powerCover.file, k = wide / parts.find((p) => p.id === "lid")!.radiusBottom!, fits = new THREE.Matrix4().makeScale(k, h / whole.size[1], k);
    const shape = (...ids: string[]) => mergeGeometries(parts.filter((p) => ids.includes(p.id.replace(/-.*/, ""))).map((p) => partGeometry(p, fits)));
    // What stays: a foot, a top that is a plate of the floor, and a post between them.
    const lid = shape("lid"), body = shape("foot", "neck"), trim = shape("trim", "post");
    // What breaks: the glass and the coil.
    const panes = shape("glass"), coil = shape("coil"), light = shape("core");
    const gold = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.42, metalness: 0.2 }), dark = new THREE.MeshStandardMaterial({ color: DARK, roughness: 1 }), gray = new THREE.MeshStandardMaterial({ color: GRAY, roughness: 0.9 });
    for (const [x, y, z] of site.at) {
      const root = new THREE.Group(), works = new THREE.Group();
      const glass = new THREE.MeshStandardMaterial({ color: "#CFE9F2", emissive: "#4C7F93", emissiveIntensity: 0.25, roughness: 0.2, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
      const copper = new THREE.MeshStandardMaterial({ color: COPPER, roughness: 0.35, metalness: 0.25, emissive: "#B2521A", emissiveIntensity: 0.3 });
      const core = new THREE.Mesh(light, new THREE.MeshBasicMaterial({ color: ELECTRIC.bolt, fog: false }));
      works.add(new THREE.Mesh(coil, copper), core, new THREE.Mesh(panes, glass));
      root.add(works, new THREE.Mesh(lid, gold), new THREE.Mesh(body, gray), new THREE.Mesh(trim, dark));
      root.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh && mesh.material !== glass && mesh !== core) mesh.castShadow = mesh.receiveShadow = true; });
      root.position.set(x, y, z);
      const arc = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: ELECTRIC.spark, fog: false, transparent: true, opacity: 0.85 }), LOOK.parts * 2);
      arc.frustumCulled = false;
      arc.visible = false;
      this.root.add(root, arc);
      this.ones.push({ root, works, glass, copper, core, arc, until: 0, flash: 0 });
    }
    // The cold comes out of the towers, whose tops are the perches of this room.
    for (const t of map.areas.find((a) => a.ports)!.perches) this.towers.push(new THREE.Vector3(...t));
    for (const mesh of [this.bitMesh, this.mist]) { mesh.frustumCulled = false; mesh.count = 0; this.root.add(mesh); }
    this.bitMesh.setColorAt(0, new THREE.Color());
    this.root.add(this.glow);
    scene.add(this.root);
  }

  reset() { this.bits = []; this.puffs = []; }

  private burst(at: THREE.Vector3, count: number, speed: number, color: string, size: [number, number, number], floor: number) {
    for (let i = 0; i < count; i++) this.bits.push({
      at: at.clone().add(this.v.set(rnd(0.9), rnd(0.8), rnd(0.9))), vel: new THREE.Vector3(rnd(), rnd(1, 0), rnd()).multiplyScalar(speed * rnd(1, 0.3)), turn: new THREE.Quaternion().random(), spin: new THREE.Vector3(rnd(9), rnd(9), rnd(9)),
      size: new THREE.Vector3(...size).multiplyScalar(rnd(1.3, 0.5)), color: new THREE.Color(color), floor, age: 0, life: rnd(7, 4),
    });
  }

  event(e: GameEvent) {
    if (!this.ones.length) return;
    if (e.type === "portHit") {
      const at = new THREE.Vector3(e.at.x, e.at.y, e.at.z), near = this.ones.reduce((a, b) => (a.root.position.distanceTo(at) < b.root.position.distanceTo(at) ? a : b));
      near.flash = 1;
      for (let i = 0; i < 5; i++) this.bits.push({ at: at.clone(), vel: new THREE.Vector3(-e.dir.x * 2 + rnd(1.6), rnd(2.4, 0), -e.dir.z * 2 + rnd(1.6)), turn: new THREE.Quaternion().random(), spin: new THREE.Vector3(rnd(9), rnd(9), rnd(9)), size: new THREE.Vector3(0.09, 0.07, 0.01), color: new THREE.Color("#D5ECF4"), floor: near.root.position.y, age: 0, life: 2 });
    } else if (e.type === "portBreak") {
      const at = new THREE.Vector3(e.at.x, e.at.y, e.at.z), floor = this.ones[0].root.position.y;
      this.burst(at, 60, 6, "#D5ECF4", [0.42, 0.3, 0.02], floor);
      this.burst(at, 26, 4.5, COPPER, [0.09, 0.09, 0.6], floor);
      this.burst(at, 12, 3.5, DARK, [0.16, 0.16, 0.5], floor);
    }
  }

  /** Jagged light between two points, in two strands. */
  private bolt(arc: THREE.InstancedMesh, from: THREE.Vector3, to: THREE.Vector3) {
    const { a, b, v, m, q } = this, far = from.distanceTo(to);
    for (let s = 0; s < 2; s++) {
      a.copy(from);
      for (let i = 1; i <= LOOK.parts; i++) {
        const k = i / LOOK.parts, wild = Math.sin(k * Math.PI) * far * 0.035;
        b.lerpVectors(from, to, k).add(v.set(rnd(wild), rnd(wild) + Math.sin(k * Math.PI) * 1.2, rnd(wild)));
        const l = a.distanceTo(b), thick = s ? 0.035 : 0.075;
        q.setFromUnitVectors(v.set(0, 0, 1), b.clone().sub(a).divideScalar(l));
        arc.setMatrixAt(s * LOOK.parts + i - 1, m.compose(v.copy(a).add(b).multiplyScalar(0.5), q, new THREE.Vector3(thick, thick, l)));
        a.copy(b);
      }
    }
    arc.instanceMatrix.needsUpdate = true;
  }

  update(game: Game, eye: THREE.Vector3, time: number, dt: number) {
    if (!this.ones.length) return;
    const { ports, boss } = game, first = this.ones[0].root.position;
    this.root.visible = Math.hypot(first.x - eye.x, first.z - eye.z) < LOOK.near && Math.abs(first.y - eye.y) < 40;
    if (!this.root.visible) return;
    const fed = boss && boss.hp > 0 && boss.presence >= 1;
    let lit: THREE.Vector3 | null = null;
    ports.list.forEach((p, i) => {
      const o = this.ones[i], on = p.up > 0.9 && !p.broken;
      o.root.position.y = p.at.y - (1 - p.up) * (this.height - 0.03);
      o.works.visible = !p.broken;
      o.flash = Math.max(0, o.flash - dt * 6);
      o.glass.emissiveIntensity = 0.25 + o.flash * 1.4;
      // Glass gets cloudy as it cracks.
      o.glass.opacity = 0.2 + 0.3 * (1 - Math.max(0, p.hp) / game.map.areas.find((a) => a.ports)!.ports!.hp) + 0.25 * o.flash;
      o.copper.emissiveIntensity = on ? 0.55 + 0.3 * Math.sin(time * 6 + i) : 0.15;
      o.core.visible = on && Math.sin(time * 23 + i) > -0.8;
      // It jumps over for a while, and then rests for a moment.
      const jump = !!fed && on && Math.sin(time * 2.1 + i * 1.9) > -0.45;
      o.arc.visible = jump;
      if (!jump) return;
      const from = new THREE.Vector3(p.at.x, p.at.y + this.height + 0.05, p.at.z);
      if (!lit || from.distanceTo(eye) < lit.distanceTo(eye)) lit = from;
      if ((o.until -= dt) <= 0) { o.until = LOOK.beat; this.bolt(o.arc, from, new THREE.Vector3(boss!.pos.x, boss!.pos.y + LOOK.chest, boss!.pos.z)); }
    });
    this.glow.intensity = lit ? 11 + 4 * Math.sin(time * 31) : 0;
    if (lit) this.glow.position.copy(lit).setY((lit as THREE.Vector3).y + 0.6);

    for (this.owed += dt * LOOK.mist; this.owed > 1 && this.towers.length; this.owed--) {
      const t = this.towers[Math.floor(Math.random() * this.towers.length)], a = rnd(Math.PI), out = rnd(2.3, 0.6), over = Math.random() < 0.6;
      // It wells up from the top, and most of it rolls over the rim and sinks.
      this.puffs.push({ at: new THREE.Vector3(t.x + Math.sin(a) * out, t.y + 0.1, t.z + Math.cos(a) * out), vel: new THREE.Vector3(Math.sin(a) * (over ? 0.8 : 0.15), over ? 0.35 : rnd(0.9, 0.5), Math.cos(a) * (over ? 0.8 : 0.15)), sinks: over ? 0.75 : 0, size: rnd(1.1, 0.6), age: 0, life: rnd(4.5, 3) });
    }
    this.draw(eye, dt);
  }

  private draw(eye: THREE.Vector3, dt: number) {
    const { m, q, v } = this, old = (x: { age: number; life: number }) => (x.age += dt) < x.life;
    this.bits = this.bits.filter(old).slice(-500);
    this.bits.forEach((b, i) => {
      if (b.at.y > b.floor + 0.05) {
        b.vel.y -= 12 * dt;
        b.at.addScaledVector(b.vel, dt);
        b.turn.multiply(q.setFromEuler(new THREE.Euler(b.spin.x * dt, b.spin.y * dt, b.spin.z * dt)));
        if (b.at.y <= b.floor + 0.05) b.at.y = b.floor + 0.045;
      }
      const k = Math.min(1, (b.life - b.age) * 2);
      this.bitMesh.setMatrixAt(i, m.compose(b.at, b.turn, v.copy(b.size).multiplyScalar(k)));
      this.bitMesh.setColorAt(i, b.color);
    });
    this.bitMesh.count = this.bits.length;
    this.bitMesh.instanceMatrix.needsUpdate = this.bitMesh.instanceColor!.needsUpdate = true;
    this.puffs = this.puffs.filter(old).slice(-420);
    this.puffs.forEach((p, i) => {
      p.vel.y -= p.sinks * dt;
      p.at.addScaledVector(p.vel, dt);
      const k = p.age / p.life, s = p.size * (1 + k * 1.8) * Math.min(1, k * 5) * Math.min(1, (1 - k) * 2.5);
      this.mist.setMatrixAt(i, m.lookAt(eye, p.at, v.set(0, 1, 0)).setPosition(p.at).scale(v.set(s, s * 0.7, s)));
    });
    this.mist.count = this.puffs.length;
    this.mist.instanceMatrix.needsUpdate = true;
  }
}
