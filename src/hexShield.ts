// The shield bigger enemies raise, made of hexagons. Rules and picture share the same cells, so a
// shot is stopped exactly where a hexagon is drawn. Everything is in the enemy's own space.
import { Vector3 } from "three";
import type { Vec } from "./body.ts";

/** The joint that carries a shield held in the hand. */
export const SHIELD_JOINT = "shield";

export interface HexDef {
  hp: number;
  /** It raises the shield after losing this share of its health, and again after losing as much without one. */
  hurt: number;
  /** Full shots from an energy (secondary) weapon that break it. */
  energyShots: number;
  /** Seconds to raise it. Then it stays up until it is broken, and this is the wait after that. */
  raise: number;
  recharge: number;
  /** Strength a second that each raised energy port gives back. A shield with this needs the ports: once all are broken it never comes back. */
  feed?: number;
  /** Seconds it is stunned when the shield is shot away. */
  stagger: number;
  /** Held in one hand: where its middle is on the unposed body, and how strongly it bends back. `turn` is how fast its owner can follow the player behind it, in radians a second. */
  pane?: { at: [number, number, number]; height: number; bend: number; turn: number };
  /** Stands on its own in front of its owner, as half a cylinder with a top that bends back over it. */
  arc?: ArcDef & { y: [number, number]; turn: number };
  /** Turning walls all around it. A gap of 0 has no hole and gets a roof unless `openTop` is set. */
  rings?: { r: number; y: [number, number]; gapDeg: number; secondsPerTurn: number; fromPhase?: number; openTop?: boolean }[];
}

/** A piece of a cylinder that faces +z: how far around it goes, and how far its top bends inward. */
export interface ArcDef { r: number; deg: number; arch: number }

/** A small half cylinder around the cameras, which moves with the head. */
export interface VisorDef extends ArcDef {
  hp: number;
  /** Seconds until it is back after it broke. */
  recharge: number;
  /** The middle of the cylinder on the unposed body, and how tall it is. */
  at: [number, number, number]; height: number;
}

/** One hexagon. `order` is when it appears while the shield is raised, from 0 to 1. */
export interface Cell { center: Vector3; rim: Vector3[]; order: number }

export interface Shell {
  cells: Cell[];
  /** Radians a second. */
  spin: number;
  fromPhase: number;
  /** The joint that carries it, or none when it turns around the body. */
  bone?: string;
  /** Distance to it along a ray that is already turned with it, or Infinity. */
  hit(o: Vec, d: Vec): number;
}

/** A bent pane in the shape of a hexagon, made of 37 hexagons. It faces +z. */
function pane({ at: [x0, y0, z0], height, bend }: { at: [number, number, number]; height: number; bend: number }): Shell {
  const N = 3, bone = SHIELD_JOINT;
  const w = height / (2 * N + 1), s = w / Math.sqrt(3), flat: { x: number; y: number }[] = [];
  for (let q = -N; q <= N; q++) for (let r = Math.max(-N, -q - N); r <= Math.min(N, N - q); r++) flat.push({ x: 1.5 * s * q, y: w * (r + q / 2) });
  const at = (x: number, y: number) => new Vector3(x0 + x, y0 + y, z0 - bend * (x * x + y * y));
  const cells = flat.map((c): Cell => ({
    center: at(c.x, c.y),
    rim: [[1, 0], [0.5, 0.5], [-0.5, 0.5], [-1, 0], [-0.5, -0.5], [0.5, -0.5]].map(([x, y]) => at(c.x + x * s, c.y + y * w)),
    order: Math.hypot(c.x, c.y) / (N * w),
  }));
  const filled = (x: number, y: number) => flat.some((c) => {
    const u = Math.abs(x - c.x) / s, v = Math.abs(y - c.y) / w;
    return v <= 0.501 && u + v <= 1.002;
  });
  return {
    cells, spin: 0, fromPhase: 1, bone,
    hit(o, d) {
      const x = o.x - x0, y = o.y - y0, z = o.z - z0;
      const a = bend * (d.x * d.x + d.y * d.y), b = d.z + 2 * bend * (x * d.x + y * d.y), c = z + bend * (x * x + y * y);
      const root = b * b - 4 * a * c;
      if (root < 0) return Infinity;
      const times = Math.abs(a) < 1e-9 ? [-c / b] : [(-b - Math.sqrt(root)) / (2 * a), (-b + Math.sqrt(root)) / (2 * a)];
      return times.find((t) => t >= 0 && filled(x + d.x * t, y + d.y * t)) ?? Infinity;
    },
  };
}

