import type { Arsenal } from "../arsenal.ts";
import { Charge } from "./charge.ts";
import type { FireMode } from "./mode.ts";
import { ray, type Shot } from "./ray.ts";
import { Repeat } from "./repeat.ts";

/** When a gun fires. A weapon file picks one with `fire.mode`. */
export const FIRE_MODES: Record<string, new (guns: Arsenal) => FireMode> = { repeat: Repeat, charge: Charge };

/** What it fires. A weapon file picks one with `fire.shot`. */
export const SHOTS: Record<string, (guns: Arsenal) => Shot> = {
  ray: () => ray,
  shell: (guns) => (_host, _w, eye, d) => {
    guns.flying.add(guns.id, eye, d);
    return false;
  },
};
