// Turns the enemy files in content/enemies into what the game needs. Numbers in them are untested guesses.
//
// Metres, degrees (XYZ Euler order), y up, facing +z, feet at y 0. pos is the part centre.
// cyl size is [top radius, bottom radius, height, sides]. A slab is a convex block given by its corners.

import { Box3, Euler, Matrix4, Quaternion, Vector3 } from "three";
import { scaledHex, shells, type HexDef, type Shell } from "./hexShield.ts";
import type { Box, Squad } from "./map.ts";
import type { EnemyKind } from "./config.ts";
import type { RigDef } from "./rig.ts";
import { ENEMY_COLORS, ENEMY_FILES } from "../content/index.ts";

type V3 = [number, number, number];
export type Tone = "shell" | "frame" | "plate" | "glow" | "moltCore" | "shield" | "shieldEdge";

/** Enemies keep the same colours in every theme. */
export const TONES = ENEMY_COLORS as Record<Tone, string>;

export interface Part {
  id: string;
  shape: "box" | "cyl" | "slab" | "ball";
  size: number[];
  /** A slab's matching [x, z] corners at its lower and upper end. */
  bottom?: [number, number][];
  top?: [number, number][];
  pos: V3;
  rot?: V3;
  color: Tone;
  /** The head is the only part that takes critical hits. */
  zone?: "head";
  /** A cylinder without end caps. */
  hollow?: boolean;
  /** Also build this part on the other side. */
  mirror?: boolean;
  /** Vanishes when the head is shot off. */
  molt?: "remove";
  /** The joint of the skeleton it hangs from. The mirrored side hangs from ".L" instead of ".R". */
  bone?: string;
  /** Swings about this point while walking. The mirrored side swings the other way. */
  swing?: { pivot: V3; amount: number };
  /** Turns about an upright axis all the time. */
  spin?: { pivot: V3; degPerSec: number };
  /** Only there from this phase of a boss fight, where 1 is the start. */
  phase?: number;
  /** Pitches about this point to follow the player. */
  aim?: Aim;
  /** Turns crimson before this kind of attack. Nothing else on the body does. */
  warn?: "attack" | "mortar" | "sweep" | "needles" | "rail" | "blade";
}

export interface Aim { pivot: V3; maxPitch: number }

/** A fluid arm for show, read by tentacles.mjs. */
export interface Tentacle {
  from: V3;
  dir: V3;
  hang: V3;
  bone?: string;
  len: number;
  r: [number, number];
  mirror?: boolean;
  wave?: number;
  when?: "broken" | "whole";
  phase?: number;
}

/** An attack up close. */
export interface Slash {
  damage: number; range: number; windup: number; cooldown: number;
  /** Whether it stuns the player, as set by STUN in config.ts. */
  stuns: boolean;
  /** Given for robots that strike as well as shoot. The others only strike once their head is gone. */
  weapon?: WeaponName;
  /** Seconds from the start of the swing until it lands, and how far to each side of its front it reaches, in radians. */
  lands?: number;
  arc?: number;
  /** How fast it steps in during the wind-up. */
  step?: number;
  moltCooldown?: number;
}

/** What a weapon is called in events, so each can sound different. */
export type WeaponName = "bolts" | "cannon" | "needles" | "rail" | "blade" | "seeker" | "smash";

export type Attack =
  | { kind: "burst"; count: number; spacing: number; damage: number; speed: number; splash: number; homing: number; windup: number; recover: number; cooldown: number; range: [number, number] }
  | { kind: "bolt"; damage: number; speed: number; splash: number; homing: number; windup: number; recover: number; cooldown: number; range: [number, number] }
  | { kind: "beam"; damage: number; windup: number; lock: number; follow: number; recover: number; cooldown: number; range: [number, number] };

/** A weapon with its own timer, used beside the main one. */
export type Extra = { muzzles: V3[]; bones: string[]; damage: number; windup: number; cooldown: number; range: [number, number]; fromPhase: number } & (
  /** Homing darts in a quick stream. `homing` is degrees a second. */
  | { name: "needles"; count: number; spacing: number; speed: number; homing: number }
  /** An instant beam. See `aimRail`. */
  | { name: "rail"; lock: number; follow: number }
);

/** What changes when a boss drops to a share of its health. */
export interface Phase {
  at: number;
  /** Enemies that come to help. */
  adds: Squad;
  shieldRefills: boolean;
  invulnerableFor: number;
  sweeps: boolean;
  headBreakable: boolean;
  /** Multiplies the wait between attacks. */
  cooldownScale: number;
}