/** Half a cylinder of hexagons around `at`, cut straight at its edges. A shot is tested against the very triangles that are drawn. */
function arc({ r, deg, arch }: ArcDef, [x0, y0, z0]: [number, number, number], height: number, rows: number, bone?: string): Shell {
  const half = (r * deg * Math.PI) / 360, s = height / (1.5 * rows - 0.5), columns = Math.max(3, Math.round((2 * half) / (s * Math.sqrt(3)))), w = (2 * half) / columns;
  const at = (u: number, v: number) => {
    const a = u / r, k = v / height, back = arch * Math.max(0, (k - 0.45) / 0.55) ** 2, q = r - back;
    return new Vector3(x0 + Math.sin(a) * q, y0 + v - 0.14 * height * k * (u / half) ** 2, z0 + Math.cos(a) * q);
  };
  const cut = (u: number, v: number): [number, number] => [Math.max(-half, Math.min(half, u)), Math.max(0, Math.min(height, v))];
  const cells: Cell[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i <= columns; i++) {
    const u = -half + (i + (j % 2 ? 0 : 0.5)) * w, v = s * (0.5 + 1.5 * j);
    if (u > half + 0.01 * w) continue;
    const rim = [[0, 1], [0.5, 0.5], [0.5, -0.5], [0, -1], [-0.5, -0.5], [-0.5, 0.5]].map(([x, y]) => cut(u + x * w, v + y * s)), mid = [0, 1].map((n) => rim.reduce((t, c) => t + c[n], 0) / 6);
    cells.push({ center: at(mid[0], mid[1]), rim: rim.map(([x, y]) => at(x, y)), order: Math.hypot(u / half, (v / height - 0.5) * 0.8) / 1.08 });
  }
  return { cells, spin: 0, fromPhase: 1, bone, hit: against(cells) };
}

/** Distance along a ray to the closest triangle of these cells. */
function against(cells: Cell[]): Shell["hit"] {
  const flat = cells.flatMap((c) => c.rim.flatMap((a, i) => {
    const b = c.rim[(i + 1) % c.rim.length], e = a.clone().sub(c.center), f = b.clone().sub(c.center);
    return e.clone().cross(f).lengthSq() < 1e-12 ? [] : [...c.center.toArray(), ...e.toArray(), ...f.toArray()];
  }));
  const middle = cells.reduce((t, c) => t.addScaledVector(c.center, 1 / cells.length), new Vector3());
  const far = Math.max(...cells.flatMap((c) => c.rim.map((p) => p.distanceTo(middle)))) ** 2;
  return (o, d) => {
    const x = middle.x - o.x, y = middle.y - o.y, z = middle.z - o.z, t = x * d.x + y * d.y + z * d.z;
    if (x * x + y * y + z * z - t * t > far) return Infinity;
    let best = Infinity;
    for (let i = 0; i < flat.length; i += 9) {
      const ex = flat[i + 3], ey = flat[i + 4], ez = flat[i + 5], fx = flat[i + 6], fy = flat[i + 7], fz = flat[i + 8];
      const px = d.y * fz - d.z * fy, py = d.z * fx - d.x * fz, pz = d.x * fy - d.y * fx, det = ex * px + ey * py + ez * pz;
      if (Math.abs(det) < 1e-12) continue;
      const sx = o.x - flat[i], sy = o.y - flat[i + 1], sz = o.z - flat[i + 2], u = (sx * px + sy * py + sz * pz) / det;
      if (u < -1e-6 || u > 1 + 1e-6) continue;
      const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, v = (d.x * qx + d.y * qy + d.z * qz) / det;
      if (v < -1e-6 || u + v > 1 + 1e-6) continue;
      const far = (fx * qx + fy * qy + fz * qz) / det;
      if (far >= 0 && far < best) best = far;
    }
    return best;
  };
}

