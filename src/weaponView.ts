import * as THREE from "three";
import { PLAYER_FILE } from "../content/index.ts";
import type { Arsenal } from "./arsenal.ts";
import { Offsets, type Clips, type HAND_MOMENTS } from "./clips.ts";
import { GunDisplay } from "./gunDisplay.ts";
import { COUNTER, GUN_PARTS, GUNS, Kit, buildBlaster, buildHand, type Blaster, type Gun, type Look, type P3, type Part, type Tone } from "./gunModels.ts";
import { GRENADE, MELEE } from "./abilities/index.ts";
import type { Palette } from "./palettes.ts";
import type { Piece } from "./shapes.ts";
import { toneColors } from "./tones.ts";
import { WEAPON_IDS, weapon, type Weapon, type WeaponId } from "./weapons.ts";

const ease = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };
const mix3 = (a: P3, b: P3, k: number): P3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const plus = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
/** Position along timed stops, easing between each pair. */
function follow(stops: [time: number, at: P3][], t: number): P3 {
  let i = stops.findIndex(([at]) => at > t);
  if (i < 0) return stops[stops.length - 1][1];
  if (i === 0) return stops[0][1];
  const [a, from] = stops[i - 1], [b, to] = stops[i];
  return mix3(from, to, ease((t - a) / (b - a)));
}
/** Rises to 1 at `peak` and falls back, `up` before and `down` after. */
const bump = (t: number, peak: number, up: number, down: number) => (t < peak ? ease(1 - (peak - t) / up) : ease(1 - (t - peak) / down));

/** The materials, and the ones made for special pieces. */
export type Tones = Look & { made: Map<string, { tone?: Tone; material: THREE.MeshToonMaterial | THREE.MeshBasicMaterial }> };

export const makeTones = (): Tones => {
  const steps = new THREE.DataTexture(new Uint8Array([120, 190, 255]), 3, 1, THREE.RedFormat);
  steps.minFilter = steps.magFilter = THREE.NearestFilter;
  steps.needsUpdate = true;
  const toon = (color: string) => new THREE.MeshToonMaterial({ gradientMap: steps, color });
  const tones: Record<Tone, THREE.MeshToonMaterial | THREE.MeshBasicMaterial> = {
    shell: toon("#fff"), gray: toon("#777"), dark: toon("#444"), ink: toon("#222"), trim: toon("#0a6"), glow: new THREE.MeshBasicMaterial(), cell: toon("#8fd8c4"),
  };
  const made: Tones["made"] = new Map();
  const special = ({ tone, color, opacity = 1 }: Piece) => {
    const key = `${tone ?? color}/${opacity}`, known = made.get(key);
    if (known) return known.material;
    const material = tone ? tones[tone as Tone].clone() : toon(color!);
    if (opacity < 1) Object.assign(material, { transparent: true, opacity, depthWrite: false });
    made.set(key, { tone: tone as Tone | undefined, material });
    return material;
  };
  return { tones, outline: new THREE.LineBasicMaterial(), special, made };
};

export function paintTones({ tones, outline, made }: Tones, p: Palette) {
  for (const [tone, color] of Object.entries(toneColors(p))) tones[tone as Tone].color.copy(color);
  outline.color.set(p.ink);
  for (const { tone, material } of made.values()) if (tone) material.color.copy(tones[tone].color);
}

export function addGunLights(scene: THREE.Scene) {
  const sun = new THREE.DirectionalLight("#ecfffb", 2.1);
  sun.position.set(0.35, 1, 0.55);
  scene.add(new THREE.HemisphereLight("#f4ffff", "#9fb8b3", 1.5), sun);
}

/** `joints` carry the moving parts, for the keyframes that move them on top of the reload. */
export interface BuiltGun { root: THREE.Group; joints: Partial<Record<Part, THREE.Group>>; parts: Record<Part, THREE.Group>; old: THREE.Group; side: THREE.Group; /** They light up in this order with a shot. */ lights: THREE.Mesh[] }

export function buildGun(id: WeaponId, look: Tones): BuiltGun {
  const def = GUNS[id], kit = new Kit(def.pivots), root = new THREE.Group();
  for (const p of def.pieces) kit.piece(p);
  const parts = kit.finish(look, GUN_PARTS), lights = kit.lights(look.tones.glow), side = buildSide(def, look.tones.ink);
  const old = parts.mag.clone();
  old.visible = false;
  const joints: BuiltGun["joints"] = {};
  for (const p of ["slide", "lid", "mag"] as const) {
    const joint = joints[p] = new THREE.Group();
    joint.matrixAutoUpdate = false;
    joint.userData.pivot = parts[p].position.clone();
    joint.add(parts[p]);
  }
  root.add(parts.body, ...Object.values(joints), old, side, ...lights);
  if (def.counter.face !== false) root.add(buildFace(def.counter, look.tones.ink));
  return { root, joints, parts, old, side, lights };
}

