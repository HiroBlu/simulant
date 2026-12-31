import type { Game } from "../game.ts";
import { Behaviour, type Sight, type Wish } from "./behaviour.ts";
import { Climb, type Way } from "./climb.ts";
import { hideFrom, hum } from "./cloak.ts";
import { Dash } from "./dash.ts";
import { Dodge } from "./dodge.ts";
import { Leap } from "./leap.ts";

/** Hunts under a cloak: it creeps close, shows itself while it gathers for a lunge, and after a blow it goes back into hiding. */
export interface ProwlData {
  fadeOut: number; fadeIn: number; opacity: number; eyeOpacity: number; hum: number; revealedFor: number;
  /** It is already cloaked when it comes in, so only the sound tells. */
  arrives?: boolean;
  /** How fast it creeps, and how near before it waits for its moment. */
  creep: number; near: number;
  /** How long it stays in the open once it has struck out, and how long it hides after a blow. */
  fights: number; hides: number[];
  /** Without a chance to lunge for this long, it comes on foot. */
  patience: number;
}

export class Prowl extends Behaviour<ProwlData> {
  /** 0 in plain sight, 1 when fully cloaked. */
  much = this.d.arrives ? 1 : 0;
  /** What it is up to, and for how long already. */
  phase: "creep" | "fight" | "hide" = "creep";
  private time = 0;
  private revealed = 0;
  private untilHum = 0;
  private rest = 0;
  private way: Way | null = null;
  /** In a test map it stands still, in plain sight. */
  private still = false;

  private go(phase: Prowl["phase"]) {
    this.phase = phase;
    this.time = 0;
  }

  /** About to strike, or in the middle of it. */
  private get bare() { const { e } = this; return e.coiled > 0 || !!e.find(Dash)?.lunge || !!e.jump.now || e.state === "slash" || !!e.find(Dodge)?.active; }

  override noticed() { this.revealed = this.d.revealedFor; }
  override calm() { this.still = true; }

  override before(dt: number, game: Game) {
    const { e, d } = this;
    if (e.shocked <= 0) this.time += dt;
    this.revealed -= dt;
    if (this.phase === "creep" && this.bare) this.go("fight");
    // On a wall it hides again as soon as it has not leapt.
    else if (this.phase !== "creep" && e.find(Climb)?.wall && !this.bare && this.time > 0.6) this.go("creep");
    const show = e.molted || this.still || e.shocked > 0 || this.phase === "fight" || this.revealed > 0;
    this.much = show ? Math.max(0, this.much - dt / d.fadeIn) : Math.min(1, this.much + dt / d.fadeOut);
    this.still = false;
    this.untilHum = hum(this.much, this.untilHum - dt, e.pos, d.hum, game);
  }

  /** While it hides it starts nothing. */
  override decide() { return this.phase === "hide" && !this.e.molted; }

  override wish(dt: number, s: Sight): Wish | null {
    const { e, d } = this, { game, to, flat } = s;
    if (this.phase === "fight") {
      if (this.time > d.fights && !this.bare) this.hide(game);
      return null;
    }
    if (this.phase === "hide") {
      const { way } = this, x = (way?.goal.x ?? e.pos.x) - e.pos.x, z = (way?.goal.z ?? e.pos.z) - e.pos.z, far = Math.hypot(x, z);
      if (way && far > 0.6 && this.time < 5) {
        const dir = (far > 1.5 && way.field?.direction(e.pos.x, e.pos.z)) || { x: x / far, z: z / far };
        return { x: dir.x * e.walk * 0.85, z: dir.z * e.walk * 0.85 };
      }
      this.rest -= dt;
      if (this.rest <= 0) this.go("creep");
      return way ? { x: 0, z: 0 } : flat < 12 ? e.back(s) : { x: 0, z: 0 };
    }
    // Any wall it wants to climb comes first.
    const up = e.find(Climb)?.wish(dt, s);
    if (up) return up;
    if (this.time > d.patience) {
      this.go("fight");
      return null;
    }
    const wish = e.find(Leap)?.wish(dt, s) ?? e.walkTowards(s, e.walk, 2), k = d.creep / e.walk;
    if (e.sees && flat < d.near && Math.abs(to.y) < 1.2) {
      // Near enough: it circles, and gives way when the player comes closer.
      const v = (e.strafe * d.creep * 0.4) / (flat || 1), out = flat < d.near * 0.75 ? (-d.creep * 0.8) / (flat || 1) : 0;
      return { x: to.z * v + to.x * out, z: -to.x * v + to.z * out };
    }
    return { x: wish.x * k, z: wish.z * k };
  }

  /** It struck the player. If it is not already on its way to a wall, it runs and hides. */
  afterBlow(game: Game) {
    if (this.e.molted) return;
    if (this.e.find(Climb)?.fleeing) this.go("creep");
    else this.hide(game);
  }

  private hide(game: Game) {
    const { e, d } = this;
    this.go("hide");
    this.rest = d.hides[0] + game.random() * (d.hides[1] - d.hides[0]);
    this.way = hideFrom(e, game);
  }

  override interrupt() { if (this.phase === "fight") this.time = 0; }
}
