import type { Vec } from "../body.ts";
import type { Enemy } from "../enemy.ts";
import type { Game } from "../game.ts";
import { along, canSee, castWalls, length, sub, unit } from "../ray.ts";
import { Behaviour, VIEW, type Sight, type Wish } from "./behaviour.ts";
import { Climb, type Way } from "./climb.ts";
import { Gun } from "./gun.ts";
import { SideGuns } from "./sideGuns.ts";

/** Says that something hidden is near, now and then. Returns the seconds until the next time. */
export function hum(much: number, wait: number, at: Vec, reach: number, game: Game): number {
  if (much <= 0.5 || wait > 0 || length(sub(at, game.player.pos)) >= reach) return wait;
  game.emit({ type: "hum", at: { ...at } });
  return 0.8;
}

/** A place behind cover on the floor, out of the player's sight and away from where it is. */
export function hideFrom(e: Enemy, game: Game): Way | null {
  if (!game.area) return null;
  const p = game.player.pos;
  const taken = game.enemies.flatMap((o) => { const c = o === e ? undefined : o.find(Cloak); return c?.d.wait ? [c.goal?.goal ?? o.pos] : []; });
  const here = game.routeTo(e.pos);
  const good = game.hides().filter((s) => length(sub(s, e.pos)) > 5 && length(sub(s, e.pos)) < 30 && length(sub(s, p)) > Math.max(7, e.find(Cloak)?.d.keeps ?? 0) && length(sub(s, p)) < 32
    && taken.every((t) => length(sub(t, s)) > 3) && here.direction(s.x, s.z));
  const out = game.hidden(good), behind = out.filter((s) => game.watched(s) < VIEW), pool = behind.length ? behind : out;
  if (!pool.length) return null;
  const goal = pool[Math.floor(game.random() * pool.length)];
  return { goal, field: game.routeTo(goal) };
}

/** After a shot it turns nearly invisible and walks to a new spot. */
export interface CloakData {
  fadeOut: number; fadeIn: number; maxTime: number; speed: number; relocate: number[];
  opacity: number; eyeOpacity: number; hum: number; revealedFor: number;
  /** How far it jumps to the top of a block while it hides. */
  leap?: number[];
  /** Goes behind cover after each shot and waits there for this many seconds, then comes out somewhere else. */
  wait?: number[];
  /** It is already cloaked when it comes in, so only the sound tells. */
  arrives?: boolean;
  /** How many shots it fires from one place before it moves on. */
  shots?: number;
  /** Nobody sees it but while it fires or strikes, and for a moment after a hit. It also moves on the moment it has fired. */
  always?: boolean;
  /** How many places it goes to, one after the other, before it fires again. */
  hops?: number[];
  /** It hides again when the player comes this close. */
  keeps?: number;
}

export class Cloak extends Behaviour<CloakData> {
  override readonly states = ["cloak"] as const;
  /** 0 in plain sight, 1 when fully cloaked. */
  much = this.d.arrives ? 1 : 0;
  private revealed = 0;
  /** Seconds it still waits behind cover, or null when it is not going to hide. */
  private hiding: number | null = null;
  private untilHum = 0;
  private spent = 0;
  /** In a test map it stands still, in plain sight. */
  private still = false;
  /** Places it still goes to before it comes out, and where it has just been. */
  private hops = 0;
  private been: Vec[] = [];
  /** A second gun was firing. */
  private busy = false;
  /** Seconds until it can make off again. */
  private untilFlight = 0;
  /** Where it walks to. */
  goal: Way | null = null;

  /** Found out, it stays in sight for a while. */
  override noticed() {
    const { e } = this;
    this.revealed = this.d.revealedFor;
    if (this.d.always) return;
    this.hiding = null;
    if (e.state !== "cloak") return;
    e.cooldown = Math.min(e.cooldown, 0.5);
    e.enter("move");
  }

  /** It attacks out of its cover. */
  comeOut() { this.hiding = null; }

