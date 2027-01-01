// The skeleton that moves an enemy. Plain math, no drawing: Enemy owns one, and shots, muzzles and the picture all read the
// same pose. Every joint has a matrix that carries a point from the unposed design to where it is now, in the enemy's own
// space (feet at 0, facing +z). Motion is made up as it goes from what the enemy is doing. All numbers are first guesses.
//
// Turning about x: + leans forward and swings a hanging arm back. About y: + turns toward +x. About z: + tips toward -x.
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { Vec } from "./body.ts";
import { Offsets, type Clips, type ENEMY_MOMENTS } from "./clips.ts";

type V3 = [number, number, number];
type Drive = "attack" | "mortar" | "blade";
export interface RigDef {
  kind: "biped" | "boss" | "drone" | "spider" | "climber";
  /** How a walker carries itself. Lengths are shares of hip height. */
  gait?: { step: number; crouch: number; bob: number; sway: number; lift: number; stomp: number; lean: number; stance: number; twist: number };
  /** How it strikes: both right arms over its head, a blade from the right, or a cut from the left. */
  blow?: "slam" | "swing" | "cut";
  /** Braces fully for a shot and holds still while it fires. */
  steady?: boolean;
  /** How much further down it goes to aim, as a share of its hip height. */
  kneel?: number;
  /** How slowly it looks around, where 1 is usual. */
  glance?: number;
  /** Height of the hips and of the ankles. */
  hip?: number;
  foot?: number;
  /** Parent, then where the joint is on the unposed body. */
  joints: Record<string, [string | null, number, number, number]>;
  /** Pieces of a weapon that open as it charges. */
  hinges?: Record<string, { parent: string; at: V3; axis: V3; deg: number; drive: Drive }>;
}

/** What the skeleton reads from its enemy. */
export interface Actor {
  kind: string; state: string; time: number; age: number; yaw: number; vel: Vec; pos: Vec; lift: number;
  presence: number; asleep: boolean; grounded: boolean; molted: boolean; lobbing: number; cloaked: number; invulnerable: number;
  shield: number; raising: number; coiled: number; shocked: number; charge(weapon: "needles" | "rail"): number;
  /** Rushing behind its shield, and how far a boss has gathered its wave. */
  /** Rushing because its head or an arm is gone, crawling without a leg, and the side on which legs are missing. */
  wild?: boolean; crawls?: boolean; limps?: number;
  bashing?: boolean; gatheringPulse?: number | null;
  /** For climbers: how far over it lies onto a wall in front of it, 0 to 1, and which way it faces on that surface, in radians. */
  surface?: { lean: number; heading: number };
  def: { attack?: { windup: number }; slash?: { windup: number; weapon?: string } };
}

interface Joint { pivot: Vector3; parent: Joint | null; m: Matrix4; inv: Matrix4; stale: boolean }

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (v: number) => { const k = clamp(v); return k * k * (3 - 2 * k); };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Overshoots and settles, which gives metal its weight. */
class Spring {
  x = 0;
  v = 0;
  private hz: number;
  private damp: number;
  constructor(hz: number, damp: number) { this.hz = hz; this.damp = damp; }
  step(dt: number, to = 0) {
    // Long steps are cut up: a stiff spring swings out of control in them when a page draws slowly.
    const w = this.hz * 2 * Math.PI, parts = Math.ceil(dt * 60 - 1e-6), part = dt / parts;
    for (let i = 0; i < parts; i++) {
      this.v += (w * w * (to - this.x) - 2 * this.damp * w * this.v) * part;
      this.x += this.v * part;
    }
    return this.x;
  }
}

/** The walk of a file that gives none. */
const GAIT: NonNullable<RigDef["gait"]> = { step: 1, crouch: 0.07, bob: 0.028, sway: 0.03, lift: 0.17, stomp: 0.35, lean: 0.1, stance: 0.14, twist: 0.2 };

// Scratch values, so a pose makes no garbage.
const A = new Vector3(), B = new Vector3(), C = new Vector3(), D = new Vector3(), H = new Vector3(), K = new Vector3(), F = new Vector3();
const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), Q = new Quaternion(), Q2 = new Quaternion(), E = new Euler(), M = new Matrix4(), M2 = new Matrix4();
const ONE = new Vector3(1, 1, 1);

export class Rig {
  private def: RigDef;
  private joints = new Map<string, Joint>();
  private hinges: { joint: Joint; axis: Vector3; angle: number; drive: Drive }[] = [];
  private hip: number;
  private phase = Math.random();
  private half = 0;
  private lastYaw: number | null = null;
  private turning = 0;
  /** How far the hips of a walker are turned toward where it goes, against where it looks. */
  private hipTurn = 0;
  private w = { move: 0, aim: 0, lob: 0, cloak: 0, shock: 0, slash: 0, molt: 0, air: 0, hush: 0, needles: 0, rail: 0, guard: 0, bash: 0, prone: 0 };
  private open: Record<Drive, number> = { attack: 0, mortar: 0, blade: 0 };
  private sinceStrike = 9;
  private sinceShock = 9;
  private wasShocked = false;
  private wasAsleep = false;
  private untilTwitch = 0;
  private untilGlance = 0;
  private glance = { yaw: 0, roll: 0 };
  private side = 1;
  private shots = new Map<string, Spring>();
  /** The way each gun points now, so it swings instead of snapping. */
  private aims = new Map<string, Vector3>();
  private s = {
    pitch: new Spring(2.6, 0.42), yaw: new Spring(3, 0.4), roll: new Spring(2.6, 0.42), dip: new Spring(3.4, 0.5),
    leanX: new Spring(1.7, 0.7), leanZ: new Spring(1.7, 0.7), headYaw: new Spring(4.5, 0.6), headRoll: new Spring(3.5, 0.5),
    headPitch: new Spring(4, 0.6), tailX: new Spring(0.55, 0.25), tailZ: new Spring(0.55, 0.25),
  };

  private clips: Clips<keyof typeof ENEMY_MOMENTS>;
  private offsets = new Offsets();
  /** Seconds since one of its guns fired. */
  sinceShot = 9;
  private changes = new Map<Joint, Matrix4>();

  constructor(def: RigDef, clips: Rig["clips"] = {}) {
    this.def = def;
    this.clips = clips;
    this.hip = def.hip ?? 1;
    const add = (name: string, parent: string | null, x: number, y: number, z: number) => {
      const j: Joint = { pivot: new Vector3(x, y, z), parent: parent ? this.joints.get(parent)! : null, m: new Matrix4(), inv: new Matrix4(), stale: false };
      this.joints.set(name, j);
      return j;
    };
    for (const [name, [parent, x, y, z]] of Object.entries(def.joints)) add(name, parent, x, y, z);
    for (const [name, h] of Object.entries(def.hinges ?? {})) {
      this.hinges.push({ joint: add(name, h.parent, ...h.at), axis: new Vector3(...h.axis).normalize(), angle: (h.deg * Math.PI) / 180, drive: h.drive });
    }
  }

  // ---------- What others read ----------

  /** 0 when awake, 1 when hanging in a shock. */
  get limp() { return this.w.shock; }

  /** Carries a point or a drawn piece from the unposed design to where it is now. */
  matrix(joint: string | undefined): Matrix4 | null { return (joint && this.joints.get(joint)?.m) || null; }

