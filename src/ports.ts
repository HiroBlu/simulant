// Covers that rise out of the floor of the boss arena and sink again in a pattern that changes. Each has a copper coil behind glass, which
// sends power to the boss through the air. Break the glass and the coil of all of them, and it gets no more. The covers themselves stay.
import type { Vec } from "./body.ts";
import type { Game } from "./game.ts";
import type { Area, Box, PortSite } from "./map.ts";
import { length, rayBox, sub } from "./ray.ts";

/** GUESS: seconds a cover takes to rise or sink, and how much free floor it waits for around the boss, other robots and you, in metres. */
const MOVE = { time: 1.8, boss: 7.5, robot: 1.2, player: 0.6 };
/** Where the glass is, as shares of the height, and half the width of the post behind it. Below and above it is metal. */
export const WINDOW = { from: 0.42, to: 0.86, post: 0.45 };
/** A shot ends at the cover, so it counts when it comes this close. */
const TOUCH = 0.12;

export type PortEvent =
  | { type: "portMove"; at: Vec; up: boolean }
  | { type: "portHit"; at: Vec; dir: Vec; hurt: number }
  /** One is destroyed. Without any left the boss has no power from outside. */
  | { type: "portBreak"; at: Vec; left: number };

export interface Port {
  /** The middle of its foot. */
  at: Vec;
  /** From 0 in the floor to 1. */
  up: number;
  hp: number;
  /** The glass and the coil are gone. It sends no power, but still moves. */
  broken: boolean;
  /** Where it is going, and whether it is in the way there. */
  rises: boolean;
  /** What stops you and every shot, as high as it is now. */
  box: Box;
  /** The same without the glass: the foot, the post and the top. */
  rest: Box[];
  solid: boolean;
}

export class Ports {
  readonly list: Port[] = [];
  /** Goes up whenever one becomes solid or stops to be, so that robots find a new way. */
  version = 0;
  private game: Game;
  private area: Area | null;
  private site: PortSite | null;
  /** The step of the pattern, and seconds until the next one. */
  private turn = -1;
  private next = 0;

  constructor(game: Game) {
    this.game = game;
    this.area = game.map.areas.find((a) => a.ports) ?? null;
    this.site = this.area?.ports ?? null;
    for (const [x, y, z] of this.site?.at ?? []) this.list.push({ at: { x, y, z }, up: 0, hp: this.site!.hp, broken: false, rises: false, solid: false, box: this.boxOf(x, y, z), rest: [this.boxOf(x, y, z), this.boxOf(x, y, z, WINDOW.post), this.boxOf(x, y, z)] });
  }

  private boxOf(x: number, y: number, z: number, w = this.site!.width / 2): Box { return { minX: x - w, maxX: x + w, minY: y - this.site!.height, maxY: y, minZ: z - w, maxZ: z + w }; }

  get of() { return this.list.length; }
  get left() { return this.list.filter((p) => !p.broken).length; }
  /** Whether the boss still gets power. Also true where there are no covers, so that nothing changes there. */
  get powered() { return !this.list.length || this.left > 0; }

  /** After a death. What you broke in a fight you won stays that way. */
  reset() {
    if (!this.area || this.game.cleared.has(this.area.id)) return;
    this.turn = -1;
    this.next = 0;
    for (const p of this.list) { this.sink(p); Object.assign(p, { up: 0, hp: this.site!.hp, broken: false, rises: false }); this.fit(p); }
  }

  private sink(p: Port) {
    if (!p.solid) return;
    p.solid = false;
    this.remove(p);
    this.version++;
  }
  private remove(p: Port) { const { walls } = this.game; for (const b of [p.box, ...p.rest]) { const i = walls.indexOf(b); if (i >= 0) walls.splice(i, 1); } }
  private stand(p: Port) { this.game.walls.push(...(p.broken ? p.rest : [p.box])); }
  /** Puts its boxes where it is now. */
  private fit({ at, up, box, rest: [foot, post, top] }: Port) {
    const h = this.site!.height, low = at.y - (1 - up) * h;
    box.maxY = post.maxY = top.maxY = low + h;
    foot.maxY = low + h * WINDOW.from;
    top.minY = low + h * WINDOW.to;
  }

