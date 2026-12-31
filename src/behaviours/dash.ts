import { castWalls } from "../ray.ts";
import { Behaviour, NEAREST, type Sight } from "./behaviour.ts";
import { Dodge } from "./dodge.ts";

/** A straight rush at the player from this far away, after a warning. It covers no more than `most` metres. */
export interface DashData { range: number[]; warn: number; speed: number; most: number; cooldown: number[] }

/** It crouches with its blades lit, then goes straight for where the player was at that moment. */
export class Dash extends Behaviour<DashData> {
  /** The wait before it, then the way it goes and how long for. */
  lunge: { wait: number; x: number; z: number; time: number } | null = null;
  until = 1.5;

  override tick(dt: number) { this.until -= dt; }

  /** Only one of a pack does so at a time, and only if the way is clear. */
  override decide({ game, to, flat }: Sight) {
    const { e, d } = this;
    if (this.until > 0 || !e.grounded || e.find(Dodge)?.active || !e.sees || flat < d.range[0] || flat > d.range[1] || Math.abs(to.y) > 1) return false;
    if (game.enemies.some((o) => o !== e && o.find(Dash)?.lunge)) return false;
    const way = { x: to.x / flat, y: 0, z: to.z / flat };
    if (castWalls({ ...e.pos, y: e.pos.y + 0.7 }, way, flat - NEAREST, e.walls, e.halfWidth) < flat - NEAREST - 0.01) return false;
    this.lunge = { wait: d.warn, x: 0, z: 0, time: 0 };
    game.emit({ type: "windup", kind: e.kind, at: { ...e.pos }, weapon: "dash", time: d.warn });
    return true;
  }

  override takes(dt: number, s: Sight) {
    const l = this.lunge;
    if (!l) return false;
    const { e, d } = this, { game, to, flat } = s;
    if (l.wait > 0) {
      e.vel.x = e.vel.z = 0;
      e.turnTo(Math.atan2(to.x, to.z), dt);
      l.wait -= dt;
      if (l.wait <= 0) {
        l.x = (to.x / (flat || 1)) * d.speed;
        l.z = (to.z / (flat || 1)) * d.speed;
        l.time = Math.min(d.most, Math.max(0, flat - NEAREST)) / d.speed;
        game.emit({ type: "dash", at: { ...e.pos }, kind: e.kind });
      }
    } else {
      e.vel.x = l.x;
      e.vel.z = l.z;
      e.keepOff(s);
      l.time -= dt;
    }
    e.advance(dt);
    if (l.wait > 0 || l.time > 0) return true;
    this.lunge = null;
    this.until = d.cooldown[0] + e.dice() * (d.cooldown[1] - d.cooldown[0]);
    return true;
  }

  override interrupt() {
    this.lunge = null;
    this.until = Math.max(this.until, 1.5);
  }
  override calm() { this.lunge = null; }
}
