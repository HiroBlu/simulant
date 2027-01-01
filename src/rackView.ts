// What shows that racks break: sparks and little arcs, smoke and fire, and then the gas and the orange lights that put the fires out.
import * as THREE from "three";
import type { Vec } from "./body.ts";
import type { Game, GameEvent } from "./game.ts";
import type { GameMap, Light } from "./map.ts";
import { themeOf, type Palette } from "./palettes.ts";
import type { Server } from "./servers.ts";
import type { Rack } from "./racks.ts";
import { ServerView } from "./serverView.ts";
import { spot } from "./smokeView.ts";

/** GUESS: everything here. Rates are pieces a second for one rack, and `near` is how far away you still see it. */
const LOOK = { near: 48, racks: 18, flames: 64, smoke: 6, faint: 1.3, arc: [0.5, 2.6], gas: 26, turn: 5.2 };
const MOST = { bits: 420, puffs: 620, flames: 900 };
/** GUESS: how many single servers are seen to burn or smoke at once, the nearest first, flames and smoke of each per second, and seconds it smokes on. */
const SERVER = { most: 30, flames: 28, smoke: 3.6, after: 25, near: 34 };
const C = { arc: new THREE.Color("#CFF4FF"), spark: new THREE.Color("#FFF1CF"), dust: new THREE.Color("#8D979B"), chip: new THREE.Color("#3A4449"), smoke: new THREE.Color("#3C4245"), gas: new THREE.Color("#F2FAFD"), hot: new THREE.Color("#FFE27A"), fire: new THREE.Color("#FF8A2A"), ember: new THREE.Color("#C2391A"), lamp: new THREE.Color("#FF8A14"), glass: new THREE.Color("#AEB6BC") };

interface Bit { at: THREE.Vector3; vel: THREE.Vector3; size: THREE.Vector3; turn: THREE.Quaternion | null; age: number; life: number; color: THREE.Color }
interface Puff { at: THREE.Vector3; vel: THREE.Vector3; size: number; grow: number; age: number; life: number; color: THREE.Color; thick: number }
interface Flame { at: THREE.Vector3; vel: THREE.Vector3; size: number; age: number; life: number; turn: number }
interface Lamp { at: THREE.Vector3; area: string; head: THREE.Group; glass: THREE.MeshBasicMaterial; color: THREE.Color; off: THREE.Color }

const UP = new THREE.Vector3(0, 1, 0), rnd = (a = 1, b = -a) => b + Math.random() * (a - b);

