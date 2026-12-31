import type { Arsenal } from "../arsenal.ts";
import { Charge } from "./charge.ts";
import type { FireMode } from "./mode.ts";
import { castWalls, along } from "../ray.ts";
import { ray, type Shot } from "./ray.ts";
import { Repeat } from "./repeat.ts";
import { Spin } from "./spin.ts";

/** When a gun fires. A weapon file picks one with `fire.mode`. */
export const FIRE_MODES: Record<string, new (guns: Arsenal) => FireMode> = { repeat: Repeat, charge: Charge, spin: Spin };

/** What it fires. A weapon file picks one with `fire.shot`. */
export const SHOTS: Record<string, (guns: Arsenal) => Shot> = {
  ray: () => ray,
  bullet: (guns) => {
    const shot = { landed: false };
    return (host, _w, eye, d, first, ends) => {
      const wall = castWalls(eye, d, 200, host.walls);
      // Drones dart aside when it is fired past them, not when it gets there.
      if (first) for (const e of host.enemies) if (!e.hit(eye, d) && e.nearMiss(eye, d, wall)) host.emit({ type: "dodge", at: { ...e.pos }, kind: e.kind });
      ends.push(along(eye, d, wall));
      guns.bullets.add(guns.id, eye, d, shot);
      return false; // it counts once it gets there
    };
  },
  shell: (guns) => (_host, _w, eye, d) => {
    guns.flying.add(guns.id, eye, d);
    return false;
  },
};
