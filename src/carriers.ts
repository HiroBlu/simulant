import { Matrix4 } from "three";
import type { Vec } from "./body.ts";
import type { Box, Role } from "./map.ts";
import type { Placed, Solid } from "./objects.ts";
import type { Player } from "./player.ts";
import type { Surface } from "./surfaces.ts";

// Solid boxes that move with their object, such as a floating slab or a lift. They go by the time of the game, always along the same
// way, and take along who stands on them.

/** GUESS: it jumped rather than moved, such as after you were revived. In metres. */
const JUMPED = 1;
const between = (p: Vec, r: number, b: Box) => p.x + r > b.minX && p.x - r < b.maxX && p.z + r > b.minZ && p.z - r < b.maxZ;

class Carrier {
  /** The same box for as long as the game lasts, so that everything that stops at walls stops here too. */
  readonly box: Box = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
  readonly surface: Role;
  readonly steps?: Surface;
  private placed: Placed;
  private solid: Solid;

  constructor(placed: Placed, solid: Solid) {
    this.placed = placed;
    this.solid = solid;
    this.surface = solid.surface ?? "base";
    this.steps = solid.steps;
  }
  place(pose: Map<string, Matrix4>) { this.placed.moveBox(this.solid, pose, this.box); }
}

export class Carriers {
  readonly list: Carrier[] = [];
  /** What the player stands on, and how fast that moves. */
  riding: Carrier | null = null;
  private speed: Vec = { x: 0, y: 0, z: 0 };
  private groups: { placed: Placed; carriers: Carrier[] }[] = [];
  private pose = new Map<string, Matrix4>();

  constructor(objects: Placed[]) {
    for (const placed of objects) {
      const carriers = placed.object.carried.map((s) => new Carrier(placed, s));
      if (!carriers.length) continue;
      this.groups.push({ placed, carriers });
      this.list.push(...carriers);
    }
    this.place(0);
  }

  private place(time: number) {
    for (const { placed, carriers } of this.groups) {
      placed.object.pose(placed.at, placed.turned, time, 0, this.pose);
      for (const c of carriers) c.place(this.pose);
    }
  }

  /** Moves everything to where it is at this time, and the player with it. */
  step(time: number, dt: number, player: Player) {
    if (!this.list.length) return;
    const before = this.list.map((c) => ({ ...c.box }));
    this.place(time);
    this.riding = null;
    this.list.forEach((c, i) => {
      const old = before[i], b = c.box, by = { x: b.minX - old.minX, y: b.maxY - old.maxY, z: b.minZ - old.minZ };
      if (Math.hypot(by.x, by.y, by.z) > JUMPED) return;
      const p = player.pos, r = player.halfWidth, way = player.climbing;
      if (way) {
        // Halfway up its edge.
        if (between(way.to, r, old) && Math.abs(way.to.y - old.maxY) < 0.05) for (const at of [way.from, way.to, p]) { at.x += by.x; at.y += by.y; at.z += by.z; }
        return;
      }
      if (player.grounded && between(p, r, old) && Math.abs(p.y - old.maxY) < 0.02) {
        player.carry(by.x, b.maxY, by.z);
        this.riding = c;
        this.speed = { x: by.x / dt, y: by.y / dt, z: by.z / dt };
      } else if (between(p, r, b) && p.y < b.maxY && p.y + player.height > b.minY) this.push(player, b, by);
    });
  }

  /** It ran into the player from the side, from above or from below. */
  private push({ pos: p, vel, halfWidth: r, height }: Player, b: Box, by: Vec) {
    if (p.y > b.maxY - 0.5) p.y = b.maxY;
    else if (p.y + height < b.minY + 0.5) { p.y = b.minY - height; vel.y = Math.min(vel.y, by.y); }
    else if (Math.abs(by.x) > Math.abs(by.z)) p.x = by.x > 0 ? b.maxX + r : b.minX - r;
    else p.z = by.z > 0 ? b.maxZ + r : b.minZ - r;
  }

  /** Whoever jumps off keeps the speed of what they stood on. */
  leave(player: Player) {
    if (!this.riding || player.grounded || player.dashing || player.climbing) return;
    player.vel.x += this.speed.x;
    player.vel.y += Math.max(0, this.speed.y);
    player.vel.z += this.speed.z;
    this.riding = null;
  }
}
