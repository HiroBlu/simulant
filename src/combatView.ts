import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Vec } from "./body.ts";
import { Pulse } from "./pulse.ts";
import { BOX, type Drop } from "./drops.ts";
import type { Enemy } from "./enemy.ts";
import type { Game, GameEvent } from "./game.ts";
import { SuperDome } from "./superDome.ts";
import { WARD, wardBetween } from "./abilities/dome.ts";
import { GRENADE, type Thrown } from "./abilities/index.ts";
import { WARM } from "./bulletView.ts";
import { ArriveView } from "./arriveView.ts";
import { SmokeView } from "./smokeView.ts";
import { prepareWreck, WreckView } from "./wreckView.ts";
import { HexView } from "./hexView.ts";
import { Shield } from "./behaviours/shield.ts";
import { Visor } from "./behaviours/visor.ts";
import { BUILT, ENEMIES, SHELLS, tonesOf, type BuiltPart } from "./models.ts";
import type { EnemyKind } from "./config.ts";
import { FACTIONS, type Tone } from "./factions.ts";
import { EnemyHealth } from "./enemyHealth.ts";
import { ELECTRIC, type Palette } from "./palettes.ts";
import { edgeInk } from "./edges.ts";
import { lensMaterial } from "./lens.ts";
import { partShape } from "./slab.ts";
import { orbModel, ShotView } from "./shotView.ts";
import { tentacleMaterial, Tentacles } from "./tentacles.mjs";
import { overBed, type Bed } from "./map.ts";
import { SLOTS, weapon } from "./weapons.ts";

/** Boxes float over tall grass, which would hide them. */
const overGrass = (beds: Bed[], { x, y, z }: Vec) => {
  const bed = beds.find((b) => b.height && overBed({ ...b, clear: undefined }, x, z) && Math.abs(y - b.y) < 0.5);
  return bed ? bed.height![1] - 0.3 : 0;
};
/** Ammo boxes, as Blu chose them: gray primary, green secondary, purple heavy. */
const BOX_COLORS = ["#aab3b1", "#19d873", "#a44dff"];

const UP = new THREE.Vector3(0, 1, 0);
const rad = (d: number) => (d * Math.PI) / 180;
const vec = (v: Vec) => new THREE.Vector3(v.x, v.y, v.z);

/** Pieces that always move and vanish together, merged so an enemy costs few draw calls. */
interface Cluster {
  lit: THREE.BufferGeometry | null;
  glow: THREE.BufferGeometry | null;
  /** Sapphire over cameras and sensors. */
  lens: THREE.BufferGeometry | null;
  lines: THREE.BufferGeometry | null;
  pivot: [number, number, number] | null;
  /** Swing in radians, already signed for its side. */
  swing: number;
  /** Radians per second about the pivot. */
  spin: number;
  /** Eyes stay faintly visible when the body is cloaked. */
  eye: boolean;
  /** The attack it lights up for. */
  warn: BuiltPart["warn"] | null;
  /** On its right, the side a knight smashes with. */
  right: boolean;
  /** Pitches with the gun. */
  aims: boolean;
  removed: boolean;
  parts: BuiltPart[];
  /** The joint of the skeleton that carries it. */
  bone: string | null;
}

const isEye = (p: BuiltPart) => /^eye\d/.test(p.id);
/** Joints above this share of the height are shoulders, not hips. */
const SHOULDER = 0.65;
/** Tentacles are too thin to see beyond this many metres. */
const TENTACLE_RANGE = 60;

function cluster(parts: BuiltPart[], height: number, tones: Record<Tone, string>): Cluster[] {
  const groups = new Map<string, BuiltPart[]>();
  for (const p of parts) {
    const key = JSON.stringify([p.swing, p.swing && p.side, p.molt || p.zone === "head", p.spin, isEye(p), p.warn, p.aim, p.bone]);
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.values()].map((group): Cluster => {
    const first = group[0], pivot = first.swing?.pivot ?? first.spin?.pivot ?? first.aim?.pivot ?? null;
    // Limbs turn about their joint.
    const origin = pivot;
    const lit: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [], lens: THREE.BufferGeometry[] = [], lines: THREE.BufferGeometry[] = [];
    for (const p of group) {
      const shape = partShape(p);
      const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rad(p.rot[0]), rad(p.rot[1]), rad(p.rot[2])));
      matrix.setPosition(p.pos[0] - (origin?.[0] ?? 0), p.pos[1] - (origin?.[1] ?? 0), p.pos[2] - (origin?.[2] ?? 0));
      const flat = (shape.index ? shape.toNonIndexed() : shape.clone()).applyMatrix4(matrix);
      flat.computeVertexNormals(); // one flat tone per face
      flat.deleteAttribute("uv");
      const unlit = p.color === "glow";
      if (!unlit) {
        const c = new THREE.Color(tones[p.color]);
        const colors = new Float32Array(flat.attributes.position.count * 3);
        for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
        flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      }
      (unlit ? glow : p.color === "lens" ? lens : lit).push(flat);
      // Only pale pieces need a dark edge. The rest is dark already.
      if (p.color === "shell") lines.push(new THREE.EdgesGeometry(shape, 20).applyMatrix4(matrix));
    }
    const join = (list: THREE.BufferGeometry[]) => (list.length ? mergeGeometries(list) : null);
    // Arms swing against the leg on the same side.
    const arm = pivot && pivot[1] > height * SHOULDER;
    return {
      lit: join(lit), glow: join(glow), lens: join(lens), lines: join(lines), pivot: origin,
      swing: first.swing ? rad(first.swing.amount) * first.side * (arm ? -1 : 1) : 0,
      spin: rad(first.spin?.degPerSec ?? 0),
      eye: isEye(first),
      warn: first.warn ?? null,
      right: !!first.bone?.endsWith(".R"),
      aims: !!first.aim,
      bone: first.bone ?? null,
      removed: !!first.molt || first.zone === "head",
      parts: group,
    };
  });
}

/** Each design is prepared once for each faction that wears it, so every copy shares its shapes. */
const CLUSTERS = new Map<string, Cluster[]>();
function clustersOf(kind: EnemyKind, faction = ENEMIES[kind].faction): Cluster[] {
  const key = `${kind} ${faction}`;
  let c = CLUSTERS.get(key);
  if (!c) CLUSTERS.set(key, (c = cluster(BUILT[kind], ENEMIES[kind].height, tonesOf(kind, faction))));
  return c;
}
/** Prepares a design, also again after the editor has changed it. */
export function prepare(kind: EnemyKind) {
  for (const key of [...CLUSTERS.keys()]) if (key.startsWith(`${kind} `)) CLUSTERS.delete(key);
  clustersOf(kind);
}
Object.keys(BUILT).forEach(prepare);