export interface EnemyDef {
  name: string;
  hp: number;
  headHp: number;
  bodyMult: number;
  headMult: number;
  /** For every hit, once the head is gone. */
  headlessMult: number;
  walk: number;
  turn: number;
  moltSpeed: number;
  attack: Attack;
  /** What its main weapon is called. */
  weapon: WeaponName;
  extras: Extra[];
  slash: Slash | null;
  /** Also slashes with its head on, when the player is this close. */
  slashesAlways: boolean;
  /** Has no gun: runs at the player from the moment it appears, and jumps after them onto blocks. */
  leap: { range: number; up: number; crouch: number; cooldown: number } | null;
  /** A straight rush at the player from this far away, after a warning. It covers no more than `most` metres. */
  dash: { range: [number, number]; warn: number; speed: number; most: number; cooldown: [number, number] } | null;
  /** Jumps aside from shots: how likely after one that just missed, and after one that hit. */
  dodge: { distance: number; time: number; cooldown: number; chance: number; hitChance: number } | null;
  /** Arms on its back that fire mortars on their own timer, whatever the main gun is doing. */
  mortar: { muzzles: V3[]; bones: string[]; count: number; spacing: number; flight: number; radius: number; damage: number; windup: number; cooldown: number; range: [number, number] } | null;
  /** Stays where it was placed: never walks, falls or teleports. */
  fixed: boolean;
  /** What a fixed enemy does without its head: bolts at the last noise it heard, then a rest. */
  spray: { spacing: number; duration: number; rest: number; speed: number; damage: number } | null;
  /** Flies around the player and stops to fire. */
  fly: {
    speed: number; altitude: [number, number]; orbit: [number, number]; changeEvery: [number, number];
    dodge: { distance: number; time: number; cooldown: number };
  } | null;
  /** Floats up and down. */
  bob: { height: number; period: number } | null;
  /** After a shot it turns nearly invisible and walks to a new spot. */
  cloak: {
    fadeOut: number; fadeIn: number; maxTime: number; speed: number; relocate: [number, number]; leap: [number, number];
    opacity: number; eyeOpacity: number; hum: number; revealedFor: number;
    /** Goes behind cover after each shot and waits there for this many seconds, then comes out somewhere else. */
    wait?: [number, number];
  } | null;
  /** Walks up flat walls, clings there to fire and comes down again. Speed in metres a second, and how high it stops. */
  climb: {
    speed: number; height: [number, number]; fall: number;
    /** How far from the wall it stands before it climbs, how high its body rides, how much room its legs need to each side, and how far from the player the wall may be. */
    stand: number; body: number; margin: number; away: [number, number];
    /** Jumps at the player from the wall: how often it goes up one, how long it waits there, how far it jumps, and how long it gathers. */
    pounce: { chance: number; every: [number, number]; patience: number; range: [number, number]; warn: number;
      /** How often it runs back to a wall after a hit. */
      retreat: number } | null;
  } | null;
  /** How many shots it fires from one place before it moves on. */
  shotsPerSpot: number;
  /** Clear floor it needs around it when it appears. */
  room: number;
  /** The player can't walk closer to its centre than this. 0 for enemies you can brush past. */
  solid: number;
  /** The shield it can raise. */
  hex: HexDef | null;
  /** What that shield can take, or 0. */
  shieldHp: number;
  /** Bosses only: what happens as their health falls. */
  phases: Phase[];
  /** Beams that turn around the enemy just above the floor. Jump over them. */
  sweep: {
    from: V3; arms: number; thickness: number; reach: number; warning: number; turnDeg: number; duration: number;
    damage: number; hitsOncePer: number; cooldown: number;
    /** From this phase the beams turn back halfway. */
    reversesFrom: number;
  } | null;
  /** Glows for a moment after dying, then explodes. A radius of 0 only falls apart. */
  blast: { fuse: number; radius: number; damage: number } | null;
  height: number;
  halfWidth: number;
  muzzle: V3;
  /** Guns that take turns. */
  muzzles: V3[];
  /** The joint each gun hangs from. */
  muzzleBones: string[];
  rig: RigDef;
  /** How the gun follows the player up and down, or null for a level gun. */
  gunAim: Aim | null;
  tentacles: Tentacle[];
  score: number;
  parts: Part[];
}

