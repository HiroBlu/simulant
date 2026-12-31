import type { Box } from "./map.ts";
import type { Vec } from "./body.ts";
import type { EnemyKind } from "./config.ts";
import type { Enemy, Zone } from "./enemy.ts";
import { FIRE_MODES, SHOTS } from "./fire/index.ts";
import type { FireMode } from "./fire/mode.ts";
import { Rounds } from "./fire/rounds.ts";
import { Gear, type GearEvent } from "./gear.ts";
import { SLOTS, weapon, type Loadout, type ReloadStep, type Weapon, type WeaponId } from "./weapons.ts";

/** What happened to the player's weapons, for the picture and the sound. */
export type WeaponEvent =
  | GearEvent
  /** A shot passed close to a drone, which darts aside. */
  | { type: "dodge"; at: Vec; kind: EnemyKind }
  | { type: "shot"; weapon: WeaponId; ends: Vec[]; left: number; hand?: "left" | "right" } // left: share of the magazine still loaded, 0 to 1. hand: for a pair of guns
  | { type: "wallHit"; at: Vec }
  /** A railgun starts to charge, and fires after `time`. `chargeEnd` comes only if the charge is lost. */
  | { type: "charge"; weapon: WeaponId; time: number }
  | { type: "chargeEnd"; weapon: WeaponId }
  | { type: "cycle"; weapon: WeaponId }
  | { type: "reload"; weapon: WeaponId }
  | { type: "reloadStep"; weapon: WeaponId; step: ReloadStep }
  | { type: "loaded"; weapon: WeaponId }
  | { type: "swap"; weapon: WeaponId }
  | { type: "empty" }
  | { type: "bounce"; at: Vec }
  | { type: "blast"; at: Vec; radius: number; weapon: WeaponId };

/** The parts of the game that weapons need. `Game` fits this as it is. */
export interface Host {
  enemies: Enemy[];
  random: () => number;
  /** Everything solid right now, including closed doors. */
  readonly walls: Box[];
  /** Where the player was last heard. */
  noise: Vec | null;
  emit(e: WeaponEvent): void;
  damageEnemy(e: Enemy, amount: number, zone: Zone, at: Vec): void;
  hurtPlayer(amount: number, from: Vec): void;
  playerChest(): Vec;
}

export interface Trigger {
  yaw: number;
  pitch: number;
  fire: boolean;
  aim: boolean;
  reload: boolean;
  grenade?: boolean;
  melee?: boolean;
  /** Slot to switch to: 0 primary, 1 secondary, 2 heavy. */
  select: number | "last" | "next" | null;
}

const RAD = Math.PI / 180;
/** The three weapons you carry: aiming, reloading and swapping. When they fire and what comes out is up to the classes in fire/. */
export class Arsenal {
  readonly ids: WeaponId[];
  ammo: { magazine: number; reserve: number }[];
  slot = 0;
  /** Seconds into the current reload, or null. */
  reload: number | null = null;
  /** The reload key was pressed while the gun was busy, so the reload starts as soon as it can. */
  private wanted = false;
  /** What they fired and is still in the air. */
  readonly flying: Rounds;
  /** Grenade and ranged melee. */
  readonly gear: Gear;
  /** 0 from the hip, 1 fully aimed. */
  aim = 0;
  /** Seconds since the last shot. */
  sinceShot = 9;
  /** Seconds since the last swap. */
  sinceSwap = 9;
  /** Recoil on the view, in radians. Shots go where the view points. */
  kick = { pitch: 0, yaw: 0 };
  /** With a pair, the hand that fired last. */
  hand: "left" | "right" = "right";
  /** Counts for the end screen. */
  fired = 0;
  landed = 0;
  readonly host: Host;
  private modes: FireMode[];
  private last = 1;
  private untilShot = 0;
  private bloom = 0;
  private held = false;
  private cycled = true;
  /** For shell-by-shell guns: seconds into the closing pump, or null while loading. */
  private closing: number | null = null;

  constructor(host: Host, loadout: Loadout) {
    this.host = host;
    this.gear = new Gear(host);
    this.flying = new Rounds(host);
    this.ids = SLOTS.map((s) => loadout[s]);
    this.modes = this.ids.map((id) => new FIRE_MODES[weapon(id).fire.mode](this));
    this.ammo = this.ids.map((id) => ({ magazine: weapon(id).magazine, reserve: weapon(id).reserve }));
  }

  get id(): WeaponId { return this.ids[this.slot]; }
  get now(): Weapon { return weapon(this.id); }
  private get mode() { return this.modes[this.slot]; }
  /** Rounds in flight. */
  get rounds() { return this.flying.list; }

