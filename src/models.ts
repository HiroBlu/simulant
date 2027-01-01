// Turns the enemy files in content/enemies into what the game needs. Numbers in them are untested guesses.
//
// Metres, degrees (XYZ Euler order), y up, facing +z, feet at y 0. pos is the part centre.
// cyl size is [top radius, bottom radius, height, sides], and ring size is [radius, height, thickness, sides].
// A slab is a convex block given by its corners. A plate is one of the armor plates in armor.ts, as wide, thick and long as its size.

import { sheets, type PlateName } from "./armor.ts";
import { Box3, Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { Behaviours } from "./behaviours/index.ts";
import type { Extra } from "./behaviours/sideGuns.ts";
import { FACTIONS, type Tone, type Voice } from "./factions.ts";
import { scaledHex, scaledVisor, shells, visorShell, type Shell } from "./hexShield.ts";
import type { Box } from "./map.ts";
import type { EnemyKind } from "./config.ts";
import type { Clips, ENEMY_MOMENTS } from "./clips.ts";
import type { RigDef } from "./rig.ts";
import type { Slot } from "./weapons.ts";
import { ENEMY_FILES } from "../content/index.ts";

export type V3 = [number, number, number];

export interface Part {
  id: string;
  shape: "box" | "cyl" | "slab" | "ball" | "ring" | "plate";
  /** Which armor plate. */
  plate?: PlateName;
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
  /** Only for show: shots go through it, as through an antenna or a rotor. */
  ghost?: boolean;
  /** Also build this part on the other side. */
  mirror?: boolean;
  /** Vanishes when the head is shot off. */
  molt?: "remove";
  /** What it breaks off with when the enemy falls apart, where its bone doesn't tell. The mirrored side of "fin.R" is "fin.L". */
  piece?: string;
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
  warn?: "attack" | "mortar" | "pulse" | "needles" | "rail" | "blade";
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

/** What a weapon is called in events, so each can sound different. */
export type WeaponName = "bolts" | "cannon" | "needles" | "rail" | "blade" | "seeker" | "smash";

/** What every enemy has. What it can do is up to its behaviours, whose numbers are in here under their names. */
interface Body {
  id: EnemyKind;
  name: string;
  /** Its colours and usual sounds, by the name of a file in content/factions. */
  faction: string;
  hp: number;
  /** Damage to the head until it comes off. Without this it never does. */
  headHp: number;
  /** How much a hit counts on the body, on the head, and anywhere once the head is gone. */
  mult: { body: number; head: number; headless: number };
  score: number;
  /** The share of the ultimate that a kill fills. */
  ultimate: number;
  /** The chance of each box or orb it leaves behind. */
  drops: Partial<Record<Slot | "regen", number>>;
  /** Metres a second, also once the head is gone, and radians a second. */
  walk: number;
  brokenSpeed: number;
  turn: number;
  height: number;
  halfWidth: number;
  /** Clear floor it needs around it when it appears. */
  room: number;
  /** How quickly it gets to its pace and stops. Heavy ones take longer. 10 is at once. */
  grip: number;
  /** Modules that hold it up with rings of light below them: their joint, their radius and where they are. */
  lift?: { bone: string; r: number; at: [number, number, number][] };
  /** The player can't walk closer to its centre than this. 0 for enemies you can brush past. */
  solid: number;
  /** Floats up and down. */
  bob?: { height: number; period: number };
  /** Glows for a moment after dying, then explodes. A radius of 0 only falls apart. */
  blast?: { fuse: number; radius: number; damage: number };
  /** Guns that take turns, and the joint each hangs from. */
  muzzles: V3[];
  muzzleBones: string[];
  /** Which places of an area it appears at, and how many seconds that takes. */
  appears: { where: "ground" | "air" | "perch" | "hidden"; time: number };
  voice: Voice;
  rig: RigDef;
  /** Keyframes on top of how the rig moves, for each moment that has some. */
  clips?: Clips<keyof typeof ENEMY_MOMENTS>;
  parts: Part[];
  tentacles: Tentacle[];
}

export interface EnemyDef extends Body, Behaviours {
  /** How the gun follows the player up and down, for guns that do. */
  gunAim?: Aim;
}

/** What is written in a file. One that is based on another only says what differs. */
interface EnemyFile extends Partial<Omit<Body, "id">> {
  id: string;
  basedOn?: string;
  /** How much bigger than the one it is based on. The numbers in this file are not multiplied. */
  scale?: number;
  behaviours?: object;
  moreTentacles?: Tentacle[];
}

const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** One object over another, however deep. Lists are replaced as a whole. */
function over<T>(under: T, top: unknown): T {
  if (!plain(under) || !plain(top)) return top as T;
  const out: Record<string, unknown> = { ...under };
  for (const [k, v] of Object.entries(top)) out[k] = k in under ? over(under[k], v) : v;
  return out as T;
}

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
    ...def, height: def.height * k, halfWidth: def.halfWidth * k, muzzles: def.muzzles.map(v), room: def.room * k,
    rig: scaledRig(def.rig, k),
    clips: def.clips && Object.fromEntries(Object.entries(def.clips).map(([m, c]) => [m, { ...c, tracks: Object.fromEntries(Object.entries(c.tracks).map(([t, keys]) => [t, keys.map((key) => ({ ...key, ...(key.move && { move: v(key.move) }) }))])) }])),
    mortar: def.mortar && { ...def.mortar, muzzles: def.mortar.muzzles.map(v) },
    hex: def.hex && scaledHex(def.hex, k), visor: def.visor && scaledVisor(def.visor, k), dash: def.dash && { ...def.dash, bash: def.dash.bash && { ...def.dash.bash, reach: def.dash.bash.reach * k } }, extras: def.extras?.map((x) => ({ ...x, muzzles: x.muzzles.map(v) })),
    slash: def.slash && { ...def.slash, range: def.slash.range * k },
    parts: def.parts.map((p) => ({
      // A cylinder's fourth number is how many sides it has.
      ...p, size: p.size.map((n, i) => ((p.shape === "cyl" || p.shape === "ring") && i === 3 ? n : n * k)), pos: v(p.pos), bottom: flat(p.bottom), top: flat(p.top),
      swing: p.swing && { ...p.swing, pivot: v(p.swing.pivot) }, spin: p.spin && { ...p.spin, pivot: v(p.spin.pivot) },
      aim: p.aim && { ...p.aim, pivot: v(p.aim.pivot) },
    })),
    gunAim: def.gunAim && { ...def.gunAim, pivot: v(def.gunAim.pivot) },
    tentacles: def.tentacles.map((t) => ({ ...t, from: v(t.from), len: t.len * k, r: [t.r[0] * k, t.r[1] * k] as [number, number] })),
  };
}

