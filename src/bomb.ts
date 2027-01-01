import type { Area } from "./map.ts";
import type { Game, Input } from "./game.ts";

// A bomb to plant, and the wait until it goes off. The fight of its area starts with the fuse and ends with the explosion.

/** GUESS: after the explosion you look at it for this long before the area is won, a wave comes no closer than this to the end,
 * and where waves wait for each other you get this long to breathe after each one. */
export const BOMB = { after: 4.5, lastWave: 8, breather: 8 };
/** Seconds left when the player is told. At the last one it is time to get away. */
const TOLD = [60, 30, 10];

export type BombEvent =
  /** You reached the place where the bomb goes. */
  | { type: "bombSite" }
  | { type: "bombStart" | "bombStop" | "bombPlanted" | "bombTick"; at: { x: number; y: number; z: number }; left?: number; kind?: "bomb" | "meltdown" }
  /** This many seconds are left. */
  | { type: "bombTime"; left: number; last: boolean }
  /** Where waves wait for each other: the next one comes in. */
  | { type: "bombWave"; wave: number; of: number }
  | { type: "bombBlast"; at: { x: number; y: number; z: number }; radius: number };

export class Bomb {
  state: "waiting" | "planted" | "blown" = "waiting";
  /** How far it is planted, from 0 to 1. */
  progress = 0;
  /** Seconds until it goes off, and then since it did. */
  left = 0;
  since = 0;
  /** Close enough to plant it. */
  near = false;
  private game: Game;
  private wave = 0;
  private told = false;
  private waveWait = 0;

  constructor(game: Game) { this.game = game; }

  /** The area where it goes, once everything before that is won. */
  get area(): Area | null {
    const { goal, mode } = this.game;
    return mode === "mission" && goal?.bomb ? goal : null;
  }
  get at() { const [x, y, z] = this.area?.bomb?.at ?? [0, 0, 0]; return { x, y, z }; }

  /** Both hands are on it. */
  get planting() { return this.state === "waiting" && this.progress > 0; }

  reset() {
    this.state = "waiting";
    this.progress = this.left = this.since = this.wave = this.waveWait = 0;
    this.near = false;
  }

  step(dt: number, input: Input) {
    const { game, area, at } = this, site = area?.bomb;
    if (!area || !site) return;
    if (this.state === "waiting") {
      if (game.area === area && !this.told) {
        this.told = true;
        game.emit({ type: "bombSite" });
      }
      const p = game.player.pos;
      this.near = game.area === area && Math.hypot(p.x - at.x, p.z - at.z) < site.reach && Math.abs(p.y - at.y) < 2;
      const busy = this.near && !!input.use, was = this.progress;
      this.progress = busy ? this.progress + dt / site.plant : 0;
      if (busy && !was) game.emit({ type: "bombStart", at });
      if (!busy && was) game.emit({ type: "bombStop", at });
      if (this.progress < 1) return;
      this.state = "planted";
      this.left = site.fuse;
      this.waveWait = 1.2;
      this.near = false;
      game.emit({ type: "bombPlanted", at });
      game.startFight(area);
    } else if (this.state === "planted") {
      const was = this.left;
      this.left = Math.max(0, was - dt);
      for (const t of TOLD) if (was > t && this.left <= t) game.emit({ type: "bombTime", left: t, last: t === TOLD.at(-1) });
      // It ticks every second, and faster at the end.
      const beat = this.left > 10 ? 1 : this.left > 4 ? 0.5 : 0.25;
      if (Math.floor(was / beat) !== Math.floor(this.left / beat)) game.emit({ type: "bombTick", at, left: this.left, kind: site.kind });
      const { waves = [] } = area, passed = site.fuse - this.left;
      if (site.paced) {
        // Paced discrete waves: wait until the previous wave is cleared, give a breather, then send the next wave.
        if (this.wave < waves.length && this.left > BOMB.lastWave && game.enemiesLeft === 0) {
          this.waveWait -= dt;
          if (this.waveWait <= 0) {
            game.send(waves[this.wave++]);
            game.emit({ type: "bombWave", wave: this.wave, of: waves.length });
            this.waveWait = Math.min(BOMB.breather, site.every * 0.6);
          }
        }
      } else if (this.wave < waves.length && passed >= 1 + this.wave * site.every && this.left > BOMB.lastWave && game.enemiesLeft < site.most) {
        game.send(waves[this.wave++]);
      }
      if (this.left === 0) this.blow(area);
    } else if ((this.since += dt) >= BOMB.after) game.winFight(area);
  }

  private blow(area: Area) {
    const { game, at } = this, { blast, hurts } = area.bomb!;
    this.state = "blown";
    // The generator falls apart, and without its power so do all robots.
    for (const id of area.opens) game.setGate(id, false);
    game.endHelp();
    game.emit({ type: "bombBlast", at, radius: blast });
    const p = game.player.pos;
    if (Math.hypot(p.x - at.x, p.z - at.z) < blast) game.scorch(hurts, at);
  }
}
