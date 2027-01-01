import type { Vec } from "./body.ts";
import type { GameMap } from "./map.ts";
import { along, canSee, castWalls, sub, unit } from "./ray.ts";
import type { Game } from "./game.ts";

// The gun on top of the solar tower while it is still hostile. It is a machine: motors swing it at a limited speed, it searches in steps,
// locks on, fires one short burst straight out of its barrels, and rests. It can't look down past its own mount, so close to the tower you are safe.

const RAD = Math.PI / 180;
/** GUESS, all of it until Blu has played it. Radians and seconds. */
export const TURRET = {
  /** How fast the motors turn it, sideways and up, and how quickly they get going. */
  turn: 1.5, nod: 0.8, push: 7,
  lowest: -32 * RAD, highest: 25 * RAD,
  /** It fires once it points this close to you, after it has locked for this long. */
  close: 3 * RAD, lock: 0.7,
  shots: 6, gap: 0.09, rest: 2.8,
  /** How far it still follows you during a burst. */
  drag: 0.12,
  speed: 100, damage: 9, spread: 0.008,
  /** From the middle of the gun to the end of the barrels. */
  barrel: 6.7,
  /** It stares at where it lost you for this long, then looks around in steps. */
  stare: 2, look: 1.3,
};
const LOOKS = [0.5, -0.35, 0.9, 0.1, -0.8, -0.2];
/** The joints of the tower that the game turns. */
export const TURRET_JOINTS = { yaw: "turret", pitch: "turretGun", spin: "turretBarrels" } as const;

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export class Turret {
  /** 0 points along +z, and `pitch` is up. */
  yaw = 0;
  pitch = 0;
  spin = 0;
  state: "search" | "track" | "lock" | "burst" = "search";
  /** Time left of the fire at its muzzle. */
  flash = 0;
  private game: Game;
  private pivot: Vec | null;
  private turning = 0;
  private nodding = 0;
  private whirl = 0;
  private wait = 1.4;
  private time = 0;
  private left = 0;
  private lost = 99;
  private seen = 0;

  constructor(game: Game, map: GameMap) {
    this.game = game;
    const p = map.objects.find((o) => o.object.file.joints?.[TURRET_JOINTS.pitch]), at = p?.object.file.joints![TURRET_JOINTS.pitch].at;
    this.pivot = p && at ? { x: p.at.x + at[0], y: p.at.y + at[1], z: p.at.z + at[2] } : null;
  }

  get dir(): Vec {
    const c = Math.cos(this.pitch);
    return { x: Math.sin(this.yaw) * c, y: Math.sin(this.pitch), z: Math.cos(this.yaw) * c };
  }
  get muzzle(): Vec { return along(this.pivot ?? { x: 0, y: 0, z: 0 }, this.dir, TURRET.barrel); }
  /** How each joint is turned, about its own axis. */
  get aims(): Record<string, number> { return { [TURRET_JOINTS.yaw]: this.yaw, [TURRET_JOINTS.pitch]: -this.pitch, [TURRET_JOINTS.spin]: this.spin }; }

  reset() {
    this.yaw = this.pitch = this.turning = this.nodding = this.whirl = this.flash = this.left = this.time = 0;
    this.state = "search";
    this.lost = 99;
    this.wait = 1.4;
  }

  /** What the motors do to get there: full speed, and a hard stop. */
  private drive(yaw: number, pitch: number, dt: number, share = 1) {
    const go = (gap: number, v: number, most: number) => {
      const want = Math.max(-most, Math.min(most, gap * 7)) * share, step = TURRET.push * dt;
      return v + Math.max(-step, Math.min(step, want - v));
    };
    this.turning = go(wrap(yaw - this.yaw), this.turning, TURRET.turn);
    this.nodding = go(pitch - this.pitch, this.nodding, TURRET.nod);
    this.yaw = wrap(this.yaw + this.turning * dt);
    this.pitch = Math.max(TURRET.lowest, Math.min(TURRET.highest, this.pitch + this.nodding * dt));
  }

  /** `range` is null once the tower is yours: then it only comes to rest. */
  step(dt: number, range: number | null) {
    const { game, pivot } = this;
    if (!pivot) return;
    this.flash = Math.max(0, this.flash - dt);
    this.whirl += ((this.state === "lock" || this.state === "burst" ? 26 : 0) - this.whirl) * Math.min(1, dt * 5);
    this.spin = (this.spin + this.whirl * dt) % (Math.PI * 2);
    if (range === null) {
      this.state = "search";
      return this.drive(0, 0, dt, 0.5);
    }
    this.wait -= dt;
    this.time += dt;
    const chest = game.playerChest(), v = game.player.vel, far = Math.hypot(chest.x - pivot.x, chest.z - pivot.z);
    // A little ahead of you, but never all the way, so running across its line helps.
    const ahead = Math.min(0.6, far / TURRET.speed * 0.45), to = sub({ x: chest.x + v.x * ahead, y: chest.y, z: chest.z + v.z * ahead }, pivot);
    const yaw = Math.atan2(to.x, to.z), pitch = Math.atan2(to.y, Math.hypot(to.x, to.z)), below = pitch < TURRET.lowest;
    const eye = along(pivot, unit(to), TURRET.barrel), sees = far < range && canSee(eye, chest, game.walls);

    if (this.state === "burst") {
      this.drive(yaw, pitch, dt, TURRET.drag);
      if (this.time < TURRET.gap) return;
      this.time = 0;
      this.fire(range);
      if (--this.left > 0) return;
      this.state = "track";
      this.wait = TURRET.rest;
      return;
    }
    if (sees) {
      this.lost = 0;
      this.seen = yaw;
      if (this.state === "search") this.state = "track";
      this.drive(yaw, pitch, dt);
      const on = !below && Math.abs(wrap(yaw - this.yaw)) < TURRET.close && Math.abs(pitch - this.pitch) < TURRET.close;
      if (this.state === "track" && on && this.wait <= 0) {
        this.state = "lock";
        this.time = 0;
        game.emit({ type: "turretLock", at: this.muzzle });
      } else if (this.state === "lock" && below) this.state = "track";
      else if (this.state === "lock" && this.time >= TURRET.lock) {
        this.state = "burst";
        this.time = TURRET.gap;
        this.left = TURRET.shots;
      }
      return;
    }
    // Out of sight before it fires: it loses its lock, and needs a moment when it finds you again.
    if (this.state === "lock") this.wait = 0.6;
    this.state = "search";
    this.lost += dt;
    const n = Math.floor((this.lost - TURRET.stare) / TURRET.look), hold = this.lost < TURRET.stare;
    this.drive(hold ? this.yaw : this.seen + LOOKS[Math.max(0, n) % LOOKS.length], hold ? this.pitch : -14 * RAD, dt, hold ? 1 : 0.8);
  }

  private fire(range: number) {
    const { game } = this, d = this.dir, off = () => (game.random() - 0.5) * 2 * TURRET.spread, pos = this.muzzle;
    const dir = unit({ x: d.x + off(), y: d.y + off(), z: d.z + off() });
    if (castWalls(pos, dir, 0.5, game.walls) < 0.5) return;
    game.shots.push({ pos, dir, speed: TURRET.speed, damage: TURRET.damage, splash: 0, life: (range * 1.4) / TURRET.speed, homing: 0, weapon: "bolts", tracer: true });
    this.flash = 0.06;
    game.emit({ type: "aaFire", at: pos });
  }
}