  override before(dt: number, game: Game) {
    const { e, d } = this;
    this.revealed -= dt;
    this.untilFlight -= dt;
    const guns = !!e.find(SideGuns)?.busy, open = guns || e.shocked > 0 || ["windup", "fire", "recover", "slash"].includes(e.state);
    if (d.always && this.busy && !guns && e.state === "move" && e.shocked <= 0 && !e.crippled && !this.still) this.start(game);
    this.busy = guns;
    const hide = (d.always ? !open : e.state === "cloak" || (!!d.arrives && (e.state === "arrive" || e.state === "leave"))) && this.revealed <= 0 && !e.crippled && !this.still;
    this.still = false;
    this.much = hide ? Math.min(1, this.much + dt / d.fadeOut) : Math.max(0, this.much - dt / (e.state === "slash" ? 0.15 : d.fadeIn));
    this.untilHum = hum(this.much, this.untilHum - dt, e.pos, d.hum, game);
  }

  /** One that comes in cloaked goes to a place of its own before it shows itself. */
  override arrived(game: Game) { if (this.d.arrives && !this.e.crippled && !this.e.find(Climb)?.held) this.start(game); }
  override calm() { this.still = true; }

  /** It moves only while cloaked. */
  override wish(): Wish { return { x: 0, z: 0 }; }

  override decide({ game, to }: Sight) {
    const { e, d } = this;
    if (d.keeps && !e.crippled && this.untilFlight <= 0 && Math.hypot(to.x, to.z) < d.keeps) {
      this.untilFlight = 3;
      this.revealed = 0;
      this.start(game);
      return true;
    }
    const far = e.def.attack && length(to) > e.def.attack.range[1];
    if (e.crippled || (this.revealed > 0 && !d.always)) return false;
    if ((d.wait && e.time > 1.5 && far) || (e.sinceSeen > (d.wait ? 0.7 : 2.2) && e.sinceSeen < 14) || (!d.wait && e.time > 1.6 && e.cooldown > 0.6)) {
      this.start(game);
      return true;
    }
    return false;
  }

  /** After a shot. Returns whether it hides now. */
  afterShot(game: Game): boolean {
    if (this.e.crippled || (this.revealed > 0 && !this.d.always) || ++this.spent < (this.d.shots ?? 1)) return false;
    this.start(game);
    return true;
  }

  private start(game: Game) {
    const { e, d } = this, climb = e.find(Climb);
    e.enter("cloak");
    if (climb?.remains(game)) {
      this.spent = 0;
      this.goal = null;
      return climb.crawl(game);
    }
    if (d.wait) {
      this.hiding = d.wait[0] + game.random() * (d.wait[1] - d.wait[0]);
      this.spent = 0;
      if (climb) climb.next = null;
      this.goal = climb?.find(game) ?? hideFrom(e, game);
      if (climb?.wall) climb.wall.leaving = true;
      return;
    }
    this.spent = 0;
    const [least, most] = d.hops ?? [1, 1];
    this.hops = least + Math.floor(game.random() * (most - least + 1));
    this.been = [];
    this.go(game, d.fadeOut);
  }

  /** On to the next place: from block to block where there are any. It never walks down. */
  private go(game: Game, crouch: number) {
    const { e, d } = this, back = (p: Vec) => this.been.some((b) => length(sub(b, p)) < 2);
    this.hops--;
    this.been.push({ ...e.pos });
    if (d.leap && e.grounded) {
      const tops = e.jump.tops(game, d.leap);
      if ([...tops.filter((p) => !back(p)), ...tops.filter(back)].slice(0, 6).some((top) => e.jump.start(top, crouch))) return;
    }
    this.goal = this.findSpot(game);
  }

  /** It got to a place. Returns whether it goes on to another one. */
  onward(game: Game): boolean {
    if (this.hops <= 0 || this.e.crippled) return false;
    this.e.time = 0;
    this.go(game, 0.18);
    return true;
  }

