import * as THREE from "three";
import type { Tone } from "../src/gunModels.ts";
import { partGeometry } from "../src/mapLook.ts";
import { crease, PIECE_TYPES, pieceShape, placement, type Piece } from "../src/shapes.ts";
import { toneColors } from "../src/tones.ts";
import { makeTones, paintTones } from "../src/weaponView.ts";
import { app, keyOf, type Group } from "./app.ts";
import { button } from "./dom.ts";
import { PALETTE } from "./hands.ts";
import { look as surfaces } from "./objectModel.ts";
import { newPiece } from "./shapes.ts";
import type { Item } from "./stage.ts";
import { get, kindOf, store, type Op } from "./store.ts";

// The parts of guns and hands, each as an object of its own that can be moved. Shapes and materials are the game's.

type V3 = [number, number, number];
const round = (v: number, k = 1e5) => Math.round(v * k) / k + 0;
export const vec = (v: THREE.Vector3): V3 => [round(v.x), round(v.y), round(v.z)];
const look = makeTones();
paintTones(look, PALETTE);
const tones = toneColors(PALETTE);

/** One part as it is drawn in the game. */
function mesh(p: Piece, object: boolean): THREE.Group {
  const g = new THREE.Group(), from = pieceShape(p), shape = from.index ? from.toNonIndexed() : from;
  shape.computeVertexNormals();
  // Panel lines keep their size, however big the part is.
  if (object && p.type === "box") shape.setAttribute("uv", partGeometry(p).attributes.uv);
  g.add(new THREE.Mesh(shape, object ? surfaces.part(p) : p.color || p.opacity ? look.special(p) : look.tones[p.tone as Tone] ?? look.tones.shell));
  const edge = object ? surfaces.lines(p) : p.tone !== "glow" && look.outline;
  if (edge) {
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(shape, crease(p)), edge);
    lines.raycast = () => {};
    g.add(lines);
  }
  placement(p).decompose(g.position, g.quaternion, g.scale);
  return g;
}

const dots = { normal: new THREE.MeshBasicMaterial({ color: "#d9480f", depthTest: false, transparent: true, opacity: 0.9 }) };
/** A place without a body, such as a muzzle, as a dot that can be moved. */
export function point(key: string, at: number[], size: number, write: (p: V3) => Op[]): Item {
  const object = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), dots.normal);
  object.position.set(at[0], at[1], at[2]);
  object.renderOrder = 8;
  object.userData.above = true;
  return { key, object, can: { translate: true }, write: ({ pos }) => write(vec(pos)) };
}

export function pieces(root: THREE.Object3D): Item[] {
  const object = kindOf(app.path) === "objects";
  return (store.files[app.path].parts as Piece[]).flatMap((p, i): Item[] => {
    const at = ["parts", i], key = keyOf(at);
    if (app.hidden.has(key)) return [];
    const shown = mesh(p, object);
    root.add(shown);
    return [{ key, object: shown, can: { translate: true, rotate: true, scale: true }, write: ({ pos, rot, scale }) => {
      const was = { rot: p.rot ?? [0, 0, 0], scale: p.scale ?? [1, 1, 1] }, turned = [rot.x, rot.y, rot.z].map((v) => round(v)), grown = scale.toArray().map((v) => round(v)), ops: Op[] = [[[...at, "pos"], vec(pos)]];
      // Only what has changed, or a turn could be written in another way than it was.
      if (new THREE.Quaternion().setFromEuler(rot).angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(...was.rot as V3))) > 1e-4) ops.push([[...at, "rot"], turned]);
      if (grown.some((v, j) => Math.abs(v - was.scale[j]) > 1e-4)) ops.push([[...at, "scale"], grown]);
      return ops;
    } }];
  });
}

export const pieceColor = (p: Piece) => p.color ?? (PALETTE.roles as Record<string, string>)[p.tone === "thickGlass" ? "glass" : p.tone ?? ""] ?? (p.tone === "energy" ? PALETTE.mint : undefined) ?? `#${(tones[p.tone as Tone] ?? tones.shell).getHexString()}`;

