import * as THREE from "three";
import type { BombEvent } from "./bomb.ts";
import type { Game } from "./game.ts";
import { Hologram, lilac } from "./hologram.ts";
import type { Palette } from "./palettes.ts";

// What you see of the bomb: where it goes, the bomb itself, its clock in the air, and the explosion.

const PIECES = 170, PUFFS = 26, FLASH = 0.5, RING = 1.1;
/** The light in the reactor. */
const REACTOR = "#7FE3FF";
interface Bit { pos: THREE.Vector3; vel: THREE.Vector3; turn: THREE.Euler; spin: THREE.Vector3; size: THREE.Vector3 }

export class BombView {
  private root = new THREE.Group();
  private spot = new THREE.Group();
  private bomb = new THREE.Group();
  private light = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
  private lamp = new THREE.MeshBasicMaterial();
  private shell = new THREE.MeshStandardMaterial({ roughness: 1 });
  private dark = new THREE.MeshStandardMaterial({ roughness: 1 });
  private arrow: THREE.Mesh;
  private reach: THREE.Mesh;
  private filled: THREE.Mesh;
  private clock = new Hologram(640, 240, 9);
  private flash = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  private ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 4, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  private debris: THREE.InstancedMesh;
  private smoke: THREE.InstancedMesh;
  private bits: Bit[] = [];
  private puffs: { pos: THREE.Vector3; vel: THREE.Vector3; size: number; late: number }[] = [];
  private age = Infinity;
  private beat = 0;
  private colors: THREE.Color[] = [];
  private reactor: THREE.Color[] = [];
  private mint = new THREE.Color();
  private meltdown = false;

