/** The electricity at the edges of the view while a stun slows the player. It never reaches the middle, so you can keep fighting. */
const ARCS = 16;
const RENEW = 0.05; // seconds until the next arc jumps. The others stand still, so the whole never flickers.
const REACH = 0.2; // how far in it comes, as part of the shorter side of the view

type Point = [number, number];

/** One arc: it leaves the edge, runs along it and comes back, with a side branch. Points are pixels. */
export function arc(w: number, h: number, start: number, random = Math.random): Point[][] {
  const deep = Math.min(w, h) * REACH, around = 2 * (w + h);
  // Turns a distance along the border and a depth into a place on the screen.
  const at = (along: number, depth: number): Point => {
    let s = ((along % around) + around) % around;
    if (s < w) return [s, depth];
    if ((s -= w) < h) return [w - depth, s];
    if ((s -= h) < w) return [w - s, h - depth];
    return [depth, h - (s - w)];
  };
  const from = start * around, long = Math.min(w, h) * (0.3 + 0.35 * random()), steps = 9;
  const main: Point[] = [], branch: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const k = i / steps, depth = deep * Math.sin(Math.PI * k) * (0.35 + 0.65 * random());
    main.push(at(from + long * k, depth));
    if (i === 3) branch.push(main[i], at(from + long * (k + 0.05), Math.min(deep, depth + deep * 0.3)), at(from + long * (k + 0.02), deep * (0.8 + 0.2 * random())));
  }
  return [main, branch];
}

export class Zap {
  private canvas = document.createElement("canvas");
  private arcs: Point[][][] = [];
  private next = 0;
  private untilNext = 0;
  private still = matchMedia("(prefers-reduced-motion: reduce)");

  /** The canvas lies right over the scope, below everything else on the screen. */
  constructor(scope: HTMLElement) {
    // A blue haze that is steady, and clear in the middle.
    this.canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;visibility:hidden;"
      + "background:radial-gradient(ellipse 72% 72% at 50% 50%, transparent 55%, rgb(20 92 190 / .4) 82%, rgb(8 40 120 / .8))";
    this.canvas.setAttribute("aria-hidden", "true");
    scope.after(this.canvas);
  }

  /** `daze` is how badly the player is stunned, from 0 to 1. The brightness follows it evenly: no flashing. */
  update(daze: number, dt: number) {
    this.canvas.style.visibility = daze > 0 ? "visible" : "hidden";
    if (daze <= 0) {
      this.arcs = [];
      return;
    }
    this.canvas.style.opacity = String(daze);
    const w = innerWidth, h = innerHeight, make = (i: number) => arc(w, h, (i + Math.random() * 0.7) / ARCS);
    if (!this.arcs.length || this.canvas.width !== w || this.canvas.height !== h) this.arcs = Array.from({ length: ARCS }, (_, i) => make(i));
    else if (this.still.matches || (this.untilNext -= dt) > 0) return;
    else {
      // Steps of five go all around the edge without two neighbours in a row.
      this.next = (this.next + 5) % ARCS;
      this.arcs[this.next] = make(this.next);
    }
    this.untilNext = RENEW;
    this.draw(w, h);
  }

  private draw(w: number, h: number) {
    this.canvas.width = w;
    this.canvas.height = h;
    const c = this.canvas.getContext("2d")!, size = Math.min(w, h) / 900;
    c.lineJoin = "miter";
    // A blue rim keeps the white core readable against the bright sky.
    for (const lines of this.arcs) for (const [color, width] of [["rgb(54 174 255 / .35)", 16], ["#36AEFF", 7], ["#F2FBFF", 2.8]] as const) {
      c.strokeStyle = color;
      lines.forEach((line, n) => {
        c.lineWidth = width * size * (n ? 0.6 : 1);
        c.beginPath();
        line.forEach(([x, y], j) => (j ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.stroke();
      });
    }
  }
}