class EnemyModel {
  readonly root = new THREE.Group();
  private joints = new Map<string, THREE.Group>();
  /** How many of its parts were gone when it was last drawn, and the shapes made without them. */
  private missing = 0;
  private made: THREE.BufferGeometry[] = [];
  private pieces: { group: THREE.Group; cluster: Cluster; lit: THREE.Mesh | null; glow: THREE.Mesh | null; lens: THREE.Mesh | null; lines: THREE.LineSegments | null; spun: number }[] = [];
  private shield: HexView | null = null;
  private visor: HexView | null = null;
  /** Used instead of the shared materials while this enemy is cloaked. */
  private faint: { body: THREE.MeshStandardMaterial; glow: THREE.MeshBasicMaterial; eye: THREE.MeshBasicMaterial; lens: THREE.MeshBasicMaterial } | null = null;
  /** While it teleports in or out. */
  private arrival: ArriveView | null = null;
  private shadow: THREE.Mesh;
  /** Lives in the scene, because it drags behind the body. */
  private tentacles: Tentacles | null = null;
  private slick: THREE.MeshStandardMaterial | null = null;
  private enemy: Enemy;
  private look: Look & Paint;

  constructor(enemy: Enemy, look: Look & Paint, scene: THREE.Scene) {
    this.enemy = enemy;
    this.look = look;
    if (enemy.def.hex) this.root.add((this.shield = new HexView(enemy)).group);
    const visor = enemy.find(Visor);
    if (visor) this.root.add((this.visor = new HexView(enemy, visor)).group);
    if (enemy.veil) {
      const clear = <M extends THREE.Material>(m: M) => Object.assign(m.clone(), { transparent: true }) as M;
      this.faint = { body: clear(look.body), glow: clear(look.glow), eye: clear(look.glow), lens: Object.assign(lensMaterial(tonesOf(enemy.kind, enemy.faction).lens), { transparent: true }) };
    }
    if (enemy.def.tentacles.length) {
      // A cloaked enemy fades, so it needs a material of its own.
      if (enemy.veil) this.slick = Object.assign(tentacleMaterial(), { transparent: true });
      this.tentacles = new Tentacles(enemy.def.tentacles, tonesOf(enemy.kind, enemy.faction).tentacle ?? tonesOf(enemy.kind, enemy.faction).frame, tonesOf(enemy.kind, enemy.faction).glow, this.slick ?? look.slick);
      this.tentacles.mesh.castShadow = true;
      scene.add(this.tentacles.mesh);
    }
    scene.add(this.root);
    for (const c of clustersOf(enemy.kind, enemy.faction)) {
      const group = new THREE.Group();
      if (c.pivot) group.position.set(...c.pivot);
      const lit = c.lit && new THREE.Mesh(c.lit, look.body);
      const glow = c.glow && new THREE.Mesh(c.glow, look.glow);
      const lens = c.lens && new THREE.Mesh(c.lens, look.lens);
      const lines = c.lines && new THREE.LineSegments(c.lines, look.edge);
      for (const o of [lit, glow, lens, lines]) if (o) group.add(o);
      if (lit) lit.castShadow = lit.receiveShadow = true;
      this.pieces.push({ group, cluster: c, lit, glow, lens, lines, spun: 0 });
      this.joint(c.bone).add(group);
    }
    const shadow = this.shadow = new THREE.Mesh(look.shadowShape, look.shadow);
    shadow.scale.setScalar(enemy.halfWidth * (enemy.def.rig.kind === "spider" ? 2.4 : 1.7));
    this.root.add(shadow);
  }

  /** The group that follows a joint, or the root for pieces that hang from none. */
  private joint(name: string | null): THREE.Group {
    if (!name || !this.enemy.rig.matrix(name)) return this.root;
    let g = this.joints.get(name);
    if (!g) {
      g = new THREE.Group();
      g.matrixAutoUpdate = false;
      this.joints.set(name, g);
      this.root.add(g);
    }
    return g;
  }

  /** Plates and limbs that were shot off are cut out of the shapes. */
  private cut() {
    const { lost, kind, faction } = this.enemy;
    if (lost.size === this.missing) return;
    this.missing = lost.size;
    const old = this.made;
    this.made = [];
    for (const piece of this.pieces) {
      const all = piece.cluster.parts;
      if (!all.some((p) => lost.has(p))) continue;
      const left = all.filter((p) => !lost.has(p)), now = left.length ? cluster(left, ENEMIES[kind].height, tonesOf(kind, faction))[0] : null;
      for (const k of ["lit", "glow", "lens", "lines"] as const) {
        const mesh = piece[k], shape = now?.[k];
        if (!mesh) continue;
        if (shape) this.made.push((mesh.geometry = shape));
        else {
          mesh.removeFromParent();
          piece[k] = null;
        }
      }
    }
    for (const g of old) g.dispose();
  }