  /** The way back, for testing shots against the unposed shapes. */
  inverse(joint: string | undefined): Matrix4 | null {
    const j = joint ? this.joints.get(joint) : undefined;
    if (!j) return null;
    if (j.stale) {
      j.inv.copy(j.m).invert();
      j.stale = false;
    }
    return j.inv;
  }

  /** Where a point of the design is now, in the enemy's own space. */
  place(joint: string | undefined, p: V3): V3 {
    const m = this.matrix(joint);
    if (!m) return p;
    A.set(...p).applyMatrix4(m);
    return [A.x, A.y, A.z];
  }

  // ---------- What the enemy tells it ----------

  /** A gun on this joint just fired. */
  recoil(joint: string, strength = 1) {
    let s = this.shots.get(joint);
    if (!s) this.shots.set(joint, (s = new Spring(4.5, 0.45)));
    s.v += 5 * strength;
    this.sinceShot = 0;
    this.s.pitch.v -= 1.1 * strength;
    this.s.yaw.v -= (joint.endsWith(".L") ? -1 : 1) * 1.6 * strength;
  }

  /** It was hit. Strength 1 is a heavy blow. */
  jolt(strength: number) {
    const k = clamp(strength, 0.02, 1.4);
    this.side = -this.side;
    this.s.pitch.v -= 4.5 * k;
    this.s.yaw.v += this.side * 5 * k;
    this.s.roll.v += this.side * 3 * k;
    this.s.dip.v -= 1.2 * k;
  }

  /** The end of a melee wind-up. */
  strike() { this.sinceStrike = 0; }

  // ---------- Posing ----------

  /** `target` is what it looks and aims at, in the world. */
  update(dt: number, e: Actor, target: Vec) {
    if (dt <= 0) return;
    const w = this.w, near = (now: number, to: number, rate: number) => now + (to - now) * (1 - Math.exp(-rate * dt));
    const c = Math.cos(e.yaw), s = Math.sin(e.yaw);
    const dx = target.x - e.pos.x, dz = target.z - e.pos.z;
    // Where the target is, and how it moves, seen from the enemy.
    const goal = D.set(dx * c - dz * s, target.y - e.pos.y - e.lift, dx * s + dz * c);
    const vx = e.vel.x * c - e.vel.z * s, vz = e.vel.x * s + e.vel.z * c;
    const rate = this.lastYaw === null ? 0 : clamp(wrap(e.yaw - this.lastYaw) / dt, -8, 8);
    this.lastYaw = e.yaw;
    this.turning = near(this.turning, rate, 10);

    const shooting = e.state === "windup" || e.state === "fire", shocked = e.shocked > 0;
    this.sinceStrike += dt;
    this.sinceShock = shocked && !this.wasShocked ? 0 : this.sinceShock + dt;
    if (shocked && !this.wasShocked) this.jolt(1.4);
    if (!shocked && this.wasShocked) { this.s.pitch.v -= 6; this.s.dip.v += 2; } // snaps back upright
    this.wasShocked = shocked;
    // It hangs limp while it is made, then jerks upright.
    if (e.asleep) w.shock = 1;
    else if (this.wasAsleep) { this.s.pitch.v -= 7; this.s.dip.v += 2.5; }
    this.wasAsleep = e.asleep;
    const down = shocked || (e.state === "stunned" && this.def.kind === "boss" && !e.molted);
    // Goes rigid for a moment, then hangs, then jerks awake.
    w.shock = near(w.shock, down && (this.def.kind === "boss" || this.sinceShock > 0.28) && !(shocked && e.shocked < 0.22) ? 1 : 0, down ? 7 : 13);
    if (down) {
      this.untilTwitch -= dt;
      if (this.untilTwitch <= 0) {
        this.untilTwitch = 0.12 + Math.random() * 0.45;
        this.jolt(0.25 + Math.random() * 0.3);
      }
    }
    w.aim = near(w.aim, !down && (shooting || e.state === "recover" || e.state === "spray") ? 1 : 0, shooting ? 13 : 4);
    w.lob = near(w.lob, e.lobbing > 0 ? 1 : 0, e.lobbing > 0 ? 8 : 4);
    for (const k of ["needles", "rail"] as const) w[k] = near(w[k], e.charge(k) ? 1 : 0, e.charge(k) ? 11 : 4);
    w.guard = near(w.guard, e.shield > 0 || e.raising > 0 ? 1 : 0, 9);
    w.bash = near(w.bash, e.bashing ? 1 : 0, e.bashing ? 12 : 5);
    w.cloak = near(w.cloak, e.state === "cloak" ? 1 : 0, 6);
    w.molt = near(w.molt, e.wild ?? e.molted ? 1 : 0, 8);
    w.prone = near(w.prone, e.crawls ? 1 : 0, 5);
    w.air = near(w.air, e.grounded || (this.def.kind === "boss" || this.def.kind === "drone") ? 0 : 1, 10);
    w.hush = near(w.hush, e.state === "fire" && this.def.steady ? 1 : 0, 25); // holds still before the beam
    w.slash = e.state === "slash" && e.def.slash && this.sinceStrike > 0.3 ? ease(e.time / e.def.slash.windup / 0.8) : near(w.slash, 0, 30);
    const charge = e.state === "windup" ? ease(e.time / (e.def.attack?.windup ?? 1)) : e.state === "fire" ? 1 : 0;
    this.open.attack = near(this.open.attack, down ? 0 : charge, charge ? 20 : 9);
    this.open.mortar = near(this.open.mortar, e.lobbing > 0 ? 1 : 0, e.lobbing > 0 ? 9 : 5);

    const cutting = e.def.slash?.weapon === "blade" && (e.state === "slash" || this.sinceStrike < 0.35);
    this.open.blade = near(this.open.blade, cutting && !down ? 1 : 0, cutting ? 14 : 5);

    for (const spring of [this.s.pitch, this.s.yaw, this.s.roll, this.s.dip]) spring.step(dt);
    for (const spring of this.shots.values()) spring.step(dt);
    this.look(dt, goal, down);

    if (this.def.kind === "biped") this.walk(dt, e, goal, vx, vz);
    else if (this.def.kind === "boss") this.hover(dt, e, goal);
    else if (this.def.kind === "spider") this.crawl(dt, e, goal, vx, vz);
    else if (this.def.kind === "climber") this.scuttle(dt, e, goal, vx, vz);
    else this.fly(dt, e, goal, vx, vz);

    for (const h of this.hinges) {
      // The launcher in the shield hand opens like a flower and the shield grows out of it.
      const wide = h.joint.parent === this.joints.get("upFore.L") ? Math.max(this.open[h.drive], w.guard) : this.open[h.drive];
      const flutter = h.drive !== "blade" && this.open[h.drive] > 0.5 ? Math.sin(e.age * 38) * 0.06 : 0;
      Q.setFromAxisAngle(h.axis, h.angle * (wide * (1 + flutter)));
      this.turn(h.joint, Q, null);
    }
    this.sinceShot += dt;
    if (Object.keys(this.clips).length) this.keyframes(e);
    if (e.surface) { // from the flat floor it was posed on to the wall it clings to
      M.makeRotationFromQuaternion(this.surfaceTurn(e.surface));
      for (const j of this.joints.values()) j.m.premultiply(M);
    }
    for (const j of this.joints.values()) j.stale = true;
  }

