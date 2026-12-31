import { castWalls } from "../ray.ts";
import { Behaviour, NEAREST, type Sight } from "./behaviour.ts";
import { Dodge } from "./dodge.ts";

/** A straight rush at the player from this far away, after a warning. It covers no more than `most` metres. */
export interface DashData { range: number[]; warn: number; speed: number; most: number; cooldown: number[];
  /** Behind a raised shield only, and the shield strikes: how near it has to come, and how fast it throws the player back. */
  bash?: { damage: number; reach: number; push: number; stuns: boolean };
}

/** It crouches with its blades lit, then goes straight for where the player was at that moment. */
export class Dash extends Behaviour<DashData> {
  /** The wait before it, then the way it goes and how long for. */
  lunge: { wait: number; x: number; z: number; time: number } | null = null;
  until = 1.5;
  private struck = false;

  override tick(dt: number) { this.until -= dt; }

  /** Only one of a pack does so at a time, and only if the way is clear. */
  override decide({ game, to, flat }: Sight) {
    const { e, d } = this;
    if (d.bash && !e.shield) return false;
    if (this.until > 0 || !e.grounded || e.find(Dodge)?.active || !e.sees || flat < d.range[0] || flat > d.range[1] || Math.abs(game.player.pos.y - e.pos.y) > 1) return false;
    if (game.enemies.some((o) => o !== e && o.find(Dash)?.lunge)) return false;
    const way = { x: to.x / flat, y: 0, z: to.z / flat };
    if (castWalls({ ...e.pos, y: e.pos.y + Math.max(0.7, e.halfWidth + 0.1) }, way, flat - NEAREST, e.walls, e.halfWidth) < flat - NEAREST - 0.01) return false;
    this.lunge = { wait: d.warn, x: 0, z: 0, time: 0 };
    this.struck = false;
    game.emit({ type: "windup", kind: e.kind, at: { ...e.pos }, weapon: d.bash ? "bash" : "dash", time: d.warn });
    return true;
  }

  override takes(dt: number, s: Sight) {
    const l = this.lunge;
    if (!l) return false;
    if (this.d.bash) this.e.beside(dt, s);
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
      if (d.bash) this.strike(s);
      else e.keepOff(s);
      l.time -= dt;
    }
    e.advance(dt);
    if (l.wait > 0 || l.time > 0) return true;
    this.lunge = null;
    this.until = d.cooldown[0] + e.dice() * (d.cooldown[1] - d.cooldown[0]);
    return true;
  }

  /** The shield meets the player: one blow, and it stops. */
  private strike({ game, to, flat }: Sight) {
    const { e } = this, b = this.d.bash!, l = this.lunge!;
    if (this.struck || flat > b.reach || Math.abs(game.player.pos.y - e.pos.y) > 2.2 || to.x * l.x + to.z * l.z < 0) return;
    this.struck = true;
    l.time = Math.min(l.time, 0.06);
    const before = game.health + game.shield;
    game.hurtPlayer(b.damage, e.pos);
    if (game.health + game.shield >= before) return;
    game.shove(e.pos, b.push);
    if (b.stuns) game.stunPlayer();
    game.emit({ type: "meleeHit", at: { ...e.pos }, kind: e.kind });
  }

  override interrupt() {
    this.lunge = null;
    this.until = Math.max(this.until, 1.5);
  }
  override calm() { this.lunge = null; }
}