type ExtraFiles = Record<Extra["name"], object>;
const extras = (list: ExtraFiles) => Object.entries(list).map(([name, x]) => ({ name, ...x }) as Extra);

/** Every enemy, from its file. */
export function readEnemies(files: Record<string, EnemyFile>): Record<EnemyKind, EnemyDef> {
  const read = (file: EnemyFile): EnemyDef => {
    const { basedOn, scale = 1, behaviours = {}, moreTentacles = [], ...own } = file;
    if (!basedOn) {
      const { extras: x, ...does } = behaviours as { extras?: ExtraFiles }, voice = over(FACTIONS[own.faction!].voice, own.voice ?? {});
      return { headHp: Infinity, room: 1.25, solid: 0, grip: 10, ...own, ...does, ...(x && { extras: extras(x) }), voice, gunAim: own.parts!.find((p) => p.aim)?.aim } as EnemyDef;
    }
    const base = read(files[basedOn]), { extras: more, ...does } = behaviours as { extras?: ExtraFiles };
    const big = scaled({ ...base, tentacles: [...base.tentacles, ...moreTentacles] }, scale), def = over(over(big, own), does);
    if (more) def.extras = [...(def.extras ?? []).map((x) => over(x, more[x.name] ?? {})), ...extras(more).filter((x) => !def.extras?.some((o) => o.name === x.name))];
    return def;
  };
  return Object.fromEntries(Object.entries(files).map(([id, f]) => [id, read(f)]));
}

export const ENEMIES = readEnemies(ENEMY_FILES as unknown as Record<string, EnemyFile>);
/** Reads every enemy again, after the editor has changed a file. */
export function rereadEnemies(files: object) {
  for (const [kind, def] of Object.entries(readEnemies(files as Record<string, EnemyFile>))) {
    ENEMIES[kind] = def;
    BUILT[kind] = build(def);
    SHELLS[kind] = def.hex ? shells(def.hex) : [];
    VISORS[kind] = def.visor && visorShell(def.visor);
  }
}
/** The colours of an enemy, which are those of its faction. They stay the same in every theme. */
export const tonesOf = (kind: EnemyKind, faction = ENEMIES[kind].faction) => FACTIONS[faction].colors;

export interface BuiltPart extends Part {
  /** The part in the file it was made from. A plate becomes several slabs. */
  from: string;
  rot: V3;
  /** 1 on the side as written, -1 on the mirrored side. */
  side: 1 | -1;
  /** Bounds in the enemy's own space, used as the hit box. */
  bounds: Box;
  /** Turns the enemy's space into the part's own, for shapes that need an exact test. */
  toLocal: Matrix4;
}

const flip = (v: V3): V3 => [-v[0], v[1], v[2]];

/** The slabs of a plate, each where it belongs. Other parts stay as they are. */
const flat = (p: Part): (Part & { from: string })[] => (p.shape !== "plate" ? [{ ...p, from: p.id }] : sheets(p).map(({ id, up, part }) => {
  const r = (p.rot ?? [0, 0, 0]).map((a) => (a * Math.PI) / 180), at = new Vector3(0, up, 0).applyEuler(new Euler(r[0], r[1], r[2]));
  return { ...part, id, from: p.id, pos: [p.pos[0] + at.x, p.pos[1] + at.y, p.pos[2] + at.z] };
}));

/** Width, height and depth of a part around its own middle. */
export function extent({ shape, size: [a, b, c] }: Part): V3 {
  if (shape === "ring") return [2 * a, b, 2 * a];
  return shape === "cyl" ? [2 * Math.max(a, b), c, 2 * Math.max(a, b)] : [a, b, c];
}

/** Adds mirrored parts and measures every part. */
export function build(def: EnemyDef): BuiltPart[] {
  const sides = def.parts.flatMap(flat).flatMap((p): Omit<BuiltPart, "bounds" | "toLocal">[] => {
    const rot = p.rot ?? [0, 0, 0];
    const right = { ...p, rot, side: 1 as const };
    if (!p.mirror) return [right];
    return [right, {
      ...p, side: -1 as const, bone: p.bone?.replace(/\.R$/, ".L"), pos: flip(p.pos), rot: [rot[0], -rot[1], -rot[2]],
      swing: p.swing && { ...p.swing, pivot: flip(p.swing.pivot) }, spin: p.spin && { pivot: flip(p.spin.pivot), degPerSec: -p.spin.degPerSec },
    }];
  });
  return sides.map((p) => {
    const [w, h, d] = extent(p);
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

/** The small pane over the cameras of those that have one. */
export const VISORS: Record<EnemyKind, Shell | undefined> = Object.fromEntries(Object.entries(ENEMIES).map(([kind, def]) => [kind, def.visor && visorShell(def.visor)]));