  /** Quick glances with the head cocked, like a bird. It locks on before it fires. */
  private look(dt: number, goal: Vector3, down: boolean) {
    this.untilGlance -= dt;
    const steady = this.w.aim > 0.4;
    if (this.untilGlance <= 0) {
      this.untilGlance = (0.35 + Math.random() * 1.1) * (this.def.glance ?? 1);
      this.glance.yaw = Math.random() < 0.45 ? 0 : (Math.random() - 0.5) * (this.w.cloak > 0.5 ? 1.4 : 0.5);
      this.glance.roll = (Math.random() - 0.5) * 0.55;
    }
    const yaw = clamp(Math.atan2(goal.x, Math.max(0.2, goal.z)), -0.9, 0.9);
    this.s.headYaw.step(dt, down ? 0 : yaw + (steady ? 0 : this.glance.yaw));
    this.s.headRoll.step(dt, down ? 0.2 * this.side : steady ? 0 : this.glance.roll);
    const from = this.joints.get("head")?.pivot.y ?? 1;
    this.s.headPitch.step(dt, down ? 0.75 : clamp(Math.atan2(from - goal.y, Math.hypot(goal.x, goal.z)) * 0.4, -0.3, 0.2));
  }

  // ---------- Walkers ----------

  private walk(dt: number, e: Actor, goal: Vector3, vx: number, vz: number) {
    const g = this.def.gait ?? GAIT, heavy = this.def.blow === "slam", w = this.w, L = this.hip, sp = this.s, t = e.age;
    const speed = Math.hypot(vx, vz), pace = speed / L, P = ease(w.prone);
    w.move += (clamp(speed / (0.4 * L)) - w.move) * (1 - Math.exp(-9 * dt));
    const run = ease((pace - 3) / 4), awake = 1 - w.shock;

    // Feet: while one is down it moves back exactly as fast as the body goes forward, so it never slides.
    const stepLen = L * (0.55 + 0.09 * Math.min(pace, 10)) * g.step, duty = mix(0.6, 0.36, run);
    // The hips face where it goes, and the body above them stays on the target. Walking backward they turn the other way.
    let way = speed > 0.3 ? Math.atan2(vx, vz) : 0;
    if (Math.abs(way) > 1.75) way -= Math.sign(way) * Math.PI;
    this.hipTurn += (clamp(way, -1.05, 1.05) * w.move * awake - this.hipTurn) * (1 - Math.exp(-6 * dt));
    const hips = this.hipTurn, hs = Math.sin(hips), hc = Math.cos(hips), ahead = speed > 0.1 ? (vx * hs + vz * hc) / speed : 0;
    const across = speed > 0.1 ? Math.sqrt(Math.max(0, 1 - ahead * ahead)) : 0;
    // Sidesteps are shorter, so the feet don't cross.
    const reach = Math.min(duty * stepLen, 0.56 * L) * (1 - 0.55 * across);
    const shuffle = clamp(Math.abs(this.turning) / 1.6) * (1 - w.move) * awake;
    this.phase += dt * ((speed * duty) / (2 * reach) + shuffle * 1.5);
    const half = Math.floor(this.phase * 2);
    if (half !== this.half) {
      this.half = half;
      sp.dip.v -= g.stomp * (w.move * (0.5 + run) + shuffle * 0.3);
      sp.roll.v += (half % 2 ? 1 : -1) * g.stomp * 0.35 * w.move;
    }
    const beat = 2 * Math.PI * (this.phase - duty / 2);

    // Hips.
    const brace = this.def.steady ? w.aim : w.aim * 0.35, held = heavy ? 0.22 : 0, struck = this.sinceStrike < 0.5 + held ? ease(1 - (this.sinceStrike - held) / 0.5) : 0;
    const curl = e.state === "leave" ? 1 - ease(e.presence) : 0;
    const kneel = this.def.kneel ?? 0;
    const crouch = clamp(
      g.crouch + 0.035 * w.move + 0.05 * run + (0.13 + kneel) * brace * (1 - P) + 0.1 * w.slash + (heavy ? 0.2 : 0.1) * struck + 0.15 * w.cloak + 0.24 * w.shock + 0.07 * w.molt + 0.06 * w.lob + 0.3 * curl + 0.26 * ease(e.coiled)
      - sp.dip.x * 0.12 + (1 - w.move) * 0.008 * Math.sin(t * 2.1), 0.02, 0.45 + 0.7 * kneel * brace) * L;
    // On its belly it pulls itself along with one arm after the other.
    const pull = Math.sin(t * (2.2 + 2.6 * w.move)) * (0.25 + 0.75 * w.move) * P * awake;
    const sway = Math.cos(beat) * g.sway * L * w.move, bob = Math.cos(2 * beat) * g.bob * L * w.move * (1 - 2.6 * run);
    const leanF = sp.leanX.step(dt, clamp(vz / L, -4, 7) * g.lean * 0.42 + g.lean * 0.5);
    const leanS = sp.leanZ.step(dt, -clamp(vx / L, -4, 4) * g.lean * 0.55);
    const forward = ahead, twist = Math.sin(beat) * g.twist * w.move * forward;
    H.set(sway * (1 - P), mix(-crouch - bob, -0.86 * L, P), mix(L * (-0.03 * brace - 0.1 * w.shock + 0.22 * struck - 0.12 * w.slash), L * (-0.35 + 0.12 * struck), P));
    this.turnBy("hips", mix(leanF * 0.35 + 0.12 * w.shock, 1.42, P), mix(twist + 0.25 * brace + hips, 0, P), mix(leanS * 0.5 - Math.cos(beat) * 0.05 * w.move, 0.12 * pull, P), H);

    // Upper body: turns against the hips, leans into the way it goes, and winds up for a blow.
    const wild = w.molt * awake;
    const aimYaw = clamp(Math.atan2(goal.x, Math.max(0.3, goal.z)), -0.6, 0.6) * awake;
    const breath = Math.sin(t * 1.7) * 0.025;
    let pitch = leanF * 0.65 + breath + 0.1 * brace + 0.16 * w.cloak + 0.32 * wild + 0.8 * curl - 0.13 * w.lob + sp.pitch.x * 0.16;
    let yaw = -hips - 1.7 * twist + aimYaw - 0.25 * brace + sp.yaw.x * 0.16 + wild * 0.25 * Math.sin(t * 9);
    let roll = leanS * 0.8 + Math.cos(beat) * 0.07 * w.move + sp.roll.x * 0.16 + wild * 0.12 * Math.sin(t * 7.3);
    if (heavy) { // both right arms go up over its head and come down in front
      pitch += -0.34 * w.slash + 0.75 * struck;
      yaw += 0.4 * w.slash - 0.5 * struck;
    } else if (this.def.blow === "swing") { // the blade is on its right side
      yaw += 0.75 * w.slash - 0.95 * struck;
      pitch += -0.08 * w.slash + 0.35 * struck;
    } else {
      yaw += -0.85 * w.slash + 0.95 * struck;
      pitch += 0.05 * w.slash + 0.3 * struck;
    }
    pitch = mix(pitch, 0.62 + 0.03 * Math.sin(t * 3) + sp.pitch.x * 0.1, w.shock);
    roll = mix(roll, 0.12 * Math.sin(t * 1.3) + sp.roll.x * 0.14, w.shock);
    // The first moment of a shock throws it back, rigid and shaking.
    const rigid = e.shocked > 0 ? clamp(1 - this.sinceShock / 0.3) : 0;
    pitch += rigid * (-0.35 + 0.06 * Math.sin(t * 90));
    if (P > 0.001) { // the chest is propped up so that it still sees where it goes
      pitch = mix(pitch, -0.32 + 0.22 * w.shock - 0.2 * w.slash + 0.25 * struck + sp.pitch.x * 0.08, P);
      yaw = mix(yaw, aimYaw * 0.4 + 0.16 * pull, P);
      roll = mix(roll, 0.14 * pull + sp.roll.x * 0.08, P);
    }
    this.turnBy("torso", pitch, yaw, roll);
    this.turnBy("head", mix(sp.headPitch.x - pitch * 0.75 * awake, sp.headPitch.x * 0.6 - 0.95 + 0.6 * w.shock, P), sp.headYaw.x - (yaw + hips) * 0.8 * (1 - P), sp.headRoll.x - roll * 0.6 + rigid * 0.2 * Math.sin(t * 70));

    this.arms(dt, e, goal, { beat, swing: Math.sin(beat) * w.move * forward, pitch, struck, rigid, wild, run, flat: P * (1.42 + pitch), pull });

    // Legs reach from the moved hips to where each foot belongs. In the air they don't walk: they hold one pose until it lands.
    const walks = w.move * (1 - w.air);
    for (const side of [1, -1]) {
      const tag = side > 0 ? ".R" : ".L", hip = this.joints.get("thigh" + tag)!, ankle = this.joints.get("shoe" + tag)!;
      const p = this.phase + (side > 0 ? 0 : 0.5), k = p - Math.floor(p), planted = k < duty;
      const u = planted ? k / duty : (k - duty) / (1 - duty), swung = u * u * (3 - 2 * u);
      const along = planted ? reach * (1 - 2 * u) : reach * (2 * swung - 1);
      const up = planted ? 0 : Math.sin(Math.PI * u) * L * (g.lift * walks * (1 + 0.5 * run) + 0.06 * shuffle * (1 - w.air));
      const wide = 1.15 + 0.35 * (1 - walks) + 0.5 * w.shock + 0.3 * w.slash, set = (1 - walks) * L * (g.stance + (0.16 + 0.6 * kneel) * brace + 0.1 * w.slash);
      const ux = speed > 0.05 ? vx / speed : 0, uz = speed > 0.05 ? vz / speed : 1;
      const fx = ankle.pivot.x * wide, fz = ankle.pivot.z - side * set + L * w.air * (side > 0 ? 0.14 : -0.26);
      F.set(
        fx * hc + fz * hs + ux * along * walks,
        ankle.pivot.y + up + L * w.air * (side > 0 ? 0.3 : 0.1), // one knee drawn up, the other leg behind
        fz * hc - fx * hs + uz * along * walks,
      );
      // The leg that is left drags behind and pushes a little.
      if (P > 0) F.lerp(A.set(ankle.pivot.x * 1.5, ankle.pivot.y * 0.8, L * (-1.22 + 0.14 * pull * side)), P);
      const roll = planted ? -0.3 * clamp(1 - u * 6) + 0.55 * ease((u - 0.75) * 4) : 0.75 * (1 - u) - 0.3 * u;
      this.leg(tag, hip, F, side, mix(roll * walks * Math.max(0, ahead) + 0.4 * w.air, 1.25, P), hips * (1 - P));
    }
  }

