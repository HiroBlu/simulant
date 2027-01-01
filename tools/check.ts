import { HUMS, OBJECT_CLASSES } from "../src/objects.ts";
import { expand } from "../src/variants.ts";
import { PLATE_NAMES } from "../src/armor.ts";
import { PIECE_TYPES } from "../src/shapes.ts";
import { SURFACES } from "../src/surfaces.ts";

// Finds what is wrong in the asset files: a sound that does not exist, a part on an unknown bone, a number in the wrong unit.
// The editor runs this before it saves, `npm test` and the build run it too, and the dev server shows it on the page.

export interface Content { weapons: Record<string, any>; enemies: Record<string, any>; factions: Record<string, any>; objects: Record<string, any>; maps: Record<string, any>; sounds: Record<string, any>; player: any; abilities: any }

export const TONES = ["shell", "gray", "dark", "ink", "trim", "glow", "cell"];
export const GROUPS = ["body", "slide", "lid", "mag", "rotor"];
export const SETS = ["energy", "ballistic"], ROUNDS = ["rocket", "slug"], CASINGS = ["pistol", "rifle", "shell", "large"];
export const ROLES = ["base", "mid", "deep", "mullion", "glass", "green", "leafA", "leafB", "leafC", "door", "water"];
export const OBJECT_TONES = [...ROLES, "thickGlass", "energy", "falls", "mist"];
export const CLASSES: readonly string[] = OBJECT_CLASSES;
export const ENEMY_TONES = ["shell", "frame", "plate", "glow", "lens", "moltCore", "shield", "shieldEdge"];
// The names in src/fire/index.ts and src/behaviours/index.ts. This file can't read those, because it also has to work while content/index.ts is out of date.
export const FIRE_MODES = ["repeat", "charge", "spin"], SHOTS = ["ray", "bullet", "shell"];
export const BEHAVIOURS = ["phases", "stand", "teleport", "prowl", "leap", "climb", "dash", "slash", "mortar", "attack", "extras", "dodge", "fly", "cloak", "hex", "visor", "pulse"];
// From src/clips.ts.
export const MOMENTS_OF = { gun: ["idle", "run", "shot", "reload", "draw"], hands: ["idle", "run", "grenade", "melee"], enemy: ["idle", "run", "aim", "shot", "blow", "stunned"], object: ["idle", "open"] };
export const TARGETS_OF = { gun: ["all", "gun", "slide", "lid", "mag", "right", "left"], hands: ["all", "right", "left"] };
export const EASES = ["smooth", "linear", "in", "out"];
export const PLACES = ["ground", "air", "perch", "hidden"];
export const MOMENTS = ["loop", "step", "awake", "aim", "shot", "spray", "lobAim", "lob", "blowAim", "blow", "blowHit", "smash", "leap", "land", "charge", "dodge", "molt", "writhe", "hexUp", "stunned", "fuse", "death", "breaks"];
export const SCENES = ["field", "desert", "reactor", "chamber", "jungle", "under", "spire", "summit", "arctic", "ice", "servers"];
export const STEPS = ["open", "magOut", "magIn", "shell", "close", "rack"];
const HEX = /^#[0-9a-fA-F]{6}$/;

/** What is wrong with one file. Every message starts with the file and the place in it. */
class Report {
  readonly problems: string[] = [];
  private file: string;
  private sounds: Set<string>;
  constructor(file: string, all: Content) {
    this.file = file;
    this.sounds = new Set(Object.values(all.sounds).flatMap((f) => Object.keys(f.sounds ?? {})));
  }

  say(where: string, what: string) { this.problems.push(`content/${this.file}: ${where} ${what}`); }

  number(where: string, v: unknown, min = -Infinity, max = Infinity, unit = "") {
    if (typeof v !== "number" || !Number.isFinite(v)) this.say(where, `should be a number, but it is ${JSON.stringify(v)}`);
    else if (v < min || v > max) this.say(where, `is ${v}, and should be ${min === -Infinity ? `at most ${max}` : max === Infinity ? `at least ${min}` : `from ${min} to ${max}`}${unit && ` ${unit}`}`);
  }

  point(where: string, v: unknown, size = 3, far = Infinity) {
    if (!Array.isArray(v) || v.length !== size) this.say(where, `should be ${size} numbers, but it is ${JSON.stringify(v)}`);
    else v.forEach((n, i) => this.number(`${where}[${i}]`, n, -far, far, "metres"));
  }

  one(where: string, v: unknown, of: readonly string[], what: string) {
    if (!of.includes(v as string)) this.say(where, `is ${JSON.stringify(v)}, which is not ${what}. There is ${of.join(", ")}`);
  }

  sound(where: string, id: unknown) { if (!this.sounds.has(id as string)) this.say(where, `names the sound ${JSON.stringify(id)}, which does not exist`); }

  unique(where: string, list: { id?: string }[]) {
    const seen = new Set<string>();
    for (const [i, { id }] of list.entries()) {
      if (typeof id !== "string" || !id) this.say(`${where}[${i}]`, "has no id");
      else if (seen.has(id)) this.say(`${where} "${id}"`, "is there twice. Every id must be different");
      seen.add(id!);
    }
  }

  /** Any number, however deep, that JSON could not hold, such as an empty field in the editor. */
  gaps(where: string, v: unknown, allowed: RegExp) {
    if (v === null) { if (!allowed.test(where)) this.say(where, "is empty"); } else if (typeof v === "object") {
      for (const [k, x] of Object.entries(v!)) this.gaps(where ? `${where}.${k}` : k, x, allowed);
    }
  }
}

