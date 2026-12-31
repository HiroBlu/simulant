import { drag, s } from "./dom.ts";

/** Points of an outline that can be dragged. A double click on an edge adds a point, and on a point it removes it. */
export interface Outline {
  points: number[][];
  /** Which numbers of a point go right and up. A value below 0 can't happen, so ~i flips that one. */
  across: number;
  up: number;
  color?: string;
}

const SIZE = 220;
/** Draws outlines over each other at one scale. `change` gets the list with the changed one, and whether the drag is over. */
export function outlines(all: Outline[], change: (list: number, points: number[][], done: boolean) => void, { least = 3, middle = true } = {}): SVGElement {
  const pick = (p: number[], i: number) => (i < 0 ? -p[~i] : p[i]);
  const xs = all.flatMap((o) => o.points.map((p) => pick(p, o.across))), ys = all.flatMap((o) => o.points.map((p) => pick(p, o.up)));
  if (middle) { xs.push(0); ys.push(0); }
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], span = Math.max(x1 - x0, y1 - y0, 1e-3) * 1.2, k = SIZE / span;
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, sx = (v: number) => SIZE / 2 + (v - mx) * k, sy = (v: number) => SIZE / 2 - (v - my) * k;
  const root = s("svg", { viewBox: `0 0 ${SIZE} ${SIZE}`, class: "outline" });
  root.append(s("path", { d: `M${sx(0)} 0V${SIZE}M0 ${sy(0)}H${SIZE}`, class: "axis" }));
  const above: Element[] = [];
  all.forEach((o, n) => {
    const now = o.points.map((p) => [...p]), shape = s("polygon", { class: "shape", style: o.color ? `--c:${o.color}` : undefined }), dots: Element[] = [];
    const draw = () => { shape.setAttribute("points", now.map((p) => `${sx(pick(p, o.across))},${sy(pick(p, o.up))}`).join(" ")); dots.forEach((d, i) => { d.setAttribute("cx", String(sx(pick(now[i], o.across)))); d.setAttribute("cy", String(sy(pick(now[i], o.up)))); }); };
    const set = (p: number[], i: number, v: number) => { p[i < 0 ? ~i : i] = Math.round((i < 0 ? -v : v) * 1e4) / 1e4; };
    root.append(shape);
    now.forEach((p, i) => {
      const dot = s("circle", { r: 5, class: "dot", tabindex: 0, "aria-label": `Point ${i + 1}`, style: o.color ? `--c:${o.color}` : undefined });
      dot.addEventListener("pointerdown", (e) => {
        const from = [...p], scale = SIZE / (root as unknown as SVGSVGElement).getBoundingClientRect().width / k;
        let moved = false;
        drag(e as PointerEvent, (dx, dy) => { moved = true; set(p, o.across, pick(from, o.across) + dx * scale); set(p, o.up, pick(from, o.up) - dy * scale); draw(); change(n, now.map((q) => [...q]), false); }, () => { if (moved) change(n, now.map((q) => [...q]), true); });
      });
      dot.addEventListener("dblclick", (e) => { e.stopPropagation(); if (now.length > least) change(n, now.filter((_, j) => j !== i), true); });
      dot.addEventListener("keydown", (e) => {
        const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[(e as KeyboardEvent).key];
        if (!step) return;
        e.preventDefault();
        set(p, o.across, pick(p, o.across) + (step[0] * span) / 200);
        set(p, o.up, pick(p, o.up) + (step[1] * span) / 200);
        draw();
        change(n, now.map((q) => [...q]), false);
      });
      dots.push(dot);
      above.push(dot);
    });
    draw();
    shape.addEventListener("dblclick", (e) => {
      const box = (root as unknown as SVGSVGElement).getBoundingClientRect(), px = (((e as MouseEvent).clientX - box.left) / box.width) * SIZE, py = (((e as MouseEvent).clientY - box.top) / box.height) * SIZE;
      let best = 0, near = Infinity;
      now.forEach((a, i) => {
        const b = now[(i + 1) % now.length], ax = sx(pick(a, o.across)), ay = sy(pick(a, o.up)), bx = sx(pick(b, o.across)), by = sy(pick(b, o.up)), l = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l)), d = Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
        if (d < near) { near = d; best = i; }
      });
      const a = now[best], b = now[(best + 1) % now.length], added = a.map((v, i) => Math.round(((v + b[i]) / 2) * 1e4) / 1e4);
      change(n, [...now.slice(0, best + 1), added, ...now.slice(best + 1)], true);
    });
  });
  // Points lie above every surface, so that one outline never hides those of another.
  root.append(...above);
  return root as SVGElement;
}