  private arms(dt: number, e: Actor, goal: Vector3, m: { beat: number; swing: number; pitch: number; struck: number; rigid: number; wild: number; run: number; flat: number; pull: number }) {
    const w = this.w, t = e.age, drift = Math.sin(t * 1.9) * 0.05;
    const cut = w.slash, hit = m.struck, flail = (seed: number) => Math.sin(t * 11 + seed) * 0.5 + Math.sin(t * 17.3 + seed * 2) * 0.3;
    // A hanging arm points at the ground however far the body slumps.
    // A crawling one reaches ahead along the floor.
    const hang = (v: number, side: number) => mix(up(v, side), -m.flat - 0.9 - 0.55 * m.pull * side, this.w.prone);
    const up = (v: number, side: number) => mix(v, -m.pitch * 0.9 + 0.05 * Math.sin(t * 2.3 + side), w.shock) - m.rigid * 0.7;
    const splay = (v: number, side: number) => v + side * (m.rigid * 0.7 - 0.05 * w.shock);

    // The thin pair on the back sways like a scorpion's tail, and rears up before it fires.
    if (this.joints.has("back.R")) for (const side of [1, -1]) {
      const tag = side > 0 ? ".R" : ".L", tall = !this.joints.has("arms");
      const rear = tall ? 0.12 * w.needles - 0.25 * cut + 0.35 * hit : -0.5 * w.needles;
      const g = !tall && side < 0 && this.joints.has("shield") ? w.guard * (1 - w.shock) : 0;
      if (!tall && side > 0 && cut + hit > 0.02) { // the stalker's blade: up at its side, then down across the front
        this.turnBy("back.R", -1.5 * cut - 1.2 * hit, 0.3 * cut - 0.5 * hit, -0.75 * cut + 0.25 * hit);
        this.point("backFore.R", goal, e, dt, 0, cut > hit ? [0.75, 1.1, -0.1] : [-0.9, -0.5, 0.8], 0.6);
        continue;
      }
      this.turnBy("back" + tag, -1.25 * g + mix(rear + 0.07 * Math.sin(t * 1.5 + side * 1.3) + 0.06 * m.swing * side + m.wild * 0.4 * flail(side + 8), tall ? 0.45 : 0.1, w.shock), side * 0.05 * Math.sin(t * 1.1), side * (0.05 * Math.sin(t * 0.9 + side) - 0.1 * w.needles) - 0.2 * m.swing * 0.3);
      if (g > 0.02) this.point("backFore" + tag, goal, e, dt, 0, [mix(-0.1, 0.35 + goal.x * 0.05, g), mix(-0.45, 0.3, g), 1], 0.4);
      else this.point("backFore" + tag, goal, e, dt, w.needles * (1 - w.molt), [
        side * (0.12 + 0.1 * Math.sin(t * 1.7 + side * 2)) + m.wild * flail(side + 9), (tall ? -0.12 : -0.45) + 0.14 * Math.sin(t * 2.1 + side) + 0.9 * cut - 0.9 * hit + m.wild * flail(side + 10), 1,
      ], 0.6);
    }
    if (this.joints.has("arms")) { // both hands on one long gun
      this.holdShield("backFore.L", [-0.35, 1.7, 0.62], -0.02, goal);
      this.point("arms", goal, e, dt, w.aim * (1 - w.molt), [
        mix(-0.32 + drift, -0.12, w.cloak) - 0.5 * cut - 0.3 * hit + m.wild * flail(1) * 0.7,
        mix(mix(-0.42 + m.swing * 0.12, -0.75, w.cloak), 0.02, w.prone) + w.molt * 0.65 * (1 - w.prone) + m.wild * flail(2) * 0.8 - 0.4 * cut, 1,
      ], 0.55);
      return;
    }
    if (this.joints.has("arm.R")) { // a gun and a blade
      this.turnBy("arm.R", hang(-0.12 + drift - 0.38 * m.swing - 0.5 * w.aim - 0.9 * m.wild + 0.5 * cut, 1), 0, splay(0.12 + 0.12 * w.aim, 1));
      this.point("fore.R", goal, e, dt, w.aim * (1 - w.molt), [-0.3 + drift + m.wild * flail(1), -0.4 + 0.25 * m.swing + m.wild * (0.3 + flail(2)), 1], 0.9);
      const chop = m.wild * (0.9 + 0.8 * Math.sin(m.beat));
      this.turnBy("arm.L", hang(0.2 - drift + 0.42 * m.swing - 0.25 * m.run - chop - 2.5 * cut - 0.9 * hit * (1 - this.sinceStrike * 2) + 1.5 * w.lob * (e.lobbing > 0 ? 1 : -1.4), 2), 0.35 * cut - 0.7 * hit, splay(-0.14 - 0.25 * w.lob - 0.5 * cut + 0.5 * hit, -1));
      this.turnBy("fore.L", mix(-0.25 - 0.12 * Math.sin(t * 1.4) - 0.3 * w.move - 0.6 * w.aim - 0.8 * m.wild - 0.7 * cut + 0.9 * hit - (e.lobbing > 0 ? 1.1 : 0) * w.lob, 0.55, w.shock), -0.3 * w.aim, 0);
      return;
    }
    const L = this.hip / 1.82; // the mid boss is the same body, larger
    for (const side of [1, -1]) { // four arms
      const tag = side > 0 ? ".R" : ".L", swing = m.swing * side, g = side < 0 ? w.guard * (1 - w.shock) : 0;
      const cut = side > 0 ? w.slash : -0.15 * w.slash, hit = side > 0 ? m.struck : 0; // it smashes with the right side only
      this.turnBy("up" + tag, mix(hang(drift - 0.16 * swing - 0.45 * w.lob - 2.5 * cut - 0.35 * hit - 0.8 * m.wild, side), -0.75 + drift, g), 0, splay(side * (0.06 + 0.18 * w.lob + 0.25 * cut) * (1 - g), side));
      this.point("upFore" + tag, goal, e, dt, 0, [
        mix(side * (0.1 + 0.05 * Math.sin(t * 1.3 + side)) + m.wild * flail(side), 0.55, g), mix(0.18 + 0.08 * Math.sin(t * 1.6 + side) + 0.75 * w.lob + 1.7 * cut - 2.6 * hit + m.wild * flail(side + 2), -0.2 + 0.03 * Math.sin(t * 2), g), mix(1 - 0.7 * cut, 1, g),
      ], 0.7);
      if (side < 0) this.holdShield("upFore.L", [-0.78 * L, 2.7 * L, 1.05 * L], -0.2 * L, goal);
      this.turnBy("low" + tag, hang(-drift + 0.3 * swing - 0.18 * w.aim - 2.3 * cut - 0.2 * hit - 0.6 * m.wild, side + 3), 0, splay(side * (0.05 + 0.2 * cut), side));
      this.point("lowFore" + tag, goal, e, dt, w.aim * (1 - w.molt), [-side * 0.1 + m.wild * flail(side + 4), -0.28 + 0.1 * swing + 1.9 * cut - 2.4 * hit + m.wild * flail(side + 6), 1 - 0.7 * cut], 0.8);
    }
  }

