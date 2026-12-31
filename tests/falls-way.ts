// Finds its way over the slabs of the Falls the way a careful player would: waits until the next one is close, jumps, jumps again in
// the air and steers to where it will be.
import { PLAYER } from "../src/config.ts";
import type { Vec } from "../src/body.ts";
import type { Game, Input } from "../src/game.ts";
import type { Box } from "../src/map.ts";
import { idle } from "./pilot.ts";

export class Hopper {
  private air = 0;
  private last = new Map<number, Vec>();
  private g: Game;
  constructor(g: Game) { this.g = g; }

  private middle(b: Box): Vec { return { x: (b.minX + b.maxX) / 2, y: b.maxY, z: (b.minZ + b.maxZ) / 2 }; }

  /** Counts the time in the air. Once every step. */
  tick(dt: number) { this.air = this.g.player.grounded ? 0 : this.air + dt; }

  /** One step towards a slab, a stone or a spot. `jump` is whether it takes a jump to get there. */
  to(goal: Vec, speed: Vec, dt: number, jump: boolean): Input {
    const { player } = this.g, p = player.pos, up = PLAYER.gravity;
    // How long it is in the air, with the second jump at the top of the first.
    const high = PLAYER.jumpHeight + PLAYER.airJumpHeight, t = Math.sqrt((2 * PLAYER.jumpHeight) / up) + Math.sqrt((2 * PLAYER.airJumpHeight) / up) + Math.sqrt((2 * Math.max(0.1, high - (goal.y - p.y))) / up);
    const left = Math.max(0.05, t - this.air), at = { x: goal.x + speed.x * left, z: goal.z + speed.z * left }, dx = at.x - p.x, dz = at.z - p.z, d = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dx, -dz);
    if (!player.grounded) return { ...idle, yaw, forward: Math.min(1, d / left / PLAYER.sprintSpeed * 1.25), sprint: true, jump: Math.abs(this.air - 0.39) < dt / 2 };
    if (!jump) return { ...idle, yaw, forward: Math.min(1, d) };
    const ready = d < PLAYER.sprintSpeed * t * 0.8 && goal.y - p.y < high - 0.6 && goal.y + speed.y * t - p.y < high - 0.4;
    return ready ? { ...idle, yaw, forward: 1, sprint: true, jump: true } : { ...idle };
  }

  /** Whether the player stands on this slab. */
  on(i: number): boolean {
    const { player } = this.g, p = player.pos, b = this.g.carriers.list[i].box;
    return player.grounded && Math.abs(p.y - b.maxY) < 0.3 && p.x > b.minX - 0.4 && p.x < b.maxX + 0.4 && p.z > b.minZ - 0.4 && p.z < b.maxZ + 0.4;
  }

  /** A slab that moves, and how fast it goes. */
  slab(i: number, dt: number): [Vec, Vec] {
    const now = this.middle(this.g.carriers.list[i].box), was = this.last.get(i) ?? now;
    this.last.set(i, now);
    return [now, { x: (now.x - was.x) / dt, y: (now.y - was.y) / dt, z: (now.z - was.z) / dt }];
  }
}
