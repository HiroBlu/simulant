import { MathUtils } from "three";
import { format } from "../../tools/format.ts";

// Turns the files in content/ into what the editor shows, and back. A thing you didn't touch goes back exactly as it was.
// Weapons and the player are shown as they are in the file. Enemies use degrees there, and maps have a list for each kind of thing.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
export type Tab = "weapons" | "enemies" | "maps" | "player";
export const FILE_TABS: Tab[] = ["weapons", "enemies", "player", "maps"];
export const pathOf = (tab: Tab, id: string) => (tab === "player" ? "player.json" : `${tab}/${id}.json`);

const copy = (v: Any) => JSON.parse(JSON.stringify(v));
const same = (a: Any, b: Any) => JSON.stringify(a) === JSON.stringify(b);
const tidy = (n: number) => Math.round(n * 1e4) / 1e4;
const ONE = [1, 1, 1], ZERO = [0, 0, 0];

// ---------- Parts of enemies ----------

const SHAPES: Record<string, string> = { slab: "block", ball: "sphere", cyl: "tube", box: "box" };

/** Its size is what the file says times `scale`, which starts at 1. */
function enemyPart(file: Any): Any {
  return {
    id: file.id, type: SHAPES[file.shape], pos: [...file.pos], rot: (file.rot ?? ZERO).map(MathUtils.degToRad), scale: [...ONE],
    tone: file.color, bone: file.bone, head: file.zone === "head", mirror: !!file.mirror, file: copy(file),
  };
}

function enemyPartFile(p: Any): Any {
  const { file, scale: [sx, sy, sz] } = p, was = enemyPart(file), out = copy(file);
  out.id = p.id;
  out.pos = p.pos;
  if (!same(p.rot, was.rot)) out.rot = p.rot.map((r: number) => Math.round(MathUtils.radToDeg(r) * 1e3) / 1e3);
  if (p.tone !== was.tone) out.color = p.tone;
  if (p.bone !== was.bone) out.bone = p.bone;
  if (p.head !== was.head) { if (p.head) out.zone = "head"; else delete out.zone; }
  if (p.mirror !== was.mirror) { if (p.mirror) out.mirror = true; else delete out.mirror; }
  if (!same(p.scale, ONE)) {
    const [a, b, c, sides] = file.size;
    out.size = (file.shape === "cyl" ? [a * sx, b * sx, c * sy] : file.shape === "ball" ? [a * sx, a * sx, a * sx] : [a * sx, b * sy, c * sz]).map(tidy);
    if (file.shape === "cyl") out.size.push(sides);
    for (const k of ["bottom", "top"]) if (file[k]) out[k] = file[k].map(([x, z]: number[]) => [tidy(x * sx), tidy(z * sz)]);
  }
  return out;
}

/** A new part for an enemy, half a metre in size. */
export const newEnemyPart = (type: string, id: string, bone: string) => enemyPart({
  id, ...({ box: { shape: "box", size: [0.4, 0.4, 0.4] }, sphere: { shape: "ball", size: [0.4, 0.4, 0.4] }, tube: { shape: "cyl", size: [0.1, 0.1, 0.5, 8] } } as Any)[type], pos: [0, 1.2, 0.6], color: "shell", bone,
});

// ---------- Things on maps ----------

