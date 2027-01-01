import type { Box, Deck } from "./map.ts";
import type { Vec } from "./body.ts";

const LOW = 0.35, HIGH = 2.4; // anything solid this far above the floor blocks a walker
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Pathfinding on one floor: a one-metre grid of distances to one goal, shared by every walker. */
export class FlowField {
  private open: Uint8Array;
  private distance: Float32Array;
  private floor: Deck;
  private radius: number;
  private w: number;
  private h: number;

  constructor(walls: Box[], floor: Deck, radius: number) {
    this.floor = floor;
    this.radius = radius;
    this.w = Math.ceil(floor.x1 - floor.x0);
    this.h = Math.ceil(floor.z1 - floor.z0);
    this.open = new Uint8Array(this.w * this.h);
    this.distance = new Float32Array(this.w * this.h);
    this.rebuild(walls);
  }

  /** Marks which cells are clear. Call again when something solid appears or goes. */
  rebuild(walls: Box[]) {
    const { radius, w, h, floor } = this, low = floor.top + LOW, high = floor.top + HIGH;
    this.open.fill(1);
    // Each wall marks only the cells it touches. Asking every cell about every wall froze the game on maps with thousands of them.
    for (const b of walls) {
      if (b.maxY <= low || b.minY >= high) continue;
      const x0 = b.minX - radius, x1 = b.maxX + radius, z0 = b.minZ - radius, z1 = b.maxZ + radius;
      const i0 = Math.max(0, Math.floor(x0 - floor.x0 - 0.5)), i1 = Math.min(w - 1, Math.ceil(x1 - floor.x0 - 0.5));
      const j0 = Math.max(0, Math.floor(z0 - floor.z0 - 0.5)), j1 = Math.min(h - 1, Math.ceil(z1 - floor.z0 - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const [x, z] = this.centre(i, j);
        if (x > x0 && x < x1 && z > z0 && z < z1) this.open[j * w + i] = 0;
      }
    }
  }

  /** Distances to a goal of its own over the same map. */
  fork(): FlowField {
    const f = Object.create(FlowField.prototype) as FlowField;
    Object.assign(f, this, { distance: new Float32Array(this.w * this.h) });
    return f;
  }

  isOpen(x: number, z: number): boolean {
    const [i, j] = this.cell(x, z);
    return this.at(i, j);
  }

  private at(i: number, j: number) {
    return i >= 0 && j >= 0 && i < this.w && j < this.h && this.open[j * this.w + i] === 1;
  }

  aim(goal: Vec) {
    const { w } = this;
    this.distance.fill(Infinity);
    const start = this.nearestOpen(goal.x, goal.z);
    if (start < 0) return;
    // Breadth-first with diagonal costs. Cells may be revisited when a shorter way turns up.
    this.distance[start] = 0;
    const queue = [start];
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q], i = c % w, j = (c - i) / w;
      for (const [di, dj] of STEPS) {
        if (!this.canStep(i, j, di, dj)) continue;
        const n = (j + dj) * w + i + di, d = this.distance[c] + (di && dj ? 1.414 : 1);
        if (d < this.distance[n] - 0.01) {
          this.distance[n] = d;
          queue.push(n);
        }
      }
    }
  }

  /** Unit direction toward the goal, or null when there is no route or the walker has arrived. */
  direction(x: number, z: number): { x: number; z: number } | null {
    const { w } = this;
    const [i, j] = this.cell(x, z);
    const here = this.at(i, j) ? this.distance[j * w + i] : Infinity;
    let best = here, to: [number, number] | null = null;
    for (const [di, dj] of STEPS) {
      if (!this.at(i + di, j + dj) || (here < Infinity && !this.canStep(i, j, di, dj))) continue;
      const d = this.distance[(j + dj) * w + i + di];
      if (d < best) {
        best = d;
        to = this.centre(i + di, j + dj);
      }
    }
    if (!to) return null;
    const l = Math.hypot(to[0] - x, to[1] - z) || 1;
    return { x: (to[0] - x) / l, z: (to[1] - z) / l };
  }

  private canStep(i: number, j: number, di: number, dj: number) {
    return this.at(i + di, j + dj) && (!di || !dj || (this.at(i + di, j) && this.at(i, j + dj)));
  }

  private nearestOpen(x: number, z: number): number {
    const { w } = this;
    let best = Infinity, found = -1;
    for (let c = 0; c < this.open.length; c++) {
      if (!this.open[c]) continue;
      const [cx, cz] = this.centre(c % w, Math.floor(c / w));
      const d = Math.hypot(cx - x, cz - z);
      if (d < best) { best = d; found = c; }
    }
    return found;
  }

  private cell(x: number, z: number): [number, number] {
    return [Math.floor(x - this.floor.x0), Math.floor(z - this.floor.z0)];
  }

  private centre(i: number, j: number): [number, number] {
    return [this.floor.x0 + i + 0.5, this.floor.z0 + j + 0.5];
  }
}