export class RackView {
  private bits: Bit[] = [];
  private puffs: Puff[] = [];
  private flames: Flame[] = [];
  private lamps: Lamp[] = [];
  private vents: { at: THREE.Vector3; area: string }[] = [];
  private root = new THREE.Group();
  private servers = new ServerView();
  private accent: Light["accent"];
  private bitMesh: THREE.InstancedMesh;
  private puffMesh: THREE.InstancedMesh;
  private flameMesh: THREE.InstancedMesh;
  private beam = (color: THREE.Color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  private sweep: THREE.SpotLight[] = [];
  private glow = new THREE.PointLight("#FF8A3A", 0, 16, 1.4);
  private arcs = new WeakMap<Rack, number>();
  private owed = new WeakMap<object, Record<string, number>>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(scene: THREE.Scene, map: GameMap) {
    this.accent = map.light?.accent;
    const many = (g: THREE.BufferGeometry, m: THREE.Material, most: number) => {
      const mesh = new THREE.InstancedMesh(g, m, most);
      mesh.setColorAt(0, C.arc);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.root.add(mesh);
      return mesh;
    };
    this.bitMesh = many(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ fog: false }), MOST.bits);
    this.flameMesh = many(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.88, depthWrite: false, fog: false }), MOST.flames);
    this.puffMesh = many(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: spot(), transparent: true, opacity: 0.42, depthWrite: false }), MOST.puffs);
    const areas = map.areas.filter((a) => a.racks);
    for (const a of areas) {
      for (const at of a.racks!.lamps ?? []) this.addLamp(at, a.id, a.racks!.lampColor ? new THREE.Color(a.racks!.lampColor) : C.lamp);
      for (const at of a.racks!.vents ?? []) this.vents.push({ at: new THREE.Vector3(...at), area: a.id });
    }
    // All lights are there from the start, because a new one would make every surface stop for a moment.
    if (areas.length) this.root.add(this.glow);
    if (this.lamps.length) for (let i = 0; i < 2; i++) {
      const light = new THREE.SpotLight(C.lamp, 0, 34, 0.55, 0.7, 0.8);
      this.sweep.push(light);
      this.root.add(light, light.target);
    }
    this.root.add(this.servers.root);
    if (areas.length) scene.add(this.root);
  }

  /** A dark foot on the ceiling with a coloured glass, in which two beams turn. */
  private addLamp([x, y, z]: [number, number, number], area: string, color: THREE.Color) {
    const beam = this.beam(color), off = color.clone().multiplyScalar(0.3);
    const head = new THREE.Group(), glass = new THREE.MeshBasicMaterial({ color: off, fog: false }), body = new THREE.Group();
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.2, 10), new THREE.MeshStandardMaterial({ color: "#20272B", roughness: 1 }));
    foot.position.y = 0.3;
    for (const s of [0, Math.PI]) {
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 1.5, 6.5, 10, 1, true).translate(0, -3.25, 0).rotateX(Math.PI / 2 + 0.16), beam);
      cone.rotation.y = s;
      head.add(cone);
    }
    head.visible = false;
    body.add(foot, new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.22, 0.42, 10), glass), head);
    body.position.set(x, y, z);
    this.root.add(body);
    this.lamps.push({ at: new THREE.Vector3(x, y, z), area, head, glass, color, off });
  }

  applyPalette(p: Palette) { this.servers.applyPalette(themeOf(p, this.accent)); }

  reset() { this.bits = []; this.puffs = []; this.flames = []; }

  /** Small glowing bits that fly off and fall. */
  private sparks(at: Vec, count: number, speed: number, color: THREE.Color, dir?: Vec) {
    for (let i = 0; i < count; i++) {
      const s = rnd(0.032, 0.014), vel = new THREE.Vector3(rnd(), rnd(1, -0.3), rnd()).multiplyScalar(speed * rnd(1, 0.3));
      if (dir) vel.addScaledVector(this.v.set(dir.x, dir.y, dir.z), -speed * 0.7);
      this.bits.push({ at: new THREE.Vector3(at.x, at.y, at.z), vel, size: new THREE.Vector3(s, s, s * 3.5), turn: null, age: 0, life: rnd(0.55, 0.2), color });
    }
  }
  /** A jagged line of light that is there for a blink. */
  private arc(at: THREE.Vector3, long: number) {
    const from = at.clone(), to = new THREE.Vector3(), life = rnd(0.11, 0.05);
    for (let i = 0; i < 5; i++) {
      to.copy(from).add(this.v.set(rnd(long), rnd(long), rnd(long)));
      const d = to.clone().sub(from), l = d.length();
      this.bits.push({ at: from.clone().addScaledVector(d, 0.5), vel: new THREE.Vector3(), size: new THREE.Vector3(0.018, 0.018, l), turn: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.divideScalar(l)), age: 0, life, color: C.arc });
      from.copy(to);
    }
  }
  private puff(at: THREE.Vector3, color: THREE.Color, size: number, thick = 1, vel = new THREE.Vector3(rnd(0.2), rnd(0.9, 0.5), rnd(0.2)), life = 2.4, grow = 2.2) {
    this.puffs.push({ at, vel, size: size * rnd(1.25, 0.75), grow, age: 0, life: life * rnd(1.2, 0.8), color, thick });
  }

  event(e: GameEvent) {
    if (e.type === "rackHit" && e.what === "glass") {
      // Nothing electric in there: only splinters.
      this.sparks(e.at, e.loose ? 16 : 6, e.loose ? 3.2 : 2.2, C.glass, e.dir);
    } else if (e.type === "rackBreak" && e.what === "glass") {
      this.sparks(e.at, 14, 3, C.glass);
    } else if (e.type === "rackHit") {
      const at = new THREE.Vector3(e.at.x, e.at.y, e.at.z);
      this.sparks(e.at, e.loose ? 12 : 4, 3.4, C.spark, e.dir);
      this.sparks(e.at, 3, 2, C.dust, e.dir);
      if (e.loose || Math.random() < 0.35) this.arc(at, 0.22);
      this.puff(at, C.smoke, 0.13, 0.8, undefined, 1.3);
      if (e.part === "server") { this.sparks(e.at, 10, 2.6, C.chip, e.dir); this.arc(at, 0.3); this.puff(at, C.smoke, 0.3); }
    } else if (e.type === "rackLand") {
      this.sparks(e.at, 3, 1, C.dust);
    } else if (e.type === "rackBreak") {
      const at = new THREE.Vector3(e.at.x, e.at.y, e.at.z);
      const wide = e.what === "robot" ? 0.25 : 0.9;
      for (let i = 0; i < 4; i++) { const p = at.clone().add(new THREE.Vector3(rnd(wide), rnd(wide), rnd(wide))); this.arc(p, 0.3); this.sparks(p, 7, 3.6, C.spark); this.puff(p, C.smoke, 0.35); }
    }
  }

  /** How many of these are due from something that gives `rate` a second. */
  private due(from: object, what: string, rate: number, dt: number) {
    let all = this.owed.get(from);
    if (!all) this.owed.set(from, (all = {}));
    const sum = (all[what] ?? Math.random()) + rate * dt, n = Math.floor(sum);
    all[what] = sum - n;
    return n;
  }

  /** A place on the open front or back of a rack. `a` is along it and `h` up, both from -1 to 1. */
  private on({ at, box: b }: Rack, a: number, h: number, deep = 0.75) {
    const w = (b.maxX - b.minX) / 2, d = (b.maxZ - b.minZ) / 2, along = w > d, side = (Math.random() < 0.5 ? -1 : 1) * deep;
    return new THREE.Vector3(at.x + (along ? a * w * 0.85 : side * w), at.y + h * (b.maxY - b.minY) * 0.45, at.z + (along ? side * d : a * d * 0.85));
  }

  private rack(r: Rack, dt: number) {
    const { hurt } = r;
    const wait = (this.arcs.get(r) ?? rnd(LOOK.arc[1], 0)) - dt * hurt;
    if (wait <= 0) {
      const p = this.on(r, rnd(), rnd());
      this.arc(p, 0.2);
      if (Math.random() < 0.6) this.sparks(p, 5, 1.8, C.spark);
    }
    this.arcs.set(r, wait <= 0 ? rnd(LOOK.arc[1], LOOK.arc[0]) : wait);
    if (r.servers.length) return;
    // Smoke of a fire gathers over the rack.
    for (let n = this.due(r, "over", LOOK.smoke * 0.5 * r.fire, dt); n > 0; n--) this.puff(new THREE.Vector3(r.at.x + rnd(0.7), r.box.maxY + 0.1, r.at.z + rnd(0.7)), C.smoke, 0.5, 1, undefined, 3.6, 2.6);
    for (let n = this.due(r, "smoke", LOOK.faint * hurt + LOOK.smoke * r.fire, dt); n > 0; n--) this.puff(this.on(r, rnd(), rnd(1, -0.2)), C.smoke, 0.24 + 0.3 * r.fire, 0.55 + 0.45 * r.fire, undefined, 2.2 + 1.4 * r.fire, 2.8);
    if (r.fire <= 0) return;
    // Two places burn in each, always the same ones.
    for (let n = this.due(r, "fire", LOOK.flames * (0.25 + 0.75 * r.fire), dt); n > 0; n--) {
      const k = (Math.sin(r.at.x * 3.1 + r.at.z * 1.7) + 1) / 2, second = Math.random() < 0.4;
      const p = this.on(r, (second ? 0.5 - k : k - 0.5) * 1.3 + rnd(0.24), second ? 0.25 : -0.5, 0.7);
      this.flames.push({ at: p, vel: new THREE.Vector3(rnd(0.15), rnd(1.9, 1.1) * (0.5 + 0.5 * r.fire), rnd(0.15)), size: rnd(0.3, 0.13) * (0.35 + 0.65 * r.fire), age: 0, life: rnd(0.7, 0.4), turn: rnd(3) });
    }
  }

  /** A single server that burns between its trays, and smokes on for a while. */
  private server(s: Server, dt: number) {
    const along = s.box.maxX - s.box.minX, deep = s.box.maxZ - s.box.minZ, side = (wide: boolean) => (wide ? 1 : -1) * rnd(0.56, 0.3);
    // Flames lick out at the front and the back, since the rest is behind metal.
    const spot = () => { const x = along < deep; return this.v.set(s.pos.x + (x ? rnd(along * 0.36) : side(Math.random() < 0.5) * along), s.pos.y + rnd(0.12), s.pos.z + (x ? side(Math.random() < 0.5) * deep : rnd(deep * 0.36))).clone(); };
    for (let n = this.due(s, "fire", SERVER.flames * s.fire, dt); n > 0; n--) this.flames.push({ at: spot(), vel: new THREE.Vector3(rnd(0.12), rnd(1.1, 0.5) * (0.5 + 0.5 * s.fire), rnd(0.12)), size: rnd(0.24, 0.13) * (0.4 + 0.6 * s.fire), age: 0, life: rnd(0.6, 0.35), turn: rnd(3) });
    const smoke = Math.max(s.fire, 0.35 * (1 - s.since / SERVER.after));
    for (let n = this.due(s, "smoke", SERVER.smoke * smoke, dt); n > 0; n--) this.puff(spot(), C.smoke, 0.17 + 0.12 * s.fire, 0.5 + 0.5 * s.fire, undefined, 1.9, 2.8);
  }

  update(game: Game, eye: THREE.Vector3, time: number, dt: number) {
    if (!game.racks.any) return;
    this.servers.update(game);
    const far = (at: Vec) => Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z);
    const hurt = game.racks.list.filter((r) => r.hurt > 0 && r.kind !== "glass" && far(r.at) < LOOK.near).sort((a, b) => far(a.at) - far(b.at)).slice(0, LOOK.racks);
    for (const r of hurt) this.rack(r, dt);
    const servers = game.racks.list.flatMap((r) => (far(r.at) < SERVER.near ? r.servers.filter((s) => s.fire > 0 || (s.off && s.since < SERVER.after)) : [])).sort((a, b) => far(a.pos) - far(b.pos)).slice(0, SERVER.most);
    for (const s of servers) this.server(s, dt);
    const hot = servers.find((s) => s.fire > 0.05), burning = hurt.find((r) => r.fire > 0.05) ?? (hot && { fire: hot.fire * 0.45, at: hot.pos });
    this.glow.intensity = burning ? burning.fire * (9 + 2.5 * Math.sin(time * 17) + 2 * Math.sin(time * 29)) : 0;
    if (burning) this.glow.position.set(burning.at.x, burning.at.y + 0.4, burning.at.z + 1.4);

    // Gas pours from the ceiling hard at first, and then only as a thin mist.
    for (const s of this.vents) {
      const on = game.racks.alarms.get(s.area) ?? -1;
      if (on < 0 || s.at.distanceTo(eye) > LOOK.near) continue;
      for (let n = this.due(s, "gas", LOOK.gas * (on < 9 ? 1 : Math.max(0.1, 1 - (on - 9) / 6)), dt); n > 0; n--) this.puff(s.at.clone(), C.gas, 0.4, 1, new THREE.Vector3(rnd(1.1), rnd(-4.2, -5.6), rnd(1.1)), 1.5, 5);
    }

    const lit = this.lamps.filter((l) => (game.racks.alarms.get(l.area) ?? -1) >= 0);
    for (const l of this.lamps) {
      const on = lit.includes(l), a = time * LOOK.turn + l.at.x;
      l.head.visible = on;
      l.head.rotation.y = a;
      // Brighter whenever a beam comes past your eyes.
      const to = Math.atan2(eye.x - l.at.x, eye.z - l.at.z);
      l.glass.color.copy(on ? l.color : l.off).multiplyScalar(on ? 0.75 + 0.9 * Math.abs(Math.cos(a - to)) ** 6 : 1);
    }
    lit.sort((a, b) => a.at.distanceTo(eye) - b.at.distanceTo(eye));
    this.sweep.forEach((light, i) => {
      const l = lit[i], close = l && l.at.distanceTo(eye) < LOOK.near;
      light.intensity = close ? 46 : 0;
      if (!close) return;
      light.color.copy(l.color);
      const a = time * LOOK.turn + l.at.x;
      light.position.copy(l.at);
      light.target.position.set(l.at.x + Math.sin(a) * 10, l.at.y - 3.6, l.at.z + Math.cos(a) * 10);
    });
    this.draw(eye, dt);
  }

  private draw(eye: THREE.Vector3, dt: number) {
    const { m, q, v, c } = this, old = (x: { age: number; life: number }) => (x.age += dt) < x.life;
    this.bits = this.bits.filter(old).slice(-MOST.bits);
    this.bits.forEach((b, i) => {
      if (!b.turn) b.vel.y -= 9 * dt;
      b.at.addScaledVector(b.vel, dt);
      const k = b.turn ? 1 : 1 - b.age / b.life, l = b.vel.length();
      this.bitMesh.setMatrixAt(i, m.compose(b.at, b.turn ?? q.setFromUnitVectors(v.set(0, 0, 1), l > 0.01 ? b.vel.clone().divideScalar(l) : UP), v.copy(b.size).multiplyScalar(k)));
      this.bitMesh.setColorAt(i, b.color);
    });
    this.flames = this.flames.filter(old).slice(-MOST.flames);
    this.flames.forEach((f, i) => {
      f.at.addScaledVector(f.vel, dt);
      const k = f.age / f.life, s = f.size * Math.min(1, k * 6) * (1 - k * 0.85);
      this.flameMesh.setMatrixAt(i, m.compose(f.at, q.setFromAxisAngle(UP, f.turn + f.age * 2), v.set(s * 0.8, s * 1.7, s * 0.8)));
      this.flameMesh.setColorAt(i, k < 0.45 ? c.lerpColors(C.hot, C.fire, k / 0.45) : c.lerpColors(C.fire, C.ember, (k - 0.45) / 0.55));
    });
    this.puffs = this.puffs.filter(old).slice(-MOST.puffs);
    let n = 0;
    for (const p of this.puffs) {
      p.vel.multiplyScalar(Math.exp(-0.7 * dt));
      p.at.addScaledVector(p.vel, dt);
      // Right in front of the eyes it would only be in the way.
      if (p.at.distanceTo(eye) < 1.6) continue;
      const k = p.age / p.life, s = p.size * (1 + p.grow * k) * Math.min(1, (1 - k) * 2.5) * p.thick;
      this.puffMesh.setMatrixAt(n, m.lookAt(eye, p.at, UP).scale(v.set(s, s, s)).setPosition(p.at));
      this.puffMesh.setColorAt(n++, p.color);
    }
    for (const [mesh, count] of [[this.bitMesh, this.bits.length], [this.flameMesh, this.flames.length], [this.puffMesh, n]] as const) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }
}
