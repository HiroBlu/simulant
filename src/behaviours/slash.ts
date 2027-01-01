import type { Game } from "../game.ts";
import type { WeaponName } from "../models.ts";
import { Behaviour, type Sight, type Wish } from "./behaviour.ts";
import { Cloak } from "./cloak.ts";
import { Mortar } from "./mortar.ts";
import { Prowl } from "./prowl.ts";

/** An attack up close. */
export interface SlashData {
  damage: number; range: number; windup: number; cooldown: number;
  /** Whether it stuns the player, as set by STUN in config.ts. */
  stuns: boolean;
  /** Also strikes with its head on. The others only do so once it is gone. */
  always?: boolean;
  /** Given for robots that strike as well as shoot. */
  weapon?: WeaponName;
  /** Seconds from the start of the swing until it lands, and how far to each side of its front it reaches, in degrees. */
  lands?: number;
  arcDeg?: number;
  /** How fast it steps in during the wind-up. */
  step?: number;
  moltCooldown?: number;
}

/** For this long before a blow it no longer turns after the player. */
const COMMIT = 0.15;
/** Seconds the arms of a spider keep sparking after a sting. */
const STING = 0.4;

export class Slash extends Behaviour<SlashData> {
  override readonly states = ["slash"] as const;
  /** Time its arms still spark after they stung the player. */
  private stinging = 0;
  /** Time until a robot that also shoots can strike again, and whether its swing has begun. */
  private until = 0;
  private swung = false;

  /** The end of a blow is aimed: whoever gets out of its way is safe. */
  get committed() { return this.e.state === "slash" && !!this.d.weapon && this.e.time > this.d.windup - COMMIT; }

  /** 0 to 1: how much electricity runs over its two arms, before and right after a sting. */
  get sting() {
    if (!this.d.stuns) return 0;
    return Math.max(this.e.state === "slash" ? 0.5 * Math.min(1, this.e.time / this.d.windup) : 0, Math.min(1, this.stinging / STING * 2));
  }

  override before(dt: number) { this.stinging = Math.max(0, this.stinging - dt); }

  /** A robot that also shoots strikes whoever comes too close, with its head on or off. It breaks off a shot it has only begun to charge. */
  override react(dt: number, { game, to, flat }: Sight) {
    this.until -= dt;
    const { e, d } = this, { attack } = e.def;
    if (!d.weapon || (d.weapon === "blade" && !e.gunless && !e.holds("arcBlade")) || this.until > 0 || e.find(Mortar)?.left || e.jump.now || !e.sees || flat > d.range || Math.abs(to.y) > 2.5) return;
    const charging = e.state === "windup" && !!attack && e.time < attack.windup * 0.6;
    const hiding = e.state === "cloak" && e.time > 0.6 && e.grounded; // whoever finds a cloaked stalker gets the blade
    if (e.state !== "move" && e.state !== "recover" && !charging && !hiding) return;
    if (attack?.kind === "beam") e.rail.drop();
    e.find(Cloak)?.comeOut();
    this.swung = false;
    game.emit({ type: "windup", kind: e.kind, at: { ...e.pos }, weapon: d.weapon, time: d.windup });
    e.enter("slash");
  }

  override decide({ game, to, flat }: Sight) {
    const { e, d } = this;
    if (!(e.crippled || d.always || e.find(Prowl)?.hunting) || d.weapon || e.cooldown > 0 || e.def.stand || flat >= d.range || Math.abs(to.y) >= 2.5) return false;
    if (e.def.leap) game.emit({ type: "windup", kind: e.kind, at: { ...e.pos }, weapon: "blade", time: d.windup });
    e.enter("slash");
    return true;
  }

  override during(_dt: number, s: Sight): Wish {
    const { e, d } = this, { to, flat } = s;
    let wish = { x: 0, z: 0 };
    // Runners keep coming while they swing, so stepping back is not enough.
    if (e.def.leap && flat > 1.8) {
      const v = (Math.min(e.walk, e.def.walk) * 0.85) / flat;
      wish = { x: to.x * v, z: to.z * v };
    }
    if (d.step && flat > d.range * 0.7 && e.time < d.windup) wish = { x: (to.x / flat) * d.step, z: (to.z / flat) * d.step };
    if (d.weapon) this.strike(s);
    else this.cut(s);
    return wish;
  }

  /** The blow of a robot that also shoots: it swings, and a moment later it lands on whoever is still in front of it. */
  private strike({ game, to, flat }: Sight) {
    const { e, d } = this, at = { ...e.pos }, { kind } = e;
    if (!this.swung) {
      if (e.time < d.windup) return;
      this.swung = true;
      e.rig.strike();
      game.emit({ type: "slash", at, kind, weapon: d.weapon });
    }
    if (e.time < d.windup + d.lands!) return;
    const off = Math.atan2(to.x, to.z) - e.yaw, turn = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
    if (flat < d.range + 0.3 && (turn < (d.arcDeg! * Math.PI) / 180 || flat < 0.6) && Math.abs(to.y) < 2.5 && e.sees && this.wound(game)) game.emit({ type: "meleeHit", at, kind });
    if (d.weapon === "smash") game.emit({ type: "smash", at: { x: at.x + Math.sin(e.yaw) * d.range * 0.6, y: at.y, z: at.z + Math.cos(e.yaw) * d.range * 0.6 }, kind });
    this.until = e.wild ? d.moltCooldown! : d.cooldown;
    e.cooldown = Math.max(e.cooldown, 0.7);
    e.enter("move");
  }

  /** The blades land in the middle of a jump. */
  land(game: Game) {
    const { e } = this;
    this.wound(game);
    game.emit({ type: "slash", at: { ...e.pos }, kind: e.kind, weapon: "blade" });
    e.rig.strike();
  }

  /** Returns whether it reached the player. */
  private wound(game: Game): boolean {
    const before = game.health + game.shield;
    game.hurtPlayer(this.d.damage, this.e.pos);
    if (game.health + game.shield >= before) return false;
    if (this.d.stuns) {
      game.stunPlayer();
      this.stinging = STING;
    }
    return true;
  }

  private cut({ game, to, flat }: Sight) {
    const { e, d } = this;
    if (e.time < d.windup) return;
    if (flat < d.range + 0.4 && Math.abs(to.y) < 2.5) this.wound(game);
    game.emit({ type: "slash", at: { ...e.pos }, kind: e.kind, weapon: e.def.leap ? "blade" : undefined });
    e.rig.strike();
    e.cooldown = d.cooldown;
    e.enter("move");
  }
}