  /** Rings of light that run down from the modules a floating enemy hangs on, and fade. */
  private rings: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; at: Vec; shift: number }[] = [];
  private lift() {
    const e = this.enemy, l = e.def.lift;
    if (!l) return;
    if (!this.rings.length) l.at.forEach(([x, y, z], i) => {
      for (const n of [0, 1, 2]) {
        const mesh = new THREE.Mesh(LIFT_RING, new THREE.MeshBasicMaterial({ color: this.look.glow.color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
        this.joint(l.bone).add(mesh);
        this.rings.push({ mesh, at: { x, y, z }, shift: n / 3 + i / 12 });
      }
    });
    const live = e.presence >= 1 ? 1 - e.rig.limp : 0, far = l.r * 3;
    for (const { mesh, at, shift } of this.rings) {
      const k = (e.age * 0.8 + shift) % 1, size = l.r * (1 - 0.55 * k);
      mesh.position.set(at.x, at.y - far * k, at.z);
      mesh.scale.set(size, size, size);
      mesh.material.opacity = 0.75 * live * Math.min(1, k * 6) * (1 - k) ** 1.5;
      mesh.visible = live > 0.02;
    }
  }

  dispose() {
    for (const g of this.made) g.dispose();
    for (const r of this.rings) r.mesh.material.dispose();
    this.root.removeFromParent();
    this.tentacles?.mesh.removeFromParent();
    this.tentacles?.dispose();
    this.slick?.dispose();
    this.shield?.dispose();
    this.visor?.dispose();
    this.arrival?.release();
    if (this.faint) for (const m of Object.values(this.faint)) m.dispose();
  }

  /** `plain` leaves out the curtain of light it comes through: only its body is made. */
  update(eye: THREE.Vector3, floor: number, dt: number, plain = false) {
    const e = this.enemy;
    this.root.position.set(e.pos.x, e.pos.y + e.lift, e.pos.z);
    this.shadow.position.y = floor - this.root.position.y + 0.03;
    // Walkers have the sun's shadow. A flyer also gets a spot right below it, to show where it is.
    this.shadow.visible = !!e.def.fly && e.presence > 0.6;
    this.root.rotation.y = e.yaw;
    if (e.passage) {
      if (!this.arrival) this.root.add((this.arrival = ArriveView.take(e, this.look)).curtain);
      this.arrival.update(this.root.position.y);
      this.arrival.curtain.visible = !plain;
    } else if (this.arrival) {
      this.arrival.release();
      this.arrival = null;
    }
    const making = e.presence < 1 ? this.arrival : null;
    for (const [name, g] of this.joints) {
      g.matrix.copy(e.rig.matrix(name)!);
      g.matrixWorldNeedsUpdate = true;
    }

    const moving = Math.min(1, Math.hypot(e.vel.x, e.vel.z) / 1.5) * (e.wild ? 1.4 : 1);
    const step = Math.sin(e.stride * (5 / e.height)) * moving;
    const raise = e.state === "slash" && e.def.slash ? -1.1 * Math.min(1, e.time / e.def.slash.windup) : 0;
    const blink = Math.sin(e.age * 45) > 0, dying = e.state === "dying";
    const warning = {
      attack: e.state === "windup" && blink, mortar: e.lobbing > 0, blade: e.state === "slash" || (e.gathering && !e.bashing), needles: e.charge("needles") > 0, rail: e.charge("rail") > 0,
      pulse: e.gatheringPulse !== null && blink,
    };
    const smashing = e.state === "slash" && e.def.slash?.weapon === "smash";
    // A shock makes every light stutter and go out.
    const out = e.rig.limp > 0.3 && Math.sin(e.age * 23) + Math.sin(e.age * 41) < 0.9;
    // Without its energy ports the halo goes dark.
    const starved = e.find(Shield)?.powered === false;
    const safe = e.invulnerable > 0 && Math.sin(e.age * 30) > 0;
    this.shield?.update();
    this.visor?.update();
    const cloak = e.veil, hidden = cloak && e.cloaked > 0 && e.flash <= 0 ? this.faint : null;
    if (cloak && hidden) {
      hidden.body.opacity = hidden.glow.opacity = 1 - (1 - cloak.opacity) * e.cloaked;
      hidden.lens.opacity = hidden.eye.opacity = 1 - (1 - cloak.eyeOpacity) * e.cloaked;
    }
    this.moveTentacles(eye, floor, dt);
    this.lift();
    this.cut();
    // One-pixel edges would turn a small, distant figure solid black.
    const near = this.root.position.distanceTo(eye) < 16 * Math.max(1, e.height / 3) && e.cloaked === 0;

    for (const piece of this.pieces) {
      const { group, cluster: c, lit, glow, lens, lines } = piece;
      group.visible = !(e.molted && c.removed) && e.presence > 0;
      if (lit) lit.castShadow = !hidden && e.presence > 0.6;
      if (c.swing) group.rotation.x = c.swing * step + (c.pivot![1] > e.height * SHOULDER ? raise : 0);
      // Rotors and scanners slow down in a shock.
      if (c.spin) group.rotation.y = piece.spun = (piece.spun + c.spin * dt * (1 - 0.85 * e.rig.limp)) % (2 * Math.PI);
      if (c.aims) group.rotation.x = e.gunPitch;
      if (lines) {
        lines.visible = near || !!making;
        lines.material = making?.lines ?? this.look.edge;
      }
      if (lit) lit.material = making ? making.body : hidden?.body ?? this.look.body;
      if (lens) lens.material = making ? making.body : hidden?.lens ?? this.look.lens;
      if (glow) glow.material = making ? making.glow : hidden ? (c.eye ? hidden.eye : hidden.glow) : (c.warn && ((warning[c.warn] && !(smashing && c.warn === "blade")) || (smashing && c.right && c.warn !== "needles"))) || (dying && blink && !c.eye) ? this.look.threat : out || (starved && c.bone?.startsWith("fan")) ? this.look.off : safe ? this.look.moltCore : this.look.glow;
    }
  }

  private moveTentacles(eye: THREE.Vector3, floor: number, dt: number) {
    const e = this.enemy, t = this.tentacles;
    if (!t) return;
    t.mesh.visible = this.root.visible && e.state !== "dying" && !(e.state === "leave" && e.presence < 0.7) && this.root.position.distanceTo(eye) < TENTACLE_RANGE * Math.max(1, e.height / 3);
    if (!t.mesh.visible) return;
    if (this.slick) {
      this.slick.opacity = e.flash > 0 ? 1 : 1 - (1 - e.veil!.opacity) * e.cloaked;
      t.mesh.castShadow = e.cloaked === 0;
    }
    const upset = e.flash > 0 || e.state === "windup" || e.state === "fire" || e.state === "slash" || e.state === "stunned";
    t.update(dt, this.joint(e.def.rig.kind === "biped" ? "torso" : "hull"), { floor, broken: e.molted, phase: e.presence < 1 ? 0 : e.phase + 1, agitation: e.molted ? 3 : upset ? 2 : 1, limp: e.rig.limp });
  }
}

/** One enemy by itself, posed by whoever moves it. The editor shows enemies with this. */
export function showEnemy(enemy: Enemy, scene: THREE.Scene, p: Palette) {
  const look = new Look(), paint = new Paint(tonesOf(enemy.kind, enemy.faction));
  look.threat.color.set(p.threatPeak);
  look.core.color.set(p.core);
  return new EnemyModel(enemy, { ...look, ...paint } as Look & Paint, scene);
}

/** How the members of a faction are drawn. */
class Paint {
  slick = tentacleMaterial();
  body = new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true });
  glow = new THREE.MeshBasicMaterial();
  lens: THREE.MeshBasicMaterial;
  /** Sparks of an enemy's shield. */
  shield = new THREE.Color();
  moltCore = new THREE.MeshBasicMaterial();
  /** A light that has gone out. */
  off = new THREE.MeshBasicMaterial();
  edge = edgeInk(new THREE.LineBasicMaterial());
  /** Colours for the shards an enemy breaks into. */
  shards: THREE.Color[];

  constructor(colors: Record<Tone, string>) {
    this.glow.color.set(colors.glow);
    this.off.color.set(colors.glow).multiplyScalar(0.08);
    this.lens = lensMaterial(colors.lens);
    this.shield.set(colors.shieldEdge);
    this.moltCore.color.set(colors.moltCore);
    this.edge.color.set(colors.frame);
    this.shards = (["shell", "shell", "plate", "frame", "glow"] as const).map((t) => new THREE.Color(colors[t]));
  }
}

/** Materials shared by everything that moves. */
class Look {
  /** Crimson: enemy shots and warnings. */
  threat = new THREE.MeshBasicMaterial();
  outline = edgeInk(new THREE.LineBasicMaterial());
  shadow = new THREE.MeshBasicMaterial({ color: "#0a1110", transparent: true, opacity: 0.28, depthWrite: false });
  shadowShape = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
  core = new THREE.MeshBasicMaterial();
  /** Of guns that fire bullets. */
  warm = new THREE.MeshBasicMaterial({ color: WARM.flash });
  tracer = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.75, depthWrite: false });
  /** Crimson circles on the floor, where something is about to land or explode. */
  zone = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  zoneRing = new THREE.RingGeometry(0.95, 1, 40).rotateX(-Math.PI / 2);
  zoneDisc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
}

const LIFT_RING = new THREE.TorusGeometry(1, 0.045, 4, 24).rotateX(Math.PI / 2);

interface Bit { pos: THREE.Vector3; vel: THREE.Vector3; life: number; size: number; color: THREE.Color; gravity: number }
interface Marker { group: THREE.Group; fill: THREE.Mesh }
/** A railgun's shot: a straight beam with rings that widen along it. */
interface RailTrail { beam: THREE.Mesh; rings: THREE.InstancedMesh; at: THREE.Vector3[]; turn: THREE.Quaternion; width: number; age: number; own?: Own }
/** Your own shot. Its near end starts at the muzzle, wherever that is by now, and runs after the shot, so nothing hangs in the air when you move. */
interface Own { to: THREE.Vector3; width: number }

