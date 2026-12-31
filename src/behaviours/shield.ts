import type { Vec } from "../body.ts";
import type { Game } from "../game.ts";
import type { HexDef } from "../hexShield.ts";
import { Behaviour } from "./behaviour.ts";
import { Cloak } from "./cloak.ts";

/** A shield of hexagons that it raises after losing enough health. Once up, it stays up until it is broken. */
export class Shield extends Behaviour<HexDef> {
  /** What it can still take, or 0 while it is down. */
  left = 0;
  /** Seconds it has been going up, or 0. */
  raising = 0;
  /** Where it was last struck, for the picture. */
  struck: { at: Vec; age: number } | null = null;
  /** Seconds until it can be raised again. */
  private wait = 0;
  /** The health its owner had when it last broke. */
  private since = this.e.def.hp;
  /** What it may still heal behind this shield. */
  private spare = 0;

  /** Whether it is between its owner and a blast at this point. A held shield leaves the sides and the back open. */
  covers(p: Vec): boolean {
    if (this.left <= 0) return false;
    const { pane, arc } = this.d;
    if (!pane && !arc) return true;
    const { pos, yaw } = this.e, x = p.x - pos.x, z = p.z - pos.z;
    return x * Math.sin(yaw) + z * Math.cos(yaw) > (arc ? Math.cos((arc.deg * Math.PI) / 360) + 0.01 : 0.25) * Math.hypot(x, z);
  }

  take(amount: number) {
    this.left = Math.max(0, this.left - amount);
    if (this.left > 0) return;
    const { e } = this;
    this.wait = this.d.recharge;
    this.since = e.hp;
    if (!e.def.stand) return void e.halt(this.d.stagger);
    e.stopWeapons();
    e.enter("stunned");
  }

  /** Full again at once, as between the phases of a boss. */
  fill(game: Game) {
    const { e } = this;
    this.left = this.d.hp;
    this.raising = 0;
    this.struck = null;
    game.emit({ type: "hexUp", at: { ...e.pos }, kind: e.kind });
    if (e.state === "stunned") e.enter("move");
  }

  /** Without a head, or dead, it has none. */
  lose() { this.left = this.raising = 0; }

  override before(dt: number, game: Game) {
    const { e, d } = this;
    if (this.struck) this.struck.age += dt;
    if (this.left > 0) this.heal(dt);
    if (this.left > 0 || e.shocked > 0 || e.molted || e.presence < 1 || e.state === "arrive") return;
    const at = { ...e.pos };
    if (this.raising > 0) {
      this.raising += dt;
      if (this.raising < d.raise) return;
      this.raising = 0;
      this.left = d.hp;
      this.spare = (d.heals?.most ?? 0) * e.def.hp;
      this.struck = null;
      return;
    }
    if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait <= 0) game.emit({ type: "hexReady", at });
      return;
    }
    if (e.state === "stunned" || e.find(Cloak)?.much || e.state === "cloak") return;
    // It takes a good deal of damage since the last one before it raises another.
    if (this.since - e.hp < e.def.hp * d.hurt) return;
    this.raising = dt;
    game.emit({ type: "hexUp", at, kind: e.kind });
  }

  /** Left alone behind its shield, it mends itself a little. */
  private heal(dt: number) {
    const { e } = this, { heals } = this.d;
    if (!heals || e.molted || e.shocked > 0 || e.sinceDamage < heals.after || e.hp >= e.def.hp) return;
    const more = Math.min(this.spare, heals.rate * e.def.hp * dt, e.def.hp - e.hp);
    this.spare -= more;
    e.hp += more;
  }

  override interrupt() {
    if (this.raising) this.wait = Math.max(this.wait, 1);
    this.raising = 0;
  }
}