/** A wall all around without any hole, with an optional low roof over it. */
function closed(r: number, low: number, high: number, secondsPerTurn: number, fromPhase: number, openTop = false): Shell {
  const columns = Math.round((2 * Math.PI * r) / 1.15), w = (2 * Math.PI * r) / columns, rows = Math.max(2, Math.round((high - low) / (w * 0.87))), s = (high - low) / (1.5 * rows - 0.5);
  const at = (along: number, y: number, q = r) => new Vector3(Math.sin(along / r) * q, y, Math.cos(along / r) * q), cells: Cell[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const u = (i + (j % 2) / 2) * w, v = low + s * (0.5 + 1.5 * j), y = (k: number) => Math.max(low, Math.min(high, v + k * s));
    cells.push({ center: at(u, (y(1) + y(-1)) / 2), rim: [[0, 1], [0.5, 0.5], [0.5, -0.5], [0, -1], [-0.5, -0.5], [-0.5, 0.5]].map(([x, k]) => at(u + x * w, y(k))), order: j / rows });
  }
  if (!openTop) {
    // The roof: rings of plates up to its middle.
    const levels = 4, rise = r * 0.22, top = (q: number) => high + rise * (1 - (q / r) ** 2);
    for (let j = 0; j < levels; j++) {
      const a = r * (1 - j / levels), b = r * (1 - (j + 1) / levels), n = columns;
      for (let i = 0; i < n; i++) {
        const p = (k: number, q: number) => at((k / n) * 2 * Math.PI * r, top(q), q);
        cells.push({ center: p(i + 0.5, (a + b) / 2), rim: [p(i, a), p(i + 0.5, a), p(i + 1, a), ...(b > 0.01 ? [p(i + 1, b), p(i, b)] : [p(i, 0)])], order: 1 });
      }
    }
  }
  return { cells, spin: (2 * Math.PI) / secondsPerTurn, fromPhase, hit: against(cells) };
}

function ring({ r, y: [low, high], gapDeg, secondsPerTurn, fromPhase = 1, openTop = false }: NonNullable<HexDef["rings"]>[number]): Shell {
  if (!gapDeg) return closed(r, low, high, secondsPerTurn, fromPhase, openTop);
  const columns = Math.round((2 * Math.PI * r) / 1.15), w = (2 * Math.PI * r) / columns;
  const rows = Math.round(((high - low) / (w / Math.sqrt(3)) - 2) / 1.5) + 1, s = (high - low) / (1.5 * (rows - 1) + 2);
  const open = (gapDeg * Math.PI) / 360, flat: { along: number; y: number }[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const a = ((i + (j % 2) / 2) / columns) * 2 * Math.PI;
    // The gap is behind it at first.
    if (Math.abs(a - Math.PI) > open) flat.push({ along: a * r, y: low + s + 1.5 * s * j });
  }
  const at = (along: number, y: number) => new Vector3(Math.sin(along / r) * r, y, Math.cos(along / r) * r);
  const cells = flat.map((c): Cell => ({
    center: at(c.along, c.y),
    rim: [[0, 1], [0.5, 0.5], [0.5, -0.5], [0, -1], [-0.5, -0.5], [-0.5, 0.5]].map(([x, v]) => at(c.along + x * w, c.y + v * s)),
    order: (1 - Math.cos(c.along / r)) / 2,
  }));
  const round = 2 * Math.PI * r;
  const filled = (x: number, y: number, z: number) => {
    if (y < low || y > high) return false;
    const along = Math.atan2(x, z) * r;
    return flat.some((c) => {
      const u = Math.abs(((((along - c.along) % round) + round * 1.5) % round) - round / 2) / w;
      return u <= 0.501 && u + Math.abs(y - c.y) / s <= 1.002;
    });
  };
  return {
    cells, spin: (2 * Math.PI) / secondsPerTurn, fromPhase,
    hit(o, d) {
      const m = d.x * d.x + d.z * d.z, h = o.x * d.x + o.z * d.z, root = h * h - m * (o.x * o.x + o.z * o.z - r * r);
      if (root < 0 || m < 1e-9) return Infinity;
      for (const t of [(-h - Math.sqrt(root)) / m, (-h + Math.sqrt(root)) / m]) {
        if (t >= 0 && filled(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t)) return t;
      }
      return Infinity;
    },
  };
}

export const shells = (def: HexDef): Shell[] => [...(def.pane ? [pane(def.pane)] : []), ...(def.arc ? [arc(def.arc, [0, def.arc.y[0], 0], def.arc.y[1] - def.arc.y[0], 7)] : []), ...(def.rings ?? []).map(ring)];

export const visorShell = (def: VisorDef): Shell => arc(def, [def.at[0], def.at[1] - def.height / 2, def.at[2]], def.height, 3, "head");
export const scaledVisor = (def: VisorDef, k: number): VisorDef => ({ ...def, at: def.at.map((n) => n * k) as [number, number, number], height: def.height * k, r: def.r * k, arch: def.arch * k });

export const scaledHex = (def: HexDef, k: number): HexDef => ({
  ...def, pane: def.pane && { ...def.pane, at: def.pane.at.map((n) => n * k) as [number, number, number], height: def.pane.height * k, bend: def.pane.bend / k },
  arc: def.arc && { ...def.arc, r: def.arc.r * k, arch: def.arc.arch * k, y: [def.arc.y[0] * k, def.arc.y[1] * k] },
});