export type EnemyFiles = typeof ENEMY_FILES;
const range = (r: number[]) => r as [number, number];

type NeedlesData = { count: number; spacing: number; speed: number; damagePct: number; homing: number; windup: number; cooldown: number; range: number[]; muzzles: number[][]; bones: string[] };
const needles = (n: NeedlesData): Extra => ({
  name: "needles", muzzles: n.muzzles as V3[], bones: n.bones, count: n.count, spacing: n.spacing, speed: n.speed, damage: n.damagePct,
  homing: n.homing, windup: n.windup, cooldown: n.cooldown, range: n.range as [number, number], fromPhase: 1,
});

type MeleeData = {
  weapon: string; damagePct: number; range: number; arcDeg: number; windup: number; lands: number; step: number; cooldown: number; brokenCooldown: number; stuns?: boolean;
  giant?: { windup: number; lands: number; cooldown: number };
};
/** The blow of an enemy that also shoots. It keeps it without its head. */
const blow = (m: MeleeData): Slash => ({
  weapon: m.weapon as WeaponName, damage: m.damagePct, range: m.range, windup: m.windup, cooldown: m.cooldown, stuns: !!m.stuns,
  lands: m.lands, arc: (m.arcDeg * Math.PI) / 180, step: m.step, moltCooldown: m.brokenCooldown,
});

/** What most enemies don't have. */
const plain = {
  hex: null, shieldHp: 0, weapon: "bolts" as WeaponName, extras: [] as Extra[], blast: null, spray: null, mortar: null, fly: null, bob: null, cloak: null, climb: null, shotsPerSpot: 1,
  slash: null, slashesAlways: false, leap: null, dash: null, dodge: null, fixed: false, room: 1.25, solid: 0,
  phases: [] as Phase[], sweep: null,
};

/** The measured size of a design. */
const body = (d: { height: number; halfWidth: number; muzzle: number[]; parts: unknown; tentacles: unknown; rig: unknown; muzzleBones?: string[] }) => ({
  height: d.height, halfWidth: d.halfWidth, muzzle: d.muzzle as V3, muzzles: [d.muzzle as V3], parts: d.parts as Part[],
  gunAim: (d.parts as Part[]).find((p) => p.aim)?.aim ?? null, tentacles: d.tentacles as Tentacle[],
  rig: d.rig as RigDef, muzzleBones: d.muzzleBones ?? ["hull"],
});

/** The fields every walking design states in the same way. */
const base = (d: EnemyFiles["vector"] | EnemyFiles["rusher"] | EnemyFiles["tangent"] | EnemyFiles["axiom"]) => ({
  ...plain,
  name: d.name,
  hp: d.hp,
  headHp: d.headHp,
  bodyMult: d.mult.body,
  headMult: d.mult.head,
  headlessMult: d.mult.headless,
  walk: d.walk,
  turn: d.turn,
  score: d.score,
  moltSpeed: d.brokenSpeed,
  slash: "melee" in d ? blow(d.melee) : { damage: d.broken.damagePct, range: d.broken.range, windup: d.broken.windup, cooldown: d.broken.cooldown, stuns: "stuns" in d.broken },
  ...body(d),
});

function scaledRig(rig: RigDef, k: number): RigDef {
  return {
    ...rig, hip: rig.hip && rig.hip * k, foot: rig.foot && rig.foot * k,
    joints: Object.fromEntries(Object.entries(rig.joints).map(([n, [parent, x, y, z]]) => [n, [parent, x * k, y * k, z * k]])),
    hinges: rig.hinges && Object.fromEntries(Object.entries(rig.hinges).map(([n, h]) => [n, { ...h, at: h.at.map((v) => v * k) as V3 }])),
  };
}

