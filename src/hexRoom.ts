// A hall with six flat walls and a sloping roof, coated all over with six-sided gold plates. Only for show: the map has the walls that stop you.
import * as THREE from "three";
import type { HexRoom } from "./map.ts";

/** GUESS: metres between two plates, how wide and deep their slanted rims are, and how far the shine of each is out of line. */
const PLATE = { gap: 0.09, rim: 0.1, deep: 0.1, lean: 0.06 };
const GOLD = { shell: "#3A2812", floor: ["#D6A02F", "#C79328", "#E2AE3A"] };
const SIDES = 6, TURN = Math.PI / 3, WIDE = Math.tan(Math.PI / 6);

/** What polished gold mirrors, by the way a surface faces. */
function goldSheen() {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = c.height = 128;
  const down = g.createLinearGradient(0, 0, 30, 128);
  for (const [at, color] of [[0, "#FFE491"], [0.3, "#F2BE4B"], [0.5, "#DDA033"], [0.68, "#C98A26"], [0.85, "#E0A840"], [1, "#9A6518"]] as const) down.addColorStop(at, color);
  g.fillStyle = down;
  g.fillRect(0, 0, 128, 128);
  for (const [x, y, r, color] of [[44, 38, 30, "255,250,220"], [88, 92, 26, "255,226,150"], [64, 112, 16, "255,240,190"]] as const) {
    const spot = g.createRadialGradient(x, y, 0, x, y, r);
    spot.addColorStop(0, `rgba(${color},0.85)`);
    spot.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = spot;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** One sixth of the room, unrolled from the middle of the ceiling down to the middle of the floor: a strip of flat faces.
 *  `d` is the way from the middle of the ceiling, and `x` goes across. The plates lie on one grid over the whole strip, so they fold over
 *  every edge in it. The next strip is its mirror image, so they meet at the corners too. */
interface Face { from: number; to: number; at: (x: number, d: number) => THREE.Vector3; half: (d: number) => number; normal: THREE.Vector3; floor?: boolean; door?: boolean }

/** Room sizes that fit the grid: whole plates along each wall, and a whole number of rows from the middle of the ceiling to that of the floor. */
export function hexGrid({ r, wall, top, cap, size }: HexRoom) {
  const across = Math.round((2 * r * WIDE) / (Math.sqrt(3) * size)), plate = (2 * r * WIDE) / (Math.sqrt(3) * across), slope = Math.hypot(r - cap, top - wall), all = cap + slope + wall + r;
  // The wall gives or takes what is missing, and the roof goes down with it.
  const high = wall + Math.round(all / (3 * plate)) * 3 * plate - all;
  return { plate, slope, wall: high, top: top + high - wall };
}

/** Points on a face with how deep each lies behind it. */
type Point = [x: number, d: number, deep: number];
/** What is left of a flat shape where `side` is not negative. */
function cut(shape: Point[], side: (p: Point) => number): Point[] {
  const kept: Point[] = [];
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length], u = side(a), v = side(b);
    if (u >= 0) kept.push(a);
    if (u >= 0 !== v >= 0) { const k = u / (u - v); kept.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]); }
  });
  return kept;
}