/** Keyframes: `targets` is what they can move here. */
function clips(r: Report, all: any, moments: readonly string[], targets: readonly string[], far = 20) {
  for (const [moment, c] of Object.entries<any>(all ?? {})) {
    r.one("clips", moment, moments, "a moment that can have keyframes");
    r.number(`clips.${moment}.length`, c.length, 0.02, 60, "seconds");
    for (const [target, keys] of Object.entries<any>(c.tracks ?? {})) {
      const at = `clips.${moment}.${target}`;
      r.one(at, target, targets, "something it can move");
      let last = -1;
      keys.forEach((k: any, i: number) => {
        r.number(`${at}[${i}] at`, k.at, 0, c.length, "seconds");
        if (k.at <= last) r.say(`${at}[${i}] at`, "must come after the key before it");
        last = k.at;
        if (k.move) r.point(`${at}[${i}] move`, k.move, 3, far);
        if (k.turn) r.point(`${at}[${i}] turn`, k.turn);
        if (k.size) { if (far > 20) r.point(`${at}[${i}] size`, k.size); else r.say(`${at}[${i}] size`, "only works for objects of a map"); }
        if (k.ease) r.one(`${at}[${i}] ease`, k.ease, EASES, "a way to get there");
      });
    }
  }
}

function pieces(r: Report, parts: any[], groups: string[], tones = TONES, far = 5) {
  r.unique("parts", parts);
  for (const p of parts) {
    const at = `part "${p.id}":`;
    if (!PIECE_TYPES.includes(p.type)) { r.one(`${at} type`, p.type, PIECE_TYPES, "a shape"); continue; }
    if (p.group !== undefined) r.one(`${at} group`, p.group, groups, "a moving part");
    if (p.color !== undefined) { if (!HEX.test(p.color)) r.say(`${at} color`, `is ${JSON.stringify(p.color)}, and should look like #57f2af`); } else r.one(`${at} tone`, p.tone, tones, "a colour of the theme");
    r.point(`${at} pos`, p.pos, 3, far);
    if (p.rot) { r.point(`${at} rot`, p.rot); if (p.rot.some((a: number) => Math.abs(a) > 6.3)) r.say(`${at} rot`, "is in radians, so it can't be more than 6.3"); }
    if (p.scale) { r.point(`${at} scale`, p.scale); if (p.scale.some((s: number) => s <= 0)) r.say(`${at} scale`, "must be above 0"); }
    if (p.opacity !== undefined) r.number(`${at} opacity`, p.opacity, 0, 1);
    if (p.lit !== undefined && (typeof p.lit !== "boolean" || !p.color)) r.say(`${at} lit`, "must be yes or no, and needs a colour");
    if (p.pulse !== undefined) { r.number(`${at} pulse`, p.pulse, 0); if (p.group && p.group !== "body") r.say(`${at} pulse`, "only works on the body"); }
    const sizes = { tube: ["radiusBottom", "radiusTop", "height"], dart: ["length", "width", "height"], plate: ["depth"], bar: ["thick"], taper: ["height"], hoop: ["around", "thick"] }[p.type as string] ?? [];
    for (const k of sizes) r.number(`${at} ${k}`, p[k], 0, far, "metres");
    if (p.type === "taper") for (const k of ["foot", "head"]) r.point(`${at} ${k}`, p[k], 2, far);
    if (p.type === "tube" && !(p.segments === undefined || (Number.isInteger(p.segments) && p.segments >= 3))) r.say(`${at} segments`, "must be a whole number from 3");
    if (p.type === "bar") { r.point(`${at} from`, p.from); r.point(`${at} to`, p.to); }
    if (p.type === "plate" && !(p.points?.length >= 3)) r.say(at, "needs at least 3 points");
    if (p.type === "block" && !(p.bottom?.length >= 3 && p.bottom.length === p.top?.length)) r.say(at, "needs as many corners at the top as at the bottom, and at least 3");
  }
}

