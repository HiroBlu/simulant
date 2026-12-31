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
  /** Seconds it is stunned when the shield is shot away. */
  stagger: number;
  /** Held in one hand: where its middle is on the unposed body, and how strongly it bends back. `turn` is how fast its owner can follow the player behind it, in radians a second. */
  pane?: { at: [number, number, number]; height: number; bend: number; turn: number };
  /** Turning walls with a gap to shoot through. */
  rings?: { r: number; y: [number, number]; gapDeg: number; secondsPerTurn: number; fromPhase?: number }[];
}

/** A small pane over the cameras, which moves with the head. */
export interface VisorDef {
  hp: number;
  /** Seconds until it is back after it broke. */
  recharge: number;
  /** Its middle on the unposed body, how tall it is, and how strongly it bends back. */
  at: [number, number, number]; height: number; bend: number;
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

/** A bent pane in the shape of a hexagon, made of 37 hexagons, or 19 with two rows around the middle one. It faces +z. */
function pane({ at: [x0, y0, z0], height, bend }: { at: [number, number, number]; height: number; bend: number }, bone = SHIELD_JOINT, N = 3): Shell {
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

function ring({ r, y: [low, high], gapDeg, secondsPerTurn, fromPhase = 1 }: NonNullable<HexDef["rings"]>[number]): Shell {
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

export const shells = (def: HexDef): Shell[] => [...(def.pane ? [pane(def.pane)] : []), ...(def.rings ?? []).map(ring)];

export const visorShell = (def: VisorDef): Shell => pane(def, "head", 2);
export const scaledVisor = (def: VisorDef, k: number): VisorDef => ({ ...def, at: def.at.map((n) => n * k) as [number, number, number], height: def.height * k, bend: def.bend / k });

export const scaledHex = (def: HexDef, k: number): HexDef => ({
  ...def, pane: def.pane && { ...def.pane, at: def.pane.at.map((n) => n * k) as [number, number, number], height: def.pane.height * k, bend: def.pane.bend / k },
});
