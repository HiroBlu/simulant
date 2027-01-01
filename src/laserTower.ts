import type { Vec } from "./body.ts";
import { toBox, type Area, type Box } from "./map.ts";
import type { Game, Input } from "./game.ts";
import { fall, faceOf, hitFace, shatter, type Face, type Shard } from "./shards.ts";
import type { Placed } from "./objects.ts";
import { along, castWalls, length, sub, unit } from "./ray.ts";
import { Turret } from "./turret.ts";

// Capturable Phalanx CIWS rotary anti-air defense tower:
// 1. Before capture its gun hunts you on the way in (turret.ts).
// 2. Take control at the console: a barrier seals the entrance while you fire the gun yourself. It overheats, and then the barrier goes too.
// 3. Waves of soldiers and knights come to break the barrier and get to you.
// 4. Solar panels break into their own panes and bars, which stay on the ground (shards.ts). The player's own guns break them too.

const MIRROR_HP = 1.0;
const MIRROR_CENTER_Y = 4.1;
const MIRROR_RADIUS = 3.8;
const SPLASH_RADIUS = 4.8;

const CIWS_SPEED = 195;
const CIWS_COOLDOWN = 0.042; // ~24 rounds/sec Phalanx CIWS BRRRRRRT
const CIWS_LIFE = 1.4;
const CIWS_ENEMY_DIRECT = 42;
const CIWS_ENEMY_SPLASH = 26;
const CIWS_PROX_FUSE = 2.4;

const DEFAULT_BARRIER_HP = 1000;
const DEFAULT_BARRIER_RECHARGE = 12;
const DEFAULT_DEFENSE_RANGE = 175;
/** From the middle of the control room to each of its six walls, and how high its roof is. */
const ROOM = 17.2, LID = 9;
/** GUESS: damage from the player's own guns that breaks a panel. */
const PANEL_HP = 45;
/** The joint that the panes and bars of a panel hang from. */
const PANEL = "mirror";
/** Around the door: who counts as standing at it, and how close a shot has to strike. */
const AT_DOOR = 14, STRUCK = 6;
const BARRIER_REGEN_QUIET = 20;
const DEFAULT_WAVE_COOLDOWN = 14;

/** GUESS: seconds of steady fire until the gun overheats, seconds to cool from there, how long it waits before it cools at all, and when it warns you. */
const HEAT = { lasts: 5, cools: 3.5, delay: 0.35, warn: 0.75 };
/** GUESS: damage a second from each one that stands at the barrier, on top of its shots. */
const PUSH = 2;
/** GUESS: whoever is left does not hold up the next wave for longer than this. */
const WAVE_LASTS = 28;
/** Seconds from shot to shot, which can only be whole steps. */
const shotEvery = (dt: number) => Math.ceil(CIWS_COOLDOWN / dt - 1e-6) * dt;

export type LaserEvent =
  | { type: "laserSite" }
  | { type: "laserStart" | "laserStop" | "laserCapture" | "aaFire" | "barrierBreak" | "barrierReady" | "turretLock" | "gunHeat" | "gunOverheat"; at: Vec }
  | { type: "mirrorBreak"; at: Vec; destroyed: number; required: number };

export interface AAProjectile {
  pos: Vec;
  prev: Vec;
  dir: Vec;
  speed: number;
  life: number;
}

interface MirrorTarget {
  name: string;
  at: Vec;
  placed: Placed;
  face: Face;
  hp: number;
  broken: boolean;
}

function raySphere(o: Vec, d: Vec, c: Vec, r: number): number {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const h = b * b - (ox * ox + oy * oy + oz * oz - r * r);
  if (h < 0) return Infinity;
  const t = -b - Math.sqrt(h);
  return t >= 0 ? t : Infinity;
}

