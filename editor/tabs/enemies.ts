import * as THREE from "three";
import { showEnemy } from "../../src/combatView.ts";
import { Cloak } from "../../src/behaviours/cloak.ts";
import { Shield } from "../../src/behaviours/shield.ts";
import { edgeInk } from "../../src/edges.ts";
import { Enemy } from "../../src/enemy.ts";
import { build, ENEMIES, tonesOf, type BuiltPart, type Part } from "../../src/models.ts";
import { lensMaterial } from "../../src/lens.ts";
import { partShape } from "../../src/slab.ts";
import { app, keyOf, Tab, type Group } from "../app.ts";
import { button, h } from "../dom.ts";
import { PALETTE } from "../hands.ts";
import { play } from "../live.ts";
import { addTo, arrange, point, vec } from "../parts.ts";
import { newPart } from "../shapes.ts";
import type { Item } from "../stage.ts";
import { idOf, store, type Op } from "../store.ts";
import { Timeline, type MomentInfo } from "../timeline.ts";

let lens: THREE.Material | undefined;
const DEG = 180 / Math.PI, round = (v: number, k = 1e5) => Math.round(v * k) / k + 0;
const materials = new Map<string, THREE.Material>(), ink = edgeInk(new THREE.LineBasicMaterial({ color: "#0E1514" }));
const material = (color: string, glows: boolean) => {
  const key = `${color}${glows}`;
  if (!materials.has(key)) materials.set(key, glows ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshStandardMaterial({ color, roughness: 1 }));
  return materials.get(key)!;
};

/** One part of an enemy as the game builds it. */
function mesh(p: BuiltPart, colors: Record<string, string>): THREE.Group {
  const g = new THREE.Group(), from = partShape(p), shape = from.index ? from.toNonIndexed() : from;
  shape.computeVertexNormals();
  g.add(new THREE.Mesh(shape, p.color === "lens" ? (lens ??= lensMaterial(colors.lens)) : material(colors[p.color], p.color === "glow")));
  if (p.color === "shell") {
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(shape, 20), ink);
    lines.raycast = () => {};
    g.add(lines);
  }
  g.position.set(...p.pos);
  g.rotation.set(p.rot[0] / DEG, p.rot[1] / DEG, p.rot[2] / DEG);
  return g;
}

/** An enemy in the picture that is moved by hand instead of by a fight, with the game's own skeleton and drawing. */
export class Alive {
  readonly enemy: Enemy;
  private model: ReturnType<typeof showEnemy>;
  constructor(kind: string, scene: THREE.Object3D, x = 0) {
    this.enemy = new Enemy(kind, [], { x, y: 0, z: 0 }, () => 0.5);
    this.enemy.state = "move";
    this.enemy.grounded = true;
    this.enemy.cloaked = 0; // some come in unseen
    this.model = showEnemy(this.enemy, scene as THREE.Scene, PALETTE);
  }
  /** `t` is how long the moment has lasted. The skeleton settles even while time stands still. */
  pose(moment: string, t: number, dt: number, camera: THREE.Vector3) {
    const { enemy: e } = this, run = moment === "run", speed = e.molted ? e.def.brokenSpeed : e.def.walk;
    e.age += dt;
    e.time = t;
    e.state = moment === "aim" ? "windup" : moment === "shot" ? "fire" : moment === "blow" ? "slash" : "move";
    e.shocked = moment === "stunned" ? 1 : 0;
    e.vel = { x: 0, y: 0, z: run ? speed : 0 };
    if (run) e.stride += speed * dt;
    e.rig.sinceShot = moment === "shot" ? t : 9;
    e.rig.update(Math.max(dt, 1 / 400), e, { x: e.pos.x, y: Math.max(1.4, e.height * 0.6), z: 12 });
    this.model.update(camera, 0, dt);
  }
  dispose() { this.model.dispose(); }
}

export class Enemies extends Tab {
  readonly kind = "enemies";
  readonly label = "Enemies";
  override modes: [string, string][] = [["parts", "Parts"], ["alive", "Moving"]];
  override mode = "parts";
  override skip = ["parts", "clips"];
  private points = false;
  private state = { molted: false, shield: false, cloak: false, sound: true };
  private time = new Timeline();
  private alive: Alive | null = null;
  private get id() { return idOf(app.path); }
  /** Its body is in the file of another. */
  private get base() { return store.files[app.path].basedOn as string | undefined; }