/** The same design at another size. */
function scaled(def: EnemyDef, k: number): EnemyDef {
  const v = (p: V3): V3 => [p[0] * k, p[1] * k, p[2] * k];
  const flat = (c?: [number, number][]) => c?.map(([x, z]): [number, number] => [x * k, z * k]);
  return {
    ...def, height: def.height * k, halfWidth: def.halfWidth * k, muzzle: v(def.muzzle), muzzles: def.muzzles.map(v), room: def.room * k,
    rig: scaledRig(def.rig, k),
    mortar: def.mortar && { ...def.mortar, muzzles: def.mortar.muzzles.map(v) },
    hex: def.hex && scaledHex(def.hex, k), extras: def.extras.map((x) => ({ ...x, muzzles: x.muzzles.map(v) })),
    slash: def.slash && { ...def.slash, range: def.slash.range * k },
    parts: def.parts.map((p) => ({
      // A cylinder's fourth number is how many sides it has.
      ...p, size: p.size.map((n, i) => (p.shape === "cyl" && i === 3 ? n : n * k)), pos: v(p.pos), bottom: flat(p.bottom), top: flat(p.top),
      swing: p.swing && { ...p.swing, pivot: v(p.swing.pivot) }, spin: p.spin && { ...p.spin, pivot: v(p.spin.pivot) },
      aim: p.aim && { ...p.aim, pivot: v(p.aim.pivot) },
    })),
    gunAim: def.gunAim && { ...def.gunAim, pivot: v(def.gunAim.pivot) },
    tentacles: def.tentacles.map((t) => ({ ...t, from: v(t.from), len: t.len * k, r: [t.r[0] * k, t.r[1] * k] as [number, number] })),
  };
}

const calm = { shieldRefills: false, invulnerableFor: 0, sweeps: false, headBreakable: false, cooldownScale: 1 };

