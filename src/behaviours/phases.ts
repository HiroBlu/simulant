import type { Game } from "../game.ts";
import type { Squad } from "../map.ts";
import { Behaviour } from "./behaviour.ts";
import { Shield } from "./shield.ts";

/** What changes when a boss drops to a share of its health. */
export interface Phase {
  at: number;
  /** Enemies that come to help. */
  adds?: Squad;
  shieldRefills?: boolean;
  invulnerableFor?: number;
  headBreakable?: boolean;
  /** Multiplies the wait between attacks. */
  cooldownScale?: number;
}

/** Bosses: what happens as their health falls. */
export class Phases extends Behaviour<Phase[]> {
  /** How many are over. */
  over = 0;
  private changed = false;

  /** What the current one adds. */
  get rules(): Phase | undefined { return this.d[this.over - 1]; }

  /** The head can only be shot off late in the fight. */
  get headOpen() { return !!this.rules?.headBreakable || !this.d.some((p) => p.headBreakable); }

  /** After damage. A burst of it can't skip a phase, and then this is true. */
  crossed(): boolean {
    const next = this.d[this.over], { e } = this;
    if (!next || e.hp > e.def.hp * next.at) return false;
    e.hp = e.def.hp * next.at;
    this.over++;
    this.changed = true;
    e.invulnerable = next.invulnerableFor ?? 0;
    return true;
  }

  override before(_dt: number, game: Game) {
    if (!this.changed) return;
    this.changed = false;
    const shield = this.e.find(Shield);
    if (this.rules!.shieldRefills && !this.e.crippled && this.e.holdsShield && (!shield?.d.feed || game.ports.powered)) shield?.fill(game);
    game.nextPhase(this.e, this.rules!);
  }
}