  /** Puts the shield in front of the hand, facing the target. `tip` is the end of the hand on the unposed body. */
  private holdShield(hand: string, tip: V3, drop: number, goal: Vector3) {
    const j = this.joints.get("shield");
    if (!j) return;
    C.set(...tip).applyMatrix4(this.joints.get(hand)!.m);
    C.y += drop;
    // Faces where the target is, but never tips far.
    Z.set(goal.x - C.x * 0.5, clamp((goal.y - C.y) * 0.6, -0.4 * goal.z, 0.4 * goal.z), Math.max(goal.z, 0.8)).normalize();
    Z.x = clamp(Z.x, -0.5, 0.5);
    Z.normalize();
    C.addScaledVector(Z, (0.12 + 0.3 * this.w.bash) * this.hip / 1.8);
    this.basis(M, Z, Y.set(0, 1, 0));
    this.set(j, M, C);
  }

  /** Swings a gun between how it is carried and the target. `kick` is how far a shot throws it up. */
  private point(name: string, goal: Vector3, e: Actor, dt: number, aim: number, carry: V3, kick: number) {
    const j = this.joints.get(name)!;
    C.copy(j.pivot).applyMatrix4(j.parent!.m);
    const wish = A.set(...carry).normalize();
    B.copy(goal).sub(C).normalize();
    if (B.z < 0.15) B.setZ(0.15).normalize();
    wish.lerp(B, aim);
    wish.lerp(B.set(Math.sin(e.age * 2 + j.pivot.x * 9) * 0.12, -1, 0.35), this.w.shock).normalize();
    let now = this.aims.get(name);
    if (!now) this.aims.set(name, (now = wish.clone()));
    now.lerp(wish, 1 - Math.exp(-(aim > 0.5 ? 22 : 13) * dt)).normalize();
    const shot = this.shots.get(name)?.x ?? 0;
    Z.copy(now);
    Z.y += shot * kick;
    Z.normalize();
    this.basis(M, Z, Y.set(0, 1, 0));
    // The gun also slides back along itself.
    C.addScaledVector(Z, -shot * 0.35);
    this.set(j, M, C);
  }

