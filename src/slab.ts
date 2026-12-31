import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry, Vector2 } from "three";
import type { BuiltPart, Part } from "./models.ts";

/** Builds a "slab", a convex block with flat faces. From slab.mjs beside the enemy designs. */
export function slabGeometry(part: Part, mirrored: boolean): BufferGeometry {
  const h = part.size[1] / 2, m = mirrored ? -1 : 1;
  let lo = part.bottom!.map(([x, z]) => [x * m, -h, z]), hi = part.top!.map(([x, z]) => [x * m, h, z]);
  const area = lo.reduce((s, p, i) => {
    const q = lo[(i + 1) % lo.length];
    return s + p[0] * q[2] - q[0] * p[2];
  }, 0);
  if (area > 0) {
    lo = lo.reverse();
    hi = hi.reverse();
  }
  const v: number[] = [], tri = (...p: number[][]) => p.forEach((q) => v.push(...q));
  for (let i = 0; i < lo.length; i++) {
    const j = (i + 1) % lo.length;
    tri(lo[i], lo[j], hi[j]);
    tri(lo[i], hi[j], hi[i]);
    if (i > 0 && j > 0) {
      tri(hi[0], hi[i], hi[j]);
      tri(lo[0], lo[j], lo[i]);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/** The shape of any part, around its own middle. */
export function partShape(p: BuiltPart): BufferGeometry {
  const s = p.size;
  if (p.shape === "slab") return slabGeometry(p, p.side < 0);
  if (p.shape === "ring") {
    const [r, h, t, sides] = s, edge = [[r - t, -h / 2], [r, -h / 2], [r, h / 2], [r - t, h / 2], [r - t, -h / 2]];
    return new LatheGeometry(edge.map(([x, y]) => new Vector2(x, y)), sides);
  }
  if (p.shape === "ball") return new IcosahedronGeometry(s[0] / 2, 1);
  return p.shape === "box" ? new BoxGeometry(s[0], s[1], s[2]) : new CylinderGeometry(s[0], s[1], s[2], s[3], 1, !!p.hollow);
}
