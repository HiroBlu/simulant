// Exact ray test for a "slab" part, so the triangular core is hit where it is drawn.
// o and d are {x, y, z} in the part's own space (BuiltPart.toLocal), d a unit vector.
// pad (metres) grows the shape evenly. mirrored: the copy on the other side.
// Returns the distance to the surface, 0 from inside, Infinity for a miss.
const cache = new WeakMap();

function planes(part, mirrored) {
  let both = cache.get(part);
  if (!both) cache.set(part, (both = []));
  const k = mirrored ? 1 : 0;
  if (both[k]) return both[k];
  const h = part.size[1] / 2, m = mirrored ? -1 : 1, out = [[0, 1, 0, h], [0, -1, 0, h]];
  const at = (c, y) => [c[0] * m, y, c[1]];
  const n = part.bottom.length, mid = [0, 0, 0];
  for (const c of [...part.bottom.map((c) => at(c, -h)), ...part.top.map((c) => at(c, h))]) c.forEach((v, i) => (mid[i] += v / (2 * n)));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = at(part.bottom[i], -h), b = at(part.bottom[j], -h), c = at(part.top[i], h);
    const u = b.map((v, e) => v - a[e]), w = c.map((v, e) => v - a[e]);
    let q = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...q);
    if (l < 1e-9) continue;
    q = q.map((v) => v / l);
    if (q.reduce((s, v, e) => s + v * (mid[e] - a[e]), 0) > 0) q = q.map((v) => -v);
    out.push([...q, q.reduce((s, v, e) => s + v * a[e], 0)]);
  }
  return (both[k] = out);
}

export function raySlab(o, d, part, pad = 0, mirrored = false) {
  let near = 0, far = Infinity;
  for (const [x, y, z, w] of planes(part, mirrored)) {
    const gap = w + pad - (x * o.x + y * o.y + z * o.z), along = x * d.x + y * d.y + z * d.z;
    if (Math.abs(along) < 1e-9) { if (gap < 0) return Infinity; continue; }
    const t = gap / along;
    if (along < 0) near = Math.max(near, t); else far = Math.min(far, t);
    if (near > far) return Infinity;
  }
  return near;
}