/** The dark face at the back of a gun, behind the glass with the magazine count. */
function buildFace({ at, width }: Gun["counter"], ink: THREE.Material): THREE.Mesh {
  const face = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(COUNTER.outline.map(([u, v]) => new THREE.Vector2(u, v)))), ink);
  face.scale.setScalar(width * 0.93);
  // Just behind the hood, inside its lip.
  face.position.set(at[0], at[1] + 0.0004, -at[2] + 0.0015);
  face.rotation.x = -COUNTER.lean;
  return face;
}

/** The spot for the reserve, with z out of the side of the gun and x to the back. */
function buildSide({ reserve: { at: [x, y, f], width, lean = 0, plate } }: Gun, ink: THREE.Material): THREE.Group {
  const side = new THREE.Group();
  side.position.set(x, y, -f);
  side.rotation.set(-lean, -Math.PI / 2, 0, "YXZ");
  if (plate) side.add(new THREE.Mesh(new THREE.BoxGeometry(width * 1.08, width * 0.34, 0.004), ink));
  return side;
}

/** The grenade, as held in the left hand. */
function buildGrenade(look: Look): THREE.Group {
  const k = new Kit();
  k.tube("dark", 0.04, 0.1, [0, 0.07, 0.02], 3).tube("glow", 0.043, 0.012, [0, 0.07, 0.045], 3).tube("glow", 0.043, 0.012, [0, 0.07, 0.08], 3).dart([0.18, 0.088], [-0.01, 0.088], 0.05, 0.03, { rise: 0.012, thick: 0.005, jaw: 0 });
  return k.finish(look).body;
}

/**
 * How a pair is held: arms stretched forward, and both forearms coming up from the bottom corners. Given for the right side,
 * and mirrored for the left. `elbow` is where the forearm leads, as right, up and forward from your eye.
 */
const PAIR = {
  hip: { at: [0.17, -0.075, 0.85] as P3, roll: 0.1, yaw: 0.04, elbow: [0.45, -0.37, 0.28] as P3 },
  aimed: { at: [0.11, -0.08, 0.86] as P3, roll: 0.06, yaw: 0, elbow: [0.38, -0.4, 0.33] as P3 },
};
const mirror = ([x, y, f]: P3): P3 => [-x, y, f];

const handClips = () => (PLAYER_FILE as { clips?: Clips<keyof typeof HAND_MOMENTS> }).clips ?? {};
const IDENTITY = new THREE.Matrix4(), tmp = new THREE.Vector3();
const STILL = { move: new THREE.Vector3(), turn: new THREE.Vector3() };

/** A gun's kick: pushed back by a shot, and brought to rest by a spring. */
class Kick {
  at = 0;
  speed = 0;
  step(dt: number) {
    // Small steps keep it stable when frames are slow.
    for (let left = dt; left > 0; left -= 0.008) {
      const h = Math.min(left, 0.008);
      this.speed += (-220 * this.at - 22 * this.speed) * h;
      this.at += this.speed * h;
    }
  }
}

/** A spark of heat from the vents. */
interface Spark { mesh: THREE.Mesh; vel: THREE.Vector3; life: number }
interface Motion {
  speed: number;
  grounded: boolean;
  /** How badly you are stunned, 0 to 1. */
  daze: number;
  /** How far you are up an edge, 0 to 1. */
  climb: number;
}

/** The gun in your hands, drawn over the world with its own fixed lens so it never stretches or clips. */
export class WeaponView {
  /** Seen from the origin, along -z. The arm display floats in it too. */
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
  private rig = new THREE.Group();
  /** Carries the left gun of a pair, and the left hand with it. */
  private off = new THREE.Group();
  private twins: Partial<Record<WeaponId, BuiltGun>> = {};
  private arms: Arsenal | null = null;
  private guns = {} as Record<WeaponId, BuiltGun>;
  private look = makeTones();
  private dim = new THREE.Color();
  private lit = new THREE.Color();
  private white = new THREE.Color("#ffffff");
  private right: THREE.Group;
  private left: THREE.Group;
  private shell: THREE.Group;
  private grenade: THREE.Group;
  /** The left glove without its arm, and the blaster it turns into. */
  private glove: THREE.Object3D[];
  private blaster: Blaster;
  /** On top of the left forearm, for the player's status display: x across the arm, y out of it, z toward the elbow. */
  readonly armMount: THREE.Group;
  /** The ammo displays. They move to the gun in your hands. The left one is for the second gun of a pair. */
  private ammo = { right: new GunDisplay(), left: new GunDisplay() };
  private flash = new THREE.Group();
  private flashInner = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  private sparks: Spark[] = [];
  private nextSpark = 0;
  private flashTime = 0;
  private recoil = { right: new Kick(), left: new Kick() };
  private twist = 0;
  private stride = 0;
  private clock = 0;
  /** What the keyframes add this frame. */
  private offsets = new Offsets();
  private lean = { x: 0, y: 0 };
  private last = { yaw: 0, pitch: 0 };
  /** Seconds since the gun came up. */
  drawn = 9;
  private shown: WeaponId = "joyeuse";

