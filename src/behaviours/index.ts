import type { Enemy } from "../enemy.ts";
import type { Behaviour } from "./behaviour.ts";
import { Climb } from "./climb.ts";
import { Cloak } from "./cloak.ts";
import { Dash } from "./dash.ts";
import { Dodge } from "./dodge.ts";
import { Fly } from "./fly.ts";
import { Gun } from "./gun.ts";
import { Leap } from "./leap.ts";
import { Mortar } from "./mortar.ts";
import { Phases } from "./phases.ts";
import { Prowl } from "./prowl.ts";
import { Pulse } from "./pulse.ts";
import { Shield } from "./shield.ts";
import { SideGuns } from "./sideGuns.ts";
import { Slash } from "./slash.ts";
import { Stand } from "./stand.ts";
import { Teleport } from "./teleport.ts";
import { Visor } from "./visor.ts";

/**
 * Everything an enemy can do, by the name its file uses under `behaviours`. An enemy has the ones its file names.
 * The order is the order in which they get their turn in each step, so the first one here that wants something gets it.
 */
export const BEHAVIOURS = {
  phases: Phases, stand: Stand, teleport: Teleport, prowl: Prowl, leap: Leap, climb: Climb, dash: Dash, slash: Slash, mortar: Mortar, attack: Gun, extras: SideGuns,
  dodge: Dodge, fly: Fly, cloak: Cloak, hex: Shield, visor: Visor, pulse: Pulse,
};

type Data<K extends keyof typeof BEHAVIOURS> = InstanceType<(typeof BEHAVIOURS)[K]> extends Behaviour<infer D> ? D : never;
/** The numbers of each behaviour. */
export type Behaviours = { [K in keyof typeof BEHAVIOURS]?: Data<K> };

export const behavioursOf = (e: Enemy, names: Behaviours): Behaviour<unknown>[] =>
  (Object.keys(BEHAVIOURS) as (keyof typeof BEHAVIOURS)[]).filter((k) => names[k]).map((k) => new (BEHAVIOURS[k] as new (e: Enemy, d: unknown) => Behaviour<unknown>)(e, names[k]));
