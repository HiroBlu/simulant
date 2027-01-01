// The rock and moss around the map, cut away where it would stand inside a room.
import type { Deck, Terrain } from "./map.ts";

type Point = [number, number, number];

/** A person needs this much room above a floor. Rock that starts higher is the ground over a tunnel, and stays. */
const HEADROOM = 4;

/** Cuts a flat piece at `axis` = `at`. The first part is below the cut, the second above it. */
function split(piece: Point[], axis: 0 | 2, at: number): [Point[], Point[]] {
  const parts: [Point[], Point[]] = [[], []];
  piece.forEach((a, i) => {
    const b = piece[(i + 1) % piece.length], da = a[axis] - at, db = b[axis] - at;
    if (da <= 0) parts[0].push(a);
    if (da >= 0) parts[1].push(a);
    if (da * db < 0) {
      const k = da / (da - db), cut = a.map((v, n) => v + (b[n] - v) * k) as Point;
      parts[0].push(cut);
      parts[1].push(cut);
    }
  });
  return parts;
}

/** What is left of a piece once the part that stands on this floor is gone. */
function clear(piece: Point[], { x0, x1, z0, z1, top }: Deck): Point[][] {
  const kept: Point[][] = [];
  let rest = piece;
  for (const [axis, at, outside] of [[0, x0, 0], [0, x1, 1], [2, z0, 0], [2, z1, 1]] as const) {
    const parts = split(rest, axis, at);
    if (parts[outside].length > 2) kept.push(parts[outside]);
    rest = parts[1 - outside];
    if (rest.length < 3) return [piece];
  }
  const heights = rest.map((p) => p[1]);
  return Math.max(...heights) > top && Math.min(...heights) < top + HEADROOM ? kept : [piece];
}

/** Height of the terrain mesh at (x, z), matching the exact triangles of `terrainFaces`. */
export function terrainHeight({ x0, z0, step, cols, rows, heights }: Terrain, x: number, z: number): number {
  const gx = Math.max(0, Math.min(cols - 1.0001, (x - x0) / step));
  const gz = Math.max(0, Math.min(rows - 1.0001, (z - z0) / step));
  const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j;
  const a = heights[j * cols + i], b = heights[j * cols + i + 1];
  const c = heights[(j + 1) * cols + i], d = heights[(j + 1) * cols + i + 1];
  return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
}

/** Triangles of the terrain, none of them inside a room or a passage. */
export function terrainFaces({ x0, z0, step, cols, rows, heights, solid }: Terrain, floors: Deck[]): [Point, Point, Point][] {
  const at = (i: number, j: number): Point => [x0 + i * step, heights[j * cols + i], z0 + j * step];
  const faces: [Point, Point, Point][] = [];
  const cuts = solid ? [] : floors;
  const add = (...face: Point[]) => {
    const xs = face.map((p) => p[0]), zs = face.map((p) => p[2]);
    let pieces: Point[][] = [face];
    for (const f of cuts) {
      if (Math.max(...xs) <= f.x0 || Math.min(...xs) >= f.x1 || Math.max(...zs) <= f.z0 || Math.min(...zs) >= f.z1) continue;
      pieces = pieces.flatMap((p) => clear(p, f));
    }
    for (const p of pieces) for (let i = 2; i < p.length; i++) faces.push([p[0], p[i - 1], p[i]]);
  };
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
    add(a, c, b);
    add(b, c, d);
  }
  return faces;
}
