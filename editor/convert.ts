import { Euler, Quaternion } from "three";
import type { Block, Shape } from "../src/map.ts";
import type { ObjectFile, Solid } from "../src/objects.ts";
import type { Piece } from "../src/shapes.ts";
import { freeId } from "./parts.ts";

const DEG = Math.PI / 180, round = (v: number) => Math.round(v * 1e5) / 1e5 + 0;

/** Blocks and shapes of a map as one object, and where it stands in their place. */
export function toObject(blocks: Block[], shapes: Shape[]): { file: Pick<ObjectFile, "parts" | "solids">; x: number; y: number; z: number } {
  const tall = (s: Shape) => (s.kind === "ring" ? s.tube : s.kind === "octa" ? s.size[1] / 2 : s.h / 2), all = [...blocks.map((b) => [b.x, b.y - b.h / 2, b.z]), ...shapes.map((s) => [s.x, s.y - tall(s), s.z])];
  const middle = (i: number) => { const v = all.map((p) => p[i]); return Math.round((Math.min(...v) + Math.max(...v)) * 50) / 100; }, x = middle(0), z = middle(2), y = round(Math.min(...all.map((p) => p[1])));
  const parts: Piece[] = [], solids: Solid[] = [], at = (o: { x: number; y: number; z: number }): [number, number, number] => [round(o.x - x), round(o.y - y), round(o.z - z)];
  for (const b of blocks) {
    const name = (b.id ?? "block").replace(/[^A-Za-z0-9]+/g, "-");
    if (!b.hidden) parts.push({ id: freeId(parts, name), type: "box", tone: b.role, ...(b.color && { color: b.color }), pos: at(b), scale: [b.w, b.h, b.d] });
    if (b.solid) solids.push({ id: freeId(solids, name), pos: at(b), size: [b.w, b.h, b.d], surface: b.role, ...(b.steps && { steps: b.steps }), ...(b.id === "step" && { step: true }) });
  }
  for (const s of shapes) {
    const [a, b, c] = s.rot ?? [0, 0, 0], q = new Quaternion().setFromEuler(new Euler(a * DEG, b * DEG, c * DEG));
    // A tube starts at a flat side, and a column at a corner.
    if (s.kind === "prism") q.multiply(new Quaternion().setFromEuler(new Euler(0, -Math.PI / s.sides, 0)));
    const e = new Euler().setFromQuaternion(q), own = s.kind === "frustum" ? { type: "taper" as const, foot: s.bottom, head: s.top, height: s.h } : s.kind === "prism" ? { type: "tube" as const, radiusBottom: s.rBottom, radiusTop: s.rTop, height: s.h, segments: s.sides }
      : s.kind === "ring" ? { type: "hoop" as const, around: s.R, thick: s.tube, segments: s.segments } : { type: "octahedron" as const, scale: s.size };
    parts.push({ id: freeId(parts, { frustum: "taper", prism: "column", ring: "ring", octa: "crystal" }[s.kind]), ...own, tone: s.role, ...(s.color && { color: s.color }), ...(s.glow && { lit: true }), pos: at(s), rot: [round(e.x), round(e.y), round(e.z)] });
  }
  return { file: { parts, solids }, x, y, z };
}
