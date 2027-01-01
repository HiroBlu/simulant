import test from "node:test";
import assert from "node:assert/strict";
import { LOOP } from "../src/config.ts";
import { Game } from "../src/game.ts";
import { MAPS } from "../src/map.ts";
import { length, sub } from "../src/ray.ts";
import { idle } from "./pilot.ts";

test("in a jump the legs hold still instead of pedaling", () => {
  const g = new Game(MAPS.spire, "explore", () => 0.5);
  for (const kind of ["sniper", "trooper", "brute"] as const) {
    const e = g.place(kind, { x: 0, y: 0, z: 190 });
    for (let i = 0; i < 3 / LOOP.step; i++) g.step(LOOP.step, idle);
    e.pos = { x: 0, y: 30, z: 190 };
    let path = 0, was: Record<string, { x: number; y: number; z: number }> = {};
    for (let i = 0; i < 1.2 / LOOP.step; i++) {
      // Carried through the air as by a jump.
      e.grounded = false;
      e.vel = { x: 0, y: 0, z: 9 };
      e.rig.update(LOOP.step, e, { x: 0, y: 1, z: 200 });
      const now = Object.fromEntries(["shoe.L", "shoe.R"].map((b) => { const m = e.rig.matrix(b)!.elements; return [b, { x: m[12], y: m[13], z: m[14] }]; }));
      if (i * LOOP.step > 0.5) for (const b in now) path += length(sub(now[b], was[b]));
      was = now;
    }
    assert.ok(path < 0.35, `${kind}: its feet moved ${path.toFixed(2)} m`);
    g.enemies = [];
  }
});