export class LaserTower {
  state: "waiting" | "captured" | "won" = "waiting";
  /** True while the player is aiming from the elevated Phalanx CIWS turret. */
  controlling = false;
  /** True while the player is holding Fire on the Phalanx CIWS. */
  firing = false;
  /** Capture progress from 0 to 1. */
  progress = 0;
  /** Close enough to the control console to capture or enter. */
  near = false;
  /** Active 20mm tracer projectiles in flight. */
  projectiles: AAProjectile[] = [];
  /** Persistent physical glass & frame shards from shattered solar panels lying on the floor. */
  shards: Shard[] = [];
  /** Incremented whenever shards move or spawn so the renderer only uploads buffers when needed. */
  shardsVersion = 0;
  /** Control room protective barrier durability. */
  barrierHp = DEFAULT_BARRIER_HP;
  barrierMax = DEFAULT_BARRIER_HP;
  /** Seconds remaining before a broken control room barrier finishes recharging (0 when ready). */
  barrierDown = 0;
  /** Seconds remaining until the next defense wave arrives (counts down ONLY while area is clear!). */
  waveCooldown = 0;
  /** Time since last CIWS muzzle flash. */
  muzzleFlash = 0;
  /** Latest player aim pitch while operating CIWS. */
  aimPitch = 0;
  /** The gun on the roof while it is hostile. */
  readonly turret: Turret;
  /** How hot your gun is, from 0 to 1. Once overheated it stays shut until it has cooled down. */
  heat = 0;
  overheated = false;

  private game: Game;
  private siteArea: Area | null = null;
  private targets: MirrorTarget[] = [];
  private highWalls: Box[] = [];
  private brokenNames = new Set<string>();
  private told = false;
  private prevUse = false;
  private wave = 0;
  private waveActive = false;
  private finishTimer = 0;
  private fireCooldown = 0;
  private burstThrottle = 0;
  private sinceShot = 0;
  private warned = false;
  private waveAge = 0;
  /** Since something last struck the barrier. */
  private sinceStruck = 99;
  private shardSeed = 913;
  /** Closes the open roof while the room is sealed. */
  private lid: Box | null = null;

  constructor(game: Game) {
    this.game = game;
    this.turret = new Turret(game, game.map);
    this.loadTargets();
  }

  private nextRand = () => (this.shardSeed = (this.shardSeed * 16807) % 2147483647) / 2147483647;

  private loadTargets() {
    this.siteArea = this.game.map.areas.find((a) => a.laser) ?? null;
    const site = this.siteArea?.laser;
    this.targets = [];
    this.brokenNames.clear();
    this.highWalls = this.game.map.blocks.filter((b) => b.solid && b.h > 5 && b.h < 30).map(toBox);
    this.barrierMax = site?.barrierHp ?? DEFAULT_BARRIER_HP;
    this.barrierHp = this.barrierMax;
    if (!site) return;
    for (const p of this.game.map.objects) {
      if (p.object.file.id === site.target) {
        this.targets.push({
          name: p.name,
          at: { x: p.at.x, y: p.at.y + MIRROR_CENTER_Y, z: p.at.z },
          placed: p,
          face: faceOf(p, PANEL),
          hp: MIRROR_HP,
          broken: false,
        });
      }
    }
  }

  get area(): Area | null {
    const { goal, mode } = this.game;
    return mode === "mission" && goal?.laser ? goal : null;
  }

  get at(): Vec {
    const [x, y, z] = (this.area ?? this.siteArea)?.laser?.at ?? [0, 0, 0];
    return { x, y, z };
  }

  get vantage(): Vec {
    const [x, y, z] = (this.area ?? this.siteArea)?.laser?.vantage ?? [0, 58.6, 0];
    return { x, y, z };
  }

  get total() { return this.targets.length; }
  /** Which wave is here, or was the last one. */
  get waveNow() { return this.wave; }
  get destroyed() { return this.brokenNames.size; }
  get required() {
    const goal = (this.area ?? this.siteArea)?.laser?.goal ?? 0.9;
    return Math.max(1, Math.ceil(this.targets.length * goal));
  }
  get capturing() { return this.state === "waiting" && this.progress > 0; }
  get barrierShare() { return this.barrierMax > 0 ? Math.max(0, Math.min(1, this.barrierHp / this.barrierMax)) : 0; }
  get barrierActive() { return this.state === "captured" && this.controlling && this.barrierDown <= 0; }

  /** Whether the gun on the roof still fires at you. */
  get hostile() { return this.state === "waiting" && !!this.siteArea && this.game.goal !== this.siteArea; }

