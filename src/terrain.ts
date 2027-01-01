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
      const k = da / (da - db), cut = a.map((v, n) => (n === axis ? at : v + (b[n] - v) * k)) as Point;
      parts[0].push(cut);
      parts[1].push(cut);
    }
  });
  return parts;
}

/** Where rock was cut away along one side of a floor: the line, and from where to where. */
interface Cut { floor: Deck; axis: 0 | 2; at: number; outside: 0 | 1; from: number; to: number }

/** The sides of a piece that lie on a line. */
const along = (piece: Point[], axis: 0 | 2, at: number) => piece.map((a, i) => [a, piece[(i + 1) % piece.length]] as const)
  .filter(([a, b]) => Math.abs(a[axis] - at) < 1e-6 && Math.abs(b[axis] - at) < 1e-6 && Math.abs(a[2 - axis] - b[2 - axis]) > 1e-6);

/** What is left of a piece once the part that stands on this floor is gone. Notes where it was cut. */
function clear(piece: Point[], floor: Deck, cuts: Cut[]): Point[][] {
  const { x0, x1, z0, z1, top } = floor;
  const kept: Point[][] = [];
  let rest = piece;
  for (const [axis, at, outside] of [[0, x0, 0], [0, x1, 1], [2, z0, 0], [2, z1, 1]] as const) {
    const parts = split(rest, axis, at);
    if (parts[outside].length > 2) kept.push(parts[outside]);
    rest = parts[1 - outside];
    if (rest.length < 3) return [piece];
  }
  const heights = rest.map((p) => p[1]);
  if (Math.max(...heights) <= top || Math.min(...heights) >= top + HEADROOM) return [piece];
  for (const [axis, at, outside] of [[0, x0, 0], [0, x1, 1], [2, z0, 0], [2, z1, 1]] as const) for (const [a, b] of along(rest, axis, at)) {
    cuts.push({ floor, axis, at, outside, from: Math.min(a[2 - axis], b[2 - axis]), to: Math.max(a[2 - axis], b[2 - axis]) });
  }
  return kept;
}

/** Closes the rock where a floor cuts through it, from its surface down to the floor. Without this you would look into it, since it is only a surface. */
function closeCuts(faces: [Point, Point, Point][], cuts: Cut[], floors: Deck[]): [Point, Point, Point][] {
  const lines = [new Map<number, Cut[]>(), new Map<number, Cut[]>()], closed: [Point, Point, Point][] = [];
  for (const c of cuts) {
    const of = lines[c.axis / 2];
    of.set(c.at, [...(of.get(c.at) ?? []), c]);
  }
  for (const face of faces) for (let i = 0; i < 3; i++) for (const axis of [0, 2] as const) {
    const a = face[i], b = face[(i + 1) % 3], at = a[axis], list = at === b[axis] ? lines[axis / 2].get(at) : undefined;
    if (!list) continue;
    const other = (2 - axis) as 0 | 2, middle = (a[other] + b[other]) / 2, beyond = Math.max(...face.map((p) => p[axis])) > at ? 1 : 0;
    const cut = list.find((c) => c.outside === beyond && middle > c.from && middle < c.to);
    if (!cut) continue;
    // A passage goes on under this rock.
    const x = axis ? middle : at + (beyond ? 0.01 : -0.01), z = axis ? at + (beyond ? 0.01 : -0.01) : middle;
    if (floors.some((f) => x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1 && f.top < Math.max(a[1], b[1]))) continue;
    const { top } = cut.floor;
    // Only what is higher than the floor.
    const [low, high] = a[1] < b[1] ? [a, b] : [b, a];
    if (high[1] <= top) continue;
    const k = low[1] < top ? (top - low[1]) / (high[1] - low[1]) : 0, start = low.map((v, n) => v + (high[n] - v) * k) as Point;
    const under = (p: Point): Point => [p[0], top, p[2]];
    // Seen from the floor.
    const turned = (high[other] > start[other]) === ((axis === 0) === (beyond === 1));
    const add = (p: Point, q: Point, r: Point) => closed.push(turned ? [p, q, r] : [p, r, q]);
    add(under(start), under(high), high);
    if (start[1] > top) add(under(start), high, start);
  }
  return closed;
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

/** Triangles of the terrain, none of them inside a room or a passage, and closed where those cut through it. */
export function terrainFaces({ x0, z0, step, cols, rows, heights, solid }: Terrain, floors: Deck[]): [Point, Point, Point][] {
  const at = (i: number, j: number): Point => [x0 + i * step, heights[j * cols + i], z0 + j * step];
  const faces: [Point, Point, Point][] = [];
  const rooms = solid ? [] : floors, cuts: Cut[] = [];
  const add = (...face: Point[]) => {
    const xs = face.map((p) => p[0]), zs = face.map((p) => p[2]);
    let pieces: Point[][] = [face];
    for (const f of rooms) {
      if (Math.max(...xs) <= f.x0 || Math.min(...xs) >= f.x1 || Math.max(...zs) <= f.z0 || Math.min(...zs) >= f.z1) continue;
      pieces = pieces.flatMap((p) => clear(p, f, cuts));
    }
    for (const p of pieces) for (let i = 2; i < p.length; i++) faces.push([p[0], p[i - 1], p[i]]);
  };
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
    add(a, c, b);
    add(b, c, d);
  }
  return [...faces, ...closeCuts(faces, cuts, rooms)];
}