const NAMES: Record<string, string> = { box: "Box", roundedBox: "Rounded box", tube: "Tube", cylinder: "Cylinder", sphere: "Sphere", cone: "Cone", torus: "Ring", plate: "Plate with an outline", dart: "Paper plane", bar: "Bar between two points", block: "Block with two outlines", capsule: "Capsule", octahedron: "Diamond", taper: "Tapered box", hoop: "Flat-sided ring", leaves: "Bunch of leaves" };
/** The list of parts, by what moves them. */
export function pieceGroups(names: Record<string, string>): Group[] {
  const parts = store.files[app.path].parts as Piece[], object = kindOf(app.path) === "objects";
  return Object.entries(names).map(([group, name], n): Group => ({
    name, rows: parts.flatMap((p, i) => ((p.group ?? "body") === group ? [{ key: keyOf(["parts", i]), label: p.id, note: p.pulse !== undefined ? `light ${p.pulse}` : undefined, color: pieceColor(p), part: true }] : [])),
    add: { options: PIECE_TYPES.map((t): [string, string] => [t, NAMES[t]]), make: (type) => addTo("parts", { ...newPiece(type as Piece["type"], object), ...(n && { group }) }, type) },
  })).filter((g, i) => g.rows.length || i === 0 || !["slide", "lid", "mag"].includes(Object.keys(names)[i]) || store.files[app.path][Object.keys(names)[i]]);
}

/** An id that isn't taken yet. */
export function freeId(list: { id?: string }[], wish: string) {
  const base = wish.replace(/-\d+$/, "");
  for (let n = 1; ; n++) { const id = n === 1 ? base : `${base}-${n}`; if (!list.some((o) => o.id === id)) return id; }
}
/** Adds something to a list of the open file and selects it. */
export function addTo(list: string, value: object, id?: string) {
  const all = store.files[app.path][list] ?? [];
  store.apply(app.path, [[[list, all.length], id ? { id: freeId(all, id), ...value } : value]], "Add");
  app.select([keyOf([list, all.length])]);
}

/** Lines several parts up with the one that was picked first, or gives them its size. Mirrors parts to the other side. */
export function arrange(move: string, size: string | null, mirrored?: (p: any) => any): Node[] {
  const list = app.selected.map((k) => k.split("/")).filter((k) => k[0] === "parts").map((k) => ["parts", Number(k[1])]), file = store.files[app.path];
  if (!list.length || list.length !== app.selected.length) return [];
  const [first, ...rest] = list, from = get(file, first), out: Node[] = [];
  if (rest.length) {
    out.push(...["x", "y", "z"].map((axis, i) => button(`Line up ${axis}`, () => store.apply(app.path, rest.map((at): Op => { const pos = [...get(file, at)[move]]; pos[i] = from[move][i]; return [[...at, move], pos]; }), `Line up ${axis}`), { title: "With the part that was picked first" })));
    if (size) out.push(button("Same size", () => store.apply(app.path, rest.map((at): Op => [[...at, size], from[size] ?? [1, 1, 1]]), "Same size"), { title: "As the part that was picked first" }));
  }
  if (mirrored) out.push(button("Copy to the other side", () => {
    const all = [...file.parts], added = list.map((at) => { const p = mirrored(structuredClone(get(file, at))); p.id = freeId(all, `${p.id}-other`); all.push(p); return keyOf(["parts", all.length - 1]); });
    store.apply(app.path, [[["parts"], all]], "Mirror");
    app.select(added);
  }));
  return out;
}
/** A gun's part on the other side. */
export function mirrorPiece(p: Piece): Piece {
  const flip = (v?: V3) => v && [-v[0], v[1], v[2]] as V3, out = { ...p, pos: flip(p.pos)! };
  if (p.rot) out.rot = [p.rot[0], -p.rot[1], -p.rot[2]];
  if (p.bottom) { out.bottom = p.bottom.map((v) => flip(v)!); out.top = p.top!.map((v) => flip(v)!); }
  if (p.from) { out.from = flip(p.from); out.to = flip(p.to); }
  return out;
}