  /** The place outside the barrier that everyone attacks while it stands. */
  get siege(): Vec | null {
    const site = this.siteArea?.laser, id = site?.barriers?.[0];
    if (!site || !id || !this.barrierActive || !this.game.isClosed(id)) return null;
    const { minX, maxX, minZ, maxZ } = this.game.gateBox(id), x = (minX + maxX) / 2, z = (minZ + maxZ) / 2;
    const dx = x - site.vantage[0], dz = z - site.vantage[2], d = Math.hypot(dx, dz) || 1, out = Math.min(maxX - minX, maxZ - minZ) / 2 + 0.6;
    return { x: x + (dx / d) * out, y: this.siteArea!.bounds.top + 1.6, z: z + (dz / d) * out };
  }

  /** Something struck or burst here. If that was at the barrier, it takes the damage. */
  struck(at: Vec, damage: number) {
    const door = this.siege;
    if (!door || Math.hypot(at.x - door.x, at.z - door.z) > STRUCK || at.y > LID) return;
    this.barrierHp = Math.max(0, this.barrierHp - damage);
    this.sinceStruck = 0;
  }

  isBroken(name: string) { return this.brokenNames.has(name); }

  /** Absorbs stray damage into the control room barrier while sealed & active. */
  absorbDamage(amount: number) {
    if (!this.barrierActive) return;
    this.barrierHp = Math.max(0, this.barrierHp - amount * 0.5);
  }

  private setLid(closed: boolean) {
    const { walls } = this.game, site = this.siteArea?.laser;
    if (closed && !this.lid && site) {
      const [x, , z] = site.vantage;
      walls.push((this.lid = { minX: x - 20, maxX: x + 20, minY: LID, maxY: LID + 0.4, minZ: z - ROOM, maxZ: z + ROOM }));
    } else if (!closed && this.lid) {
      walls.splice(walls.indexOf(this.lid), 1);
      this.lid = null;
    }
  }

  private setBarriers(closed: boolean) {
    const barriers = (this.area ?? this.siteArea)?.laser?.barriers ?? [];
    for (const id of barriers) this.game.setGate(id, closed);
    this.setLid(closed);
    if (closed) this.evictControlRoom();
  }

  /** Whether a place is inside the six walls around the console, with `more` metres to spare. */
  inRoom(x: number, z: number, more = 1.5): boolean {
    const site = this.siteArea?.laser;
    if (!site) return false;
    const dx = Math.abs(x - site.vantage[0]), dz = Math.abs(z - site.vantage[2]);
    return Math.max(dz, dz / 2 + (dx * Math.sqrt(3)) / 2) < ROOM + more;
  }

  /** Whoever is in the room when it is sealed is put outside. */
  private evictControlRoom() {
    const area = this.area ?? this.siteArea, { game } = this;
    if (!area) return;
    const out = (list: [number, ...number[]][], z: number) => list.filter((p) => !this.inRoom(p[0], p[z], 8));
    for (const e of game.enemies) {
      if (e.state === "dying" || e.pos.y > LID || !this.inRoom(e.pos.x, e.pos.z, 0)) continue;
      const air = out(area.air ?? [], 2), ground = out(area.ground ?? [], 1), pick = <T>(list: T[]) => list[Math.floor(game.random() * list.length)];
      let spot: Vec;
      if (e.def.fly && air.length) {
        const [x, y, z] = pick(air);
        spot = { x, y, z };
      } else {
        const [x, z] = pick(ground);
        spot = { x, y: game.floorBelow(x, area.bounds.top + 1, z), z };
      }
      e.jump.now = null;
      e.teleport(spot);
      game.emit({ type: "blink", at: spot, height: e.height });
    }
    game.shots = game.shots.filter((s) => s.pos.y > LID || !this.inRoom(s.pos.x, s.pos.z, 0));
  }

  reset() {
    this.setLid(false);
    this.state = "waiting";
    this.controlling = false;
    this.firing = false;
    this.progress = 0;
    this.near = false;
    this.projectiles = [];
    this.shards = [];
    this.shardsVersion++;
    this.prevUse = false;
    this.wave = 0;
    this.waveActive = false;
    this.waveCooldown = 0;
    this.finishTimer = 0;
    this.fireCooldown = 0;
    this.burstThrottle = 0;
    this.muzzleFlash = 0;
    this.aimPitch = 0;
    this.barrierDown = 0;
    this.heat = this.sinceShot = this.waveAge = 0;
    this.overheated = this.warned = false;
    this.sinceStruck = 99;
    this.turret.reset();
    this.loadTargets();
  }