/** Every enemy, from the files of the seven designs. */
export function readEnemies({ locus, vector, rusher, secant, axiom, tangent, torusBoss: torus }: EnemyFiles): Record<EnemyKind, EnemyDef> {
  const { giant } = axiom;
  const all: Record<Exclude<EnemyKind, "giant">, EnemyDef> = {
    trooper: {
      ...base(vector),
      attack: {
        kind: "burst", count: vector.attack.count, spacing: vector.attack.spacing, damage: vector.attack.damagePct, splash: 0, homing: vector.attack.homing,
        speed: vector.attack.speed, windup: vector.attack.windup, recover: vector.attack.recover, cooldown: vector.attack.cooldown, range: range(vector.attack.range),
      },
    },
    rusher: {
      ...base(rusher), slashesAlways: true, weapon: "blade", leap: rusher.leap, climb: {
        ...rusher.climb, height: rusher.climb.height as [number, number], away: rusher.climb.away as [number, number],
        pounce: { ...rusher.climb, every: rusher.climb.every as [number, number], range: rusher.climb.leap as [number, number] },
      }, dodge: rusher.dodge,
      dash: { ...rusher.dash, range: rusher.dash.range as [number, number], cooldown: rusher.dash.cooldown as [number, number] },
      // It never gets to use this: no distance is inside the range.
      attack: { kind: "bolt", damage: 0, speed: 1, splash: 0, homing: 0, windup: 1, recover: 0, cooldown: 0, range: [Infinity, 0] },
    },
    drone: {
      ...plain, ...body(locus), name: locus.name, hp: locus.hp, headHp: Infinity,
      bodyMult: locus.mult.body, headMult: locus.mult.head, headlessMult: locus.mult.body,
      walk: 0, moltSpeed: 0, turn: locus.turn, score: locus.score,
      fly: {
        speed: locus.fly, altitude: locus.altitude as [number, number], orbit: locus.drone.orbit.radius as [number, number],
        changeEvery: locus.drone.orbit.changeEvery as [number, number], dodge: locus.drone.dodge,
      },
      bob: locus.drone.bob,
      attack: {
        kind: "burst", count: locus.attack.count, spacing: locus.attack.spacing, damage: locus.attack.damagePct, splash: 0, homing: locus.attack.homing,
        speed: locus.attack.speed, windup: locus.attack.windup, recover: locus.attack.recover, cooldown: locus.attack.cooldown, range: range(locus.attack.range),
      },
    },
    lurker: {
      ...plain, ...body(secant), name: secant.name, hp: secant.hp, headHp: Infinity, bodyMult: secant.mult.body, headMult: secant.mult.head, headlessMult: secant.mult.body,
      walk: secant.walk, moltSpeed: 0, turn: secant.turn, score: secant.score, weapon: "seeker", shotsPerSpot: secant.attack.shotsPerSpot,
      climb: { ...secant.climb, height: secant.climb.height as [number, number], away: secant.climb.away as [number, number], pounce: null },
      cloak: {
        ...secant.cloak, relocate: secant.cloak.relocate as [number, number], wait: secant.cloak.wait as [number, number], leap: [0, 0], hum: secant.cloak.hum.radius,
      },
      attack: {
        kind: "bolt", damage: secant.attack.damagePct, speed: secant.attack.speed, splash: 0, homing: secant.attack.homing,
        windup: secant.attack.windup, recover: secant.attack.recover, cooldown: secant.attack.cooldown, range: range(secant.attack.range),
      },
    },
    sniper: {
      ...base(tangent), slashesAlways: true, weapon: "rail", hex: tangent.hexShield as HexDef, shieldHp: tangent.hexShield.hp, extras: [needles(tangent.needles)],
      cloak: {
        fadeOut: tangent.cloak.fadeOut, fadeIn: tangent.cloak.fadeIn, maxTime: tangent.cloak.maxTime, speed: tangent.cloak.speed,
        relocate: tangent.cloak.relocate as [number, number], leap: tangent.cloak.leap as [number, number], opacity: tangent.cloak.opacity, eyeOpacity: tangent.cloak.eyeOpacity,
        hum: tangent.cloak.hum.radius, revealedFor: tangent.cloak.revealedFor,
      },
      attack: {
        kind: "beam", damage: tangent.attack.damagePct, windup: tangent.attack.track, lock: tangent.attack.lock, follow: tangent.attack.follow,
        recover: tangent.attack.recover, cooldown: tangent.attack.cooldown, range: range(tangent.attack.range),
      },
    },
    brute: {
      ...base(axiom), muzzles: axiom.muzzles as V3[], slashesAlways: true,
      weapon: "cannon", hex: axiom.hexShield as HexDef, shieldHp: axiom.hexShield.hp, extras: [needles(axiom.needles)],
      mortar: {
        muzzles: axiom.launcherMuzzles as V3[], bones: axiom.mortarBones, count: axiom.backArms.count, spacing: axiom.backArms.spacing, flight: axiom.backArms.flight, radius: axiom.backArms.radius, damage: axiom.backArms.damagePct,
        windup: axiom.backArms.windup, cooldown: axiom.backArms.cooldown, range: axiom.backArms.range as [number, number],
      },
      attack: {
        kind: "bolt", damage: axiom.attack.damagePct, speed: axiom.attack.speed, splash: axiom.attack.splash, homing: axiom.attack.homing,
        windup: axiom.attack.windup, recover: axiom.attack.recover, cooldown: axiom.attack.cooldown, range: range(axiom.attack.range),
      },
    },
    torus: {
      ...plain, ...body({ ...torus, muzzle: torus.muzzles[0] }), muzzles: torus.muzzles as V3[], name: torus.name, hp: torus.hp, headHp: torus.headHp,
      bodyMult: torus.mult.body, headMult: torus.mult.head, headlessMult: torus.mult.headless,
      walk: 0, moltSpeed: 0, fixed: true, room: torus.room, solid: torus.solidRadius, turn: (torus.turnDegPerSec * Math.PI) / 180,
      bob: torus.bob, score: torus.score,
      weapon: "cannon", hex: torus.hexShield as unknown as HexDef, shieldHp: torus.hexShield.hp,
      extras: [needles(torus.needles as NeedlesData), {
        name: "rail", muzzles: (torus.rail as unknown as { muzzles: V3[] }).muzzles, bones: torus.rail.bones, damage: torus.rail.damagePct, windup: torus.rail.track, lock: torus.rail.lock,
        follow: torus.rail.follow, cooldown: torus.rail.cooldown, range: torus.rail.range as [number, number], fromPhase: torus.rail.fromPhase,
      }],
      blast: { fuse: torus.onDeath.fuse, radius: torus.onDeath.radius, damage: torus.onDeath.damagePct },
      spray: {
        spacing: torus.broken.spacing, duration: torus.broken.duration, rest: torus.broken.rest,
        speed: torus.broken.speed, damage: torus.broken.damagePct,
      },
      phases: torus.phases.slice(1).map((p) => ({
        at: p.fromHpPct / 100, adds: p.adds ?? {}, shieldRefills: !!p.shieldRefills, invulnerableFor: p.invulnerableFor ?? 0,
        sweeps: !!p.sweeps, headBreakable: !!p.headBreakable, cooldownScale: p.cooldownScale ?? 1,
      })),
      mortar: {
        muzzles: torus.mortarMuzzles as V3[], bones: torus.mortarBones, count: torus.mortar.count, spacing: torus.mortar.spacing, flight: torus.mortar.flight, radius: torus.mortar.radius,
        damage: torus.mortar.damagePct, windup: torus.mortar.windup, cooldown: torus.mortar.cooldown, range: range(torus.mortar.range),
      },
      sweep: {
        from: torus.sweepFrom as V3, arms: torus.sweep.arms, thickness: torus.sweep.thickness, reach: torus.sweep.reach, warning: torus.sweep.warning,
        turnDeg: torus.sweep.turnDeg, duration: torus.sweep.duration, damage: torus.sweep.damagePct, hitsOncePer: torus.sweep.hitsOncePer,
        cooldown: torus.sweep.cooldown, reversesFrom: torus.sweep.reversesFrom,
      },
      attack: {
        kind: "burst", count: torus.attack.count, spacing: torus.attack.spacing, damage: torus.attack.damagePct, splash: torus.attack.splash, homing: torus.attack.homing,
        speed: torus.attack.speed, windup: torus.attack.windup, recover: torus.attack.recover, cooldown: torus.attack.cooldown, range: range(torus.attack.range),
      },
    },
  };

  const { brute } = all, big = scaled({ ...brute, tentacles: [...brute.tentacles, ...(giant.tentacles as unknown as Tentacle[])] }, giant.scale);
  return {
    ...all,
    // The mid boss.
    giant: {
      ...big, name: giant.name, hp: giant.hp, headHp: giant.headHp, solid: giant.solid, score: giant.score,
      hex: { ...big.hex!, hp: giant.shieldHp, hurt: giant.shieldHurt, energyShots: giant.energyShots }, shieldHp: giant.shieldHp,
      extras: big.extras.map((x) => (x.name === "needles" ? { ...x, count: giant.needles } : x)),
      slash: { ...big.slash!, ...axiom.melee.giant },
      phases: giant.adds.map(({ atHpPct, ...adds }) => ({ ...calm, at: atHpPct / 100, adds: adds as Squad })),
    },
  };
}