function weapon(r: Report, w: any) {
  r.one("slot", w.slot, ["primary", "secondary", "heavy"], "a slot");
  if (w.set !== undefined) r.one("set", w.set, SETS, "a set of guns");
  const s = w.stats ?? {};
  r.one("fire.mode", w.fire?.mode, FIRE_MODES, "a way of firing");
  r.one("fire.shot", w.fire?.shot, SHOTS, "something a gun can fire");
  if (w.fire?.mode === "charge") r.number("stats.charge", s.charge, 0.02, 5, "seconds");
  if (s.shieldShots !== undefined) r.number("stats.shieldShots", s.shieldShots, 1, 100, "bullets");
  if (w.fire?.mode === "spin") { r.number("stats.spin.time", s.spin?.time, 0.05, 5, "seconds"); r.number("stats.spin.slow", s.spin?.slow, 1, 20, "times"); }
  if (w.fire?.shot === "bullet") { r.number("stats.bullet.speed", s.bullet?.speed, 20, 2000, "metres a second"); r.number("stats.bullet.gravity", s.bullet?.gravity, 0, 100); }
  if (w.fire?.shot === "shell") for (const k of ["speed", "radius", "fuse"]) r.number(`stats.shell.${k}`, s.shell?.[k], 0.05);
  r.number("stats.interval", s.interval, 0.02, 5, "seconds between shots");
  for (const k of ["damage", "far", "spread", "bloom", "aimSpread", "kick", "shove"]) r.number(`stats.${k}`, s[k], 0);
  for (const k of ["pellets", "burst", "magazine", "reserve"]) { r.number(`stats.${k}`, s[k], k === "reserve" ? 0 : 1); if (!Number.isInteger(s[k])) r.say(`stats.${k}`, "must be a whole number"); }
  for (const [k, most] of [["burstGap", 2], ["reload", 15], ["aimTime", 3], ["draw", 3]] as const) r.number(`stats.${k}`, s[k], 0, most, "seconds");
  r.number("stats.zoom", s.zoom, 1, 12, "times");
  r.point("stats.range", s.range, 2);
  if (s.range?.[0] > s.range?.[1]) r.say("stats.range", "must go from near to far");

  const { sounds = {}, scope, look = {} } = w;
  r.sound("sounds.fire", sounds.fire);
  if (sounds.handling !== undefined) r.number("sounds.handling", sounds.handling, 0.5, 2);
  for (const k of ["swap", "blast"]) if (sounds[k]) r.sound(`sounds.${k}`, sounds[k]);
  let last = 0;
  if (!Array.isArray(s.steps) || !s.steps.length) r.say("stats.steps", "needs at least one step of the reload");
  else for (const [step, at] of s.steps) {
    r.one("stats.steps", step, STEPS, "a step of a reload");
    r.number(`stats.steps: ${step}`, at, last, s.reload, "seconds, in order and before the reload ends");
    r.sound(`stats.steps: ${step}`, `${sounds.reload}_${step}`);
    last = at;
  }
  if (s.perShell) r.sound("stats.perShell", `${sounds.reload}_shell`);
  if (scope) {
    r.one("scope.shape", scope.shape, ["circle", "rect"], "a scope");
    r.number("scope.opacity", scope.opacity, 0, 1);
    if (scope.shape === "rect") for (const k of ["width", "height"]) r.number(`scope.${k}`, scope[k], 5, 100, "percent of the screen");
  }
  if (look.trail) r.one("look.trail", look.trail, ["rail"], "a trail");
  if (look.round) r.one("look.round", look.round, ROUNDS, "a round");
  if (look.casing) r.one("look.casing", look.casing, CASINGS, "an empty case");
  for (const k of ["muzzle", "vent", "right", "left"]) r.point(k, w[k], 3, 5);
  for (const k of ["counter", "reserve"]) { r.point(`${k}.at`, w[k]?.at, 3, 5); r.number(`${k}.width`, w[k]?.width, 0.005, 1, "metres"); }
  r.number("sight", w.sight, -1, 1, "metres");
  r.number("near", w.near, 0.05, 2, "metres");
  r.point("tilt.move", w.tilt?.move);
  clips(r, w.clips, MOMENTS_OF.gun, TARGETS_OF.gun);
  pieces(r, w.parts ?? [], GROUPS);
  if (!w.parts?.some((p: any) => p.pulse !== undefined)) r.say("parts", "need at least one with a pulse, which lights up with a shot");
}

export const WAVES = ["fold", "sync", "glass", "bell", "pulse", "reese", "bit", "vox", "saw"], NOISES = ["white", "pink", "dust"], CHANNELS = ["ambience", "movement", "weapons", "rest"];
/** The shapes a value can follow, and how many numbers each has. */
export const CURVES: Record<string, number> = { drop: 3, glide: 3, line: 3, rise: 3, wobble: 4, beat: 4 };