  private moments(): MomentInfo[] {
    const d = ENEMIES[this.id], out: MomentInfo[] = [{ id: "idle", label: "Idle", length: 3, repeats: true }, { id: "run", label: "Run", length: 1.5, repeats: true }];
    if (d.attack) out.push({ id: "aim", label: "Aim", length: d.attack.windup }, { id: "shot", label: "Shot", length: Math.max(0.5, d.attack.recover) });
    if (d.slash) out.push({ id: "blow", label: "Blow", length: d.slash.windup + 0.5 });
    return [...out, { id: "stunned", label: "Stunned", length: 2, repeats: true }];
  }

  open(stay: boolean) {
    this.alive?.dispose();
    this.alive = null;
    const root = new THREE.Group(), def = ENEMIES[this.id], tall = Math.max(def.height, def.halfWidth * 3), floor = def.appears.where === "air" ? -1 : 0, look = { from: [tall * 1.1, tall * 0.85, tall * 1.7] as [number, number, number], at: [0, tall * 0.5, 0] as [number, number, number], step: tall > 5 ? 0.05 : 0.02 };
    if (this.mode === "alive") {
      const alive = this.alive = new Alive(this.id, root), { enemy } = alive, muzzles = def.muzzleBones ?? [];
      this.time.show(this.moments(), ["all", ...Object.keys(def.rig.joints), ...Object.keys(def.rig.hinges ?? {})]);
      const say = (moment: keyof typeof def.voice) => { const c = def.voice[moment]; if (this.state.sound && c && typeof c === "object") void play(c.sound, { gain: c.gain, rate: c.rate }); };
      app.stage.show({ root, items: [], look, floor, background: PALETTE.fog, tick: (dt, camera) => {
        const went = this.time.tick(dt), t = Math.min(this.time.time, this.time.length), passed = (at: number) => !!went && went[0] < at && went[1] >= at;
        enemy.molted = this.state.molted;
        if (this.state.shield) enemy.shield = def.hex!.hp; else enemy.find(Shield)?.lose();
        const cloak = enemy.find(Cloak);
        if (cloak) cloak.much = this.state.cloak ? 1 : 0;
        const { moment } = this.time;
        if (moment === "aim" && passed(0)) say("aim");
        if (moment === "shot" && passed(0)) { if (muzzles[0]) enemy.rig.recoil(muzzles[0]); say("shot"); }
        if (moment === "blow") { if (passed(0)) say("blowAim"); if (passed(def.slash!.windup)) { enemy.rig.strike(); say(def.slash!.weapon === "smash" ? "smash" : "blow"); } }
        alive.pose(moment, t, went ? dt * this.time.speed : 0, camera.position);
      } }, stay);
      return;
    }
    const parts = build(def), items: Item[] = [], colors = tonesOf(this.id), list = def.parts, mine = !this.base;
    const whole = new Map<string, THREE.Group>();
    for (const p of parts) {
      const i = list.findIndex((o) => o.id === p.from), at = ["parts", i], key = keyOf(at);
      if (app.hidden.has(key)) continue;
      const object = mesh(p, colors), of = `${p.from} ${p.side}`, first = whole.get(of);
      if (first) { // the other slabs of a plate move with its first
        object.position.sub(first.position).applyQuaternion(first.quaternion.clone().invert());
        object.rotation.set(0, 0, 0);
        first.add(object);
        continue;
      }
      if (p.plate) { // around the middle of the plate, which is what the file has
        const at = new THREE.Vector3(...list[i].pos), { position } = object;
        at.x *= p.side;
        const lift = position.clone().sub(at).applyQuaternion(object.quaternion.clone().invert());
        for (const c of object.children) c.position.add(lift);
        position.copy(at);
      }
      whole.set(of, object);
      root.add(object);
      if (!mine || p.side < 0) continue;
      items.push({ key, object, can: { translate: true, rotate: true, scale: true }, write: ({ pos, rot }, grown) => this.write(at, list[i], pos, rot, grown) });
    }
    if (this.points && mine) {
      const file = store.files[app.path], size = tall * 0.012, add = (at: (string | number)[], p: number[], write?: (v: number[]) => Op[]) => { const item = point(keyOf(at), p, size, write ?? ((v) => [[at, v]])); root.add(item.object); items.push(item); };
      file.muzzles.forEach((p: number[], i: number) => add(["muzzles", i], p));
      for (const [name, [parent, ...p]] of Object.entries<any>(file.rig.joints)) add(["rig", "joints", name], p, (v) => [[["rig", "joints", name], [parent, ...v]]]);
      for (const [name, x] of Object.entries<any>(file.rig.hinges ?? {})) add(["rig", "hinges", name, "at"], x.at);
      (file.tentacles ?? []).forEach((x: any, i: number) => add(["tentacles", i, "from"], x.from));
    }
    app.stage.show({ root, items, look, floor, background: "#e4edea" }, stay);
  }

