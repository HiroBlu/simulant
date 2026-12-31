import type { Box } from "./map.ts";
import type { Vec } from "./body.ts";
import type { EnemyKind } from "./config.ts";
import type { Enemy, Zone } from "./enemy.ts";
import { Gear, bounce, toBody, type GearEvent } from "./gear.ts";
import { along, canSee, castWalls, length, sub, unit } from "./ray.ts";
import { SELF_DAMAGE, SLOTS, damageOn, weapon, type Loadout, type ReloadStep, type Weapon, type WeaponId } from "./weapons.ts";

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

export interface Round { id: WeaponId; pos: Vec; vel: Vec; age: number }

const RAD = Math.PI / 180;
const isBoss = (e: Enemy) => !!e.def.phases?.length;
const shieldOf = (e: Enemy) => ({ hp: e.def.shieldHp, shots: e.def.hex!.energyShots });

/** The three weapons you carry: firing, aiming, reloading and swapping. */
export class Arsenal {
  readonly ids: WeaponId[];
  ammo: { magazine: number; reserve: number }[];
  slot = 0;
  /** Seconds into the current reload, or null. */
  reload: number | null = null;
  /** The reload key was pressed while the gun was busy, so the reload starts as soon as it can. */
  private wanted = false;
  /** Rounds in flight. */
  rounds: Round[] = [];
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
  private host: Host;
  private last = 1;
  private untilShot = 0;
  /** Seconds into a railgun's charge, or null. */
  private charging: number | null = null;
  private bursting = 0;
  private untilBurst = 0;
  private bloom = 0;
  private held = false;
  private cycled = true;
  /** For shell-by-shell guns: seconds into the closing pump, or null while loading. */
  private closing: number | null = null;

  constructor(host: Host, loadout: Loadout) {
    this.host = host;
    this.gear = new Gear(host);
    this.ids = SLOTS.map((s) => loadout[s]);
    this.ammo = this.ids.map((id) => ({ magazine: weapon(id).magazine, reserve: weapon(id).reserve }));
  }

  get id(): WeaponId { return this.ids[this.slot]; }
  get now(): Weapon { return weapon(this.id); }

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
  get charge(): number { return this.charging === null ? 0 : Math.min(1, this.charging / this.now.charge!); }

  /** Loses the charge, because the weapon was put away or the hands are needed. */
  dropCharge() {
    if (this.charging === null) return;
    this.charging = null;
    this.host.emit({ type: "chargeEnd", weapon: this.id });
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

    if (this.charging !== null) {
      this.charging += dt;
      if (this.charging >= this.now.charge!) {
        this.charging = null;
        this.untilShot = this.now.interval;
        this.bursting = this.now.burst;
        this.shoot(t, eye);
      }
    } else if (this.bursting > 0) {
      this.untilBurst -= dt;
      if (this.untilBurst <= 0) this.shoot(t, eye);
    } else if (t.fire && ready && this.reload === null && !this.wanted && this.untilShot <= (this.now.charge ?? 0) && !(this.now.pair && this.gear.hand)) {
      const a = this.ammo[this.slot];
      if (a.magazine > 0 && this.now.charge) {
        // The end of the last cycle overlaps the charge, so the rate stays the same.
        this.charging = 0;
        this.host.emit({ type: "charge", weapon: this.id, time: this.now.charge });
      } else if (a.magazine > 0) {
        this.untilShot += this.now.interval;
        this.bursting = this.now.burst;
        this.shoot(t, eye);
      } else if (a.reserve > 0) this.startReload();
      else if (pressed) this.host.emit({ type: "empty" });
    }
    this.fly(dt);
  }

  private select(choice: number | "last" | "next") {
    const to = choice === "last" ? this.last : choice === "next" ? (this.slot + 1) % this.ids.length : choice;
    if (to === this.slot || !this.ids[to]) return;
    this.dropCharge();
    this.last = this.slot;
    this.slot = to;
    this.dropReload();
    this.bursting = this.untilShot = this.sinceSwap = this.aim = this.bloom = 0;
    this.cycled = true;
    this.host.emit({ type: "swap", weapon: this.id });
  }

  private dropReload() {
    this.reload = this.closing = null;
    this.wanted = false;
  }

