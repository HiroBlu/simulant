import type { Vec } from "./body.ts";
import type { Fight, Game } from "./game.ts";
import { toBox, type Area, type Box, type RackSite } from "./map.ts";
import { fall, release, type Shard } from "./shards.ts";
import type { Placed } from "./objects.ts";
import { rowsOf, smash, type GlassRow } from "./glassRows.ts";
import { length, rayBox, sub, unit } from "./ray.ts";
import { serversOf, settle, strike, type Server } from "./servers.ts";
import { ShelfCrew, wreck, type Carrier } from "./shelfCrew.ts";

// Servers and backups that you destroy with your own guns while the robots defend them.
// Every server counts on its own and one hit destroys it and sets it on fire (servers.ts). Glass breaks row by row (glassRows.ts), and other machines and the small robots on the shelves
// fall apart. Then they burn, all but the glass. The frame stays, so there is always something to hide behind.
// A while after the first fire the gas comes on, and every fire slowly goes out.

/** The joints that break off one after the other as a rack takes damage, the last one when it is destroyed. */
const STEPS = ["first", "second", "front"];
/** GUESS: seconds until the gas comes on, seconds a fire takes to grow, burns on in the gas, and takes to go out. */
export const FIRE = { alarm: 4, grow: 1.6, burn: 3, fade: 9 };
/** A shot ends at the rack, so it counts when it comes this close. */
const TOUCH = 0.12;
/** GUESS: seconds of quiet between two waves. */
const BREATHER = 2.5;
/** GUESS: how many servers of a rack one bullet goes through at most, and how far a shock of the hand reaches into racks, in metres. */
const THROUGH = 2, SHOCK = 2.5;
/** GUESS: the same for a single server, which is small. In the gas each new one still burns for a moment. */
const SMALL = { grow: 0.6, burn: 3, fade: 7 };
/** GUESS: how high small robots burn against a rack, and the size of one. */
const ROBOT = { fire: 0.3, w: 0.36, h: 0.5 };

export type RackEvent =
  | { type: "rackBreak"; at: Vec; what: RackKind; area: string; left: number; of: number }
  /** A shot struck it. `loose` is set when something came off. */
  | { type: "rackHit"; at: Vec; dir: Vec; loose: boolean; what: RackKind; part?: "server" | "row" }
  /** Something heavy from a rack reached the floor. */
  | { type: "rackLand"; at: Vec }
  | { type: "rackAlarm"; at: Vec; area: string };

export type RackKind = "server" | "glass" | "machine" | "robot";
export interface Rack {
  kind: RackKind;
  /** Which of the things to destroy in its area it is: 0 for the racks, and then the place in `also` plus 1. */
  group: number;
  name: string; area: string; placed: Placed | null; robot: Carrier | null; servers: Server[]; rows: GlassRow[]; box: Box; at: Vec; hp: number; full: number; broken: boolean;
  /** How badly it is hurt, from 0 to 1. */
  hurt: number;
  /** How many of its steps have come off. */
  step: number;
  /** Seconds since it broke, and how high it burns, from 0 to 1. */
  since: number;
  fire: number;
}

const nearest = (b: Box, p: Vec): Vec => ({ x: Math.max(b.minX, Math.min(b.maxX, p.x)), y: Math.max(b.minY, Math.min(b.maxY, p.y)), z: Math.max(b.minZ, Math.min(b.maxZ, p.z)) });
const inside = ({ bounds: b }: Area, { x, z }: Vec) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;

export class Racks {
  /** Pieces of glass, and boxes of machines and robots with their colours. */
  shards: Shard[] = [];
  debris: Shard[] = [];
  debrisVersion = 0;
  /** Goes up whenever a row of glass breaks or is back. */
  glassVersion = 0;
  readonly crew: ShelfCrew;
  /** Goes up whenever a shard moves, so that the picture only changes then. */
  shardsVersion = 0;
  private game: Game;
  readonly list: Rack[] = [];
  /** Seconds since the gas came on, by area. Below 0 until then. */
  readonly alarms = new Map<string, number>();
  private byName = new Map<string, Rack>();
  private seed = 4177;
  /** Seconds since the last wave, and since the last robot of it fell. */
  private since = 0;
  private quiet = 0;

