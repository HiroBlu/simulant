import { FIRE_MODES, SHOTS } from "../src/fire/index.ts";
import { FORMATIONS } from "../src/formations.ts";
import { PIECE_TYPES } from "../src/shapes.ts";
import { BANK } from "../src/sound/bank.ts";

// Finds what is wrong in the asset files: a sound that does not exist, a part on an unknown bone, a number in the wrong unit.
// The editor runs this before it saves, `npm test` and the build run it too, and the dev server shows it on the page.

export interface Content { weapons: Record<string, any>; enemies: Record<string, any>; maps: Record<string, any>; player: any; abilities: any; colors: any }

const TONES = ["shell", "gray", "dark", "ink", "trim", "glow", "cell"];
const GROUPS = ["body", "slide", "lid", "mag"];
const ROLES = ["base", "mid", "deep", "mullion", "glass", "green", "leafA", "leafB", "leafC", "door"];
const DESIGNS = ["vector", "rusher", "locus", "secant", "axiom", "tangent"];
const KINDS: Record<string, string> = { locus: "drone", vector: "trooper", rusher: "rusher", secant: "lurker", tangent: "sniper", axiom: "brute", torusBoss: "torus" };
const STEPS = ["open", "magOut", "magIn", "shell", "close", "rack"];
const HEX = /^#[0-9a-fA-F]{6}$/;

/** What is wrong with one file. Every message starts with the file and the place in it. */
class Report {
  readonly problems: string[] = [];
  private file: string;
  constructor(file: string) { this.file = file; }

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