  private readonly ids: WeaponId[];

  /** `ids` are the guns to have ready. The editor needs only one. */
  constructor(ids: WeaponId[] = WEAPON_IDS) {
    const { look } = this;
    this.ids = ids;
    this.shown = ids[0];
    for (const id of ids) {
      this.guns[id] = buildGun(id, this.look);
      this.rig.add(this.guns[id].root);
      if (!weapon(id).pair) continue;
      const twin = this.twins[id] = buildGun(id, this.look);
      // The left gun is a mirror image.
      twin.root.scale.x = -1;
      this.off.add(twin.root);
    }
    this.right = buildHand(1, look);
    this.left = buildHand(-1, look);
    // Each band has its own light. The two guns of a pair are lit on their own.
    for (const g of this.all) for (const band of g.lights) band.material = new THREE.MeshBasicMaterial();
    this.armMount = this.left.getObjectByName("armMount") as THREE.Group;
    this.glove = this.left.children.filter((c) => c.name !== "arm");
    this.grenade = buildGrenade(this.look);
    this.blaster = buildBlaster(look);
    this.left.add(this.grenade, this.blaster.root);
    const kit = new Kit();
    kit.box("cell", 0.02, 0.02, 0.034, [0, 0, 0.018]).box("ink", 0.025, 0.025, 0.008, [0, 0, 0.036]).box("ink", 0.025, 0.025, 0.008, [0, 0, 0]);
    this.shell = kit.finish(look).body;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.2, 3).translate(0, 0.09, 0), look.tones.glow);
      petal.rotation.z = a;
      this.flash.add(petal);
    }
    this.flash.add(new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.2, 5).rotateX(-Math.PI / 2).translate(0, 0, -0.08), look.tones.glow));
    this.flash.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.03), this.flashInner));
    this.rig.add(this.right, this.left, this.shell, this.flash);
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.006), look.tones.glow);
      mesh.visible = false;
      this.sparks.push({ mesh, vel: new THREE.Vector3(), life: 0 });
    }
    addGunLights(this.scene);
    this.scene.add(this.rig, this.off);
  }

  applyPalette(p: Palette) {
    paintTones(this.look, p);
    this.dim.set(p.core).lerp(new THREE.Color(p.ink), 0.65);
    this.lit.set(p.core);
  }

  fired(id: WeaponId) {
    const w = weapon(id);
    const side = this.side;
    this.recoil[side].speed += w.shove * 13;
    (side === "left" ? this.off : this.rig).add(this.flash);
    this.twist += (Math.random() - 0.5) * 0.05 * w.shove;
    this.flashTime = w.scope || w.pellets > 1 ? 0.07 : 0.045;
    this.flash.rotation.z = Math.random() * 3;
    this.flash.scale.setScalar(0.6 + w.shove * 0.35);
    // Guns that are worked after a shot let the heat out then.
    if (!w.cycle) this.cool(id);
  }

  private get all() { return [...Object.values(this.guns), ...Object.values(this.twins)]; }

  /** Lights the bands on the rails: a pulse that runs to the muzzle with each shot, or one by one while a railgun charges. */
  private light(g: BuiltGun, since: number, charge: number, empty: boolean) {
    g.lights.forEach((band, i) => {
      const n = g.lights.length, pulse = since < 0.012 * i ? 0 : Math.exp(-(since - 0.012 * i) * 7);
      const level = charge > 0 ? Math.min(1, Math.max(0, charge * n - i)) * 1.6 : empty ? 0 : 0.45 + pulse * 1.3;
      const { color } = band.material as THREE.MeshBasicMaterial;
      color.copy(this.dim).lerp(this.lit, Math.min(1, level));
      if (level > 1) color.lerp(this.white, Math.min(1, level - 1));
    });
  }

  /** The hand that fired last. */
  private get side() { return weapon(this.shown).pair && this.arms ? this.arms.hand : "right"; }

  /** The pump was worked, or the rails opened. */
  cycled(id: WeaponId) { for (let i = 0; i < 7; i++) this.cool(id); }

  swapped() {
    this.drawn = this.flashTime = 0;
    for (const c of this.sparks) c.life = 0;
    for (const d of Object.values(this.ammo)) d.restart();
  }

  private cool(id: WeaponId) {
    const [x, y, f] = GUNS[id].vent, c = this.sparks[this.nextSpark++ % this.sparks.length], some = () => Math.random() - 0.5;
    c.mesh.position.set(x + some() * 0.03, y, -f + some() * 0.1);
    // Sparks ride on the gun, so they never hang in front of you.
    (this.side === "left" ? this.off : this.rig).add(c.mesh);
    c.vel.set(0.25 + some() * 0.5, 0.5 + Math.random() * 0.4, some() * 0.3);
    c.life = 0.12 + Math.random() * 0.1;
  }

  /** Where shots leave the gun, in world space. */
  muzzle(world: THREE.PerspectiveCamera): THREE.Vector3 {
    // Match the point on screen, because this view uses a different lens from the world.
    const [x, y, f] = GUNS[this.shown].muzzle;
    const p = new THREE.Vector3(x, y, -f).applyMatrix4((this.side === "left" ? this.off : this.rig).matrixWorld).project(this.camera);
    p.z = 0.5;
    const d = p.unproject(world).sub(world.position).normalize();
    return world.position.clone().addScaledVector(d, 1);
  }

  update(arms: Arsenal, dt: number, yaw: number, pitch: number, { speed, grounded, climb, daze }: Motion) {
    const id = this.shown = arms.id, w = weapon(id), def = GUNS[id], gun = this.guns[id], twin = this.twins[id];
    this.arms = arms;
    for (const other of this.ids) {
      this.guns[other].root.visible = other === id;
      if (this.twins[other]) this.twins[other].root.visible = other === id;
    }
    const ammo = arms.ammo[arms.slot];
    if (twin) [this.ammo.right, this.ammo.left].forEach((d, i) => d.show(arms.split[i], w.magazine / 2, ammo.reserve, w.reserve, arms.progress));
    else this.ammo.right.show(ammo.magazine, w.magazine, ammo.reserve, w.reserve, arms.progress);
    this.mount(this.ammo.right, gun, id, 1);
    if (twin) this.mount(this.ammo.left, twin, id, -1);
    for (const d of Object.values(this.ammo)) d.tick(dt, daze);

    const other = arms.hand === "left" ? gun : twin, late = arms.sinceShot + w.interval;
    for (const g of twin ? [gun, twin] : [gun]) this.light(g, g === other ? late : arms.sinceShot, arms.charge, !ammo.magazine);
    this.recoil.right.step(dt);
    this.recoil.left.step(dt);
    this.twist *= Math.exp(-12 * dt);
    this.flashTime -= dt;
    this.flash.visible = this.flashTime > 0;
    this.flash.position.set(def.muzzle[0], def.muzzle[1], -def.muzzle[2]);

    const aim = ease(arms.aim), loose = 1 - aim * 0.85;
    if (grounded) this.stride += speed * dt;
    const sway = Math.min(1, speed / 8) * (grounded ? 1 : 0.2) * loose;
    const k = 1 - Math.exp(-12 * dt), limit = (v: number) => Math.max(-0.05, Math.min(0.05, v * 0.6));
    this.lean.x += (limit(yaw - this.last.yaw) - this.lean.x) * k;
    this.lean.y += (limit(pitch - this.last.pitch) - this.lean.y) * k;
    this.last = { yaw, pitch };

    this.keyframes(arms, def, twin ? [gun, twin] : [gun], dt, sway);
    const { move, turn } = this.offsets.all.get("all") ?? STILL;
    const pose = twin ? this.pairPose(arms, def, w, [gun, twin]) : { ...this.pose(arms, def, w, gun), lift: 0, dip: 0 };
    this.drawn += dt;
    // Climbing takes the gun down for a moment.
    const pull = Math.sin(Math.PI * climb), down = Math.max(1 - ease(this.drawn / w.draw), pull * 0.55), { tilt } = def, t = pose.tilt;
    // From the hip the gun sits low on the right. Aimed, its sight is on the centre line.
    const hip: P3 = [0.17, -0.155, 0.5], up: P3 = [0, -def.sight, def.near];
    const [x, y, f] = mix3(plus(hip, tilt.move, t), up, aim);
    const place = (rig: THREE.Group, [x, y, f]: P3, kick: number, low: number, yaw: number, roll: number, side: 1 | -1) => {
      rig.position.set(
        x + this.lean.x * loose + Math.sin(this.stride * 0.9 + (side < 0 ? 0.7 : 0)) * 0.009 * sway,
        y - this.lean.y * loose - Math.abs(Math.cos(this.stride * 0.9 + (side < 0 ? 0.7 : 0))) * 0.013 * sway - low * 0.3 - pose.dip * 0.44 + pose.lift * 0.03 + Math.sin(performance.now() / 900 + side) * 0.002 * loose,
        -f + kick * (0.12 - aim * 0.05),
      );
      rig.rotation.set(
        kick * (0.4 - aim * 0.33) + t * tilt.pitch + pose.lift * 0.75 - pose.dip * 0.5 - low * 0.7 + pose.jolt * 0.06,
        yaw + side * (t * tilt.yaw + low * 0.3),
        roll + side * (t * -tilt.roll + low * 0.5 + pose.jolt * -0.05) + this.twist * loose - this.lean.x * 0.8 * loose,
        "YXZ",
      );
      rig.position.add(tmp.copy(move).setX(move.x * side));
      rig.rotation.x += turn.x;
      rig.rotation.y += turn.y * side;
      rig.rotation.z += turn.z * side;
      rig.updateMatrixWorld();
    };
    const holder = twin ? this.off : this.rig;
    if (this.left.parent !== holder) holder.add(this.left);
    if (twin) {
      const { hip, aimed } = PAIR, h = arms.gear.hand, mix = (a: number, b: number) => a + (b - a) * aim;
      // The left gun goes down out of the way while that hand throws.
      const end = h ? h.numbers.time : 0, away = h ? ease(h.time / 0.09) * (1 - ease((h.time - end + 0.2) / 0.2)) : 0;
      const at = mix3(hip.at, aimed.at, aim), yaw = mix(hip.yaw, aimed.yaw), roll = mix(hip.roll, aimed.roll), elbow = mix3(hip.elbow, aimed.elbow, aim);
      place(this.rig, at, this.recoil.right.at, down, yaw, roll, 1);
      place(this.off, mirror(at), this.recoil.left.at, Math.max(down, away * 1.3), -yaw, -roll, -1);
      twin.root.visible = away < 0.95;
      const lead = ([ex, ey, ef]: P3) => new THREE.Vector3(ex, ey, -ef);
      this.hand(this.right, pose.right, 1, this.rig, lead(elbow));
      this.hand(this.left, this.throwing(arms, pose.left), -1, this.off, lead(mirror(elbow)));
    } else {
      place(this.rig, [x, y, f], this.recoil.right.at, down, 0.06 * (1 - aim), 0, 1);
      this.hand(this.right, pose.right, 1, this.rig);
      // When aiming, the left elbow moves out so the display on the arm shows beside the gun.
      const out = Math.max(def.elbow, aim * 0.28);
      this.hand(this.left, this.throwing(arms, pose.left), -1, this.rig, new THREE.Vector3(-0.24 - out, -0.5 + out * 0.75, 0.05));
    }

    for (const c of this.sparks) {
      c.life -= dt;
      c.mesh.visible = c.life > 0;
      if (!c.mesh.visible) continue;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.scale.set(1, 1 + c.life * 6, 1).multiplyScalar(c.life * 4.5);
    }
  }

  /** Works out what the keyframes add at this moment, and moves the gun and its parts by it. Hands and `all` are read where they are placed. */
  private keyframes(arms: Arsenal, { clips }: Gun, guns: BuiltGun[], dt: number, running: number) {
    const o = this.offsets, { hand } = arms.gear, hands = handClips();
    this.clock += dt;
    o.clear();
    for (const c of [clips, hands]) {
      o.add(c.idle, this.clock, true);
      o.add(c.run, this.clock, true, running);
    }
    o.add(clips.shot, arms.sinceShot, false);
    o.add(clips.reload, arms.reload ?? -1, false);
    o.add(clips.draw, this.drawn, false);
    if (hand) o.add(hands[hand.what as "grenade" | "melee"], hand.time, false);
    const { move, turn } = o.all.get("gun") ?? STILL;
    guns.forEach((g, i) => {
      const side = i ? -1 : 1; // the second one of a pair is a mirror image
      g.root.position.set(move.x * side, move.y, move.z);
      g.root.rotation.set(turn.x, turn.y * side, turn.z * side, "YXZ");
      for (const [part, joint] of Object.entries(g.joints)) {
        joint.matrix.copy(o.matrix(part, joint.userData.pivot) ?? IDENTITY);
        joint.matrixWorldNeedsUpdate = true;
      }
    });
  }

  /** Lays the ammo displays over a gun: one behind its hood, one flat on the side that faces the middle of the view. */
  private mount(display: GunDisplay, gun: BuiltGun, id: WeaponId, side: 1 | -1) {
    const { magazine, reserve } = display;
    if (magazine.root.parent === gun.root) return;
    display.stretch = GUNS[id].reserve.stretch ?? 1.7;
    const { at: [x, y, f], width } = GUNS[id].counter;
    gun.root.add(magazine.root);
    gun.side.add(reserve.root);
    // The left gun is a mirror image, so its pictures are turned back.
    magazine.root.position.set(x, y + 0.003, -f + 0.014);
    magazine.root.rotation.x = -COUNTER.lean;
    magazine.root.scale.set(width * 1.02 * side, width * 1.02, 1);
    reserve.root.position.z = 0.006;
    reserve.root.scale.set(GUNS[id].reserve.width * side, GUNS[id].reserve.width, 1);
  }

  /** Swings the left hand from the gun to a throw or a blast, and back. */
  private throwing(arms: Arsenal, left: P3): P3 {
    const { hand } = arms.gear, t = hand?.time ?? 0, blast = hand?.what === "melee";
    this.grenade.visible = hand?.what === "grenade" && t < GRENADE.release;
    this.transform(blast ? t : null);
    if (!hand) return left;
    // Stops on screen: right, up and forward from the eye.
    const seen = (x: number, y: number, f: number): P3 => {
      const p = this.left.parent!.worldToLocal(new THREE.Vector3(x, y, -f));
      return [p.x, p.y, -p.z];
    };
    if (blast) {
      // Held out while it charges, and shaking more and more.
      const go = MELEE.release, k = t < go ? (t / go) ** 2 * 0.0035 : 0, shake = (n: number) => Math.sin(t * n) * k;
      return follow([[0, left], [0.12, seen(-0.15, -0.115, 0.54)], [go - 0.12, seen(-0.145 + shake(83), -0.105 + shake(97), 0.51)], [go, seen(-0.13, -0.095, 0.58)],
        [go + 0.04, seen(-0.15, -0.095, 0.46)], [go + 0.18, seen(-0.15, -0.115, 0.54)], [MELEE.time, left]].map(([at, p]) => [at, at === 0.12 ? plus(p as P3, [shake(83), shake(97), 0]) : p] as [number, P3]), t);
    }
    return follow([[0, left], [0.07, seen(-0.26, -0.12, 0.34)], [GRENADE.release, seen(-0.1, -0.02, 0.6)], [0.22, seen(-0.06, -0.13, 0.62)], [GRENADE.time, left]], t);
  }

  /** The glove folds into the wrist and the blaster comes out of it, then the other way round. `t` counts from the press. */
  private transform(t: number | null) {
    const { root, plates, core, motes } = this.blaster, go = MELEE.release;
    const k = t === null ? 0 : ease((t - 0.01) / 0.11) * (1 - ease((t - go - 0.18) / 0.14)), glove = 1 - ease(k * 1.6);
    const wrist = this.left.getObjectByName("arm")!.position;
    for (const c of this.glove) {
      c.visible = glove > 0.02;
      c.scale.set(0.4 + 0.6 * glove, 0.4 + 0.6 * glove, Math.max(0.02, glove));
      c.position.copy(wrist).multiplyScalar(1 - glove);
    }
    root.visible = k > 0.02;
    if (t === null || !root.visible) return;
    // It points where you look, however the gun and the arm are turned.
    root.position.copy(wrist);
    root.quaternion.copy(this.left.parent!.quaternion).invert();
    root.scale.setScalar(0.5 + 0.5 * k);
    // The plates slide out one after another, and are thrown open by the shot.
    const open = bump(t, go + 0.03, 0.05, 0.2), full = t < go ? Math.min(1, t / go) : Math.max(0, 1 - (t - go) / 0.1);
    plates.forEach((p, i) => {
      const out = ease(k * 1.5 - i * 0.25);
      p.position.set(0, 0.026 + 0.008 * k, 0.12 * (1 - out));
      p.rotation.x = -0.12 * (1 - out) + 0.08 + 0.2 * full + 0.3 * open;
      p.scale.set(1, 1, Math.max(0.05, out));
    });
    // The charge grows and flickers in front of the plates, flashes, and is gone.
    const charge = t < go ? (0.3 + 1.5 * full) * ease((t - 0.08) / 0.1) * (1 + 0.12 * full * Math.sin(t * 70)) : 3.2 * Math.max(0, 1 - (t - go) / 0.08);
    core.visible = charge > 0.01;
    core.scale.setScalar(Math.max(0.01, charge));
    core.position.set(0, 0.02, -0.2);
    core.rotation.set(t * 5, t * 7, t * (6 + 14 * full));
    motes.forEach((m, i) => {
      // Each one spirals in, again and again, faster near the end.
      const run = (t * (1.6 + full) + i / motes.length) % 1, r = 0.15 * (1 - run) + 0.015, turn = i * 2.4 + run * 4;
      m.visible = t > 0.12 && t < go - 0.03;
      m.position.set(Math.cos(turn) * r, 0.02 + Math.sin(turn) * r, -0.2 + 0.05 * (1 - run));
      m.scale.setScalar(0.4 + run * (0.6 + full));
    });
  }

  /** A pair is reloaded without looking: muzzles up to drop the empty cases, both guns down to the belt, and up again. */
  private pairPose(arms: Arsenal, def: Gun, w: Weapon, guns: BuiltGun[]) {
    const t = arms.reload, at = Object.fromEntries(w.steps) as Record<string, number>;
    this.shell.visible = false;
    let lift = 0, dip = 0, jolt = 0, open = 0;
    if (t !== null) {
      lift = ease(t / 0.24) * (1 - ease((t - at.magOut - 0.16) / 0.22));
      dip = ease((t - at.magIn + 0.45) / 0.27) * (1 - ease((t - at.magIn - 0.06) / 0.26));
      open = ease((t - at.open + 0.06) / 0.14) * (1 - ease((t - at.close + 0.1) / 0.1));
      jolt = bump(t, at.open, 0.05, 0.12) - 1.5 * bump(t, at.close, 0.06, 0.14);
    }
    for (const g of guns) {
      const { mag, lid } = g.parts, a = open * def.lid!.open, [px, py] = def.lid!.pivot;
      lid.rotation.z = a;
      // The rounds swing out with the cylinder.
      const swing = new THREE.Vector3(-px * Math.cos(a) + py * Math.sin(a) + px, -px * Math.sin(a) - py * Math.cos(a) + py, 0);
      const home = this.homes(g), fell = t === null ? -1 : t - at.magOut;
      mag.visible = open > 0.02 && (fell < 0 || t! > at.magIn);
      mag.position.copy(home).add(swing);
      g.old.visible = fell > 0 && fell < 0.4;
      // The muzzle points up, so down is back along the gun.
      g.old.position.copy(home).add(swing).add(new THREE.Vector3(0, -1.6 * fell * fell, 0.35 * fell + 3.6 * fell * fell));
      g.old.rotation.set(-fell * 2, 0, fell);
    }
    const grip = def.right;
    return { tilt: 0, jolt, lift, dip, right: grip, left: [-grip[0], grip[1], grip[2]] as P3 };
  }

  /** Moves the magazine, slide, lid and hands to where the reload has got to. */
  private pose(arms: Arsenal, def: Gun, w: Weapon, gun: BuiltGun) {
    const { parts, old } = gun, t = arms.reload;
    const at = Object.fromEntries(w.steps) as Partial<Record<string, number>>;
    let left: P3 = def.left, right: P3 = def.right, tilt = 0, slide = 0, lid = 0, jolt = 0, fresh = 1;
    let holding: number | null = null;
    old.visible = this.shell.visible = false;
    parts.mag.visible = true;

    // The action kicks back with a shot, and a pump or bolt is worked a moment later.
    if (def.slide?.kicks) slide = def.slide.kicks * (1 - ease(arms.sinceShot / 0.07));
    if (w.cycle && def.slide && t === null) {
      const pull = arms.sinceShot < w.cycle + 0.3 ? bump(arms.sinceShot, w.cycle, 0.13, 0.16) : 0;
      slide = def.slide.travel * pull;
      jolt = pull;
      if (def.slide.hand === "right") {
        const reach = arms.sinceShot < w.cycle + 0.3 ? bump(arms.sinceShot, w.cycle, 0.28, 0.3) : 0;
        right = mix3(def.right, plus(def.slide.hold, [0, 0, -slide]), Math.min(1, reach * 2));
      } else left = plus(def.left, [0, 0, -slide]);
    }

    const shells = arms.shellPhase;
    if (shells) {
      tilt = ease(shells.opening) * (1 - ease(shells.closing * 1.6 - 0.6));
      const port: P3 = [0, -0.075, 0.1], pouch: P3 = [-0.12, -0.36, -0.06];
      if (shells.closing > 0) {
        slide = def.slide!.travel * bump(shells.closing, 0.4, 0.25, 0.3);
        left = mix3(port, plus(def.left, [0, 0, -slide]), ease(shells.closing / 0.2));
      } else if (shells.opening < 1) left = mix3(def.left, pouch, ease(shells.opening));
      else {
        // From the pouch to the port, then push forward.
        left = follow([[0, pouch], [0.5, plus(port, [-0.02, -0.05, -0.05])], [0.66, port], [0.84, plus(port, [0, 0.012, 0.06])], [1, pouch]], shells.shell);
        this.shell.visible = shells.shell < 0.82;
        jolt = 0.5 * bump(shells.shell, 0.84, 0.1, 0.16);
        const s = plus(left, [0, 0.045, 0.02]);
        this.shell.position.set(s[0], s[1], -s[2]);
      }
    } else if (t !== null) {
      tilt = ease(t / 0.24) * (1 - ease((t - (w.reload - 0.28)) / 0.28));
      const { mag } = def, stops: [number, P3][] = [[0, def.left]];
      const lidHand: P3 | null = def.lid ? plus(def.lid.pivot, [0, 0.04, -0.12]) : null;
      if (def.lid) {
        lid = ease((t - at.open! + 0.12) / 0.2) * (1 - ease((t - at.close! + 0.12) / 0.14));
        jolt += 0.6 * bump(t, at.close!, 0.04, 0.12);
      }
      if (lidHand) stops.push([at.open! - 0.08, lidHand], [at.open! + 0.1, plus(lidHand, [0, 0.07, 0.02])]);
      if (mag) {
        const into = at.magIn!, out = at.magOut;
        if (out !== undefined) {
          stops.push([out - 0.05, mag.hold], [out + 0.12, plus(mag.hold, mag.from, 0.4)]);
          const fell = t - out;
          if (fell > 0 && fell < 0.5) {
            old.visible = true;
            const [px, py, pf] = plus(mag.hold, mag.hold, -1); // start at its own place
            const home = parts.mag.position;
            old.position.set(home.x + px + mag.from[0] * fell * 0.8, home.y + py - 4.5 * fell * fell - 0.25 * fell, home.z - pf - (mag.from[2] < -0.1 ? mag.from[2] * fell * 2 : 0));
            old.rotation.set(fell * 2.2, 0, fell * 1.4);
          }
          if (fell > 0) fresh = 0;
        } else fresh = 0;
        const bring = into - 0.42;
        stops.push([bring - 0.1, plus(mag.hold, mag.from, 1.25)], [into - 0.12, plus(mag.hold, mag.from, 0.22)], [into, mag.hold], [into + 0.06, mag.hold]);
        if (t > bring - 0.1) fresh = 1;
        if (t > bring - 0.1 && t < into) holding = 1;
        jolt += 0.8 * bump(t, into, 0.03, 0.14);
      }
      if (lidHand) stops.push([at.close! - 0.12, plus(lidHand, [0, 0.07, 0.02])], [at.close!, lidHand]);
      stops.sort((a, b) => a[0] - b[0]);
      if (def.slide && at.rack) {
        const pull = bump(t, at.rack, 0.14, 0.07), hold = def.slide.hold;
        slide = def.slide.travel * pull;
        jolt += 0.5 * bump(t, at.rack + 0.05, 0.05, 0.1);
        if (def.slide.hand === "left") stops.push([at.rack - 0.14, hold], [at.rack, plus(hold, [0, 0, -def.slide.travel])], [at.rack + 0.06, plus(hold, [-0.02, 0.01, -def.slide.travel])]);
        else right = mix3(def.right, plus(hold, [0, 0, -slide]), t < at.rack ? ease((t - at.rack + 0.36) / 0.2) : 1 - ease((t - at.rack - 0.06) / 0.2));
      }
      stops.push([w.reload - 0.04, def.left]);
      left = follow(stops, t);
      if (holding && mag) {
        parts.mag.userData.off = plus(left, mag.hold, -1);
      } else parts.mag.userData.off = null;
    } else {
      parts.mag.userData.off = null;
      // The rocket is on its rails until it is fired.
      if (def.mag && !def.mag.drops && !arms.ammo[arms.slot].magazine) fresh = 0;
    }

    parts.mag.visible = fresh > 0;
    const home = this.homes(gun), off: P3 = parts.mag.userData.off ?? [0, 0, 0];
    parts.mag.position.set(home.x + off[0], home.y + off[1], home.z - off[2]);
    parts.slide.position.z = slide;
    if (def.lid) parts.lid.rotation[def.lid.axis] = lid * def.lid.open;

    return { tilt, jolt, left, right };
  }

  private homes(gun: BuiltGun): THREE.Vector3 {
    return (gun.root.userData.home ??= gun.parts.mag.position.clone()) as THREE.Vector3;
  }

  /** Puts a hand on a gun. The forearm always leads back to the shoulder, however the gun is turned. */
  private hand(hand: THREE.Group, [x, y, f]: P3, side: 1 | -1, rig: THREE.Group, to = new THREE.Vector3(side * 0.26, -0.5, 0.05)) {
    const extra = this.offsets.all.get(side > 0 ? "right" : "left");
    hand.position.set(x, y, -f);
    hand.rotation.set(0, 0, 0);
    if (extra) {
      hand.position.add(extra.move);
      hand.rotation.set(extra.turn.x, extra.turn.y, extra.turn.z, "YXZ");
    }
    const arm = hand.getObjectByName("arm")!, shoulder = rig.worldToLocal(to);
    const from = hand.position.clone().add(arm.position);
    // The top of the forearm is turned toward your eyes.
    const along = shoulder.sub(from).normalize(), out = rig.worldToLocal(new THREE.Vector3()).sub(from);
    out.addScaledVector(along, -out.dot(along)).normalize();
    arm.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(out.clone().cross(along), out, along));
    if (extra) arm.quaternion.premultiply(hand.quaternion.clone().invert());
  }

  render(renderer: THREE.WebGLRenderer) {
    const { x, y } = renderer.getSize(new THREE.Vector2());
    this.camera.aspect = x / y;
    this.camera.updateProjectionMatrix();
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }
}