export const ENEMIES = readEnemies(ENEMY_FILES);

export interface BuiltPart extends Part {
  rot: V3;
  /** 1 on the side as written, -1 on the mirrored side. */
  side: 1 | -1;
  /** Bounds in the enemy's own space, used as the hit box. */
  bounds: Box;
  /** Turns the enemy's space into the part's own, for shapes that need an exact test. */
  toLocal: Matrix4;
}

const flip = (v: V3): V3 => [-v[0], v[1], v[2]];

/** Adds mirrored parts and measures every part. */
export function build(def: EnemyDef): BuiltPart[] {
  const sides = def.parts.flatMap((p): Omit<BuiltPart, "bounds" | "toLocal">[] => {
    const rot = p.rot ?? [0, 0, 0];
    const right = { ...p, rot, side: 1 as const };
    if (!p.mirror) return [right];
    return [right, {
      ...p, side: -1 as const, bone: p.bone?.replace(/\.R$/, ".L"), pos: flip(p.pos), rot: [rot[0], -rot[1], -rot[2]],
      swing: p.swing && { ...p.swing, pivot: flip(p.swing.pivot) },
    }];
  });
  return sides.map((p) => {
    const [w, h, d] = p.shape !== "cyl" ? p.size : [2 * Math.max(p.size[0], p.size[1]), p.size[2], 2 * Math.max(p.size[0], p.size[1])];
    const box = new Box3(new Vector3(-w / 2, -h / 2, -d / 2), new Vector3(w / 2, h / 2, d / 2));
    const r = p.rot.map((a) => (a * Math.PI) / 180);
    const matrix = new Matrix4().compose(new Vector3(...p.pos), new Quaternion().setFromEuler(new Euler(r[0], r[1], r[2])), new Vector3(1, 1, 1));
    box.applyMatrix4(matrix);
    const { min, max } = box;
    return { ...p, toLocal: matrix.invert(), bounds: { minX: min.x, minY: min.y, minZ: min.z, maxX: max.x, maxY: max.y, maxZ: max.z } };
  });
}

export const BUILT = Object.fromEntries(
  Object.entries(ENEMIES).map(([kind, def]) => [kind, build(def)]),
) as Record<EnemyKind, BuiltPart[]>;

/** The hexagons of each kind's shield. */
export const SHELLS = Object.fromEntries(Object.entries(ENEMIES).map(([kind, def]) => [kind, def.hex ? shells(def.hex) : []])) as Record<EnemyKind, Shell[]>;
