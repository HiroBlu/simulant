import type { Piece } from "../src/shapes.ts";

/** A new part of a gun or a hand, of each shape. */
function small(type: Piece["type"]): Omit<Piece, "id"> {
  const at = { type, tone: "shell", pos: [0, 0, 0] as [number, number, number] };
  switch (type) {
    case "tube": return { ...at, radiusBottom: 0.025, radiusTop: 0.025, height: 0.1, segments: 8 };
    case "plate": return { ...at, points: [[-0.05, -0.02], [0.05, -0.02], [0.06, 0.02], [-0.05, 0.02]], depth: 0.02, bevel: 0.004 };
    case "dart": return { ...at, length: 0.2, width: 0.06, height: 0.03 };
    case "bar": return { ...at, from: [0, 0, -0.05], to: [0, 0, 0.05], thick: 0.01 };
    case "block": return { ...at, bottom: [[-0.03, -0.02, -0.05], [0.03, -0.02, -0.05], [0.03, -0.02, 0.05], [-0.03, -0.02, 0.05]], top: [[-0.02, 0.02, -0.04], [0.02, 0.02, -0.04], [0.02, 0.02, 0.04], [-0.02, 0.02, 0.04]] };
    case "taper": return { ...at, foot: [0.06, 0.06], head: [0.04, 0.04], height: 0.06 };
    case "hoop": return { ...at, around: 0.05, thick: 0.008, segments: 8 };
    case "leaves": return { ...at, tone: "leafB", seed: 1, scale: [0.08, 0.06, 0.08] };
    default: return { ...at, scale: [0.05, 0.05, 0.05] };
  }
}
/** Objects of a map are made of the same shapes, twenty times as big. */
export function newPiece(type: Piece["type"], big = false): Omit<Piece, "id"> {
  const p = small(type);
  if (!big) return type === "leaves" ? { ...p, tone: "shell" } : p;
  const grow = (v: any): any => (Array.isArray(v) ? v.map(grow) : Math.round(v * 2000) / 100);
  const out = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, ["type", "tone", "segments", "seed"].includes(k) ? v : grow(v)])) as unknown as Omit<Piece, "id">;
  return { ...out, tone: type === "leaves" ? "leafB" : "mid", pos: [0, 1, 0] };
}
/** A new part of an enemy, of each shape. */
export const newPart = (shape: string, bone: string) => {
  const at = { shape, pos: [0, 1, 0], color: "shell", bone };
  if (shape === "cyl") return { ...at, size: [0.1, 0.1, 0.3, 8] };
  if (shape === "ring") return { ...at, size: [0.2, 0.05, 0.03, 12] };
  if (shape === "plate") return { ...at, plate: "scute", size: [0.3, 0.05, 0.35] };
  if (shape === "slab") return { ...at, size: [0.3, 0.2, 0.3], bottom: [[-0.15, -0.15], [0.15, -0.15], [0.15, 0.15], [-0.15, 0.15]], top: [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [-0.1, 0.1]] };
  return { ...at, size: [0.2, 0.2, 0.2] };
};
/** A new shape of a map. */
export const newShape = (kind: string) => {
  const at = { kind, x: 0, y: 0, z: 0 };
  if (kind === "prism") return { ...at, h: 3, rBottom: 1, rTop: 0.7, sides: 6, role: "mid" };
  if (kind === "ring") return { ...at, R: 3, tube: 0.25, segments: 8, role: "mid" };
  if (kind === "octa") return { ...at, size: [1.5, 3, 1.5], role: "glass" };
  return { ...at, h: 2, bottom: [3, 3], top: [2, 2], role: "mid" };
};