  private startReload() {
    const a = this.ammo[this.slot];
    if (a.reserve === 0 || (a.magazine >= this.now.magazine && this.charging === null)) {
      this.wanted = false;
      return;
    }
    if (this.reload !== null || this.charging !== null || this.gear.hand || this.bursting || this.sinceSwap < this.now.draw) return;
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

  private shoot(t: Trigger, eye: Vec) {
    const w = this.now, id = this.id, a = this.ammo[this.slot], { host } = this;
    this.hand = a.magazine % 2 ? "left" : "right";
    a.magazine--;
    this.fired++;
    this.bursting = a.magazine > 0 ? this.bursting - 1 : 0;
    this.untilBurst = Math.max(0, this.untilBurst + w.burstGap);
    this.sinceShot = 0;
    this.cycled = false;
    const cone = (this.spread / 2) * RAD, ends: Vec[] = [];
    let landed = false;
    for (let i = 0; i < w.pellets; i++) {
      // Pellets cover the cone evenly. Single shots land anywhere inside it.
      const r = cone * Math.sqrt(w.pellets > 1 ? (i + 0.5) / w.pellets : host.random());
      const turn = w.pellets > 1 ? i * 2.4 + this.fired : host.random() * 6.283;
      const yaw = t.yaw + this.kick.yaw + r * Math.cos(turn), pitch = t.pitch + this.kick.pitch + r * Math.sin(turn);
      const d = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
      if (w.shell) {
        this.rounds.push({ id, pos: along(eye, d, 0.3), vel: along({ x: 0, y: 0, z: 0 }, d, w.shell.speed), age: 0 });
        continue;
      }
      landed = this.ray(eye, d, i === 0, ends) || landed;
    }
    if (landed) this.landed++;
    this.bloom = Math.min(3, this.bloom + w.bloom);
    const steady = 1 - 0.35 * this.aim;
    this.kick.pitch += w.kick * RAD * steady;
    this.kick.yaw += w.kick * RAD * steady * 0.35 * Math.sin(this.fired * 2.1);
    host.noise = host.playerChest();
    host.emit({ type: "shot", weapon: id, ends, left: this.ammo[this.slot].magazine / w.magazine, ...(w.pair && { hand: this.hand }) });
  }

  private ray(eye: Vec, d: Vec, first: boolean, ends: Vec[]): boolean {
    const { host } = this, w = this.now;
    const wall = castWalls(eye, d, 200, host.walls);
    let struck: { e: Enemy; distance: number; zone: Zone }[] = [];
    for (const e of host.enemies) {
      const hit = e.hit(eye, d);
      if (hit && hit.distance < wall) struck.push({ e, ...hit });
    }
    struck.sort((a, b) => a.distance - b.distance);
    // Most shots stop at the first enemy. A railgun goes on until a shield or a wall.
    const stop = w.pierce ? struck.findIndex((s) => s.zone === "shield") : 0;
    const through = stop >= 0 && struck.length > 0;
    if (through) struck = struck.slice(0, stop + 1);
    const distance = through ? struck[struck.length - 1].distance : wall;
    // Drones and spiders dart aside when a shot passes close.
    if (first) for (const e of host.enemies) if (!struck.some((s) => s.e === e) && e.nearMiss(eye, d, distance)) host.emit({ type: "dodge", at: { ...e.pos }, kind: e.kind });
    const at = along(eye, d, distance);
    ends.push(at);
    if (!through && wall < 200) host.emit({ type: "wallHit", at });
    let landed = false;
    for (const s of struck) {
      const [full, end] = w.range;
      const share = 1 - (1 - w.far) * Math.min(1, Math.max(0, (s.distance - full) / (end - full)));
      if (share <= 0 || s.e.hp <= 0) continue;
      host.damageEnemy(s.e, share * damageOn(w, s.zone === "shield" ? shieldOf(s.e) : null, isBoss(s.e)), s.zone, along(eye, d, s.distance));
      landed = true;
    }
    return landed;
  }

  // ---------- Grenades and rockets ----------

  private fly(dt: number) {
    const { host } = this;
    if (!this.rounds.length) return;
    const walls = host.walls, done: Round[] = [];
    for (const r of this.rounds) {
      const s = weapon(r.id).shell!;
      r.age += dt;
      r.vel.y -= s.gravity * dt;
      const speed = length(r.vel), d = unit(r.vel), reach = speed * dt;
      const wall = castWalls(r.pos, d, reach + 0.2, walls);
      const struck = host.enemies.some((e) => {
        const hit = e.hit(r.pos, d);
        return hit && hit.distance <= Math.min(wall, reach + 0.1);
      });
      if (struck || r.age >= s.fuse) done.push(r);
      else if (wall <= reach + 0.05) {
        r.pos = along(r.pos, d, Math.max(0, wall - 0.06));
        if (s.bounces) {
          bounce(r, d, walls);
          if (speed > 4) host.emit({ type: "bounce", at: { ...r.pos } });
        } else done.push(r);
      } else r.pos = along(r.pos, d, reach);
    }
    if (!done.length) return;
    this.rounds = this.rounds.filter((r) => !done.includes(r));
    for (const r of done) this.explode(r);
  }

  private explode(r: Round) {
    const { host } = this, w = weapon(r.id), { radius } = w.shell!, at = { ...r.pos }, walls = host.walls;
    host.emit({ type: "blast", at, radius, weapon: r.id });
    const strength = (d: number) => (d >= radius ? 0 : d < 1 ? 1 : 1 - 0.7 * ((d - 1) / (radius - 1)));
    let landed = false;
    for (const e of [...host.enemies]) {
      if (e.presence < 1 || e.hp <= 0) continue;
      // Measured to the nearest point of the body, so big enemies are easy to catch.
      const { point, distance } = toBody(e, at), share = strength(distance);
      if (!share || !canSee(at, point, walls)) continue;
      landed = true;
      const covered = e.covers(at);
      host.damageEnemy(e, share * damageOn(w, covered ? shieldOf(e) : null, isBoss(e)), covered ? "shield" : "body", point);
    }
    if (landed) this.landed++;
    const chest = host.playerChest(), own = strength(length(sub(chest, at)));
    if (own && canSee(at, chest, walls)) host.hurtPlayer(w.damage * own * SELF_DAMAGE, at);
  }

  // ---------- Ammo ----------

  /** Less than one magazine left for the primary, loaded rounds included. */
  get low() { return this.ammo[0].magazine + this.ammo[0].reserve < weapon(this.ids[0]).magazine; }

  /** Not a single round left in any gun. Grenades and the blast only stun, so nothing can be destroyed any more. */
  get empty() { return this.ammo.every((a) => a.magazine + a.reserve === 0) && !this.rounds.length; }

  /** Back at a checkpoint: everything full, and nothing left in the air. */
  refill() {
    this.dropCharge();
    this.gear.refill();
    this.ammo = this.ids.map((id) => ({ magazine: weapon(id).magazine, reserve: weapon(id).reserve }));
    this.rounds = [];
    this.dropReload();
    this.bursting = this.untilShot = this.aim = this.bloom = 0;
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