  step(dt: number, input: Input) {
    const { game } = this;
    this.firing = false;
    this.muzzleFlash = Math.max(0, this.muzzleFlash - dt);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.burstThrottle = Math.max(0, this.burstThrottle - dt);

    this.stepProjectiles(dt);
    this.stepShards(dt);

    // It guards the way in until you go for the tower itself.
    if (this.siteArea?.laser && game.mode === "mission") {
      const quiet = game.down > 0 || game.peace;
      this.turret.step(dt, !this.hostile ? null : quiet ? 0 : this.siteArea.laser.defenseRange ?? DEFAULT_DEFENSE_RANGE);
    }

    this.sinceShot += dt;
    this.sinceStruck += dt;
    if (!this.overheated && this.sinceShot > HEAT.delay) this.heat = Math.max(0, this.heat - dt / HEAT.cools);
    if (this.heat < 0.5) this.warned = false;

    const area = this.area, site = area?.laser;
    if (!area || !site) return;

    // Panels broken by hand count too, also those from before the capture.
    if (this.state === "captured" && this.destroyed >= this.required) {
      this.state = "won";
      this.controlling = false;
      this.setBarriers(false);
      for (const id of area.opens) game.setGate(id, false);
      game.endHelp();
    }

    const at = this.at, p = game.player.pos;
    const close = game.area === area && Math.hypot(p.x - at.x, p.z - at.z) < site.reach && Math.abs(p.y - at.y) < 2.5;
    const usePressed = !!input.use && !this.prevUse;
    this.prevUse = !!input.use;

    if (this.state === "waiting") {
      if (game.area === area && !this.told) {
        this.told = true;
        game.emit({ type: "laserSite" });
      }
      this.near = close;
      const busy = this.near && !!input.use, was = this.progress;
      this.progress = busy ? this.progress + dt / site.capture : 0;
      if (busy && !was) game.emit({ type: "laserStart", at });
      if (!busy && was) game.emit({ type: "laserStop", at });
      if (this.progress < 1) return;
      this.state = "captured";
      this.controlling = true;
      this.near = false;
      this.barrierMax = site.barrierHp ?? DEFAULT_BARRIER_HP;
      this.barrierHp = this.barrierMax;
      this.barrierDown = 0;
      this.wave = 0;
      this.waveActive = false;
      this.waveCooldown = Math.max(6, Math.round((site.every || DEFAULT_WAVE_COOLDOWN) * 0.6));
      this.setBarriers(true);
      game.emit({ type: "laserCapture", at });
      game.startFight(area);
      return;
    }

    if (this.state === "won") {
      this.controlling = false;
      this.setBarriers(false);
      if ((this.finishTimer += dt) >= 2.2) game.winFight(area);
      return;
    }

    if (game.down > 0) {
      this.controlling = false;
      this.setBarriers(false);
      return;
    }

    // Handle barrier recharge countdown when breached
    if (this.barrierDown > 0) {
      this.controlling = false;
      this.setBarriers(false);
      this.barrierDown = Math.max(0, this.barrierDown - dt);
      if (this.overheated) this.heat = this.barrierDown / (site.barrierRecharge ?? DEFAULT_BARRIER_RECHARGE);
      if (this.barrierDown <= 0) {
        this.barrierHp = this.barrierMax;
        this.overheated = this.warned = false;
        game.emit({ type: "barrierReady", at });
      }
    } else {
      this.near = !this.controlling && close;
      if (usePressed) {
        if (this.controlling) {
          this.controlling = false;
          this.setBarriers(false);
        } else if (close) {
          this.controlling = true;
          this.setBarriers(true);
        }
      }
    }

    // The next wave comes a while after the last one is gone, or when its last few take too long.
    const waves = area.waves ?? [];
    if (waves.length) {
      this.waveAge += dt;
      if (this.waveActive && game.enemiesLeft === 0) {
        this.waveActive = false;
        this.waveCooldown = site.every || DEFAULT_WAVE_COOLDOWN;
      } else if (!this.waveActive) this.waveCooldown = Math.max(0, this.waveCooldown - dt);
      const due = this.waveActive ? this.waveAge > WAVE_LASTS : this.waveCooldown <= 0;
      if (due && game.enemiesLeft < site.most) {
        // The last one, which is the hardest, comes again and again.
        game.send(waves[Math.min(this.wave, waves.length - 1)]);
        this.wave++;
        this.waveAge = 0;
        this.waveActive = true;
      }
    }

    // While sealed inside the single-entrance control room operating the Phalanx CIWS:
    if (this.controlling && this.barrierDown <= 0) {
      this.aimPitch = input.pitch;
      this.setBarriers(true);
      const door = this.siege;
      if (door) for (const e of game.enemies) {
        if (e.state === "dying" || e.presence < 0.8 || Math.hypot(e.pos.x - door.x, e.pos.z - door.z) > AT_DOOR) continue;
        this.barrierHp = Math.max(0, this.barrierHp - PUSH * dt);
        this.sinceStruck = 0;
      }
      if (this.sinceStruck > 2 && this.barrierHp > 0) this.barrierHp = Math.min(this.barrierMax, this.barrierHp + BARRIER_REGEN_QUIET * dt);
      if (this.barrierHp <= 0) return this.breach();
    }

    // Fire Phalanx CIWS M61 Vulcan 20mm rotary cannon stream!
    if (this.controlling && input.fire) {
      this.firing = true;
      if (this.fireCooldown <= 0) {
        this.fireCooldown = CIWS_COOLDOWN;
        this.muzzleFlash = 0.06;
        this.sinceShot = 0;
        this.heat = Math.min(1, this.heat + shotEvery(dt) / HEAT.lasts);
        const origin = this.vantage;
        const spreadYaw = (game.random() - 0.5) * 0.022;
        const spreadPitch = (game.random() - 0.5) * 0.022;
        const p2 = input.pitch + spreadPitch, y2 = input.yaw + spreadYaw, cp2 = Math.cos(p2);
        const dir = unit({
          x: -Math.sin(y2) * cp2,
          y: Math.sin(p2),
          z: -Math.cos(y2) * cp2,
        });
        const rx = Math.cos(input.yaw), rz = -Math.sin(input.yaw);
        const spawn: Vec = {
          x: origin.x + rx * 0.52 + dir.x * 2.4,
          y: origin.y - 0.48 + dir.y * 2.4,
          z: origin.z + rz * 0.52 + dir.z * 2.4,
        };
        this.projectiles.push({
          pos: spawn,
          prev: { ...spawn },
          dir,
          speed: CIWS_SPEED,
          life: CIWS_LIFE,
        });
        if (this.heat >= HEAT.warn && !this.warned) {
          this.warned = true;
          game.emit({ type: "gunHeat", at });
        }
        if (this.heat > 0.999) {
          this.heat = 1;
          this.overheated = true;
          game.emit({ type: "gunOverheat", at });
          this.breach();
        }
      }
    }
  }