  sound(where: string, id: unknown) { if (!(typeof id === "string" && id in BANK)) this.say(where, `names the sound ${JSON.stringify(id)}, which does not exist`); }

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

function pieces(r: Report, parts: any[], groups: string[]) {
  r.unique("parts", parts);
  for (const p of parts) {
    const at = `part "${p.id}":`;
    if (!PIECE_TYPES.includes(p.type)) { r.one(`${at} type`, p.type, PIECE_TYPES, "a shape"); continue; }
    if (p.group !== undefined) r.one(`${at} group`, p.group, groups, "a moving part");
    if (p.color !== undefined) { if (!HEX.test(p.color)) r.say(`${at} color`, `is ${JSON.stringify(p.color)}, and should look like #57f2af`); } else r.one(`${at} tone`, p.tone, TONES, "a colour of the theme");
    r.point(`${at} pos`, p.pos, 3, 5);
    if (p.rot) { r.point(`${at} rot`, p.rot); if (p.rot.some((a: number) => Math.abs(a) > 6.3)) r.say(`${at} rot`, "is in radians, so it can't be more than 6.3"); }
    if (p.scale) { r.point(`${at} scale`, p.scale); if (p.scale.some((s: number) => s <= 0)) r.say(`${at} scale`, "must be above 0"); }
    if (p.opacity !== undefined) r.number(`${at} opacity`, p.opacity, 0, 1);
    if (p.pulse !== undefined) { r.number(`${at} pulse`, p.pulse, 0); if (p.group && p.group !== "body") r.say(`${at} pulse`, "only works on the body"); }
    const sizes = { tube: ["radiusBottom", "radiusTop", "height"], dart: ["length", "width", "height"], plate: ["depth"], bar: ["thick"] }[p.type as string] ?? [];
    for (const k of sizes) r.number(`${at} ${k}`, p[k], 0, 5, "metres");
    if (p.type === "tube" && !(p.segments === undefined || (Number.isInteger(p.segments) && p.segments >= 3))) r.say(`${at} segments`, "must be a whole number from 3");
    if (p.type === "bar") { r.point(`${at} from`, p.from); r.point(`${at} to`, p.to); }
    if (p.type === "plate" && !(p.points?.length >= 3)) r.say(at, "needs at least 3 points");
    if (p.type === "block" && !(p.bottom?.length >= 3 && p.bottom.length === p.top?.length)) r.say(at, "needs as many corners at the top as at the bottom, and at least 3");
  }
}

function weapon(r: Report, w: any) {
  r.one("slot", w.slot, ["primary", "secondary", "heavy"], "a slot");
  const s = w.stats ?? {};
  r.one("fire.mode", w.fire?.mode, Object.keys(FIRE_MODES), "a way of firing");
  r.one("fire.shot", w.fire?.shot, Object.keys(SHOTS), "something a gun can fire");
  if (w.fire?.mode === "charge") r.number("stats.charge", s.charge, 0.02, 5, "seconds");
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
  if (look.round) r.one("look.round", look.round, ["rocket"], "a round");
  for (const k of ["muzzle", "vent", "right", "left"]) r.point(k, w[k], 3, 5);
  for (const k of ["counter", "reserve"]) { r.point(`${k}.at`, w[k]?.at, 3, 5); r.number(`${k}.width`, w[k]?.width, 0.005, 1, "metres"); }
  r.number("sight", w.sight, -1, 1, "metres");
  r.number("near", w.near, 0.05, 2, "metres");
  r.point("tilt.move", w.tilt?.move);
  pieces(r, w.parts ?? [], GROUPS);
  if (!w.parts?.some((p: any) => p.pulse !== undefined)) r.say("parts", "need at least one with a pulse, which lights up with a shot");
}

function enemy(r: Report, e: any, colors: any) {
  const known = KINDS[e.id];
  if (!known) return r.say("id", `is "${e.id}", and the game has no behaviour for that enemy yet. There is ${Object.keys(KINDS).join(", ")}`);
  if (e.kind !== known) r.say("kind", `must be "${known}"`);
  for (const k of ["hp", "height", "halfWidth"]) r.number(k, e[k], 0.01);
  if (e.headHp !== undefined) r.number("headHp", e.headHp, 1);
  r.number("score", e.score, 0);
  if (e.turn !== undefined) r.number("turn", e.turn, 0);
  const joints = e.rig?.joints ?? {}, bones = [...Object.keys(joints), ...Object.keys(e.rig?.hinges ?? {})];
  for (const [name, [parent]] of Object.entries<any>(joints)) if (parent !== null) r.one(`rig.joints.${name}`, parent, bones, "a bone");
  const parts = e.parts ?? [];
  r.unique("parts", parts);
  if (!parts.some((p: any) => p.zone === "head")) r.say("parts", 'need at least one with the zone "head"');
  const tones = Object.keys(colors).filter((k) => k !== "outline"), sizes: Record<string, number> = { box: 3, slab: 3, ball: 3, cyl: 4 };
  for (const p of parts) {
    const at = `part "${p.id}":`;
    r.one(`${at} shape`, p.shape, Object.keys(sizes), "a shape");
    r.point(`${at} pos`, p.pos, 3, 60);
    if (p.rot) r.point(`${at} rot`, p.rot);
    if (sizes[p.shape]) { r.point(`${at} size`, p.size, sizes[p.shape]); if (p.size?.some((n: number) => n < 0)) r.say(`${at} size`, "can't be below 0"); }
    if (p.shape === "slab" && !(p.bottom?.length >= 3 && p.bottom.length === p.top?.length)) r.say(at, "needs as many corners at the top as at the bottom");
    r.one(`${at} color`, p.color, tones, "a colour of the enemies");
    r.one(`${at} bone`, p.bone, bones, "a bone of this enemy");
    if (p.mirror && /\.R$/.test(p.bone ?? "")) r.one(`${at} the bone of its mirror image`, p.bone.replace(/\.R$/, ".L"), bones, "a bone of this enemy");
  }
  const walk = (o: any, where: string) => {
    for (const [k, v] of Object.entries<any>(o)) {
      if (k === "parts" || k === "rig") continue;
      const at = where ? `${where}.${k}` : k;
      if (/bones$/i.test(k) && Array.isArray(v)) v.forEach((b) => r.one(at, b, bones, "a bone of this enemy"));
      else if (k === "bone") r.one(at, v, bones, "a bone of this enemy");
      else if (/Pct$/.test(k)) r.number(at, v, 0, 200, "percent of your health");
      else if (v && typeof v === "object") walk(v, at);
    }
  };
  walk(e, "");
}

function map(r: Report, m: any) {
  for (const k of ["x", "y", "z", "yaw"]) r.number(`spawn.${k}`, m.spawn?.[k]);
  for (const k of ["platforms", "checkpoints", "gates", "areas", "formations"]) if (m[k]) r.unique(k, m[k]);
  for (const k of ["platforms", "checkpoints", "gates", "areas", "blocks", "trees", "grass", "climbDrones"]) if (!Array.isArray(m[k])) return r.say(k, "is missing");
  if (!m.platforms.length || !m.checkpoints.length) r.say("platforms and checkpoints", "need at least one each");
  const boxes = [...m.blocks.map((b: any, i: number) => [`blocks[${i}] ${b.id ?? ""}:`, b]), ...m.gates.map((g: any) => [`gate "${g.id}":`, g])];
  for (const [at, b] of boxes) {
    for (const k of ["x", "y", "z"]) r.number(`${at} ${k}`, b[k]);
    for (const k of ["w", "h", "d"]) r.number(`${at} ${k}`, b[k], 0.001, 2000, "metres");
  }
  for (const [i, b] of m.blocks.entries()) {
    r.one(`blocks[${i}] ${b.id ?? ""}: role`, b.role, ROLES, "a surface");
    if (b.id === "trunk") r.say(`blocks[${i}]`, "is a tree trunk. A tree brings its own, so give the tree a trunk height instead");
  }
  for (const [i, t] of m.trees.entries()) {
    for (const k of ["x", "y", "z"]) r.number(`trees[${i}] ${k}`, t[k]);
    r.number(`trees[${i}] height`, t.height, 0.2, 60, "metres");
    if (t.trunk !== undefined) r.number(`trees[${i}] trunk`, t.trunk, 0, t.height, "metres, no higher than the tree");
  }
  for (const f of m.formations ?? []) {
    r.one(`formation "${f.id}": preset`, f.preset, Object.keys(FORMATIONS), "a formation");
    for (const k of ["x", "y", "z"]) r.number(`formation "${f.id}": ${k}`, f[k]);
    r.point(`formation "${f.id}": scale`, f.scale);
    if (f.scale?.some((s: number) => s <= 0)) r.say(`formation "${f.id}": scale`, "must be above 0");
  }
  const gates = m.gates.map((g: any) => g.id), decks = m.platforms.map((p: any) => p.id), stops = m.checkpoints.map((c: any) => c.id);
  const squad = (at: string, s: any) => { for (const [k, n] of Object.entries(s)) { r.one(at, k, DESIGNS, "an enemy"); r.number(`${at}.${k}`, n, 0, 50); } };
  for (const a of m.areas) {
    const at = `area "${a.id}":`;
    for (const k of ["shuts", "opens"]) for (const g of a[k]) r.one(`${at} ${k}`, g, gates, "a gate");
    if (!m.test) r.one(`${at} its checkpoint`, a.id, stops, "a checkpoint");
    if (!(a.bounds?.x0 < a.bounds?.x1 && a.bounds?.z0 < a.bounds?.z1)) r.say(`${at} bounds`, "must go from low to high");
    a.waves?.forEach((w: any, i: number) => squad(`${at} waves[${i}]`, w));
    a.pressure?.backups.forEach((w: any, i: number) => squad(`${at} backups[${i}]`, w));
    if (a.boss) r.one(`${at} boss`, a.boss.base, ["axiom", "torusBoss"], "a boss");
    if (!a.ground?.length) r.say(at, "needs at least one place on the ground where enemies appear");
  }
  if (!m.test && !m.areas.length) r.say("areas", "need at least one, or the map can't be won");
  for (const c of m.climbDrones) r.one("climbDrones", c.on, decks, "a platform");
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

/** Checks one file, given as its path in content/. */
export function checkFile(path: string, asset: any, colors: any): string[] {
  const r = new Report(path), [folder, file] = path.split("/");
  try {
    r.gaps("", asset, /^rig\.joints\.[^.]+\.0$|^rig\.joints\..*\.0$/);
    if (file && asset.id !== file.slice(0, -5)) r.say("id", `is "${asset.id}", but the file is called ${file}`);
    if (file) r.number("order", asset.order);
    if (file && !asset.name) r.say("name", "is missing");
    ({ weapons: weapon, enemies: enemy, maps: map } as Record<string, (r: Report, a: any, c: any) => void>)[folder]?.(r, asset, colors);
    if (folder === "player.json") player(r, asset);
    if (folder === "abilities.json") abilities(r, asset);
  } catch (error) {
    r.say("this file", `is missing something the game needs (${(error as Error).message})`);
  }
  return r.problems;
}

export function check({ weapons, enemies, maps, player: arm, abilities, colors }: Content): string[] {
  const all = (folder: string, assets: Record<string, any>) => Object.entries(assets).flatMap(([id, a]) => checkFile(`${folder}/${id}.json`, a, colors));
  const out = [...all("weapons", weapons), ...all("enemies", enemies), ...all("maps", maps), ...checkFile("player.json", arm, colors), ...checkFile("abilities.json", abilities, colors)];
  for (const slot of ["primary", "secondary", "heavy"]) if (!Object.values(weapons).some((w) => w.slot === slot)) out.push(`content/weapons: there is no ${slot} weapon`);
  for (const id of Object.keys(KINDS)) if (!enemies[id]) out.push(`content/enemies: ${id}.json is missing`);
  if (!Object.values(maps).some((m) => !m.test)) out.push("content/maps: there is no map to publish");
  return out;
}