export function hexRoom(room: HexRoom): THREE.Group {
  const { x, y, z, r, cap, door } = room, { plate, slope, wall, top } = hexGrid(room), root = new THREE.Group();
  const parts = { gold: { p: [] as number[], n: [] as number[], c: [] as number[] }, floor: { p: [] as number[], n: [] as number[], c: [] as number[] } }, shell: number[] = [];
  const stepX = Math.sqrt(3) * plate, stepD = 1.5 * plate, tones = new Map<string, { lean: THREE.Vector3; gold: THREE.Color; floor: THREE.Color }>();
  let seed = 911;
  const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** Both halves of a plate that is folded over an edge look the same. */
  const toneOf = (key: string) => {
    let t = tones.get(key);
    if (!t) tones.set(key, (t = { lean: new THREE.Vector3(dice() - 0.5, dice() - 0.5, dice() - 0.5).multiplyScalar(2 * PLATE.lean), gold: new THREE.Color().setScalar(0.84 + dice() * 0.22), floor: new THREE.Color(GOLD.floor[Math.floor(dice() * 3)]) }));
    return t;
  };
  const ends = { roof: cap, wall: cap + slope, floor: cap + slope + wall, all: cap + slope + wall + r };
  const hexagon = (size: number, deep: number): Point[] => [[0, 1], [0.5, 0.5], [0.5, -0.5], [0, -1], [-0.5, -0.5], [-0.5, 0.5]].map(([u, v]) => [u * Math.sqrt(3) * size, v * size, deep]);
  // The flat top of a plate and its six slanted rims.
  const outer = hexagon(plate - PLATE.gap / 2, 1), inner = hexagon(plate - PLATE.gap / 2 - PLATE.rim, 0), shapes = [inner, ...inner.map((a, i): Point[] => { const k = (i + 1) % SIDES; return [a, outer[i], outer[k], inner[k]]; })];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e = new THREE.Vector3(), g = new THREE.Vector3();

  for (let i = 0; i < SIDES; i++) {
    const turn = i * TURN, back = new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn)), across = new THREE.Vector3(Math.cos(turn), 0, -Math.sin(turn));
    const spot = (px: number, far: number, h: number) => new THREE.Vector3(x, y + h, z).addScaledVector(across, px).addScaledVector(back, far);
    const faces: Face[] = [
      { from: 0, to: ends.roof, at: (px, d) => spot(px, d, top), half: (d) => d * WIDE, normal: new THREE.Vector3(0, -1, 0) },
      { from: ends.roof, to: ends.wall, at: (px, d) => { const k = (d - ends.roof) / slope; return spot(px, cap + (r - cap) * k, top + (wall - top) * k); }, half: (d) => (cap + ((r - cap) * (d - ends.roof)) / slope) * WIDE, normal: back.clone().multiplyScalar(-(top - wall)).setY(-(r - cap)).normalize() },
      { from: ends.wall, to: ends.floor, at: (px, d) => spot(px, r, ends.floor - d), half: () => r * WIDE, normal: back.clone().negate(), door: !i },
      { from: ends.floor, to: ends.all, at: (px, d) => spot(px, ends.all - d, 0.02), half: (d) => (ends.all - d) * WIDE, normal: new THREE.Vector3(0, 1, 0), floor: true },
    ];
    for (const f of faces) {
      const deep = f.floor ? 0.03 : PLATE.deep, into = f.floor ? parts.floor : parts.gold, doorway = door[0] / 2, lintel = ends.floor - door[1];
      const put = (shape: Point[], list: number[], behind = 0) => {
        for (let k = 1; k + 1 < shape.length; k++) {
          const [p, q, s] = [shape[0], shape[k], shape[k + 1]].map(([px, d, way], n) => [a, b, c][n].copy(f.at(px, d)).addScaledVector(f.normal, -way * deep - behind));
          // Every triangle faces into the room.
          const faces = e.subVectors(q, p).cross(g.subVectors(s, p)).dot(f.normal) >= 0;
          list.push(...p.toArray(), ...(faces ? q : s).toArray(), ...(faces ? s : q).toArray());
        }
        return Math.max(0, shape.length - 2) * 3;
      };
      const bounds = [(p: Point) => p[1] - f.from, (p: Point) => f.to - p[1], (p: Point) => f.half(p[1]) - p[0], (p: Point) => f.half(p[1]) + p[0]];
      /** Around the door a shape falls into what is left of it, right of it and above it. */
      const pieces = (shape: Point[], within = bounds) => {
        const kept = within.reduce(cut, shape);
        return f.door ? [cut(kept, (p) => -doorway - p[0]), cut(kept, (p) => p[0] - doorway), [(p: Point) => p[0] + doorway, (p: Point) => doorway - p[0], (p: Point) => lintel - p[1]].reduce(cut, kept)] : [kept];
      };
      // Something dark behind it all, so that nothing shows through the gaps. It reaches past the edges, which only leads out of the room.
      const past = 0.4, far = (d: number): [Point, Point] => [[-f.half(d) - past, d, 0], [f.half(d) + past, d, 0]], [l0, k0] = far(f.from), [l1, k1] = far(f.to);
      for (const p of [l0, k0]) p[1] -= past;
      for (const p of [l1, k1]) p[1] += past;
      if (!f.floor) for (const piece of pieces([l0, k0, k1, l1], [])) put(piece, shell, PLATE.deep + 0.02);
      for (let row = Math.floor((f.from - plate) / stepD); row * stepD < f.to + plate; row++) {
        const d = row * stepD, odd = Math.abs(row % 2) / 2, widest = Math.max(f.half(f.from), f.half(f.to));
        for (let n = -Math.ceil(widest / stepX) - 1; n <= widest / stepX + 1; n++) {
          const px = (n + odd) * stepX, edge = f.half(d) - Math.abs(px), mid = d < 1e-6 || ends.all - d < 1e-6;
          const key = mid ? `middle${row}` : edge < plate ? `corner${(i + (px > 0 ? 0 : SIDES - 1)) % SIDES} ${row} ${Math.round(edge * 20)}` : `side${i} ${row} ${Math.round(px * 20)}`;
          for (const [k, shape] of shapes.entries()) for (const piece of pieces(shape.map(([u, v, way]) => [px + u, d + v, way]))) {
            const count = put(piece, into.p);
            if (!count) continue;
            const t = toneOf(key), normal = f.normal.clone();
            // The rims face away from the middle of their plate.
            if (k) { const [u, v] = [(inner[k - 1][0] + inner[k % SIDES][0]) / 2, (inner[k - 1][1] + inner[k % SIDES][1]) / 2], o = f.at(0, d).negate().add(f.at(u, d + v)).normalize(); normal.multiplyScalar(f.floor ? 1 : 0.75).addScaledVector(o, f.floor ? 0.2 : 0.7); }
            normal.add(t.lean).normalize();
            const color = f.floor ? t.floor : t.gold;
            for (let m = 0; m < count; m++) { into.n.push(normal.x, normal.y, normal.z); into.c.push(color.r, color.g, color.b); }
          }
        }
      }
    }
  }
  const mesh = ({ p, n, c: tint }: { p: number[]; n?: number[]; c?: number[] }, material: THREE.Material) => {
    const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    if (n) g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
    if (tint) g.setAttribute("color", new THREE.Float32BufferAttribute(tint, 3));
    const made = new THREE.Mesh(g, material);
    root.add(made);
    return made;
  };
  mesh(parts.gold, new THREE.MeshMatcapMaterial({ matcap: goldSheen(), vertexColors: true }));
  mesh(parts.floor, new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.2, vertexColors: true })).receiveShadow = true;
  mesh({ p: shell }, new THREE.MeshBasicMaterial({ color: GOLD.shell, side: THREE.DoubleSide }));
  return root;
}