  /** The barrier falls, and you are off the gun until it is back. */
  private breach() {
    const { at } = this;
    this.barrierHp = 0;
    this.barrierDown = (this.area ?? this.siteArea)?.laser?.barrierRecharge ?? DEFAULT_BARRIER_RECHARGE;
    this.controlling = this.firing = false;
    this.setBarriers(false);
    this.game.emit({ type: "barrierBreak", at });
    this.game.emit({ type: "burst", at: { x: at.x, y: at.y + 2, z: at.z }, radius: 6 });
  }

  private stepShards(dt: number) {
    const ground = this.game.ground ?? (() => 0);
    for (const s of this.shards) if (!s.resting) {
      fall(s, dt, ground, this.nextRand);
      this.shardsVersion++;
    }
  }

  // ---------- Shots of the player's own guns ----------

  /** Breaks the panels a shot goes through. Returns whether it met one. */
  shot(from: Vec, dir: Vec, reach: number, damage: number): boolean {
    let met = false;
    for (const m of this.targets) {
      if (m.broken || raySphere(from, dir, m.at, MIRROR_RADIUS) > reach || hitFace(m.face, from, dir) > reach) continue;
      met = true;
      this.hurtMirror(m, damage / PANEL_HP, dir);
    }
    return met;
  }

  /** The same for what bursts beside them. */
  blast(at: Vec, radius: number, damage: number) {
    for (const m of this.targets) {
      const v = sub(m.at, at), d = Math.max(0, length(v) - 2);
      if (!m.broken && d < radius) this.hurtMirror(m, (damage / PANEL_HP) * (1 - d / radius), unit(v));
    }
  }