  constructor(game: Game) {
    this.game = game;
    this.crew = new ShelfCrew(game.map.shelves ?? []);
    for (const area of game.map.areas) {
      if (!area.racks) continue;
      const groups = [{ hp: area.racks.hp, objects: [area.racks.object] }, ...(area.racks.also ?? [])];
      groups.forEach(({ hp, objects }, group) => {
        const add = (r: Pick<Rack, "kind" | "name" | "box" | "at"> & Partial<Rack>) => {
          const rack: Rack = { placed: null, robot: null, servers: [], rows: [], group, area: area.id, hp, full: hp, broken: false, hurt: 0, step: 0, since: 0, fire: 0, ...r };
          this.list.push(rack);
          this.byName.set(rack.name, rack);
        };
        if (!objects) return this.crew.all.forEach((robot, i) => { if (inside(area, this.crew.at(robot))) add({ kind: "robot", name: `carrier${i}`, robot, ...this.around(robot) }); });
        for (const placed of game.map.objects) {
          if (!objects.includes(placed.object.file.id) || !inside(area, placed.at)) continue;
          const box = toBox(placed.blocks.find((b) => b.solid)!), at = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, z: (box.minZ + box.maxZ) / 2 };
          const servers = serversOf(placed);
          add({ kind: servers.length ? "server" : group ? "machine" : "glass", name: placed.name, placed, box, at, servers, rows: rowsOf(placed, hp) });
        }
      });
    }
  }

  private around(b: Carrier) {
    const at = this.crew.at(b), { w, h } = ROBOT;
    return { at, box: { minX: at.x - w, maxX: at.x + w, minY: at.y - h, maxY: at.y + h, minZ: at.z - w, maxZ: at.z + w } };
  }

  /** Whether this map has any. */
  get any() { return this.list.length > 0; }
  isBroken(name: string) { return this.byName.get(name)?.broken ?? false; }
  /** How much of it has come off, from 0 to 1. Servers and glass are drawn on their own (serverView.ts), so what they stand in is always empty. */
  gone(name: string) { const r = this.byName.get(name); return !r ? 0 : r.servers.length || r.rows.length ? 1 : r.step / STEPS.length; }

  /** The ones to destroy in the fight that is on, or null. */
  get task(): { site: RackSite; left: number; of: number; parts: { name: string; left: number; of: number }[] } | null {
    const area = this.game.fight?.area;
    if (!area?.racks) return null;
    return { site: area.racks, ...this.count(area.id), parts: [area.racks.name, ...(area.racks.also ?? []).map((a) => a.name)].map((name, i) => ({ name, ...this.count(area.id, i) })) };
  }

  /** How many must still go, and how many that is in all. */
  private count(id: string, group?: number) {
    // Each server counts, and everything else as one.
    const all = this.list.filter((r) => r.area === id && (group === undefined || r.group === group)), sum = (of: (r: Rack) => number) => all.reduce((n, r) => n + of(r), 0), of = Math.ceil(sum((r) => r.servers.length || 1) * (this.game.map.areas.find((a) => a.id === id)!.racks!.share ?? 1) - 1e-6);
    return { left: Math.max(0, of - sum((r) => (r.servers.length ? r.servers.filter((s) => s.off).length : Number(r.broken)))), of };
  }

  /** After a death. What was destroyed in a fight you won stays that way. */
  reset() {
    this.shards = [];
    this.debris = [];
    this.shardsVersion++;
    this.debrisVersion++;
    for (const r of this.list) if (!this.game.cleared.has(r.area)) {
      r.broken = false;
      r.step = r.since = r.fire = r.hurt = 0;
      this.alarms.delete(r.area);
      r.hp = r.full;
      if (r.servers.length) r.servers = serversOf(r.placed!);
      if (r.rows.length) { r.rows = rowsOf(r.placed!, r.full); this.glassVersion++; }
      if (r.robot) { this.crew.start(r.robot); Object.assign(r, this.around(r.robot)); }
    }
  }

  step(dt: number) {
    const top = this.game.area?.bounds.top ?? this.game.deck.top, ground = () => top;
    for (const s of this.shards) if (!s.resting) {
      fall(s, dt, ground, this.dice);
      this.shardsVersion++;
    }
    for (const s of this.debris) if (!s.resting) {
      const before = s.down;
      fall(s, dt, ground, this.dice);
      this.debrisVersion++;
      if (before === null && s.down !== null && s.size.x * s.size.y > 0.25) this.land(s);
    }
    this.crew.step(dt, this.game.player.pos);
    for (const r of this.list) {
      if (r.robot && !r.broken) Object.assign(r, this.around(r.robot));
      for (const s of r.servers) settle(s, dt, top, this.dice, this.land);
    }
    for (const [area, t] of this.alarms) {
      this.alarms.set(area, t + dt);
      if (t < 0 && t + dt >= 0) this.game.emit({ type: "rackAlarm", at: { ...this.list.find((r) => r.area === area && r.kind !== "glass" && (r.broken || r.servers.some((s) => s.off)))!.at }, area });
    }
    for (const r of this.list) for (const s of r.servers) if (s.off) s.fire = this.burn(s, r.area, dt, SMALL, 1);
    for (const r of this.list) if (r.broken && r.kind !== "glass" && !r.servers.length) r.fire = this.burn(r, r.area, dt, FIRE, r.robot ? ROBOT.fire : 1);
  }

  /** How high something burns next. It catches fire by itself, and once the gas is on, goes out slowly. */
  private burn(o: { since: number; fire: number }, area: string, dt: number, time: { grow: number; burn: number; fade: number }, most: number) {
    o.since += dt;
    const gas = (this.alarms.get(area) ?? -1) >= 0;
    return Math.max(0, Math.min(most, o.fire + (gas && o.since > time.burn ? -dt / time.fade : dt / time.grow)));
  }

  /** The waves of a fight over racks. Returns true once it is won: everything destroyed, and nobody left. */
  fight(fight: Fight, dt: number): boolean {
    const { game } = this, { left, of, site } = this.task!, waves = fight.area.waves ?? [];
    if (!fight.wave) this.since = this.quiet = 0;
    this.since += dt;
    this.quiet = game.enemiesLeft ? 0 : this.quiet + dt;
    if (fight.wave === waves.length) return !left && !game.enemiesLeft;
    fight.timer -= dt;
    // The next wave comes when the last one is gone, when it takes long, or when you are ahead of them with the racks.
    const ahead = (of - left) / of > fight.wave / waves.length, due = fight.wave ? this.quiet > BREATHER || this.since > site.every || (ahead && this.since > 4) : fight.timer <= 0;
    if (!due || game.enemiesLeft > site.most) return false;
    game.send(waves[fight.wave++]);
    this.since = this.quiet = 0;
    return false;
  }

  /** What a shot strikes. Returns whether it met something that still works. */
  shot(from: Vec, dir: Vec, reach: number, damage: number): boolean {
    let near: Rack | null = null, far = reach + 0.01;
    for (const r of this.list) {
      if (!this.whole(r)) continue;
      const d = rayBox(from, dir, r.box, r.servers.length ? 0.02 : TOUCH);
      if (d <= far) { near = r; far = d; }
    }
    if (near?.servers.length) {
      // It goes on through the rack, and destroys what it crosses there.
      const at = { x: from.x + dir.x * reach, y: from.y + dir.y * reach, z: from.z + dir.z * reach };
      const way = near.servers.map((s) => ({ s, d: rayBox(from, dir, s.box) })).filter((o) => o.d < Infinity).sort((a, b) => a.d - b.d).slice(0, THROUGH).map((o) => o.s);
      return this.pierce(near, way, dir, at);
    }
    if (near) this.hurt(near, damage, dir, near.robot ? { x: from.x + dir.x * far, y: from.y + dir.y * far, z: from.z + dir.z * far } : { x: from.x + dir.x * reach, y: from.y + dir.y * reach, z: from.z + dir.z * reach });
    return !!near && !near.broken;
  }

  blast(at: Vec, radius: number, damage: number) {
    for (const r of this.list) {
      if (!this.whole(r)) continue;
      if (r.servers.length) { this.burst(r, at, radius); continue; }
      const near = nearest(r.box, at), d = length(sub(near, at));
      if (d < radius) this.hurt(r, damage * (1 - 0.7 * (d / radius)), unit(sub(r.at, at)), near);
    }
  }

  /** A shock of energy. Only servers mind it, since they run on power. */
  shock(at: Vec, radius: number) { for (const r of this.list) if (r.servers.length) this.burst(r, at, Math.min(SHOCK, radius)); }

  /** Everything in a rack within reach of a blast. */
  private burst(r: Rack, at: Vec, radius: number) {
    this.pierce(r, r.servers.filter((s) => length(sub(nearest(s.box, at), at)) < radius), unit(sub(r.at, at)), nearest(r.box, at));
  }

  /** Whether a hit still does something. */
  private whole = (r: Rack) => !r.broken;
  private land = ({ pos }: { pos: Vec }) => this.game.emit({ type: "rackLand", at: { x: pos.x, y: pos.y, z: pos.z } });

  /** Not before the fight for them, so that none is gone when it starts. */
  private safe = (r: Rack) => this.game.mode === "mission" && this.game.fight?.area.id !== r.area && !this.game.cleared.has(r.area);

  /** Hits some servers of a rack. Returns whether it destroyed one. */
  private pierce(r: Rack, hits: Server[], push: Vec, at: Vec): boolean {
    if (!hits.length || this.safe(r)) return false;
    const fresh = hits.filter((s) => !s.off);
    for (const s of fresh) strike(s, at, this.dice);
    const left = r.servers.filter((s) => !s.off).length / r.servers.length;
    r.hurt = 1 - left;
    r.hp = r.full * left;
    this.game.emit({ type: "rackHit", at, dir: push, loose: !!fresh.length, what: r.kind, part: fresh.length ? "server" : undefined });
    if (fresh.length) this.alarm(r.area);
    this.fall(r);
    return !!fresh.length;
  }
  private alarm(area: string) { if (!this.alarms.has(area)) this.alarms.set(area, -FIRE.alarm); }

  private hurt(r: Rack, damage: number, push: Vec, at: Vec) {
    if (this.safe(r)) return;
    let part: "row" | undefined, loose = false;
    if (r.rows.length) {
      const { broken, shards } = smash(r.rows, at, push, damage, this.dice), left = r.rows.reduce((sum, o) => sum + o.hp, 0);
      this.shards.push(...shards);
      loose = !!broken;
      if (loose) { part = "row"; this.shardsVersion++; this.glassVersion++; }
      r.hurt = 1 - left / r.full;
      r.hp = left;
    } else {
      r.hp -= damage;
      r.hurt = Math.min(1, 1 - r.hp / r.full);
      const step = Math.min(STEPS.length, Math.floor(r.hurt * STEPS.length + 1e-6)), before = r.step;
      for (; r.step < step; r.step++) if (r.kind === "machine") this.debris.push(...release(r.placed!, STEPS[r.step], this.dice));
      loose = r.step > before;
      if (loose) { this.shardsVersion++; this.debrisVersion++; }
    }
    this.game.emit({ type: "rackHit", at, dir: push, loose, what: r.kind, part });
    this.fall(r);
  }

  /** Once it has had enough. */
  private fall(r: Rack) {
    if (r.hp > 0 || r.broken) return;
    r.broken = true;
    r.hurt = 1;
    if (r.robot) this.crash(r, r.robot);
    else if (r.kind === "machine") this.crew.closed(r.at);
    if (r.kind !== "glass") this.alarm(r.area);
    this.game.emit({ type: "rackBreak", at: { ...r.at }, what: r.kind, area: r.area, ...this.count(r.area) });
  }

  /** A small robot falls off its rails in parts, and with it the plate it held. */
  private crash(r: Rack, b: Carrier) {
    b.dead = true;
    const { bits, glass } = wreck(b, r.at, this.dice);
    this.debris.push(...bits);
    this.shards.push(...glass);
    this.debrisVersion++;
    this.shardsVersion++;
    // From here on it smokes where it lies.
    const y = b.row.y + 0.25;
    r.box = { ...r.box, minY: y - 0.2, maxY: y + 0.2 };
    r.at = { ...r.at, y };
  }

  private dice = () => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647;
}
