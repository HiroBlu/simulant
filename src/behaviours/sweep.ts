import type { Vec } from "../body.ts";
import type { V3 } from "../models.ts";
import { along, castWalls, length, rayBox, sub, unit } from "../ray.ts";
import { Behaviour, type Sight } from "./behaviour.ts";
import { Mortar } from "./mortar.ts";

/** Beams that turn around the enemy just above the floor. Jump over them. */
export interface SweepData {
  from: V3; arms: number; thickness: number; reach: number; warning: number; turnDeg: number; duration: number; damage: number; hitsOncePer: number; cooldown: number;
  /** From this phase the beams turn back halfway. */
  reversesFrom: number;
}

export class Sweep extends Behaviour<SweepData> {
  /** Before `time` reaches the warning they only show where they will start. */
  now: { time: number; angle: number; turn: 1 | -1; sinceHit: number } | null = null;
  private until = 5;

  /** Where the beams start and end now. */
  beams(): { from: Vec; to: Vec }[] {
    const { d: s, now: w, e } = this;
    if (!w) return [];
    const from = { x: e.pos.x + s.from[0], y: e.pos.y + s.from[1], z: e.pos.z + s.from[2] };
    return Array.from({ length: s.arms }, (_, i) => {
      const a = w.angle + (i * 2 * Math.PI) / s.arms, d = { x: Math.sin(a), y: 0, z: Math.cos(a) };
      return { from, to: along(from, d, castWalls(from, d, s.reach, e.walls)) };
    });
  }

  turn(dt: number, { game, to }: Sight) {
    const { e, d: s } = this;
    if (!e.rules?.sweeps) return;
    if (!this.now) {
      this.until -= dt;
      if (this.until > 0 || e.state !== "move" || e.find(Mortar)?.left) return;
      // Starts at right angles to the player, so there is time to see which way it turns.
      this.now = { time: 0, angle: Math.atan2(to.x, to.z) + Math.PI / 2, turn: game.random() < 0.5 ? 1 : -1, sinceHit: Infinity };
      game.emit({ type: "sweep", at: { ...e.pos }, warning: s.warning, duration: s.duration });
    }
    const w = this.now, before = w.time - s.warning;
    w.time += dt;
    w.sinceHit += dt;
    if (before < 0) return;
    if (before >= s.duration) {
      this.now = null;
      this.until = s.cooldown * e.pace;
      return;
    }
    const back = e.phase + 1 >= s.reversesFrom && before > s.duration / 2;
    w.angle += ((back ? -w.turn : w.turn) * s.turnDeg * Math.PI * dt) / 180 / s.duration;
    if (w.sinceHit < s.hitsOncePer) return;
    const box = game.playerBox();
    for (const { from, to } of this.beams()) {
      const v = sub(to, from);
      if (rayBox(from, unit(v), box, s.thickness / 2) > length(v)) continue;
      if (game.shielded(from)) continue;
      w.sinceHit = 0;
      game.hurtPlayer(s.damage, e.pos);
      return;
    }
  }

  override disarm() { this.now = null; }
}
