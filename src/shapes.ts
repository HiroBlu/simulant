import { BoxGeometry, BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, Euler, ExtrudeGeometry, Float32BufferAttribute, Matrix4, OctahedronGeometry, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// The shapes that guns, arms and their editor are made of. The game and the editor both build them here, so they always look the same.
// Three.js coordinates: x right, y up, -z forward.

type V3 = [number, number, number];

/** One shape in an asset file. `pos`, `rot` (radians) and `scale` place it. */
export interface Piece {
  id: string;
  type: "box" | "roundedBox" | "tube" | "cylinder" | "sphere" | "cone" | "torus" | "plate" | "dart" | "bar" | "block" | "capsule" | "octahedron";
  /** What moves it: the magazine, slide or lid of a gun, or the forearm. Left out, it is part of the body. */
  group?: string;
  /** One of the colours of the theme, or a colour of its own. */
  tone?: string;
  color?: string;
  opacity?: number;
  pos: V3;
  rot?: V3;
  scale?: V3;
  /** Lights up with each shot, in this order from 0. */
  pulse?: number;
  /** Tube: from its foot to its top, with this many sides. Dart: also `length` and `width`. */
  radiusBottom?: number; radiusTop?: number; height?: number; segments?: number;
  length?: number; width?: number;
  /** Plate: a side outline of [forward, up] points, cut from a sheet this thick with chamfered edges. */
  points?: [number, number][]; depth?: number; bevel?: number;
  /** Block: two outlines of equal length, as [right, up, forward], joined into a closed, flat-sided shape. */
  bottom?: V3[]; top?: V3[];
  /** Bar: a straight bar between two points. */
  from?: V3; to?: V3; thick?: number;
  /** Rounded box: the share of its size that is round. */
  radius?: number;
}
export const PIECE_TYPES: Piece["type"][] = ["box", "roundedBox", "tube", "cylinder", "sphere", "cone", "torus", "plate", "dart", "bar", "block", "capsule", "octahedron"];

function block(low: V3[], high: V3[]): BufferGeometry {
  const n = low.length, all = [...low, ...high], v: number[] = [];
  const mid = [0, 1, 2].map((i) => all.reduce((sum, p) => sum + p[i], 0) / all.length);
  const face = (...t: V3[]) => {
    const [p, q, r] = t, u = q.map((c, i) => c - p[i]), w = r.map((c, i) => c - p[i]);
    const out = (u[1] * w[2] - u[2] * w[1]) * (p[0] - mid[0]) + (u[2] * w[0] - u[0] * w[2]) * (p[1] - mid[1]) + (u[0] * w[1] - u[1] * w[0]) * (p[2] - mid[2]);
    // Forward is -z on screen, which turns every face around once more.
    for (const [x, y, f] of out > 0 ? [p, r, q] : t) v.push(x, y, -f);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    face(low[i], low[j], high[j]);
    face(low[i], high[j], high[i]);
    if (i > 0 && j > 0) { face(high[0], high[i], high[j]); face(low[0], low[i], low[j]); }
  }
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(v, 3));
}

function plate(points: [number, number][], depth: number, bevel: number): BufferGeometry {
  const c = Math.min(bevel, depth * 0.3), outline = new Shape(points.map(([f, y]) => new Vector2(f, y)));
  return new ExtrudeGeometry(outline, { depth: depth - 2 * c, bevelEnabled: c > 0, bevelThickness: c, bevelSize: c, bevelOffset: -c, bevelSegments: 1 })
    .translate(0, 0, -(depth - 2 * c) / 2).rotateY(Math.PI / 2);
}

function bar(from: V3, to: V3, thick: number, wide: number): BufferGeometry {
  const d = new Vector3(...to).sub(new Vector3(...from)), g = new BoxGeometry(wide, thick, d.length());
  // `thick` is up and down for bars along the gun, and front to back for bars across it.
  const z = d.normalize(), up = Math.abs(z.z) > 0.2 ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1), x = up.cross(z).normalize();
  return g.applyMatrix4(new Matrix4().makeBasis(x, z.clone().cross(x), z));
}

function dart(length: number, width: number, height: number): BufferGeometry {
  const l = length / 2, w = width / 2;
  return block([[-0.004, 0, l], [-w, 0, -l * 0.2], [-w * 0.45, 0, -l], [w * 0.45, 0, -l], [w, 0, -l * 0.2], [0.004, 0, l]],
    [[-0.002, height * 0.35, l - 0.015], [-w * 0.4, height, -l * 0.2], [-w * 0.28, height, -l + 0.01], [w * 0.28, height, -l + 0.01], [w * 0.4, height, -l * 0.2], [0.002, height * 0.35, l - 0.015]]);
}

/** A piece around its own middle, before it is placed. */
export function pieceShape(p: Piece): BufferGeometry {
  switch (p.type) {
    case "box": return new BoxGeometry(1, 1, 1);
    case "roundedBox": return new RoundedBoxGeometry(1, 1, 1, p.segments ?? 4, p.radius ?? 0.14);
    case "tube": return new CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, p.segments ?? 8).rotateY(Math.PI / (p.segments ?? 8));
    case "cylinder": return new CylinderGeometry(0.5, 0.5, 1, 20);
    case "sphere": return new SphereGeometry(0.5, 24, 16);
    case "cone": return new ConeGeometry(0.5, 1, 20);
    case "torus": return new TorusGeometry(0.4, 0.14, 16, 32);
    case "capsule": return new CapsuleGeometry(0.32, 0.5, 8, 16);
    case "octahedron": return new OctahedronGeometry(0.5);
    case "plate": return plate(p.points!, p.depth!, p.bevel ?? 0.006);
    case "block": return block(p.bottom!, p.top!);
    case "bar": return bar(p.from!, p.to!, p.thick!, p.width ?? p.thick!);
    case "dart": return dart(p.length!, p.width!, p.height!);
  }
}

/** Edges sharper than this many degrees are outlined. */
export const crease = ({ type }: Piece) => (type === "block" || type === "dart" ? 9 : 28);

export const placement = ({ pos, rot = [0, 0, 0], scale = [1, 1, 1] }: Piece) =>
  new Matrix4().compose(new Vector3(...pos), new Quaternion().setFromEuler(new Euler(...rot)), new Vector3(...scale));

export { block as blockShape, plate as plateShape };