  /** Somewhere it can walk to on this level, best with a view of the player. */
  private findSpot(game: Game): Way | null {
    const { e } = this, [min, max] = this.d.relocate, chest = game.playerChest(), low = game.onFloor(e.pos.y);
    let spare: Way | null = null;
    const field = low ? game.routeTo(e.pos) : null;
    for (let i = 0; i < 40; i++) {
      const a = game.random() * Math.PI * 2, r = min + game.random() * (max - min);
      const x = e.pos.x + Math.cos(a) * r, z = e.pos.z + Math.sin(a) * r;
      const goal = { x, y: game.floorBelow(x, e.pos.y + 0.5, z), z };
      if (Math.abs(goal.y - e.pos.y) > 0.3 || e.overlaps(goal)) continue;
      // The map runs from here, and a way there is also a way back.
      if (field ? !field.direction(x, z) : !this.clearWalk(game, goal)) continue;
      const seen = canSee({ x, y: goal.y + e.height * 0.8, z }, chest, e.walls);
      const spot = { goal, field: null };
      if (!seen || length(sub(goal, chest)) < 10) spare ??= spot;
      else {
        spare = spot;
        break;
      }
    }
    if (spare && low) spare.field = game.routeTo(spare.goal);
    return spare;
  }

  /** Whether a straight walk stays on the same floor and meets no wall. */
  private clearWalk(game: Game, goal: Vec) {
    const { e } = this, from = { ...e.pos, y: e.pos.y + 0.6 }, v = sub(goal, e.pos), l = length(v), d = unit(v);
    if (castWalls(from, d, l, e.walls, e.halfWidth) < l) return false;
    for (let t = 1; t < l; t += 0.8) {
      const p = along(from, d, t);
      if (Math.abs(game.floorBelow(p.x, p.y, p.z) - e.pos.y) > 0.3) return false;
    }
    return true;
  }

  override during(dt: number, { game }: Sight): Wish {
    const { e } = this, { maxTime, speed, wait } = this.d, climb = e.find(Climb), way = this.goal, still = { x: 0, z: 0 };
    const flat = way ? Math.hypot(way.goal.x - e.pos.x, way.goal.z - e.pos.z) : 0;
    const appear = () => {
      if (this.onward(game)) return still;
      e.cooldown = 0.2;
      e.enter("move");
      return still;
    };
    if (climb?.next) {
      if (e.time > maxTime) climb.next = null;
      else if (flat < 0.4 && e.grounded) climb.mount();
    }
    if (!climb?.next && !climb?.wall && this.hiding !== null && (e.time > maxTime || !way || flat < 0.6)) {
      this.hiding -= dt;
      if (this.hiding > 0) return still;
      this.hiding = null;
      e.time = 0;
    }
    if (climb?.wall) return still;
    if (wait && !climb?.next && this.hiding === null) {
      // From cover it creeps closer until it has a clear shot.
      const to = sub(game.player.pos, e.pos), again = length(sub(e.pos, e.find(Gun)?.firedAt ?? { x: 0, y: -99, z: 0 })) < 4 && e.time < 2;
      if ((e.sees && !again && length(to) < (e.def.attack?.range[1] ?? 0) - 3) || e.time > maxTime) return appear();
      const dir = game.route(e.halfWidth, e.pos.x, e.pos.z) ?? still;
      return { x: dir.x * speed, z: dir.z * speed };
    }
    // With nowhere to go it still hides for a moment.
    if (e.time > maxTime || (way ? !climb?.next && flat < 0.6 : e.time > 2)) return appear();
    if (!way) return still;
    const straight = { x: (way.goal.x - e.pos.x) / flat, z: (way.goal.z - e.pos.z) / flat };
    const dir = (flat > 1.5 && way.field?.direction(e.pos.x, e.pos.z)) || straight;
    return { x: dir.x * speed, z: dir.z * speed };
  }
}