  private leg(tag: string, hip: Joint, foot: Vector3, side: number, roll: number, turn: number) {
    const knee = this.joints.get("shin" + tag)!, shoe = this.joints.get("shoe" + tag)!;
    A.copy(hip.pivot).applyMatrix4(hip.parent!.m);
    const l1 = hip.pivot.distanceTo(knee.pivot), l2 = knee.pivot.distanceTo(shoe.pivot);
    B.copy(foot).sub(A);
    const far = B.length(), d = clamp(far, Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.999);
    B.divideScalar(far || 1);
    if (d < far) foot.copy(A).addScaledVector(B, d);
    // Knees bend forward and a little outward.
    C.set(side * 0.22 * Math.cos(turn) + Math.sin(turn), 0, Math.cos(turn) - side * 0.22 * Math.sin(turn));
    C.addScaledVector(B, -C.dot(B)).normalize();
    const a = (l1 * l1 + d * d - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    K.copy(A).addScaledVector(B, a).addScaledVector(C, h);
    this.bone(hip, knee.pivot, A, K, C);
    this.bone(knee, shoe.pivot, K, foot, C);
    M.makeRotationFromEuler(E.set(roll, side * 0.12 + turn, 0, "YXZ"));
    this.set(shoe, M, foot);
  }

  /** Lays a bone from `from` to `to`, with its front facing `front`. */
  private bone(j: Joint, end: Vector3, from: Vector3, to: Vector3, front: Vector3) {
    Z.copy(end).sub(j.pivot).normalize();
    this.basis(M2, Z, Y.set(0, 0, 1));
    Z.copy(to).sub(from).normalize();
    this.basis(M, Z, Y.copy(front));
    this.set(j, M.multiply(M2.transpose()), from);
  }

  // ---------- The spider ----------

  /** Runs on four legs, opposite corners together, and stabs with two small arms. */
  private crawl(dt: number, e: Actor, goal: Vector3, vx: number, vz: number) {
    if (e.surface && e.surface.lean > 0) { // everything below is as if the wall were the floor
      this.surfaceTurn(e.surface).invert();
      goal.applyQuaternion(Q2);
      F.set(vx, e.vel.y * e.surface.lean, vz).applyQuaternion(Q2);
      vx = F.x;
      vz = F.z;
    }
    const S = this.hip / 1.34, w = this.w, sp = this.s, t = e.age, speed = Math.hypot(vx, vz), awake = 1 - w.shock, wild = w.molt * awake;
    w.move += (clamp(speed / 0.8) - w.move) * (1 - Math.exp(-10 * dt));
    // Long, calm steps, one leg after the other when it is slow and corner by corner when it runs. In a dash it lies flat and stretches out.
    const run = clamp(speed / 10), rush = clamp((speed - 14) / 8), gather = ease(e.coiled), reach = (0.24 + 0.34 * run + 0.2 * rush) * S, duty = mix(0.68, 0.4, run);
    const shuffle = clamp(Math.abs(this.turning) / 2) * (1 - w.move) * awake;
    this.phase += dt * ((speed * duty) / (2 * reach) + shuffle * 1.3);
    const half = Math.floor(this.phase * 2);
    if (half !== this.half) {
      this.half = half;
      sp.dip.v -= 0.35 * w.move;
      sp.roll.v += (half % 2 ? 1 : -1) * 0.25 * w.move;
    }
    const cut = Math.max(w.slash, gather * 0.8), hit = this.sinceStrike < 0.42 ? 1 - ease(this.sinceStrike / 0.42) : 0;
    const rigid = e.shocked > 0 ? clamp(1 - this.sinceShock / 0.3) : 0, curl = e.state === "leave" ? 1 - ease(e.presence) : 0;
    const beat = 2 * Math.PI * this.phase, still = (1 - w.move) * awake;

    // The body hangs low between its legs. It drops when it runs or gathers for a leap, and lies down when shocked.
    const low = 0.72 * S * (0.06 * run + 0.30 * gather + 0.16 * rush + 0.40 * w.shock * (1 - w.air) + 0.34 * w.prone * (1 - w.shock) + 0.4 * curl - 0.1 * cut + 0.08 * hit - sp.dip.x * 0.1 + 0.025 * Math.sin(t * 2.1) * still);
    H.set(0.04 * Math.sin(t * 1.1) * still + 0.02 * Math.sin(beat) * w.move, -low + (0.012 + 0.016 * run) * Math.cos(2 * beat) * w.move, -0.18 * cut + 0.28 * hit);
    const pitch = 0.1 * run - 0.22 * cut + 0.26 * hit - 0.2 * w.air * awake + 0.12 * w.shock + sp.pitch.x * 0.14 - 0.3 * rigid + 0.12 * wild * Math.sin(t * 13);
    const roll = -clamp(vx / 9, -1, 1) * 0.12 + sp.roll.x * 0.1 + 0.12 * w.shock * Math.sin(t * 1.3) - 0.24 * w.prone * (e.limps ?? 0) + w.prone * 0.07 * Math.sin(t * 5.3) * w.move + 0.16 * wild * Math.sin(t * 9.7) + rigid * 0.12 * Math.sin(t * 80);
    this.turnBy("hull", pitch, sp.yaw.x * 0.12 + 0.02 * Math.sin(beat) * w.move + 0.25 * wild * Math.sin(t * 7), roll, H);
    this.turnBy("head", sp.headPitch.x - pitch * 0.8 * awake + 0.5 * w.shock, sp.headYaw.x * 0.9, sp.headRoll.x - roll * 0.7);
    // The abdomen swings after every turn and breathes.
    const tx = sp.tailX.step(dt, 0.05 * Math.sin(t * 1.7) + 0.16 * cut - 0.2 * hit - 0.3 * w.shock + 0.06 * run), tz = sp.tailZ.step(dt, -this.turning * 0.14);
    this.turnBy("tail", tx + 0.02 * Math.cos(2 * beat) * w.move, tz, 0);

    for (const front of [true, false]) for (const side of [1, -1]) {
      const tag = (front ? "F" : "B") + (side > 0 ? ".R" : ".L"), tip = this.joints.get("tip" + tag)!.pivot;
      const p = this.phase + (front === side > 0 ? 0 : 0.5) + (front ? 0 : 0.25 * (1 - run)), k = p - Math.floor(p), down = k < duty;
      const u = down ? k / duty : (k - duty) / (1 - duty), along = down ? reach * (1 - 2 * u) : reach * (2 * ease(u * 1.12) - 1);
      const ux = speed > 0.05 ? vx / speed : 0, uz = speed > 0.05 ? vz / speed : 1;
      const wide = 1 + 0.2 * w.shock + 0.16 * gather + 0.1 * rush - 0.35 * curl + 0.06 * cut;
      F.set(tip.x * wide + ux * along * w.move, down ? 0 : Math.sin(Math.PI * u) * ((0.15 + 0.08 * run) * w.move + 0.1 * shuffle), tip.z * wide + uz * along * w.move);
      if (w.air > 0.01) { // stretched out in a leap: front legs ahead, back legs behind
        A.set(tip.x * 0.85, (front ? 0.6 : 0.3) * S, (front ? 1.5 : -1.5) * S);
        F.lerp(A, w.air * (1 - w.shock));
      }
      if (wild > 0.01) F.add(A.set(Math.sin(t * 15 + side * 2) * 0.12, Math.max(0, Math.sin(t * 19 + side)) * 0.25, Math.sin(t * 17 + tip.z) * 0.12).multiplyScalar(wild));
      if (rigid) F.add(A.set(side * 0.2, 0.2 + 0.05 * Math.sin(t * 90), 0).multiplyScalar(rigid));
      // Knees stand up above the body.
      // The last segment stands steeply on the foot and leans in toward the body. In the air it trails.
      const ankle = this.joints.get("tarsus" + tag)!, end = this.joints.get("tip" + tag)!, last = ankle.pivot.distanceTo(end.pivot);
      A.copy(ankle.pivot).sub(end.pivot).normalize();
      A.lerp(B.set(-side * 0.35, 0.5, front ? -0.8 : 0.8), w.air * (1 - w.shock)).normalize().multiplyScalar(last);
      const reached = new Vector3().copy(F).add(A), lean = A.clone();
      this.stab(["femur" + tag, "tibia" + tag, "tarsus" + tag], reached, C.set(side * 0.7, 1, Math.sign(tip.z) * 0.3));
      F.copy(reached).sub(lean);
      this.limb(ankle, end.pivot, reached, F);
      this.set(end, M.identity(), F);
    }

    // Two small arms. They feel about, draw back and up, and stab one just after the other.
    for (const side of [1, -1]) {
      const tag = side > 0 ? ".R" : ".L", late = this.sinceStrike < 0.42 ? 1 - ease(Math.max(0, this.sinceStrike - (side > 0 ? 0 : 0.055)) / 0.36) : 0;
      A.set(side * 0.17, 0.52, 1.18).multiplyScalar(S).setY(0.52 * S - low * 0.8);
      F.copy(A).add(B.set(0.05 * Math.sin(t * 2.3 + side), 0.06 * Math.sin(t * 3.1 + side * 2) - 0.02 * Math.sin(beat + side) * w.move, 0.07 * Math.sin(t * 2.7 + side)));
      F.lerp(A.set(side * 0.42, 1.14 + 0.02 * Math.sin(t * 34 + side), 0.85).multiplyScalar(S), cut);
      F.lerp(A.set(side * 0.08, clamp(goal.y, 0.7, 1.9), 2), late * awake);
      F.lerp(A.set(side * 0.3, 0.3, 0.9).multiplyScalar(S), w.shock);
      if (wild > 0.01) F.add(A.set(Math.sin(t * 14 + side) * 0.2, Math.sin(t * 17 + side) * 0.25, 0).multiplyScalar(wild));
      this.stab(["arm" + tag, "fore" + tag, "claw" + tag], F, C.set(side, -0.35, 0.1));
    }
  }

  // ---------- The climber ----------

  private surfaceTurn({ lean, heading }: { lean: number; heading: number }) {
    return Q2.setFromEuler(E.set((-Math.PI / 2) * lean, 0, 0)).multiply(Q.setFromEuler(E.set(0, heading, 0)));
  }

  /** Scuttles on four legs with its knees up, on the floor or on a wall. The rifle rides on a tail that arches over its head. */
  private scuttle(dt: number, e: Actor, goal: Vector3, vx: number, vz: number) {
    if (e.surface) { // everything below is as if the wall were the floor
      this.surfaceTurn(e.surface).invert();
      goal.applyQuaternion(Q2);
      F.set(vx, e.vel.y * e.surface.lean, vz).applyQuaternion(Q2);
      vx = F.x;
      vz = F.z;
    }
    const w = this.w, sp = this.s, t = e.age, speed = Math.hypot(vx, vz), awake = 1 - w.shock;
    w.move += (clamp(speed / 0.8) - w.move) * (1 - Math.exp(-10 * dt));
    const run = clamp(speed / 7), reach = 0.19 + 0.2 * run, duty = mix(0.68, 0.42, run);
    const shuffle = clamp(Math.abs(this.turning) / 2) * (1 - w.move) * awake;
    this.phase += dt * ((speed * duty) / (2 * reach) + shuffle * 1.4);
    const beat = 2 * Math.PI * this.phase, still = (1 - w.move) * awake, low = 0.26 * w.shock + 0.24 * w.prone * (1 - w.shock) + 0.1 * w.cloak + 0.05 * w.aim + (e.state === "leave" ? 0.2 * (1 - ease(e.presence)) : 0) - sp.dip.x * 0.06;
    const rigid = e.shocked > 0 ? clamp(1 - this.sinceShock / 0.3) : 0;
    H.set(0.02 * Math.sin(t * 1.3) * still, -low + 0.018 * Math.cos(2 * beat) * w.move + 0.012 * Math.sin(t * 2.2) * still, -0.14 * w.slash + (this.sinceStrike < 0.35 ? 0.4 * (1 - ease(this.sinceStrike / 0.35)) : 0));
    const pitch = -0.3 * w.slash + 0.06 * run - 0.06 * w.aim + sp.pitch.x * 0.1 - 0.25 * rigid, roll = sp.roll.x * 0.1 - 0.24 * w.prone * (e.limps ?? 0) + w.prone * 0.07 * Math.sin(t * 5.3) * w.move + 0.1 * w.shock * Math.sin(t * 1.4) + rigid * 0.12 * Math.sin(t * 80);
    this.turnBy("hull", pitch, sp.yaw.x * 0.1 + 0.02 * Math.sin(beat) * w.move, roll, H);
    this.turnBy("head", clamp(Math.atan2(0.5 - goal.y, Math.max(0.5, goal.z)), -0.45, 0.3) * awake - pitch + 0.45 * w.shock, clamp(Math.atan2(goal.x, Math.max(0.2, goal.z)), -0.7, 0.7) * awake, sp.headRoll.x * 0.8 - roll);
    // The tail sways, lies flat while it hides or runs, and rears up to fire. A shot throws it back.
    const shot = this.shots.get("gun")?.x ?? 0, flat = 0.55 * w.cloak + 0.25 * run * (1 - w.aim);
    this.turnBy("tail1", 0.07 * Math.sin(t * 1.6) - 0.2 * flat + 0.16 * w.aim - 0.5 * shot - 0.55 * w.shock, 0.06 * Math.sin(t * 1.1) * awake, 0.1 * Math.sin(t * 1.3) - this.turning * 0.05);
    this.turnBy("tail2", 0.08 * Math.sin(t * 1.6 + 1) + 0.75 * flat + 0.05 * w.aim - 0.35 * shot + 0.9 * w.shock, 0, 0.08 * Math.sin(t * 1.3 + 1));
    this.point("gun", goal, e, dt, Math.max(w.aim, 0.5 * awake), [0.12 * Math.sin(t * 0.9), -0.18 + 0.06 * Math.sin(t * 1.9), 1], 0.5);

    for (const front of [true, false]) for (const side of [1, -1]) {
      const tag = (front ? "F" : "B") + (side > 0 ? ".R" : ".L"), tip = this.joints.get("tip" + tag)!.pivot;
      const p = this.phase + (front === side > 0 ? 0 : 0.5) + (front ? 0 : 0.25 * (1 - run)), k = p - Math.floor(p), down = k < duty;
      const u = down ? k / duty : (k - duty) / (1 - duty), along = down ? reach * (1 - 2 * u) : reach * (2 * u * u * (3 - 2 * u) - 1);
      const ux = speed > 0.05 ? vx / speed : 0, uz = speed > 0.05 ? vz / speed : 1, wide = 1 + 0.18 * w.shock + 0.08 * w.aim;
      F.set(tip.x * wide + ux * along * w.move, down ? 0 : Math.sin(Math.PI * u) * (0.12 * w.move + 0.07 * shuffle), tip.z * wide + uz * along * w.move);
      if (rigid) F.add(A.set(side * 0.12, 0.12, 0).multiplyScalar(rigid));
      if (w.air > 0.01) F.lerp(A.set(tip.x * 0.8, 0.15 + 0.1 * Math.sin(t * 14 + tip.z * 5 + side), tip.z * 0.8), w.air);
      this.stab(["femur" + tag, "tibia" + tag, "tip" + tag], F, C.set(side * 0.5, 1, 0));
    }
  }

  /** Bends a limb of the spider so that its tip is at `foot`. `out` is the way its middle joint points. */
  private stab([first, second, last]: [string, string, string], foot: Vector3, out: Vector3) {
    const hip = this.joints.get(first)!, knee = this.joints.get(second)!, tip = this.joints.get(last)!;
    A.copy(hip.pivot).applyMatrix4(hip.parent!.m);
    const l1 = hip.pivot.distanceTo(knee.pivot), l2 = knee.pivot.distanceTo(tip.pivot);
    B.copy(foot).sub(A);
    const far = B.length(), d = clamp(far, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.999);
    B.divideScalar(far || 1);
    foot.copy(A).addScaledVector(B, d);
    out.addScaledVector(B, -out.dot(B)).normalize();
    const a = (l1 * l1 + d * d - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    K.copy(A).addScaledVector(B, a).addScaledVector(out, h);
    this.limb(hip, knee.pivot, A, K);
    this.limb(knee, tip.pivot, K, foot);
    this.set(tip, M.identity(), foot);
  }

  /** Lays a leg segment from `from` to `to`. Its flat side keeps facing outward, as in the design. */
  private limb(j: Joint, end: Vector3, from: Vector3, to: Vector3) {
    Z.copy(end).sub(j.pivot).normalize();
    this.basis(M2, Z, Y.set(0, 1, 0));
    Z.copy(to).sub(from).normalize();
    this.basis(M, Z, Y.set(0, 1, 0));
    this.set(j, M.multiply(M2.transpose()), from);
  }

  // ---------- The boss ----------

  private hover(dt: number, e: Actor, goal: Vector3) {
    const w = this.w, sp = this.s, t = e.age, awake = 1 - w.shock, gather = e.gatheringPulse ?? 0;
    const roar = clamp(e.invulnerable / 1.2), S = 2.2;
    w.slash += (gather - w.slash) * (1 - Math.exp(-(gather ? 9 : 4) * dt)); // it rears up and spreads, then lets the wave go
    const dying = e.state === "dying" ? clamp(e.time / 3) : 0;
    H.set(0.12 * S * Math.sin(t * 0.6) * awake, S * (0.05 * Math.sin(t * 1.1) - 0.2 * w.shock + 0.1 * w.slash + 0.08 * roar + sp.dip.x * 0.05 - 0.25 * dying), 0.08 * S * Math.sin(t * 0.83) * awake);
    const shake = roar * 0.03 * Math.sin(t * 47) + dying * 0.05 * Math.sin(t * 60);
    const pitch = 0.05 + 0.04 * Math.sin(t * 0.9) + 0.07 * w.aim - 0.1 * w.lob - 0.14 * roar + 0.2 * w.shock + sp.pitch.x * 0.05 + shake;
    const roll = 0.05 * Math.sin(t * 0.7) - this.turning * 0.09 + sp.roll.x * 0.05 + 0.1 * w.shock + 0.35 * dying;
    this.turnBy("hull", pitch, sp.yaw.x * 0.06, roll, H);
    this.turnBy("head", sp.headPitch.x * mix(1, 0.8, w.shock) - pitch - 0.3 * roar, sp.headYaw.x + 0.3 * w.molt * Math.sin(t * 8), sp.headRoll.x * 0.7 + shake * 2);
    // The tail trails behind every turn, and shivers while it gathers a wave.
    const tx = sp.tailX.step(dt, 0.1 * Math.sin(t * 1.3) - pitch * 0.6), tz = sp.tailZ.step(dt, this.turning * 0.35 - roll * 0.6 + 0.1 * Math.sin(t * 1.05));
    this.turnBy("tail", tx + w.slash * 0.12 * Math.sin(t * 5), 0, tz + w.slash * 0.12 * Math.cos(t * 5));
    for (const side of [1, -1]) {
      const tag = side > 0 ? ".R" : ".L", spread = w.lob + 1.2 * roar + 0.7 * w.slash;
      this.turnBy("fan" + tag, -0.45 * w.lob + 0.25 * w.aim + 0.5 * w.shock - (this.shots.get("fan" + tag)?.x ?? 0) * 0.9, 0, -side * (0.08 + 0.05 * Math.sin(t * 1.2 + side) + 0.42 * spread));
      const high = 0.1 * Math.sin(t * 1.4 + side), wild = w.molt * awake;
      this.point("podUp" + tag, goal, e, dt, Math.max(w.aim, 0.45) * (1 - 0.6 * w.slash), [side * (0.25 + 0.5 * w.slash), high + wild * 0.5 * Math.sin(t * 6 + side), 1], 0.35);
      this.point("rail" + tag, goal, e, dt, w.rail, [side * (0.3 + 0.08 * Math.sin(t * 0.8 + side)), -0.35 + wild * 0.5 * Math.sin(t * 5 + side), 1], 0.3);
      this.point("podLow" + tag, goal, e, dt, Math.max(w.needles, 0.35) * (1 - 0.6 * w.slash), [side * (0.35 + 0.5 * w.slash), -high - 0.1 + wild * 0.5 * Math.sin(t * 7 - side), 1], 0.35);
    }
  }

  /** Drones already move well. This only adds the shock: it sags, rolls and shudders. */
  private lean = { pitch: 0, roll: 0 };
  private fly(dt: number, e: Actor, goal: Vector3, vx: number, vz: number) {
    const k = this.w.shock, t = e.age, rigid = e.shocked > 0 ? clamp(1 - this.sinceShock / 0.3) : 0;
    H.set(0, -0.35 * k + this.s.dip.x * 0.1, 0);
    // The rotors carry it where it leans, so it only holds itself level to shoot.
    const level = (1 - k) * (1 - 0.88 * this.w.aim), lean = (v: number) => clamp(v * 0.075, -0.62, 0.62) * level, ease = 1 - Math.exp(-(this.w.aim > 0.3 ? 11 : 6) * dt);
    this.lean.pitch += (lean(vz) - this.lean.pitch) * ease;
    this.lean.roll += (-lean(vx) - this.lean.roll) * ease;
    this.turnBy("hull", 0.45 * k + this.s.pitch.x * 0.12 + this.lean.pitch, 0.5 * k * Math.sin(t * 2), k * 0.55 * Math.sin(t * 3.1) + 0.07 * level * Math.sin(t * 1.9) + this.s.roll.x * 0.12 + this.lean.roll + rigid * 0.3 * Math.sin(t * 80), H);
    if (this.joints.has("gun")) this.point("gun", goal, e, dt, Math.max(this.w.aim, 0.35) * (1 - k), [0, -0.12 + 0.05 * Math.sin(t * 1.7), 1], 0.4);
  }

  // ---------- Matrices ----------

  /** z along `dir`, y as near `up` as it can be. */
  /** Adds the keyframes of this moment to the pose. A joint takes everything that hangs from it along. */
  private keyframes(e: Actor) {
    const o = this.offsets, c = this.clips, w = this.w, moving = clamp(Math.hypot(e.vel.x, e.vel.z) / 1.5);
    o.clear();
    o.add(c.idle, e.age, true, (1 - w.shock) * (1 - moving));
    o.add(c.run, e.age, true, moving * (1 - w.shock));
    o.add(c.stunned, e.age, true, w.shock);
    if (e.state === "windup") o.add(c.aim, e.time, false);
    if (e.state === "slash") o.add(c.blow, e.time, false);
    o.add(c.shot, this.sinceShot, false);
    if (!o.all.size) return;
    this.changes.clear();
    const whole = o.matrix("all", A.set(0, 0, 0));
    for (const [name, j] of this.joints) {
      const from = j.parent ? this.changes.get(j.parent) ?? null : whole;
      const own = o.matrix(name, j.pivot);
      if (!from && !own) continue;
      // The joint's own turn happens in the design, before it is posed.
      const after = j.m.clone();
      if (own) after.multiply(own);
      if (from) after.premultiply(from);
      this.changes.set(j, after.clone().multiply(j.m.clone().invert()));
      j.m.copy(after);
    }
  }

  private basis(out: Matrix4, dir: Vector3, up: Vector3) {
    X.crossVectors(up, dir);
    if (X.lengthSq() < 1e-8) X.set(1, 0, 0);
    X.normalize();
    Y.crossVectors(dir, X);
    return out.makeBasis(X, Y, dir);
  }

  /** Turned to `rot`, with the joint at `at`, both in the enemy's space. */
  private set(j: Joint, rot: Matrix4, at: Vector3) {
    j.m.copy(rot).multiply(M2.makeTranslation(-j.pivot.x, -j.pivot.y, -j.pivot.z)).premultiply(M2.makeTranslation(at.x, at.y, at.z));
  }

  /** Turned about its joint, on top of whatever its parent does. */
  private turn(j: Joint, q: Quaternion, move: Vector3 | null) {
    B.copy(j.pivot);
    if (move) B.add(move);
    j.m.compose(B, q, ONE).multiply(M2.makeTranslation(-j.pivot.x, -j.pivot.y, -j.pivot.z));
    if (j.parent) j.m.premultiply(j.parent.m);
  }

  private turnBy(name: string, x: number, y: number, z: number, move: Vector3 | null = null) {
    this.turn(this.joints.get(name)!, Q2.setFromEuler(E.set(x, y, z, "YXZ")), move);
  }
}