  private hurtMirror(m: MirrorTarget, amount: number, push: Vec) {
    if (m.broken) return;
    m.hp -= amount;
    if (m.hp <= 0) {
      m.broken = true;
      this.brokenNames.add(m.name);
      this.shards.push(...shatter(m.placed, PANEL, push, this.nextRand));
      this.shardsVersion++;
      this.game.emit({ type: "mirrorBreak", at: { ...m.at }, destroyed: this.destroyed, required: this.required });
    }
  }

  private stepProjectiles(dt: number) {
    if (!this.projectiles.length) return;
    const { game } = this;
    this.projectiles = this.projectiles.filter((p) => {
      const reach = p.speed * dt;
      p.prev = { ...p.pos };
      p.life -= dt;

      let hitDist = Math.min(reach, castWalls(p.pos, p.dir, reach, this.highWalls));
      let hit = hitDist < reach;

      const end = along(p.pos, p.dir, hitDist);
      const groundY = game.ground ? game.ground(end.x, end.z) : 0;
      if (end.y <= groundY && p.dir.y < -0.001) {
        const gt = (groundY - p.pos.y) / p.dir.y;
        if (gt >= 0 && gt <= hitDist) {
          hitDist = gt;
          hit = true;
        }
      }

      let hitMirror: MirrorTarget | null = null;
      for (const m of this.targets) {
        if (m.broken) continue;
        const d = raySphere(p.pos, p.dir, m.at, MIRROR_RADIUS);
        if (d <= hitDist) {
          hitDist = d;
          hitMirror = m;
          hit = true;
        }
      }

      let hitEnemy: (typeof game.enemies)[number] | null = null;
      for (const e of game.enemies) {
        if (e.state === "dying") continue;
        const h = e.hit(p.pos, p.dir);
        if (h && h.distance <= hitDist) {
          hitDist = h.distance;
          hitEnemy = e;
          hitMirror = null;
          hit = true;
          continue;
        }
        const center = { x: e.pos.x, y: e.pos.y + e.height * 0.55, z: e.pos.z };
        const v = sub(center, p.pos);
        const proj = Math.max(0, Math.min(hitDist, v.x * p.dir.x + v.y * p.dir.y + v.z * p.dir.z));
        const closest = along(p.pos, p.dir, proj);
        if (length(sub(center, closest)) <= CIWS_PROX_FUSE) {
          hitDist = proj;
          hitEnemy = e;
          hitMirror = null;
          hit = true;
        }
      }

      if (hit) {
        const at = along(p.pos, p.dir, hitDist);
        if (this.burstThrottle <= 0) {
          this.burstThrottle = 0.11;
          game.emit({ type: "burst", at, radius: 3.4 });
        }

        if (hitEnemy) {
          game.damageEnemy(hitEnemy, CIWS_ENEMY_DIRECT, "body", at, "blast");
        }
        for (const e of [...game.enemies]) {
          if (e === hitEnemy || e.state === "dying") continue;
          const center = { x: e.pos.x, y: e.pos.y + e.height * 0.55, z: e.pos.z };
          const d = length(sub(center, at));
          if (d < SPLASH_RADIUS) {
            game.damageEnemy(e, CIWS_ENEMY_SPLASH * (1 - (d / SPLASH_RADIUS) * 0.5), "body", at, "blast");
          }
        }

        if (hitMirror) this.hurtMirror(hitMirror, 0.36, p.dir);
        for (const m of this.targets) {
          if (m.broken || m === hitMirror) continue;
          if (length(sub(m.at, at)) < SPLASH_RADIUS) this.hurtMirror(m, 0.22, p.dir);
        }

        return false;
      }

      p.pos = along(p.pos, p.dir, reach);
      return p.life > 0;
    });
  }
}