function sounds(r: Report, f: any) {
  r.one("channel", f.channel, CHANNELS, "a volume slider");
  for (const [id, s] of Object.entries<any>(f.sounds ?? {})) {
    if (!/^[a-z][A-Za-z0-9_]*$/.test(id)) r.say(`sound "${id}"`, "must start with a small letter and have only letters, numbers and _");
    r.number(`${id}: level`, s.level, -60, -6, "dB");
    r.number(`${id}: seed`, s.seed, 0);
    if (s.takes !== undefined && !(Number.isInteger(s.takes) && s.takes >= 1 && s.takes <= 12)) r.say(`${id}: takes`, "must be a whole number from 1 to 12");
    if (s.channel) r.one(`${id}: channel`, s.channel, CHANNELS, "a volume slider");
    if (s.loop !== undefined) r.number(`${id}: loop`, s.loop, 0.5, 30, "seconds");
    for (const [i, t] of (s.recorded ?? []).entries()) { r.number(`${id}: recorded[${i}] start`, t[0], 0); r.number(`${id}: recorded[${i}] length`, t[1], 0.02, 10, "seconds"); }
    if (!s.layers?.length) { r.say(`sound "${id}"`, "needs at least one layer"); continue; }
    s.layers.forEach((l: any, i: number) => {
      const at = `${id}: layer ${i + 1}${l.name ? ` "${l.name}"` : ""}`;
      const curve = (what: string, c: any, low: number, high: number, unit: string) => {
        if (c === undefined) return;
        if (!Array.isArray(c)) return r.number(`${at} ${what}`, c, low, high, unit);
        r.one(`${at} ${what}`, c[0], Object.keys(CURVES), "a shape");
        if (c.length - 1 !== CURVES[c[0]]) return r.say(`${at} ${what}`, `needs ${CURVES[c[0]]} numbers after "${c[0]}"`);
        c.slice(1).forEach((n: unknown) => r.number(`${at} ${what}`, n));
        if (["drop", "glide", "line", "rise"].includes(c[0])) { r.number(`${at} ${what} time`, c[3], 0.0005, 60, "seconds"); if (c[0] === "glide" && (c[1] <= 0 || c[2] <= 0)) r.say(`${at} ${what}`, "can only glide between numbers above 0"); }
      };
      if (l.wave !== undefined) r.one(`${at} wave`, l.wave, WAVES, "a wave");
      if (l.noise !== undefined) r.one(`${at} noise`, l.noise, NOISES, "a noise");
      if (!l.wave && !l.noise && !l.modes?.length && !l.pulse) r.say(at, "makes no sound: give it a wave, a noise, ringing or a push");
      r.number(`${at} gain`, l.gain, 0, 4);
      r.number(`${at} d`, l.d, 0.0005, 20, "seconds");
      for (const k of ["at", "a", "h"]) if (l[k] !== undefined) r.number(`${at} ${k}`, l[k], 0, 20, "seconds");
      if (l.unison !== undefined) r.number(`${at} unison`, l.unison, 1, 9);
      curve("pitch", l.pitch, 5, 20000, "Hz");
      curve("morph", l.morph, 0, 1, "");
      if (l.filter) { r.one(`${at} filter`, l.filter[0], ["low", "band", "high"], "a filter"); curve("filter", l.filter[1], 10, 20000, "Hz"); if (l.filter[2] !== undefined) r.number(`${at} filter q`, l.filter[2], 0.1, 30); }
      if (l.comb) { curve("comb", l.comb.hz, 11, 20000, "Hz"); r.number(`${at} comb feedback`, l.comb.feedback, 0, 0.97); }
      if (l.am) { curve("am", l.am[0], 0, 400, "times a second"); r.number(`${at} am depth`, l.am[1], 0, 1); }
      if (l.rough) { r.number(`${at} rough`, l.rough[0], 0.5, 2000); r.number(`${at} rough depth`, l.rough[1], 0, 1); }
      for (const [k, v] of Object.entries(l.vary ?? {})) r.number(`${at} vary.${k}`, v, 0, 0.6);
    });
  }
}

function voice(r: Report, v: any, complete: boolean) {
  for (const [moment, c] of Object.entries<any>(v ?? {})) {
    if (moment === "silent") continue;
    r.one("voice", moment, MOMENTS, "a moment that has a sound");
    if (c === null) continue;
    if (c.sound !== undefined || complete) r.sound(`voice.${moment}`, c.sound);
    for (const [k, low, high] of [["gain", 0, 5], ["rate", 0.2, 4], ["every", 0.2, 20], ["near", 0, 100]] as const) if (c[k] !== undefined) r.number(`voice.${moment}.${k}`, c[k], low, high);
  }
}

function faction(r: Report, f: any) {
  for (const t of ENEMY_TONES) if (!HEX.test(f.colors?.[t])) r.say(`colors.${t}`, `is ${JSON.stringify(f.colors?.[t])}, and should look like #57f2af`);
  if (f.colors?.tentacle !== undefined && !HEX.test(f.colors.tentacle)) r.say("colors.tentacle", `is ${JSON.stringify(f.colors.tentacle)}, and should look like #57f2af`);
  voice(r, f.voice, true);
}