  private write(at: (string | number)[], p: Part, pos: THREE.Vector3, rot: THREE.Euler, k: THREE.Vector3): Op[] {
    const was = p.rot ?? [0, 0, 0], ops: Op[] = [[[...at, "pos"], vec(pos)]];
    if (new THREE.Quaternion().setFromEuler(rot).angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(was[0] / DEG, was[1] / DEG, was[2] / DEG))) > 1e-4) ops.push([[...at, "rot"], [rot.x, rot.y, rot.z].map((v) => round(v * DEG, 1e3))]);
    if ([k.x, k.y, k.z].every((v) => Math.abs(v - 1) < 1e-4)) return ops;
    const s = p.size, side = (k.x + k.z) / 2;
    ops.push([[...at, "size"], (p.shape === "cyl" ? [s[0] * side, s[1] * side, s[2] * k.y, ...s.slice(3)] : p.shape === "ring" ? [s[0] * side, s[1] * k.y, s[2] * side, s[3]] : p.shape === "ball" ? s.map((v) => v * Math.max(k.x, k.y, k.z)) : [s[0] * k.x, s[1] * k.y, s[2] * k.z]).map((v) => round(v))]);
    if (p.bottom) for (const end of ["bottom", "top"] as const) ops.push([[...at, end], p[end]!.map(([x, z]) => [round(x * k.x), round(z * k.z)])]);
    return ops;
  }

  groups(): Group[] {
    const file = store.files[app.path];
    if (this.base) return [];
    const parts = file.parts as Part[], colors = tonesOf(this.id) as Record<string, string>, bones = [...new Set(parts.map((p) => p.bone ?? "body"))];
    const groups = bones.map((bone): Group => ({
      name: bone, rows: parts.flatMap((p, i) => ((p.bone ?? "body") === bone ? [{ key: keyOf(["parts", i]), label: p.id, note: [p.zone, p.mirror && "both sides"].filter(Boolean).join(", "), color: colors[p.color], part: true }] : [])),
      add: { options: [["plate", "Armor plate"], ["box", "Box"], ["cyl", "Cylinder"], ["ring", "Ring"], ["slab", "Slab with two outlines"], ["ball", "Ball"]], make: (shape) => { const near = parts.find((p) => p.bone === bone); addTo("parts", { ...newPart(shape, bone), pos: near?.pos ?? [0, 1, 0] }, shape); } },
    }));
    if (this.points) groups.push({ name: "Points", rows: [...file.muzzles.map((_: unknown, i: number) => ({ key: keyOf(["muzzles", i]), label: `Muzzle ${i + 1}` })), ...Object.keys(file.rig.joints).map((n) => ({ key: keyOf(["rig", "joints", n]), label: `Joint ${n}` })), ...Object.keys(file.rig.hinges ?? {}).map((n) => ({ key: keyOf(["rig", "hinges", n, "at"]), label: `Hinge ${n}` })), ...(file.tentacles ?? []).map((_: unknown, i: number) => ({ key: keyOf(["tentacles", i, "from"]), label: `Tentacle ${i + 1}` }))].map((r) => ({ ...r, color: "#d9480f" })) });
    return groups;
  }
  override tools() {
    const flip = (k: keyof Enemies["state"], words: string) => button(words, () => { this.state[k] = !this.state[k]; app.redraw(); }, { "aria-pressed": this.state[k] }), def = ENEMIES[this.id];
    if (this.mode === "parts") return this.base ? [] : [button("Points", () => { this.points = !this.points; this.open(true); app.redraw(); }, { "aria-pressed": this.points, title: "Muzzles, joints and tentacles" })];
    return [...(def.headHp < Infinity ? [flip("molted", "Headless")] : []), ...(def.hex ? [flip("shield", "Shield")] : []), ...(def.cloak ? [flip("cloak", "Cloaked")] : []), flip("sound", "Sound")];
  }
  override extras(): Node[] {
    if (this.base) return [h("p", { class: "hint" }, `It has the body of ${store.files[`enemies/${this.base}.json`].name}. Change its parts there.`)];
    return arrange("pos", null);
  }
  override get timeline() { return this.mode === "alive" ? this.time : null; }
  override below() { return this.timeline?.el ?? null; }
  override picked() { this.timeline?.draw(); }
  play() { return `/test/?map=arena&enemy=${this.id}`; }
}