  /** Seconds until the grenade and the ranged melee are ready. 0 is ready. */
  get grenadeWait() { return this.gear.wait.grenade; }
  get meleeWait() { return this.gear.wait.melee; }

  /** With a pair, the rounds in the right and in the left gun. They take turns, and a full pair starts on the right. */
  get split(): [right: number, left: number] {
    const { magazine } = this.ammo[this.slot];
    return [Math.floor(magazine / 2), Math.ceil(magazine / 2)];
  }

  /** How far through the reload the gun is, from 0 to 1, or null. */
  get progress(): number | null {
    if (this.reload === null) return null;
    const w = this.now, a = this.ammo[this.slot];
    return w.perShell ? a.magazine / w.magazine : Math.min(1, this.reload / w.reload);
  }

  /** How far a railgun has charged, from 0 to 1. */
  get charge(): number { return this.mode.charge; }

  /** Loses the charge, because the hands are needed. */
  dropCharge() { this.mode.drop(); }

  // ---------- For the fire modes ----------

  /** Whether the time since the last shot is up, or will be within `early` seconds. */
  cooled(early: number) { return this.untilShot <= early; }
  /** Starts the wait for the next shot. `heat` keeps what was left of the step, so fast guns fire at their exact rate, and `rest` doesn't. */
  heat() { this.untilShot += this.now.interval; }
  rest() { this.untilShot = this.now.interval; }
  /** Whether there is something to fire. If not, it reloads, or clicks on the press. */
  loaded(pressed: boolean): boolean {
    const a = this.ammo[this.slot];
    if (a.magazine > 0) return true;
    if (a.reserve > 0) this.startReload();
    else if (pressed) this.host.emit({ type: "empty" });
    return false;
  }

  /** Where a shell-by-shell reload has got to, for the animation. */
  get shellPhase(): { opening: number; shell: number; closing: number } | null {
    const p = this.now.perShell;
    if (this.reload === null || !p) return null;
    return {
      opening: Math.min(1, this.reload / this.now.reload),
      shell: this.closing === null ? Math.max(0, this.reload - this.now.reload) / p.each : 0,
      closing: this.closing === null ? 0 : this.closing / p.end,
    };
  }

  /** The current full width of the cone, in degrees. */
  get spread(): number {
    const w = this.now;
    return (w.spread + this.bloom) * (1 - this.aim * (1 - w.aimSpread));
  }

  step(dt: number, t: Trigger, eye: Vec) {
    const w = this.now;
    this.sinceShot += dt;
    this.sinceSwap += dt;
    // Keeps the leftover part of a step, so fast guns fire at their exact rate.
    this.untilShot = Math.max(-dt, this.untilShot - dt);
    this.bloom = Math.max(0, this.bloom - dt * 5);
    const settle = Math.exp(-9 * dt);
    this.kick.pitch *= settle;
    this.kick.yaw *= settle;
    if (w.cycle && !this.cycled && this.sinceShot >= w.cycle) {
      this.cycled = true;
      this.host.emit({ type: "cycle", weapon: this.id });
    }

    // The left hand can't throw and reload at once, so a throw breaks off a reload.
    if (this.gear.step(dt, t, eye)) this.dropReload();
    if (t.select !== null) this.select(t.select);
    const pressed = t.fire && !this.held;
    this.held = t.fire;
    if (pressed) this.wanted = false;
    if (t.reload && this.reload === null) this.wanted = true;
    const ready = this.sinceSwap >= this.now.draw;
    const wantAim = t.aim && ready && this.reload === null;
    this.aim = Math.min(1, Math.max(0, this.aim + (wantAim ? dt : -dt) / this.now.aimTime));

    if (this.reload !== null) {
      // A shell-by-shell reload can be cut short, once there is something to fire.
      if (this.now.perShell && pressed && this.ammo[this.slot].magazine > 0 && this.closing === null) this.closing = 0;
      this.continueReload(dt);
    } else if (this.wanted) this.startReload();

    this.mode.step(dt, t, eye, ready && this.reload === null && !this.wanted && !(this.now.pair && this.gear.hand), pressed);
    this.landed += this.flying.step(dt);
  }

  private select(choice: number | "last" | "next") {
    const to = choice === "last" ? this.last : choice === "next" ? (this.slot + 1) % this.ids.length : choice;
    if (to === this.slot || !this.ids[to]) return;
    this.mode.stop();
    this.last = this.slot;
    this.slot = to;
    this.dropReload();
    this.untilShot = this.sinceSwap = this.aim = this.bloom = 0;
    this.cycled = true;
    this.host.emit({ type: "swap", weapon: this.id });
  }

  private dropReload() {
    this.reload = this.closing = null;
    this.wanted = false;
  }