  constructor(scene: THREE.Scene) {
    this.arrow = new THREE.Mesh(new THREE.OctahedronGeometry(0.32).scale(1, 1.6, 1), this.light);
    this.reach = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2), this.light);
    this.filled = new THREE.Mesh(new THREE.RingGeometry(0, 0.9, 48).rotateX(-Math.PI / 2), this.light.clone());
    this.spot.add(this.arrow, this.reach, this.filled);
    const part = (m: THREE.Material, size: [number, number, number], at: [number, number, number]) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), m);
      mesh.position.set(...at);
      mesh.castShadow = true;
      this.bomb.add(mesh);
      if (m !== this.lamp) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: "#182422" })));
    };
    part(this.shell, [1.1, 0.3, 0.7], [0, 0.15, 0]);
    part(this.dark, [0.9, 0.34, 0.5], [0, 0.45, 0]);
    for (const x of [-0.36, 0, 0.36]) part(this.shell, [0.2, 0.42, 0.56], [x, 0.47, 0]);
    part(this.lamp, [0.8, 0.07, 0.3], [0, 0.72, 0]);
    this.debris = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 1 }), PIECES);
    this.smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), PUFFS);
    this.debris.castShadow = true;
    this.debris.setColorAt(0, new THREE.Color());
    for (const m of [this.debris, this.smoke]) m.frustumCulled = false;
    this.root.add(this.spot, this.bomb, this.clock.root, this.flash, this.ring, this.debris, this.smoke);
    scene.add(this.root);
    this.reset();
  }

  /** How hard the ground shakes, from 0 to 1. */
  get shake() { return Math.max(0, 1 - this.age / 1.6) ** 2; }

  applyPalette(p: Palette) {
    this.light.color.set(p.accent);
    (this.filled.material as THREE.MeshBasicMaterial).color.set(p.mint);
    this.lamp.color.set(p.core);
    this.shell.color.set(p.gunShell);
    this.dark.color.set(p.slate);
    this.flash.material.color.set("#ffffff");
    this.ring.material.color.set(p.mint);
    (this.smoke.material as THREE.MeshStandardMaterial).color.set(p.slate).lerp(new THREE.Color(p.roles.mid), 0.18);
    const metal = [p.roles.mid, p.roles.deep, p.roles.base, p.roles.mullion];
    this.colors = [...metal, p.roles.green].map((c) => new THREE.Color(c));
    // The reactor glows blue, and nothing green comes out of it.
    this.reactor = [...metal, REACTOR].map((c) => new THREE.Color(c));
    this.mint.set(p.mint);
  }

  reset() {
    this.age = Infinity;
    this.root.visible = false;
  }

  handle(e: BombEvent) {
    if (e.type === "bombTick") this.beat = 1;
    else if (e.type === "bombPlanted") this.clock.restart();
    else if (e.type === "bombBlast") this.explode();
  }

  private explode() {
    this.age = 0;
    const r = (a: number, b: number) => a + Math.random() * (b - a);
    // It tears the generator apart from its middle, behind the bomb.
    const middle = this.middle, colors = this.meltdown ? this.reactor : this.colors;
    this.ring.material.color.copy(this.mint);
    if (this.meltdown) this.ring.material.color.set(REACTOR);
    this.bits = Array.from({ length: PIECES }, (_, i) => {
      const a = r(0, 6.28), out = r(4, 17), big = i < 24;
      this.debris.setColorAt(i, colors[Math.floor(Math.random() * colors.length)] ?? new THREE.Color("#ccc"));
      return {
        pos: new THREE.Vector3(middle.x + r(-2, 2), middle.y + r(-3, 4), middle.z + r(-2, 2)), vel: new THREE.Vector3(Math.cos(a) * out, r(5, 19), Math.sin(a) * out),
        turn: new THREE.Euler(r(0, 6), r(0, 6), 0), spin: new THREE.Vector3(r(-7, 7), r(-7, 7), 0), size: new THREE.Vector3(r(0.1, 0.5), r(0.1, 0.4), r(0.2, 0.9)).multiplyScalar(big ? 2.6 : 1),
      };
    });
    this.debris.instanceColor!.needsUpdate = true;
    this.puffs = Array.from({ length: PUFFS }, (_, i) => {
      const a = r(0, 6.28), low = i < 14;
      return { pos: new THREE.Vector3(middle.x, low ? 1 : middle.y, middle.z), vel: new THREE.Vector3(Math.cos(a) * (low ? r(6, 11) : r(1, 3)), low ? r(0.3, 1.2) : r(3, 8), Math.sin(a) * (low ? r(6, 11) : r(1, 3))), size: r(1.6, 3.6), late: r(0, 0.25) };
    });
  }

  /** The middle of what the bomb is for. */
  private middle = new THREE.Vector3();

  update(game: Game, dt: number, time: number, eye: THREE.Vector3) {
    const { bomb } = game, { area, at, state } = bomb;
    // What is left of the generator lies there after the mission is won.
    this.root.visible = !!area || this.age < Infinity;
    if (!area) {
      this.spot.visible = this.bomb.visible = this.clock.root.visible = false;
      return this.drawBlast(dt);
    }
    const target = game.map.gates.find((g) => area.opens.includes(g.id) && !area.shuts.includes(g.id));
    this.middle.set(target?.x ?? at.x, target?.y ?? at.y + 3, target?.z ?? at.z);
    const waiting = state === "waiting", { reach } = area.bomb!;
    this.spot.visible = waiting && !game.fight;
    this.spot.position.set(at.x, 0, at.z);
    this.arrow.position.y = at.y + 2.6 + Math.sin(time * 2.4) * 0.16;
    this.arrow.rotation.y = time * 1.4;
    this.reach.position.y = this.filled.position.y = area.bounds.top + 0.09;
    this.reach.scale.set(reach, 1, reach);
    this.filled.scale.setScalar(Math.max(0.001, reach * bomb.progress));
    (this.filled.material as THREE.MeshBasicMaterial).opacity = 0.35;

    const meltdown = this.meltdown = area.bomb!.kind === "meltdown";
    this.bomb.visible = !meltdown && (state === "planted" || bomb.planting);
    this.bomb.position.set(at.x, at.y, at.z);
    this.bomb.scale.setScalar(waiting ? 0.4 + 0.6 * Math.min(1, bomb.progress * 1.6) : 1);
    this.beat *= Math.exp(-6 * dt);
    this.lamp.color.copy(this.light.color).lerp(new THREE.Color("#ffffff"), this.beat);

    this.clock.root.visible = state === "planted";
    if (state === "planted") {
      const s = Math.ceil(bomb.left), words = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      this.clock.root.position.set(this.middle.x, this.middle.y + 8.6, this.middle.z);
      this.clock.root.rotation.y = Math.atan2(eye.x - this.middle.x, eye.z - this.middle.z);
      this.clock.root.scale.setScalar(1 + this.beat * 0.06);
      this.clock.draw(words, (c, w, h) => {
        // Dark behind it, or it would be lost against the sky.
        c.fillStyle = "rgba(14, 24, 30, 0.8)";
        c.beginPath();
        c.roundRect(40, 10, w - 80, h - 20, 26);
        c.fill();
        c.fillStyle = lilac(c, w, h);
        c.font = `700 190px "Inter", system-ui, sans-serif`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(words, w / 2, h / 2 + 8);
      });
      this.clock.tick(dt);
    }
    this.drawBlast(dt);
  }

  private drawBlast(dt: number) {
    const { age } = this, on = age < Infinity;
    this.flash.visible = age < FLASH;
    this.ring.visible = age < RING;
    this.debris.visible = this.smoke.visible = on;
    if (!on) return;
    this.age += dt;
    const k = Math.min(1, age / FLASH), wide = Math.min(1, age / RING);
    this.flash.position.copy(this.middle);
    this.flash.scale.setScalar(3 + 9 * (1 - (1 - k) ** 3));
    this.flash.material.opacity = 1 - k * k;
    this.ring.position.set(this.middle.x, 0.7, this.middle.z);
    this.ring.scale.set(2 + 34 * wide, 6, 2 + 34 * wide);
    this.ring.material.opacity = 0.9 * (1 - wide);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    this.bits.forEach((b, i) => {
      const floor = b.size.y / 2;
      if (b.vel.lengthSq() > 0.01) {
        b.vel.y -= 20 * dt;
        b.pos.addScaledVector(b.vel, dt);
        b.turn.x += b.spin.x * dt;
        b.turn.y += b.spin.y * dt;
        if (b.pos.y < floor) {
          b.pos.y = floor;
          b.vel.set(b.vel.x * 0.5, Math.abs(b.vel.y) > 2 ? -b.vel.y * 0.3 : 0, b.vel.z * 0.5);
          b.spin.multiplyScalar(0.4);
          if (b.vel.lengthSq() < 0.6) { b.vel.set(0, 0, 0); b.turn.x = 0; }
        }
      }
      this.debris.setMatrixAt(i, m.compose(b.pos, q.setFromEuler(b.turn), b.size));
    });
    this.puffs.forEach((p, i) => {
      const t = Math.max(0, age - p.late), slow = 1 - Math.exp(-1.7 * t);
      this.smoke.setMatrixAt(i, m.compose(p.pos.clone().addScaledVector(p.vel, slow / 1.1).add(new THREE.Vector3(0, t * 0.7, 0)), q.identity(), new THREE.Vector3().setScalar(Math.max(0.001, p.size * (0.3 + slow * 1.3) * Math.min(1, Math.max(0, 1 - (t - 1.4) / 3.2))))));
    });
    this.debris.instanceMatrix.needsUpdate = this.smoke.instanceMatrix.needsUpdate = true;
  }
}