const RAIL = { fade: 0.5, tail: 45, ringEvery: 2.2, mostRings: 24, ring: [0.1, 0.42] };

interface Streak { mesh: THREE.Mesh; life: number; total: number; own?: Own }

const BITS = 420;
/** What a rocket leaves behind. */
const SMOKE = new THREE.Color("#F7FBFA");
/** What flies off a robot: metal and bits of its black skeleton, and white chips where armor was hit. */
const CHIPS = { metal: new THREE.Color("#7f898b"), black: new THREE.Color("#15191a"), armor: new THREE.Color("#ffffff") };

export class CombatView {
  private look = new Look();
  private paints = Object.fromEntries(Object.entries(FACTIONS).map(([id, f]) => [id, new Paint(f.colors)]));
  /** The faction that everyone in this game belongs to, or null if each has its own. */
  private faction: string | null = null;
  private paint(kind?: EnemyKind, faction = this.faction ?? ENEMIES[kind!]?.faction) { return this.paints[faction] ?? Object.values(this.paints)[0]; }
  private scene: THREE.Scene;
  private models = new Map<Enemy, EnemyModel>();
  private wrecks: WreckView;
  private smoke: SmokeView;
  private shotView: ShotView;
  private markers: Marker[] = [];
  private boxes = new Map<Drop, THREE.Group>();
  private boxShape = new THREE.BoxGeometry(0.4, 0.26, 0.26);
  private boxTones = BOX_COLORS.map((color) => ({ lid: new THREE.MeshBasicMaterial({ color }), beam: new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false }) }));
  private orbTone = { lid: new THREE.MeshBasicMaterial(), beam: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false }) };
  private orbShape = new THREE.IcosahedronGeometry(0.21, 1);
  private orbRing = new THREE.TorusGeometry(0.34, 0.022, 4, 24);
  private boxDark = new THREE.MeshBasicMaterial();
  private bits: Bit[] = [];
  private bitMesh: THREE.InstancedMesh;
  private streaks: Streak[] = [];
  private rails: RailTrail[] = [];
  private ringShape = new THREE.TorusGeometry(1, 0.07, 3, 6);
  /** Your grenades and rockets, and the flash where they went off. */
  private rounds: THREE.Mesh[] = [];
  /** What is left of an orb that stuns: electricity that jumps around for a moment. */
  private crackles: { at: THREE.Vector3; radius: number; age: number; wait: number }[] = [];
  private bolt = new THREE.MeshBasicMaterial({ color: ELECTRIC.bolt });
  private boltCore = new THREE.MeshBasicMaterial({ color: ELECTRIC.core });
  private flares: { mesh: THREE.Mesh; age: number; radius: number }[] = [];
  /** The grenade and the electric dart. */
  /** Each one is an orb, or the wide blast of the arm. */
  private thrown: THREE.Group[] = [];
  /** The rings of a grenade while it charges, and its waves. */
  private pulses: Pulse[] = [];
  /** The dome of the ultimate. */
  private superDome: SuperDome;
  private charging = new Map<Thrown, Pulse>();
  private untilSpark = 0;
  private flareShape = new THREE.IcosahedronGeometry(1, 1);
  private aims = new Map<Enemy, THREE.Mesh>();
  private aimLine = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false });
  private rod = new THREE.BoxGeometry(1, 1, 1);
  private shotShape = new THREE.OctahedronGeometry(1);
  /** The energy blast: triangle rings, one behind the other. */
  private waveShape = mergeGeometries([[1, 0], [0.72, -1], [0.46, -2]].map(([size, y]) => new THREE.TorusGeometry(size, 0.09, 4, 3).rotateX(Math.PI / 2).rotateY(Math.PI / 6).translate(0, y, 0)));
  /** The waves of a boss and of stun shots: gathering ones by their enemy, and those that run. */
  private gathering = new Map<Enemy, Pulse>();
  private waves: { pulse: Pulse; radius: number; time: number; rise: number }[] = [];
  private healthLines: EnemyHealth;
  private wall = new THREE.Color();
  /** Height where falling pieces bounce. */
  private floor = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.healthLines = new EnemyHealth(scene);
    this.superDome = new SuperDome(scene);
    this.shotView = new ShotView(scene, this.look.threat);
    this.smoke = new SmokeView(scene);
    this.wrecks = new WreckView(scene, (w) => this.paint(w.kind, w.faction));
    this.bitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), BITS);
    this.bitMesh.frustumCulled = false;
    this.bitMesh.setColorAt(0, new THREE.Color());
    scene.add(this.bitMesh);
  }

  applyPalette(p: Palette) {
    const l = this.look;
    l.threat.color.set(p.threatPeak);
    this.healthLines.red.set(p.threatPeak);
    l.zone.color.set(p.threatPeak);
    l.outline.color.set(p.ink);
    l.core.color.set(p.core);
    l.tracer.color.set(p.core);
    this.superDome.applyPalette(p);
    this.aimLine.color.set(p.threatPeak);
    this.wall.set(p.roles.deep);
    this.boxDark.color.set(p.ink);
    this.orbTone.lid.color.set(p.mint);
    this.orbTone.beam.color.set(p.mint);
  }

  /** Clears everything from the last run. */
  reset() {
    for (const m of this.models.values()) m.dispose();
    this.healthLines.reset();
    this.wrecks.reset();
    this.smoke.reset();
    for (const m of [...this.markers.map((m) => m.group), ...this.boxes.values(), ...this.streaks.map((s) => s.mesh), ...this.rounds, ...this.thrown, ...this.flares.map((f) => f.mesh), ...this.pulses.map((d) => d.root), ...[...this.charging.values()].map((d) => d.root), ...this.aims.values(), ...[...this.gathering.values(), ...this.waves.map((w) => w.pulse)].map((p) => p.root)]) this.scene.remove(m);
    this.models.clear();
    this.boxes.clear();
    this.aims.clear();
    this.shotView.reset();
    this.markers = [];
    for (const p of [...this.gathering.values(), ...this.waves.map((w) => w.pulse)]) p.dispose();
    this.gathering.clear();
    this.waves = [];
    this.streaks = [];
    while (this.rails.length) this.dropRail(this.rails.pop()!);
    this.rounds = [];
    this.thrown = [];
    this.flares = [];
    this.crackles = [];
    for (const d of [...this.pulses, ...this.charging.values()]) d.dispose();
    this.pulses = [];
    this.superDome.reset();
    this.charging.clear();
    this.bits = [];
  }

  handle(e: GameEvent, muzzle: THREE.Vector3) {
    const l = this.look, paint = this.paint("kind" in e ? e.kind : undefined);
    switch (e.type) {
      case "shot":
        if (weapon(e.weapon).fire.shot === "bullet") break; // drawn in flight, in bulletView.ts
        if (weapon(e.weapon).look.trail === "rail") { this.railTrail(muzzle, vec(e.ends[0]), l.core, 0.045, 3, true); break; }
        for (const end of e.ends) this.streak(muzzle, vec(end), e.ends.length > 1 ? 0.012 : 0.025, 0.07, l.tracer, true);
        break;
      case "ward": this.superDome.open(e.at, e.radius); break;
      case "wardHit": this.superDome.hit(e.at); break;
      case "wardEnd": this.superDome.close(); break;
      case "wallHit": this.spray(e.at, 4, this.wall, 2.5, 0.05); break;
      case "hit":
        if (e.zone === "shield") this.chips(e.at, 3, true, 4, 0.045); // the shield itself lights up where it was hit
        else this.chips(e.at, e.zone === "head" ? 11 : 7, !!e.armor, 4.5, 0.05);
        break;
      case "plate": this.chips(e.at, 10, true, 4, 0.055); break;
      case "molt": this.chips(e.at, 18, true, 5, 0.06); break;
      case "hexBreak":
        // Every hexagon falls off.
        for (const { cells } of SHELLS[e.kind]) for (const c of cells) {
          const s = Math.sin(e.yaw ?? 0), k = Math.cos(e.yaw ?? 0), { x, y, z } = c.center;
          this.spray({ x: e.at.x + x * k + z * s, y: e.at.y + y, z: e.at.z - x * s + z * k }, 1, paint.shield, 4, 0.1 + Math.random() * 0.1, 0.8);
        }
        break;
      case "kill":
        // The body itself collapses as a wreck. Chips fly.
        for (let i = 0, wide = Math.max(0.5, e.height * 0.2); i < Math.min(60, 12 * e.height); i++) {
          const at = { x: e.at.x + (Math.random() - 0.5) * wide, y: e.at.y + (0.3 + Math.random() * 0.6) * e.height, z: e.at.z + (Math.random() - 0.5) * wide };
          this.chips(at, 1, i % 3 === 0, 5, 0.05 + Math.random() * 0.05, 0.6);
        }
        break;
      case "blast": {
        const color = weapon(e.weapon).set === "ballistic" ? l.warm.color : l.core.color;
        this.chips(e.at, 46, true, 11, 0.16, 0.6);
        this.flares.push({ mesh: this.flare(e.at, color), age: 0, radius: e.radius });
        break;
      }
      case "shock": {
        const big = e.what === "grenade", at = vec(e.at);
        if (big) this.discharge(at, e.radius);
        for (let i = 0; i < (big ? 0 : 6); i++) {
          const a = i * 2.4, up = Math.random() * 2 - 1;
          const to = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).multiplyScalar(e.radius * (0.55 + Math.random() * 0.45)).add(at);
          this.lightning(at, to, 0.06, 0.28);
        }
        this.spray(e.at, big ? 40 : 14, this.bolt.color, big ? 12 : 6, 0.09, 0.4);
        if (!big) this.flares.push({ mesh: this.flare(e.at, this.bolt.color), age: 0, radius: e.radius * 0.8 });
        break;
      }
      case "rackBreak": this.spray(e.at, 12, this.wall, 4, 0.07, 0.5); break;
      case "smash": // chips and dust fly low along the floor
        this.spray({ ...e.at, y: e.at.y + 0.15 }, 34, this.wall, 9, 0.09, 0.6);
        this.spray({ ...e.at, y: e.at.y + 0.15 }, 10, l.threat.color, 6, 0.08, 0.35);
        break;
      case "stunned": this.spray({ ...e.at, y: e.at.y + 1 }, 10, this.bolt.color, 5, 0.07, 0.5); break;
      case "burst":
        this.flares.push({ mesh: this.flare(e.at, l.threat.color), age: 0, radius: e.radius });
        this.spray(e.at, 26, l.threat.color, 9, 0.13, 0.45);
        break;
      case "stunBurst":
        this.flares.push({ mesh: this.flare(e.at, this.bolt.color), age: 0, radius: e.radius * 0.55 });
        this.wave(e.at, e.radius * 1.3, 0.35, 0.1, this.bolt.color);
        this.spray(e.at, 16, this.bolt.color, 6, 0.05, 0.45);
        this.crackles.push({ at: vec(e.at), radius: e.radius, age: 0, wait: 0 });
        break;
      case "pulse": this.wave(e.at, e.radius, 0.45, 2.2, this.bolt.color); break;
      case "beam": this.railTrail(vec(e.from), vec(e.to), l.threat); break;
      case "awake":
        for (let i = 0; i < 22; i++) {
          const a = Math.random() * 6.28, r = e.height * (0.15 + Math.random() * 0.15), out = 1.5 + Math.random() * 2;
          this.bits.push({
            pos: new THREE.Vector3(e.at.x + Math.cos(a) * r, e.at.y + (Math.random() - (ENEMIES[e.kind].fly ? 0.5 : 0)) * e.height, e.at.z + Math.sin(a) * r),
            vel: new THREE.Vector3(Math.cos(a) * out, 0.5 + Math.random() * 1.5, Math.sin(a) * out), life: 0.45, size: 0.07, color: paint.glow.color, gravity: 0,
          });
        }
        break;
      case "blink":
        for (let i = 0, big = Math.max(1, e.height / 3); i < 18 * big; i++) {
          const a = Math.random() * 6.28, r = (0.5 + Math.random() * 0.5) * big;
          this.bits.push({
            pos: new THREE.Vector3(e.at.x + Math.cos(a) * r, e.at.y + Math.random() * e.height, e.at.z + Math.sin(a) * r),
            vel: new THREE.Vector3(0, 2 + Math.random() * 4, 0), life: 0.6, size: 0.1 * Math.sqrt(big), color: paint.glow.color, gravity: 0,
          });
        }
        break;
    }
  }

  private flare(at: Vec, color = this.look.core.color) {
    const mesh = new THREE.Mesh(this.flareShape, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    mesh.position.set(at.x, at.y, at.z);
    this.scene.add(mesh);
    return mesh;
  }

  private drawRounds(game: Game, dt: number) {
    const { rounds } = game.arms;
    while (this.rounds.length < rounds.length) {
      const m = new THREE.Mesh(this.shotShape, this.look.core);
      m.add(new THREE.LineSegments(new THREE.EdgesGeometry(this.shotShape), this.look.outline));
      this.rounds.push(m);
      this.scene.add(m);
    }
    this.rounds.forEach((m, i) => {
      const r = rounds[i];
      m.visible = !!r;
      if (!r) return;
      m.position.set(r.pos.x, r.pos.y, r.pos.z);
      m.quaternion.setFromUnitVectors(UP, vec(r.vel).normalize());
      const { round } = weapon(r.id).look, rocket = round === "rocket", slug = round === "slug";
      m.material = slug ? this.look.warm : this.look.core;
      if (slug) m.scale.set(0.045, 0.16, 0.045);
      else m.scale.set(rocket ? 0.11 : 0.12, rocket ? 0.42 : 0.16, rocket ? 0.11 : 0.12);
      if (rocket && dt > 0) this.spray(r.pos, 2, SMOKE, 1.5, 0.12, 0.35);
    });
    this.crackle(dt);
    this.flares = this.flares.filter((f) => {
      f.age += dt;
      const k = f.age / 0.22;
      f.mesh.scale.setScalar(f.radius * (0.25 + 0.55 * Math.sqrt(Math.min(1, k))));
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.6 * (1 - k));
      if (k < 1) return true;
      this.scene.remove(f.mesh);
      (f.mesh.material as THREE.Material).dispose();
      return false;
    });
  }

  /** A jagged line from one point to another. */
  private lightning(from: THREE.Vector3, to: THREE.Vector3, width: number, life: number, material: THREE.Material = this.bolt) {
    const steps = 4, wild = from.distanceTo(to) * 0.16;
    let a = from;
    for (let i = 1; i <= steps; i++) {
      const b = from.clone().lerp(to, i / steps);
      if (i < steps) b.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(wild * 2));
      this.streak(a, b, width * (1 - i * 0.12), life * (0.7 + Math.random() * 0.5), material);
      a = b;
    }
  }

  /** Bolts burst out of the orb at once, and then fewer and smaller ones jump from place to place until they die out. */
  private crackle(dt: number) {
    const lasts = 0.65, way = () => new THREE.Vector3().randomDirection();
    this.crackles = this.crackles.filter((c) => {
      const first = c.age === 0, left = 1 - c.age / lasts;
      c.age += dt;
      if ((c.wait -= dt) > 0) return left > 0;
      c.wait = 0.05;
      for (let i = first ? 11 : Math.ceil(5 * left); i > 0; i--) {
        const out = way(), from = first ? c.at : c.at.clone().addScaledVector(out, c.radius * (0.3 + 0.5 * Math.random()));
        const to = first ? c.at.clone().addScaledVector(out, c.radius * (0.8 + 0.6 * Math.random())) : from.clone().addScaledVector(way(), c.radius * 0.55);
        this.lightning(from, to, first ? 0.085 : 0.045, first ? 0.34 : 0.18, i % 3 ? this.bolt : this.boltCore);
        // Every other bolt forks.
        if (first && i % 2) this.lightning(from.clone().lerp(to, 0.6), to.clone().addScaledVector(way(), c.radius * 0.5), 0.045, 0.28, this.bolt);
      }
      return left > 0;
    });
  }

  /** One wave outward over the ground, with lightning running ahead of it. */
  private discharge(at: THREE.Vector3, radius: number) {
    const floor = this.charging.size ? [...this.charging.keys()].find((t) => t.pos.x === at.x && t.pos.z === at.z)?.floor : undefined;
    for (let i = 0; i < 14; i++) {
      const turn = (i + Math.random() * 0.6) * Math.PI * 2 / 14, up = i % 3 ? 0 : 0.35 + Math.random() * 0.3, r = radius * (0.6 + Math.random() * 0.35);
      this.lightning(at, new THREE.Vector3(Math.cos(turn) * Math.cos(up), Math.sin(up) - 0.08, Math.sin(turn) * Math.cos(up)).multiplyScalar(r).add(at), 0.09, 0.3);
    }
    const pulse = new Pulse(this.bolt.color);
    pulse.root.position.set(at.x, floor ?? at.y - GRENADE.hover, at.z);
    this.scene.add(pulse.root);
    this.pulses.push(pulse);
  }

  private drawPulses(thrown: Thrown[], dt: number) {
    const drop = (p: Pulse) => {
      this.scene.remove(p.root);
      p.dispose();
    };
    for (const [t, p] of this.charging) {
      if (thrown.includes(t)) continue;
      drop(p);
      this.charging.delete(t);
    }
    for (const t of thrown) {
      if (t.landed === undefined) continue;
      let p = this.charging.get(t);
      if (!p) {
        this.charging.set(t, p = new Pulse(this.bolt.color));
        p.root.position.set(t.pos.x, t.floor!, t.pos.z);
        this.scene.add(p.root);
      }
      p.charge(Math.min(1, (t.age - t.landed) / GRENADE.wait), GRENADE.radius);
    }
    this.pulses = this.pulses.filter((p) => {
      p.age += dt;
      // It runs as fast as the rules say, and fades just past its reach.
      const time = GRENADE.radius / GRENADE.wave, k = p.age / (time * 1.35);
      if (k < 1) {
        p.blast(Math.max(0.1, GRENADE.wave * Math.min(p.age, time) + Math.max(0, p.age - time) * 4), k, 1.5 - 0.7 * k);
        return true;
      }
      drop(p);
      return false;
    });
  }

  private drawThrown(game: Game, dt: number) {
    const { thrown } = game.arms.gear;
    this.drawPulses(thrown, dt);
    while (this.thrown.length < thrown.length) {
      const m = new THREE.Group();
      m.add(orbModel(), new THREE.Mesh(this.waveShape, this.bolt));
      this.thrown.push(m);
      this.scene.add(m);
    }
    this.untilSpark -= dt;
    const spark = dt > 0 && this.untilSpark <= 0;
    if (spark) this.untilSpark = 0.05;
    const around = (at: THREE.Vector3, r: number) => at.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(r * 2));
    this.thrown.forEach((m, i) => {
      const t = thrown[i];
      m.visible = !!t;
      if (!t) return;
      const at = m.position.copy(vec(t.pos)), dart = t.what === "melee", [orb, blast] = m.children;
      orb.visible = !dart;
      blast.visible = dart;
      orb.children[2].scale.setScalar(1 + 0.15 * Math.sin(t.age * 16)); // its halo breathes
      if (t.landed !== undefined) {
        // It hovers over the spot, spins faster, and draws sparks up from the ground.
        const k = Math.min(1, (t.age - t.landed) / GRENADE.wait), size = 0.6 + 0.6 * k + 0.05 * k * Math.sin(t.age * 60);
        at.y += Math.sin(t.age * 5) * 0.03;
        m.quaternion.setFromAxisAngle(UP, t.age * 4 + k * k * 24);
        m.scale.setScalar(size);
        if (spark) for (let n = 0; n < 1 + 2 * k; n++) {
          const turn = Math.random() * Math.PI * 2, r = 0.5 + k * 1.8;
          this.lightning(at, new THREE.Vector3(t.pos.x + Math.cos(turn) * r, t.floor! + 0.02, t.pos.z + Math.sin(turn) * r), 0.03 + 0.03 * k, 0.15);
        }
        return;
      }
      m.quaternion.setFromUnitVectors(UP, vec(t.vel).normalize());
      // The blast widens as it flies, up to the size of its burst.
      if (dart) {
        const wide = Math.min(0.75, 0.16 + t.age * 1.8);
        m.scale.set(wide, 0.16, wide);
      }
      else {
        m.rotateX(t.age * 9);
        m.scale.setScalar(0.5);
      }
      if (spark) this.lightning(at, around(at, 0.6), 0.03, 0.14);
    });
    if (!spark) return;
    // Electricity between the two arms of a spider and along the blade of a stalker: a little as they rise, bright arcs when they hit.
    for (const e of game.enemies) {
      const power = e.sting;
      if (!power) continue;
      const hinge = e.def.rig.hinges?.arcBlade;
      if (hinge) { // drawn folded back, so the tip is behind the hinge
        const along = (z: number, y = -0.05) => vec(e.pointOn("arcBlade", [hinge.at[0], hinge.at[1] + y, hinge.at[2] - z]));
        for (let i = 0; i < 4; i++) {
          const z = 0.1 + Math.random() * 0.8;
          this.lightning(along(z), along(z + 0.4, (Math.random() - 0.5) * 0.3), 0.022 + 0.018 * power, 0.12);
        }
        this.lightning(along(1.3, 0), around(along(1.3, 0), 0.5 * power), 0.012 + 0.02 * power, 0.14);
        continue;
      }
      const [x, y, z] = e.def.rig.joints["claw.R"].slice(1) as number[]; // the tip of the right arm
      const claw = (side: "L" | "R", back = 0) => vec(e.pointOn(`claw.${side}`, [side === "R" ? x : -x, y, z - back]));
      this.lightning(claw("R"), claw("L"), 0.012 + 0.012 * power, 0.12);
      for (const side of ["L", "R"] as const) {
        const tip = claw(side);
        this.lightning(claw(side, 0.35), around(tip, 0.1 * power), 0.01 + 0.012 * power, 0.12);
        if (power > 0.5) this.lightning(tip, around(tip, 0.4 * power), 0.022 * power, 0.14);
      }
    }
    // Sparks crawl over everything that a grenade or a blast of the arm has stopped.
    for (const e of game.enemies) {
      if (e.shocked <= 0 || !e.electric) continue;
      // They start on the parts themselves, so they follow a body that slumps.
      const parts = BUILT[e.kind].filter((p) => !e.lost.has(p) && !(e.molted && (p.zone === "head" || p.molt === "remove")));
      const point = () => {
        const p = parts[Math.floor(Math.random() * parts.length)];
        return vec(e.pointOn(p.bone, p.pos));
      };
      for (let i = 0; i < 2 + e.height; i++) {
        const a = point();
        this.lightning(a, around(a, 0.4 + e.height * 0.15), 0.05, 0.2);
      }
    }
  }

  private spray(at: Vec, count: number, color: THREE.Color, speed: number, size: number, life = 0.45) {
    for (let i = 0; i < count; i++) {
      const vel = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(speed);
      this.bits.push({ pos: vec(at), vel, life: life * (0.6 + Math.random() * 0.6), size, color, gravity: 16 });
    }
  }

  /** Chips from a robot. */
  private chips(at: Vec, count: number, armor: boolean, speed: number, size: number, life = 0.5) {
    for (let i = 0; i < count; i++) {
      const r = Math.random(), color = armor && r < 0.5 ? CHIPS.armor : r < (armor ? 0.75 : 0.5) ? CHIPS.metal : CHIPS.black;
      this.spray(at, 1, color, speed, size, life);
    }
  }

  private place(mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3, width: number) {
    const d = to.clone().sub(from), l = d.length() || 0.001;
    mesh.position.copy(from).addScaledVector(d, 0.5);
    mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(l));
    mesh.scale.set(width, l, width);
  }

  private streak(from: THREE.Vector3, to: THREE.Vector3, width: number, life: number, material: THREE.Material, own = false) {
    const mesh = new THREE.Mesh(this.rod, material);
    this.place(mesh, from, to, width);
    this.scene.add(mesh);
    this.streaks.push({ mesh, life, total: life, own: own ? { to, width } : undefined });
  }

  /** The shot of a railgun, yours or an enemy's: it is there at once, then the beam thins out and the rings widen and fade. */
  railTrail(from: THREE.Vector3, to: THREE.Vector3, material: THREE.MeshBasicMaterial, width = 0.1, firstRing = 1.2, own = false) {
    const paint = new THREE.MeshBasicMaterial({ color: material.color, transparent: true, depthWrite: false });
    const beam = new THREE.Mesh(this.rod, paint);
    this.place(beam, from, to, width);
    const path = to.clone().sub(from), length = path.length(), at: THREE.Vector3[] = [];
    path.normalize();
    for (let d = firstRing; d < length - 0.6 && at.length < RAIL.mostRings; d += RAIL.ringEvery) at.push(from.clone().addScaledVector(path, d));
    const rings = new THREE.InstancedMesh(this.ringShape, paint, Math.max(1, at.length));
    rings.count = at.length;
    rings.frustumCulled = false;
    this.scene.add(beam, rings);
    this.rails.push({ beam, rings, at, turn: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), path), width, age: 0, own: own ? { to, width } : undefined });
    this.drawRails(0, from);
  }

  private drawRails(dt: number, muzzle: THREE.Vector3) {
    const matrix = new THREE.Matrix4(), size = new THREE.Vector3();
    this.rails = this.rails.filter((r) => {
      r.age += dt;
      const k = r.age / RAIL.fade;
      if (k >= 1) {
        this.dropRail(r);
        return false;
      }
      let tail = 0;
      if (r.own) {
        const path = r.own.to.clone().sub(muzzle), length = path.length();
        tail = Math.min(RAIL.tail * r.age, length * k);
        this.place(r.beam, muzzle.clone().addScaledVector(path, tail / length), r.own.to, r.width);
      }
      r.beam.scale.x = r.beam.scale.z = r.width * (1 - k) ** 2;
      (r.beam.material as THREE.MeshBasicMaterial).opacity = 1 - k * k;
      size.setScalar(RAIL.ring[0] + (RAIL.ring[1] - RAIL.ring[0]) * (1 - (1 - k) ** 2));
      const none = new THREE.Vector3();
      r.at.forEach((p, i) => r.rings.setMatrixAt(i, matrix.compose(p, r.turn, r.own && p.distanceTo(muzzle) < tail + 1 ? none : size)));
      r.rings.instanceMatrix.needsUpdate = true;
      return true;
    });
  }

  private dropRail(r: RailTrail) {
    this.scene.remove(r.beam, r.rings);
    r.rings.dispose();
    (r.beam.material as THREE.Material).dispose();
  }

  /** Circles that fill up until something happens there. */
  private drawDanger(game: Game) {
    const zones = game.mortars.map((m) => ({ at: m.to, radius: m.radius, done: m.time / m.flight }));
    for (const e of game.enemies) {
      const { blast } = e.def;
      if (e.state === "dying" && blast?.radius) zones.push({ at: e.pos, radius: blast.radius, done: e.time / blast.fuse });
    }
    while (this.markers.length < zones.length) {
      const group = new THREE.Group(), fill = new THREE.Mesh(this.look.zoneDisc, this.look.zone);
      group.add(new THREE.Mesh(this.look.zoneRing, this.look.threat), new THREE.Mesh(this.look.zoneDisc, this.look.zone), fill);
      fill.position.y = 0.01;
      this.markers.push({ group, fill });
      this.scene.add(group);
    }
    this.markers.forEach(({ group, fill }, i) => {
      const z = zones[i];
      group.visible = !!z;
      if (!z) return;
      group.position.set(z.at.x, z.at.y + 0.05 + i * 0.004, z.at.z);
      group.scale.set(z.radius, 1, z.radius);
      const k = Math.max(0.01, Math.min(1, z.done));
      fill.scale.set(k, 1, k);
    });
  }

  private wave({ x, y, z }: Vec, radius: number, time: number, rise: number, color = this.look.threat.color) {
    const pulse = new Pulse(color);
    pulse.root.position.set(x, y, z);
    this.scene.add(pulse.root);
    this.waves.push({ pulse, radius, time, rise });
  }

  /** The waves that stun: rings run inward while a boss gathers one, and then it runs out over the ground. */
  private drawWaves(game: Game, dt: number) {
    for (const [e, p] of this.gathering) if (e.gatheringPulse === null || !game.enemies.includes(e)) {
      this.scene.remove(p.root);
      p.dispose();
      this.gathering.delete(e);
    }
    for (const e of game.enemies) {
      if (e.gatheringPulse === null) continue;
      let p = this.gathering.get(e);
      if (!p) {
        this.gathering.set(e, (p = new Pulse(this.bolt.color)));
        p.root.position.set(e.pos.x, e.pos.y + 0.03, e.pos.z);
        this.scene.add(p.root);
      }
      p.charge(e.gatheringPulse, e.def.pulse!.radius);
    }
    this.waves = this.waves.filter(({ pulse, radius, time, rise }) => {
      const k = (pulse.age += dt) / time;
      if (k < 1) pulse.blast(Math.max(0.1, radius * (1 - (1 - k) ** 2)), k, Math.max(0.02, rise * (1 - 0.6 * k)));
      else {
        this.scene.remove(pulse.root);
        pulse.dispose();
      }
      return k < 1;
    });
  }

  /** Ammo boxes: a small case in the colour of its slot, with a thin line of light so it is found in the grass. */
  private drawBoxes(game: Game, time: number) {
    const { list } = game.drops;
    for (const [d, g] of this.boxes) if (!list.includes(d)) {
      this.scene.remove(g);
      this.boxes.delete(d);
    }
    for (const d of list) {
      let g = this.boxes.get(d);
      if (!g) {
        const tone = d.slot === "regen" ? this.orbTone : this.boxTones[SLOTS.indexOf(d.slot)], box = new THREE.Mesh(d.slot === "regen" ? this.orbShape : this.boxShape, tone.lid), beam = new THREE.Mesh(this.rod, tone.beam);
        box.add(new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), this.look.outline));
        // The orb has a ring in the shield's blue. The boxes have two dark straps.
        if (d.slot === "regen") {
          const ring = new THREE.Mesh(this.orbRing, this.bolt);
          ring.rotation.x = 1.2;
          box.add(ring);
        } else for (const x of [-0.11, 0.11]) {
          const strap = new THREE.Mesh(this.rod, this.boxDark);
          strap.scale.set(0.035, 0.275, 0.275);
          strap.position.x = x;
          box.add(strap);
        }
        beam.scale.set(0.025, 1.3, 0.025);
        beam.position.y = 0.75;
        g = new THREE.Group();
        g.add(box, beam);
        this.boxes.set(d, g);
        this.scene.add(g);
      }
      const left = BOX.life - d.age;
      g.visible = left > BOX.blink || left % 0.5 > 0.18;
      g.children[1].visible = d.landed;
      g.children[0].rotation.y = time * 1.2 + d.pos.x;
      g.position.set(d.pos.x, d.pos.y + 0.4 + overGrass(game.map.grass, d.pos) + (d.landed ? Math.sin(time * 2.5 + d.pos.z) * 0.05 : 0), d.pos.z);
    }
  }

  update(game: Game, dt: number, time: number, camera: THREE.PerspectiveCamera, muzzle: THREE.Vector3) {
    const eye = camera.position;
    this.floor = game.deck.top;
    if (this.faction !== game.faction) {
      this.faction = game.faction;
      // Prepared now, so that the first one to come in does not stutter.
      if (this.faction) for (const kind of Object.keys(BUILT)) { clustersOf(kind, this.faction); prepareWreck(kind, this.faction); }
    }
    this.healthLines.update(game.enemies, game.boss, camera, dt);
    // Enemies
    for (const e of game.enemies) {
      let m = this.models.get(e);
      if (!m) {
        m = new EnemyModel(e, { ...this.look, ...this.paint(e.kind, e.faction) }, this.scene);
        this.models.set(e, m);
      }
      m.update(eye, e.def.fly ? game.floorBelow(e.pos.x, e.pos.y, e.pos.z) : e.pos.y, dt, game.bomb.area?.bomb?.kind === "meltdown"); // Blu wants no green light rising from the reactor's floor
      let line = this.aims.get(e);
      if (e.aim) {
        if (!line) {
          line = new THREE.Mesh(this.rod, this.aimLine);
          this.aims.set(e, line);
          this.scene.add(line);
        }
        // Thin while it tracks you, thicker once it locks and is about to fire.
        const from = e.aimFrom ?? e.muzzle();
        this.place(line, vec(from), vec(wardBetween(game.ward, from, e.aim) ?? e.aim), e.locked ? 0.05 : 0.014);
      } else if (line) {
        this.scene.remove(line);
        this.aims.delete(e);
      }
    }
    for (const [e, m] of this.models) {
      if (game.enemies.includes(e)) continue;
      m.dispose();
      this.models.delete(e);
      const line = this.aims.get(e);
      if (line) this.scene.remove(line);
      this.aims.delete(e);
    }

    this.wrecks.update(game.wrecks.list, eye);
    this.smoke.update(game.enemies, game.wrecks.list, eye, dt);

    this.shotView.update(game.shots, game.mortars, dt, time);
    this.drawDanger(game);
    this.drawRounds(game, dt);
    this.drawThrown(game, dt);
    this.drawWaves(game, dt);
    this.superDome.update(dt, game.ward ? WARD.time - game.ward.time : 0, eye);

    this.drawBoxes(game, time);

    // Effects
    this.drawRails(dt, muzzle);
    this.streaks = this.streaks.filter((s) => {
      if (s.own) this.place(s.mesh, muzzle.clone().lerp(s.own.to, 1 - s.life / s.total), s.own.to, s.own.width);
      s.life -= dt;
      const k = Math.max(0, s.life / s.total);
      s.mesh.scale.x *= 0.5 + 0.5 * k;
      s.mesh.scale.z *= 0.5 + 0.5 * k;
      if (s.life <= 0) this.scene.remove(s.mesh);
      return s.life > 0;
    });
    if (this.bits.length > BITS) this.bits.splice(0, this.bits.length - BITS);
    const matrix = new THREE.Matrix4();
    this.bits = this.bits.filter((b) => {
      b.life -= dt;
      b.vel.y -= b.gravity * dt;
      const above = b.pos.y >= this.floor;
      b.pos.addScaledVector(b.vel, dt);
      // The floor you stand on is enough for a bounce.
      if (above && b.pos.y < this.floor + 0.05 && b.vel.y < 0 && b.gravity) {
        b.pos.y = this.floor + 0.05;
        b.vel.set(b.vel.x * 0.7, -b.vel.y * 0.4, b.vel.z * 0.7);
      }
      return b.life > 0;
    });
    this.bits.forEach((b, i) => {
      // Shrink bits that fly at your face, so they never fill the screen.
      const s = b.size * Math.min(1, b.life * 4, b.pos.distanceTo(eye) / 3);
      this.bitMesh.setMatrixAt(i, matrix.makeScale(s, s, s).setPosition(b.pos));
      this.bitMesh.setColorAt(i, b.color);
    });
    this.bitMesh.count = this.bits.length;
    this.bitMesh.instanceMatrix.needsUpdate = true;
    this.bitMesh.instanceColor!.needsUpdate = true;
  }
}