function enemy(r: Report, e: any, all: Content) {
  const kinds = Object.keys(all.enemies), base = e.basedOn === undefined ? undefined : all.enemies[e.basedOn];
  if (e.basedOn !== undefined) {
    r.one("basedOn", e.basedOn, kinds.filter((k) => k !== e.id && !all.enemies[k].basedOn), "an enemy with a body of its own");
    r.number("scale", e.scale ?? 1, 0.1, 10, "times");
  }
  r.one("faction", e.faction, Object.keys(all.factions), "a faction");
  for (const [k, low] of [["hp", 0.01], ["height", 0.01], ["halfWidth", 0.01], ["score", 0], ["turn", 0], ["walk", 0], ["brokenSpeed", 0], ["ultimate", 0]] as const) if (!base || e[k] !== undefined) r.number(k, e[k], low);
  if (e.headHp !== undefined) r.number("headHp", e.headHp, 1);
  for (const [k, n] of Object.entries(e.drops ?? {})) { r.one("drops", k, ["primary", "secondary", "heavy", "regen"], "something to leave behind"); r.number(`drops.${k}`, n, 0, 1, "where 1 is always"); }
  if (!base || e.appears?.where !== undefined) r.one("appears.where", e.appears?.where, PLACES, "a place");
  if (!base || e.appears?.time !== undefined) r.number("appears.time", e.appears?.time, 0.1, 20, "seconds");
  voice(r, e.voice, false);
  for (const [name, d] of Object.entries<any>(e.behaviours ?? {})) {
    r.one("behaviours", name, BEHAVIOURS, "a behaviour");
    if (name === "phases") d.forEach((p: any, i: number) => {
      r.number(`phases[${i}].at`, p.at, 0, 1, "of its health");
      for (const [k, n] of Object.entries(p.adds ?? {})) { r.one(`phases[${i}].adds`, k, kinds, "an enemy"); r.number(`phases[${i}].adds.${k}`, n, 0, 50); }
    });
  }
  // One that is based on another shares its body.
  const body = base ?? e, joints = body.rig?.joints ?? {}, bones = [...Object.keys(joints), ...Object.keys(body.rig?.hinges ?? {})];
  const walk = (o: any, where: string) => {
    for (const [k, v] of Object.entries<any>(o)) {
      if (k === "parts" || k === "rig") continue;
      const at = where ? `${where}.${k}` : k;
      if (/bones$/i.test(k) && Array.isArray(v)) v.forEach((b) => r.one(at, b, bones, "a bone of this enemy"));
      else if (k === "bone") r.one(at, v, bones, "a bone of this enemy");
      else if (k === "damage") r.number(at, v, 0, 200, "of your 100 health");
      else if (v && typeof v === "object") walk(v, at);
    }
  };
  walk({ ...e, clips: undefined }, "");
  clips(r, e.clips, MOMENTS_OF.enemy, ["all", ...bones]);
  if (base) return;
  if (e.muzzles?.length !== e.muzzleBones?.length) r.say("muzzles", "need a bone for each");
  for (const [name, [parent]] of Object.entries<any>(joints)) if (parent !== null) r.one(`rig.joints.${name}`, parent, bones, "a bone");
  const parts = e.parts ?? [];
  r.unique("parts", parts);
  if (!parts.some((p: any) => p.zone === "head")) r.say("parts", 'need at least one with the zone "head"');
  const sizes: Record<string, number> = { box: 3, slab: 3, ball: 3, cyl: 4, ring: 4, plate: 3 };
  for (const p of parts) {
    const at = `part "${p.id}":`;
    r.one(`${at} shape`, p.shape, Object.keys(sizes), "a shape");
    r.point(`${at} pos`, p.pos, 3, 60);
    if (p.rot) r.point(`${at} rot`, p.rot);
    if (sizes[p.shape]) { r.point(`${at} size`, p.size, sizes[p.shape]); if (p.size?.some((n: number) => n < 0)) r.say(`${at} size`, "can't be below 0"); }
    if (p.shape === "slab" && !(p.bottom?.length >= 3 && p.bottom.length === p.top?.length)) r.say(at, "needs as many corners at the top as at the bottom");
    if (p.shape === "plate") r.one(`${at} plate`, p.plate, PLATE_NAMES, "an armor plate");
    r.one(`${at} color`, p.color, ENEMY_TONES, "a colour of its faction");
    r.one(`${at} bone`, p.bone, bones, "a bone of this enemy");
    if (p.mirror && /\.R$/.test(p.bone ?? "")) r.one(`${at} the bone of its mirror image`, p.bone.replace(/\.R$/, ".L"), bones, "a bone of this enemy");
  }
}

function object(r: Report, o: any) {
  const joints = o.joints ?? {}, names = Object.keys(joints), FAR = 300;
  r.one("class", o.class, CLASSES, "a class of objects");
  if (!Array.isArray(o.parts) || !Array.isArray(o.solids)) return r.say("parts and solids", "should be lists");
  if (o.grid !== undefined) r.number("grid", o.grid, 0.1, 50, "metres");
  pieces(r, o.parts, names, OBJECT_TONES, FAR);
  r.unique("solids", o.solids);
  for (const s of o.solids) {
    const at = `solid "${s.id}":`;
    r.point(`${at} pos`, s.pos, 3, FAR);
    r.point(`${at} size`, s.size, 3, FAR);
    if (s.size?.some((v: number) => v <= 0)) r.say(`${at} size`, "must be above 0");
    if (s.surface !== undefined) r.one(`${at} surface`, s.surface, ROLES, "a surface");
    if (s.steps !== undefined) r.one(`${at} steps`, s.steps, [...SURFACES], "a kind of ground");
    if (s.group !== undefined) r.one(`${at} group`, s.group, names, "a joint of this object");
    if (s.group && s.gate) r.say(at, "can open or move, but not both");
    if (s.run && (s.group || s.gate)) r.say(at, "can't be for wall runs, because it moves");
  }
  const gates = o.solids.filter((s: any) => s.gate).length;
  if (gates > 1) r.say("solids", "can have only one that opens");
  if (gates && !o.clips?.open) r.say("clips", "needs an animation for Open, because one of its solid boxes opens");
  for (const [name, j] of Object.entries<any>(joints)) {
    const at = `joint "${name}":`;
    if (name === "all" || !/^[A-Za-z]/.test(name)) r.say(at, "needs another name");
    r.point(`${at} at`, j.at, 3, FAR);
    if (j.axis !== undefined) r.one(`${at} axis`, j.axis, ["x", "y", "z"], "an axis");
    if (j.hum !== undefined) r.one(`${at} hum`, j.hum, HUMS, "a hum");
    for (const k of ["spin", "sway", "reach"]) if (j[k] !== undefined) r.number(`${at} ${k}`, j[k]);
    if (j.aimed !== undefined && typeof j.aimed !== "boolean") r.say(`${at} aimed`, "must be yes or no");
    if (j.parent !== undefined) r.one(`${at} parent`, j.parent, names, "a joint of this object");
    for (let p = j.parent, n = 0; p; p = joints[p]?.parent) if (p === name || n++ > names.length) { r.say(`${at} parent`, "leads back to itself"); break; }
  }
  r.unique("grass", o.grass ?? []);
  for (const g of o.grass ?? []) { r.point(`grass "${g.id}": pos`, g.pos, 3, FAR); r.point(`grass "${g.id}": size`, g.size, 2, FAR); }
  clips(r, o.clips, MOMENTS_OF.object, ["all", ...names], FAR);
}

