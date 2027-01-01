import type { Vec } from "../body.ts";
import type { Game } from "../game.ts";
import { Behaviour, type Sight, type Wish } from "./behaviour.ts";
import { Climb } from "./climb.ts";
import { hum } from "./cloak.ts";
import { Dash } from "./dash.ts";
import { Leap } from "./leap.ts";

/** Waits under a cloak, up on something or on a wall, and jumps at the player from there. After that one ambush it hunts them in the open. */
export interface ProwlData {
  fadeOut: number; fadeIn: number; opacity: number; eyeOpacity: number; hum: number; revealedFor: number;
  /** It is already cloaked when it comes in, so only the sound tells. */
  arrives?: boolean;
  /** How fast it creeps, and how near before it waits for its moment. */
  creep: number; near: number;
  /** After its ambush: how near it has to be for another jump, and whether it cloaks again between its blows. */
  hunt: { reach: number; cloaked: boolean };
  /** How far from the player it likes to jump from. */
  far: number[];
  /** Without a way up or a chance to jump for this long, it hunts from the ground. */
  patience: number;
}

export class Prowl extends Behaviour<ProwlData> {
  /** 0 in plain sight, 1 when fully cloaked. */
  much = this.d.arrives ? 1 : 0;
  /** What it is up to, and for how long already. */
  phase: "creep" | "hunt" = "creep";
  private time = 0;
  private revealed = 0;
  private untilHum = 0;
  /** Until it may jump to another high place, and how long it has been up on this one. */
  private untilHop = 0;
  private up = 0;
  /** In a test map it stands still, in plain sight. */
  private still = false;

  /** Its ambush is over, so it goes after the player. */
  get hunting() { return this.phase === "hunt"; }

  /** In the air on its way to the player, or striking. Only then does it show itself. */
  private get striking() { const { e } = this, dash = e.find(Dash); return e.state === "slash" || (!!dash?.leaping && !!e.jump.now?.flying) || (!!dash?.lunge && dash.lunge.wait <= 0); }

  /** It stands on top of something. */
  private get high() { return this.up > 0; }

  /** The high places the player can be seen from, far enough away, best first. */
  private tops(game: Game, reach: number[]): Vec[] {
    const { e, d } = this, p = game.player.pos;
    return e.jump.tops(game, reach).filter((t) => { const far = Math.hypot(t.x - p.x, t.z - p.z); return far > d.far[0] && far < d.far[1]; });
  }

  /** Comes in on top of something. Returns where, or null without such a place. */
  begin(game: Game): Vec | null {
    const spot = this.d.arrives && !game.area?.from ? this.tops(game, [0, Infinity])[0] : undefined;
    if (spot) this.e.teleport(spot);
    return spot ?? null;
  }

  override noticed() { this.revealed = this.d.revealedFor; }
  override calm() { this.still = true; }

  override before(dt: number, game: Game) {
    const { e, d } = this;
    if (e.shocked <= 0) this.time += dt;
    this.revealed -= dt;
    this.untilHop -= dt;
    this.up = e.grounded && game.tops().some((t) => Math.abs(t.y - e.pos.y) < 0.6 && Math.hypot(t.x - e.pos.x, t.z - e.pos.z) < 3) ? this.up + dt : 0;
    if (e.find(Dash)?.leaping && e.jump.now?.flying) this.phase = "hunt";
    const show = e.crippled || this.still || e.shocked > 0 || this.striking || this.revealed > 0 || (this.hunting && !d.hunt.cloaked);
    this.much = show ? Math.max(0, this.much - dt / d.fadeIn) : Math.min(1, this.much + dt / d.fadeOut);
    this.still = false;
    this.untilHum = hum(this.much, this.untilHum - dt, e.pos, d.hum, game);
  }

  /** It attacks from a wall or from the top of something, and from the ground only where there is no such place. */
  override decide({ game, flat }: Sight) {
    const { e, d } = this;
    if (e.crippled || this.hunting) return false;
    // With the player right below it first tries to get away from them.
    if (this.high) return flat < d.far[0] && this.up < 2.5;
    return game.tops().length > 0 || !!e.find(Climb)?.feet(game).length;
  }

  override wish(dt: number, s: Sight): Wish | null {
    const { e, d } = this, { game, to, flat } = s;
    if (this.hunting) return e.backOff > 0 ? e.back(s) : e.walkTowards(s, e.walk, 1.6);
    const climb = e.find(Climb);
    if (this.high) {
      // It waits up there for its moment. Too near, too far or without a view, it jumps on to another place.
      if (this.untilHop <= 0 && (flat < d.far[0] || flat > d.far[1] || (!e.sees && this.up > 1.5) || this.up > 5)) {
        this.untilHop = 1;
        if (this.tops(game, [3, 20]).slice(0, 6).some((t) => e.jump.start(t, 0.15))) return { x: 0, z: 0 };
      }
      if (this.up < d.patience) return { x: 0, z: 0 };
    } else if (!climb?.next && this.untilHop <= 0 && e.grounded) {
      // Up on something, or else up a wall.
      this.untilHop = 0.5;
      if (e.dice() < 0.5 && this.tops(game, [2, 18]).slice(0, 5).some((t) => e.jump.start(t, 0.15))) return { x: 0, z: 0 };
    }
    // Any wall it wants to climb comes first.
    const up = climb?.wish(dt, s);
    if (up) return up;
    if (this.time > d.patience) {
      this.phase = "hunt";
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
}