interface Kind { list: string; view(f: Any, i: number): Any; file(v: Any, out: Any): void }
const at = (f: Any) => [f.x, f.y, f.z];
const put = (v: Any, out: Any) => { [out.x, out.y, out.z] = v.pos; };
const size = (v: Any, out: Any) => { [out.w, out.h, out.d] = v.scale; };
/** The editor calls the solid blocks of a map its platforms. */
const KINDS: Record<string, Kind> = {
  platforms: {
    list: "blocks",
    view: (f) => ({ name: f.id ?? "", role: f.role, solid: f.solid, pos: at(f), scale: [f.w, f.h, f.d] }),
    file: (v, out) => { put(v, out); size(v, out); if (v.name) out.id = v.name; else delete out.id; out.role = v.role; out.solid = v.solid; },
  },
  trees: {
    list: "trees",
    view: (f, i) => ({ name: `tree ${i + 1}`, pos: at(f), scale: [...ONE], height: f.height, trunk: f.trunk ?? 0, crownWidth: f.crownWidth ?? tidy(f.height * 0.6), crown: f.crown ?? "branches" }),
    file: (v, out) => {
      put(v, out);
      out.height = tidy(v.height * v.scale[1]);
      if (v.trunk > 0) out.trunk = tidy(v.trunk * v.scale[1]); else delete out.trunk;
      out.crownWidth = tidy(v.crownWidth * v.scale[0]);
      if (v.crown === "discs") out.crown = "discs"; else delete out.crown;
    },
  },
  formations: { list: "formations", view: (f) => ({ name: f.id, preset: f.preset, pos: at(f), scale: [...f.scale] }), file: (v, out) => { put(v, out); out.id = v.name; out.preset = v.preset; out.scale = v.scale; } },
  gates: { list: "gates", view: (f) => ({ id: f.id, kind: f.kind, pos: at(f), scale: [f.w, f.h, f.d] }), file: (v, out) => { put(v, out); size(v, out); out.id = v.id; out.kind = v.kind; } },
  checkpoints: { list: "checkpoints", view: (f) => ({ id: f.id, pos: at(f), yaw: f.yaw }), file: (v, out) => { put(v, out); out.id = v.id; out.yaw = v.yaw; } },
};
export const MAP_KINDS = Object.keys(KINDS);

const mapItem = (kind: string, f: Any, i: number) => ({ ...KINDS[kind].view(f, i), file: copy(f) });
function mapItemFile(kind: string, v: Any, i: number): Any {
  const { file, visible: _, ...now } = v, was = KINDS[kind].view(file, i);
  // The name of a tree is only its place in the list.
  if (kind === "trees") now.name = was.name;
  if (same(now, was)) return copy(file);
  const out = copy(file);
  KINDS[kind].file(v, out);
  return out;
}

/** A new thing for a map, at this place. */
export function newMapItem(kind: string, id: string, [x, y, z]: number[], preset = "rock"): Any {
  const spot = { x, y, z };
  return mapItem(kind, ({
    platforms: { id, ...spot, w: 8, h: 1, d: 8, role: "base", solid: true },
    trees: { ...spot, height: 6, trunk: 3.3, crownWidth: 4.2, crown: "discs" },
    formations: { id, preset, ...spot, scale: [1, 1, 1] },
    gates: { id, kind: "door", ...spot, w: 5, h: 4, d: 0.4 },
    checkpoints: { id, ...spot, yaw: 0 },
  } as Any)[kind], 0);
}

// ---------- Whole files ----------

export function toView(tab: Tab, file: Any): Any {
  if (tab === "enemies") return { id: file.id, name: file.name, numbers: copy({ ...file, parts: undefined }), parts: file.parts.map(enemyPart) };
  if (tab === "maps") {
    const lists = Object.fromEntries(Object.entries(KINDS).map(([kind, { list }]) => [kind, (file[list] ?? []).map((f: Any, i: number) => mapItem(kind, f, i))]));
    return { id: file.id, name: file.name, test: !!file.test, spawn: { pos: at(file.spawn), yaw: file.spawn.yaw }, ...lists, file: copy(file) };
  }
  const view = copy(file);
  for (const p of view.parts ?? []) { p.rot ??= [...ZERO]; p.scale ??= [...ONE]; }
  return view;
}

export function toFile(tab: Tab, view: Any): Any {
  if (tab === "enemies") return { ...copy(view.numbers), id: view.id, name: view.name, parts: view.parts.map(enemyPartFile) };
  if (tab === "maps") {
    const out = copy(view.file);
    out.id = view.id;
    out.name = view.name;
    if (view.test) out.test = true; else delete out.test;
    const { pos: [x, y, z], yaw } = view.spawn;
    Object.assign(out.spawn, { x, y, z, yaw });
    for (const [kind, { list }] of Object.entries(KINDS)) if (out[list] || view[kind].length) out[list] = view[kind].map((v: Any, i: number) => mapItemFile(kind, v, i));
    return out;
  }
  const out = copy(view);
  for (const p of out.parts) delete p.visible;
  return out;
}

export const toText = (tab: Tab, view: Any) => format(toFile(tab, view));

/** An id that is not in use yet. */
export function freeId(want: string, taken: Iterable<string>): string {
  const used = new Set(taken), stem = want.replace(/-?\d+$/, "") || "part";
  if (!used.has(want)) return want;
  for (let n = 2; ; n++) if (!used.has(`${stem}-${n}`)) return `${stem}-${n}`;
}