function map(r: Report, m: any, all: Content) {
  const kinds = Object.keys(all.enemies);
  for (const k of ["x", "y", "z", "yaw"]) r.number(`spawn.${k}`, m.spawn?.[k]);
  for (const k of ["platforms", "checkpoints", "gates", "areas"]) if (m[k]) r.unique(k, m[k]);
  for (const k of ["platforms", "checkpoints", "areas", "objects", "blocks", "grass", "climbDrones"]) if (!Array.isArray(m[k])) return r.say(k, "is missing");
  if (!m.platforms.length || !m.checkpoints.length) r.say("platforms and checkpoints", "need at least one each");
  for (const [i, b] of m.blocks.entries()) {
    const at = `blocks[${i}] ${b.id ?? ""}:`;
    for (const k of ["x", "y", "z"]) r.number(`${at} ${k}`, b[k]);
    for (const k of ["w", "h", "d"]) r.number(`${at} ${k}`, b[k], 0.001, 2000, "metres");
  }
  for (const [i, b] of m.blocks.entries()) {
    r.one(`blocks[${i}] ${b.id ?? ""}: role`, b.role, ROLES, "a surface");
    if (b.steps !== undefined) r.one(`blocks[${i}] ${b.id ?? ""}: steps`, b.steps, [...SURFACES], "a kind of ground");
    if (b.color !== undefined && !/^#[0-9a-f]{6}$/i.test(b.color)) r.say(`blocks[${i}] ${b.id ?? ""}: color`, "must be a colour");
  }
  const carriers = new Set(Object.values(all.objects).filter((o) => whole(o, all)?.solids?.some((x: any) => x.group)).map((o) => o.id));
  const runs = new Set(Object.values(all.objects).filter((o) => whole(o, all)?.solids?.some((x: any) => x.run)).map((o) => o.id));
  const doors = new Set(Object.values(all.objects).filter((o) => whole(o, all)?.solids?.some((x: any) => x.gate)).map((o) => o.id)), gates: string[] = [];
  for (const [i, o] of m.objects.entries()) {
    const at = `objects[${i}] ${o.id ?? o.object}:`;
    if (!all.objects[o.object]) { r.say(`${at} object`, `is ${JSON.stringify(o.object)}, which does not exist in content/objects`); continue; }
    for (const k of ["x", "y", "z"]) r.number(`${at} ${k}`, o[k]);
    if (o.rot) r.point(`${at} rot`, o.rot);
    if (o.scale) { r.point(`${at} scale`, o.scale); if (o.scale.some((v: number) => v <= 0)) r.say(`${at} scale`, "must be above 0"); }
    if (o.speed !== undefined) r.number(`${at} speed`, o.speed);
    if (o.ahead !== undefined) r.number(`${at} ahead`, o.ahead);
    if (o.plate !== undefined && typeof o.plate !== "boolean") r.say(`${at} plate`, "should be true or false");
    if (carriers.has(o.object) && o.rot && (o.rot[0] || o.rot[2] || o.rot[1] % 90)) r.say(`${at} rot`, "must be a quarter turn, because it carries the player");
    if (runs.has(o.object) && o.rot && (o.rot[0] || o.rot[2] || o.rot[1] % 90)) r.say(`${at} rot`, "must be a quarter turn, because the player runs along it");
    if (!doors.has(o.object)) continue;
    if (!o.id) r.say(at, "opens and closes, so it needs an id");
    else if (gates.includes(o.id)) r.say(at, "has the same id as another door");
    if (o.rot && (o.rot[0] || o.rot[2] || o.rot[1] % 90)) r.say(`${at} rot`, "must be a quarter turn, because it opens and closes");
    gates.push(o.id);
  }
  const decks = m.platforms.map((p: any) => p.id), stops = m.checkpoints.map((c: any) => c.id);
  const squad = (at: string, s: any) => { for (const [k, n] of Object.entries(s)) { r.one(at, k, kinds, "an enemy"); r.number(`${at}.${k}`, n, 0, 50); } };
  for (const a of m.areas) {
    const at = `area "${a.id}":`;
    for (const k of ["shuts", "opens", "lets"]) for (const g of a[k] ?? []) r.one(`${at} ${k}`, g, gates, "a gate");
    if (!m.test) r.one(`${at} its checkpoint`, a.id, stops, "a checkpoint");
    if (!(a.bounds?.x0 < a.bounds?.x1 && a.bounds?.z0 < a.bounds?.z1)) r.say(`${at} bounds`, "must go from low to high");
    a.waves?.forEach((w: any, i: number) => squad(`${at} waves[${i}]`, w));
    a.pressure?.backups.forEach((w: any, i: number) => squad(`${at} backups[${i}]`, w));
    if (a.boss) r.one(`${at} boss`, a.boss.base, kinds, "an enemy");
    if (a.scene) r.one(`${at} scene`, a.scene, SCENES, "a scene with sounds");
    if (a.under) r.sound(`${at} under`, a.under);
    if (a.bomb) {
      r.point(`${at} bomb.at`, a.bomb.at);
      for (const k of ["reach", "plant", "fuse", "every", "most", "blast"]) r.number(`${at} bomb.${k}`, a.bomb[k], 0.1);
      r.number(`${at} bomb.hurts`, a.bomb.hurts, 0, 100, "percent");
      if (a.bomb.kind !== undefined) r.one(`${at} bomb.kind`, a.bomb.kind, ["bomb", "meltdown"], "a countdown kind");
      if (a.bomb.paced !== undefined && typeof a.bomb.paced !== "boolean") r.say(`${at} bomb.paced`, "should be true or false");
    }
    if (a.laser) {
      r.point(`${at} laser.at`, a.laser.at);
      r.point(`${at} laser.vantage`, a.laser.vantage);
      for (const k of ["reach", "capture", "every", "most"]) r.number(`${at} laser.${k}`, a.laser[k], 0.1);
      r.number(`${at} laser.goal`, a.laser.goal, 0.05, 1, "share of targets");
      r.one(`${at} laser.target`, a.laser.target, Object.keys(all.objects), "an object");
      for (const g of a.laser.barriers ?? []) r.one(`${at} laser.barriers`, g, gates, "a gate");
      if (a.laser.barrierHp !== undefined) r.number(`${at} laser.barrierHp`, a.laser.barrierHp, 10);
      if (a.laser.barrierRecharge !== undefined) r.number(`${at} laser.barrierRecharge`, a.laser.barrierRecharge, 1);
      if (a.laser.defenseRange !== undefined) r.number(`${at} laser.defenseRange`, a.laser.defenseRange, 10);
    }
    if (a.ports) {
      for (const k of ["width", "height", "hp", "every"]) r.number(`${at} ports.${k}`, a.ports[k], 0.1);
      for (const p of a.ports.at ?? []) r.point(`${at} ports.at`, p);
      if (!a.ports.at?.length || !a.ports.pattern?.length || a.ports.pattern.flat().some((i: number) => !a.ports.at[i])) r.say(`${at} ports.pattern`, "needs steps with the numbers of covers that exist");
    }
    if (a.racks) {
      if (a.racks.lampColor !== undefined && !/^#[0-9a-f]{6}$/i.test(a.racks.lampColor)) r.say(`${at} racks.lampColor`, "must be a colour");
      r.one(`${at} racks.object`, a.racks.object, Object.keys(all.objects), "an object");
      for (const k of ["hp", "every", "most"]) r.number(`${at} racks.${k}`, a.racks[k], 1);
      if (a.racks.share !== undefined) r.number(`${at} racks.share`, a.racks.share, 0.05, 1, "share of them");
      for (const also of a.racks.also ?? []) {
        r.number(`${at} racks.also "${also.name}" hp`, also.hp, 1);
        for (const o of also.objects ?? []) r.one(`${at} racks.also "${also.name}"`, o, Object.keys(all.objects), "an object");
        if (!also.objects && !m.shelves?.length) r.say(`${at} racks.also "${also.name}"`, "needs objects, or shelves with robots");
      }
      for (const k of ["lamps", "vents"]) for (const s of a.racks[k] ?? []) for (const v of s) r.number(`${at} racks.${k}`, v);
    }
    if (!a.ground?.length) r.say(at, "needs at least one place on the ground where enemies appear");
  }
  if (m.course) {
    r.number("course.below", m.course.below);
    for (const c of m.checkpoints) r.one(`checkpoint "${c.id}"`, c.id, decks, "a floor, which a course needs for every checkpoint");
  }
  for (const [i, s] of (m.signs ?? []).entries()) {
    if (typeof s.text !== "string" || !s.text) r.say(`signs[${i}] text`, "is missing");
    for (const k of ["x", "y", "z"]) r.number(`signs[${i}] ${k}`, s[k]);
    r.number(`signs[${i}] size`, s.size, 0.1, 20, "metres");
    if (s.turn !== undefined) r.number(`signs[${i}] turn`, s.turn);
  }
  for (const s of m.shelves ?? []) {
    for (const k of ["x", "y", "z0", "z1", "nx"]) r.number(`shelves.${k}`, s[k]);
    if (!s.levels?.length || !s.posts?.length) r.say("shelves", "need levels and posts");
    for (const b of s.bots ?? []) if (b.in === undefined && b.out === undefined) r.say("shelves.bots", "need a box where glass comes in or goes out");
  }
  if (m.hexRoom) for (const k of ["x", "y", "z", "r", "wall", "top", "cap", "size"]) r.number(`hexRoom.${k}`, m.hexRoom[k]);
  if (m.playArea) {
    for (const k of ["x0", "x1", "z0", "z1"]) r.number(`playArea.${k}`, m.playArea[k]);
    if (!(m.playArea.x0 < m.playArea.x1 && m.playArea.z0 < m.playArea.z1)) r.say("playArea", "must go from low to high");
    r.number("playArea.countdown", m.playArea.countdown, 0.5, 60, "seconds");
  }
  for (const [k, v] of Object.entries(m.light ?? {})) if (k === "cave") for (const e of ["x0", "x1", "z0", "z1", "ambient"]) r.number(`light.cave.${e}`, (v as any)?.[e]); else if (k === "rooms") for (const room of v as any[]) for (const e of ["x0", "x1", "z0", "z1"]) r.number(`light.rooms.${e}`, room?.[e]); else if (k === "accent") { for (const e of ["trim", "lamp", "glow"]) if (!/^#[0-9a-f]{6}$/i.test((v as any)?.[e])) r.say(`light.accent.${e}`, "must be a colour"); } else if (k === "overcast") { if (typeof v !== "boolean") r.say("light.overcast", "must be yes or no"); } else if (["sun", "sky", "haze", "mountain", "ground", "rock"].includes(k)) { if (!HEX.test(v as string)) r.say(`light.${k}`, `is ${JSON.stringify(v)}, and should look like #57f2af`); } else r.number(`light.${k}`, v, 0);
  if (m.faction !== undefined) r.one("faction", m.faction, Object.keys(all.factions), "a faction");
  if (!m.test && !m.areas.length) r.say("areas", "need at least one, or the map can't be won");
  for (const c of m.climbDrones) { r.one("climbDrones", c.on, decks, "a platform"); if (c.kind) r.one("climbDrones", c.kind, kinds, "an enemy"); for (const w of c.walls ?? []) for (const k of ["x", "z", "nx", "nz", "w", "y0", "y1"]) r.number(`climbDrones walls ${k}`, w[k]); }
}

function player(r: Report, p: any) {
  for (const k of ["health", "shield", "ultimate"]) for (const [n, most] of [["x", 300], ["y", 600], ["w", 300], ["h", 600]] as const) r.number(`display.${k}.${n}`, p.display?.[k]?.[n], 0, most, "on the 300 by 600 display");
  for (const k of ["dash", "grenade", "melee"]) for (const [n, most] of [["x", 300], ["y", 600], ["size", 300]] as const) r.number(`display.${k}.${n}`, p.display?.[k]?.[n], 0, most, "on the 300 by 600 display");
  for (const [k, v] of [...Object.entries<any>(p.display ?? {}).filter(([k]) => k !== "plate"), ["crosshair", p.crosshair]]) if (!HEX.test(v?.color)) r.say(`${k} color`, `is ${JSON.stringify(v?.color)}, and should look like #57f2af`);
  r.number("crosshair.scale", p.crosshair?.scale, 0.1, 5, "times");
  r.point("arm.wrist", p.arm?.wrist, 3, 1);
  r.point("arm.mount.pos", p.arm?.mount?.pos, 3, 1);
  r.point("arm.mount.rot", p.arm?.mount?.rot);
  r.number("arm.mount.scale", p.arm?.mount?.scale, 0.1, 5, "times");
  clips(r, p.clips, MOMENTS_OF.hands, TARGETS_OF.hands);
  pieces(r, p.parts ?? [], ["body", "arm"]);
}

function abilities(r: Report, { id: _, name: __, ...all }: any) {
  for (const [id, a] of Object.entries<any>(all)) {
    if (!a.name || !a.action) r.say(`${id}.name and action`, "are missing");
    if (!Array.isArray(a.keys) || a.keys.length !== 2) r.say(`${id}.keys`, "should be two keys. The second can be empty");
    for (const k of ["use", "burst", "ready", "wait"]) r.sound(`${id}.sounds.${k}`, a.sounds?.[k]);
    for (const [k, n] of Object.entries(a.numbers ?? {})) r.number(`${id}.numbers.${k}`, n, 0);
  }
}

/** An object with what it takes from the one it is based on, or null when that can't be found. */
export function whole(o: any, all: Content): any { try { return expand(o, all.objects); } catch { return null; } }

/** Checks one file, given as its path in content/. */
export function checkFile(path: string, asset: any, all: Content): string[] {
  const r = new Report(path, all), [folder, file] = path.split("/");
  try {
    if (folder === "objects") asset = expand(asset, all.objects);
    r.gaps("", asset, /^rig\.joints\.[^.]+\.0$|^voice\.[a-zA-Z]+$/);
    if (file && asset.id !== file.slice(0, -5)) r.say("id", `is "${asset.id}", but the file is called ${file}`);
    if (file) r.number("order", asset.order);
    if (file && !asset.name) r.say("name", "is missing");
    ({ weapons: weapon, enemies: enemy, factions: faction, objects: object, maps: map, sounds: sounds } as Record<string, (r: Report, a: any, all: Content) => void>)[folder]?.(r, asset, all);
    if (folder === "player.json") player(r, asset);
    if (folder === "abilities.json") abilities(r, asset);
  } catch (error) {
    r.say("this file", `is missing something the game needs (${(error as Error).message})`);
  }
  return r.problems;
}

export function check(content: Content): string[] {
  const { weapons, enemies, factions, objects, maps, sounds, player: arm, abilities } = content, out: string[] = [];
  for (const [folder, assets] of Object.entries({ weapons, enemies, factions, objects, maps, sounds })) for (const [id, a] of Object.entries(assets)) out.push(...checkFile(`${folder}/${id}.json`, a, content));
  out.push(...checkFile("player.json", arm, content), ...checkFile("abilities.json", abilities, content));
  for (const slot of ["primary", "secondary", "heavy"]) if (!Object.values(weapons).some((w) => w.slot === slot)) out.push(`content/weapons: there is no ${slot} weapon`);
  const heard = new Map<string, string>();
  for (const f of Object.values(sounds)) for (const id of Object.keys(f.sounds ?? {})) {
    if (heard.has(id)) out.push(`content/sounds/${f.id}.json: the sound "${id}" is also in ${heard.get(id)}.json. Every sound needs a name of its own`);
    heard.set(id, f.id);
  }
  if (!Object.values(maps).some((m) => !m.test)) out.push("content/maps: there is no map to publish");
  return out;
}