  private startReload() {
    const a = this.ammo[this.slot];
    if (a.reserve === 0 || (a.magazine >= this.now.magazine && !this.mode.busy)) {
      this.wanted = false;
      return;
    }
    if (this.reload !== null || this.mode.busy || this.gear.hand || this.sinceSwap < this.now.draw) return;
    // Let the pump or bolt finish first.
    if (this.now.cycle && this.sinceShot < Math.min(this.now.interval, this.now.cycle + 0.3)) return;
    this.reload = 0;
    this.closing = null;
    this.wanted = false;
    this.host.emit({ type: "reload", weapon: this.id });
  }

  private continueReload(dt: number) {
    const w = this.now, a = this.ammo[this.slot], from = this.reload!, to = this.reload = from + dt;
    const say = (step: ReloadStep) => this.host.emit({ type: "reloadStep", weapon: this.id, step });
    for (const [step, at] of w.steps) if (at > from && at <= to) say(step);
    if (!w.perShell) {
      if (to < w.reload) return;
      const moved = Math.min(w.magazine - a.magazine, a.reserve);
      a.magazine += moved;
      a.reserve -= moved;
      return this.finishReload();
    }
    if (this.closing !== null) {
      const before = this.closing;
      this.closing += dt;
      const pump = w.perShell.end * 0.4;
      if (before < pump && this.closing >= pump) say("rack");
      if (this.closing >= w.perShell.end) this.finishReload();
    } else if (to >= w.reload + w.perShell.each) {
      a.magazine++;
      a.reserve--;
      this.reload = to - w.perShell.each;
      say("shell");
      if (a.magazine >= w.magazine || a.reserve === 0) this.closing = 0;
    }
  }

  private finishReload() {
    this.reload = this.closing = null;
    this.host.emit({ type: "loaded", weapon: this.id });
  }

  /** One shot. Fire modes call this. */
  shoot(t: Trigger, eye: Vec) {
    const w = this.now, id = this.id, a = this.ammo[this.slot], { host } = this;
    this.hand = a.magazine % 2 ? "left" : "right";
    a.magazine--;
    this.fired++;
    this.mode.shot(a.magazine);
    this.sinceShot = 0;
    this.cycled = false;
    const cone = (this.spread / 2) * RAD, ends: Vec[] = [], leaves = SHOTS[w.fire.shot](this);
    let landed = false;
    for (let i = 0; i < w.pellets; i++) {
      // Pellets cover the cone evenly. Single shots land anywhere inside it.
      const r = cone * Math.sqrt(w.pellets > 1 ? (i + 0.5) / w.pellets : host.random());
      const turn = w.pellets > 1 ? i * 2.4 + this.fired : host.random() * 6.283;
      const yaw = t.yaw + this.kick.yaw + r * Math.cos(turn), pitch = t.pitch + this.kick.pitch + r * Math.sin(turn);
      const d = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
      landed = leaves(host, w, eye, d, i === 0, ends) || landed;
    }
    if (landed) this.landed++;
    this.bloom = Math.min(3, this.bloom + w.bloom);
    const steady = 1 - 0.35 * this.aim;
    this.kick.pitch += w.kick * RAD * steady;
    this.kick.yaw += w.kick * RAD * steady * 0.35 * Math.sin(this.fired * 2.1);
    host.noise = host.playerChest();
    host.emit({ type: "shot", weapon: id, ends, left: this.ammo[this.slot].magazine / w.magazine, ...(w.pair && { hand: this.hand }) });
  }

  // ---------- Ammo ----------

  /** Less than one magazine left for the primary, loaded rounds included. */
  get low() { return this.ammo[0].magazine + this.ammo[0].reserve < weapon(this.ids[0]).magazine; }

  /** Not a single round left in any gun. Grenades and the blast only stun, so nothing can be destroyed any more. */
  get empty() { return this.ammo.every((a) => a.magazine + a.reserve === 0) && !this.flying.list.length; }

  /** Back at a checkpoint: everything full, and nothing left in the air. */
  refill() {
    this.mode.stop();
    this.gear.refill();
    this.ammo = this.ids.map((id) => ({ magazine: weapon(id).magazine, reserve: weapon(id).reserve }));
    this.flying.list = [];
    this.dropReload();
    this.untilShot = this.aim = this.bloom = 0;
    this.kick = { pitch: 0, yaw: 0 };
  }

  /** Whether a slot has room for more. */
  needs(i: number) { return this.ammo[i].reserve < weapon(this.ids[i]).reserve; }

  /** An ammo box for one slot. */
  take(i: number, magazines: number) { this.give(i, Math.ceil(weapon(this.ids[i]).magazine * magazines)); }

  private give(i: number, rounds: number) {
    const a = this.ammo[i];
    a.reserve = Math.min(weapon(this.ids[i]).reserve, a.reserve + rounds);
  }
}