  step(dt: number) {
    const { game, site, area } = this;
    if (!site || !area) return;
    // They only move while you are in there, and sink once it is over.
    const on = game.area?.id === area.id && !game.cleared.has(area.id);
    if (on && (this.next -= dt) <= 0) {
      this.next = site.every;
      this.turn = (this.turn + 1) % site.pattern.length;
    }
    const up = on && this.turn >= 0 ? site.pattern[this.turn].map((i) => this.list[i]) : [];
    // Late in the fight all of a step could be broken, and then one that still works comes up too.
    const works = this.list.find((p) => !p.broken);
    if (on && works && up.every((p) => p.broken)) up.push(works);
    for (const p of this.list) {
      const rises = up.includes(p);
      if (rises !== p.rises && (!rises || this.free(p))) { p.rises = rises; game.emit({ type: "portMove", at: { ...p.at }, up: rises }); }
      const goal = Number(p.rises), before = p.up;
      if (p.up === goal) continue;
      p.up = Math.max(0, Math.min(1, p.up + (Math.sign(goal - p.up) * dt) / MOVE.time));
      this.fit(p);
      if (p.up > 0 && !p.solid) { p.solid = true; this.stand(p); this.version++; }
      if (p.up === 0) this.sink(p);
      // It lifts whoever steps on it while it rises.
      const { player } = game, { pos } = player;
      if (p.solid && p.up > before && this.over(p, pos, 0.35) && pos.y < p.box.maxY && pos.y > p.at.y - 0.3) { pos.y = p.box.maxY; player.vel.y = Math.max(0, player.vel.y); }
    }
  }

  private over = (p: Port, { x, z }: Vec, more: number) => x > p.box.minX - more && x < p.box.maxX + more && z > p.box.minZ - more && z < p.box.maxZ + more;

  /** Nobody is on top of it or too close, and above all not the boss, which needs room for itself. */
  private free(p: Port) {
    const { game } = this, near = game.player.pos;
    if (Math.abs(near.y - p.at.y) < 6 && this.over(p, near, MOVE.player)) return false;
    return !game.enemies.some((e) => !e.def.fly && this.over(p, e.pos, e === game.boss ? MOVE.boss : e.def.solid + MOVE.robot));
  }

  /** Whether the shot met one that still works. Only the glass can be hurt. */
  shot(from: Vec, dir: Vec, reach: number, damage: number): boolean {
    const p = this.list.find((o) => o.solid && !o.broken && rayBox(from, dir, o.box, TOUCH) <= reach + 0.01);
    if (!p) return false;
    const at = { x: from.x + dir.x * reach, y: from.y + dir.y * reach, z: from.z + dir.z * reach }, h = this.site!.height, share = (at.y - p.box.maxY) / h + 1;
    if (share > WINDOW.from - 0.04 && share < WINDOW.to + 0.02) this.hurt(p, damage, dir, at);
    return true;
  }

  blast(at: Vec, radius: number, damage: number) {
    for (const p of this.list) {
      if (!p.solid) continue;
      const { box: b } = p, near = { x: Math.max(b.minX, Math.min(b.maxX, at.x)), y: Math.max(b.minY, Math.min(b.maxY, at.y)), z: Math.max(b.minZ, Math.min(b.maxZ, at.z)) }, d = length(sub(near, at));
      if (d < radius) this.hurt(p, damage * (1 - 0.7 * (d / radius)), { x: 0, y: 1, z: 0 }, near);
    }
  }

  private hurt(p: Port, damage: number, dir: Vec, at: Vec) {
    if (p.broken) return;
    p.hp -= damage;
    this.game.emit({ type: "portHit", at, dir, hurt: Math.min(1, 1 - p.hp / this.site!.hp) });
    if (p.hp > 0) return;
    this.remove(p);
    p.broken = true;
    this.stand(p);
    this.game.emit({ type: "portBreak", at: { ...p.at, y: p.box.maxY - this.site!.height * (1 - (WINDOW.from + WINDOW.to) / 2) }, left: this.left });
  }
}
