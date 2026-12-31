import type { Host } from "../arsenal.ts";
import type { HandAbility } from "./ability.ts";
import type { AbilityId } from "./files.ts";
import { Blast } from "./blast.ts";
import { Grenade } from "./grenade.ts";

export { ABILITIES, ABILITY_IDS, type AbilityFile, type AbilityId } from "./files.ts";
export { GRENADE } from "./grenade.ts";
export { MELEE } from "./blast.ts";
export { WARD } from "./dome.ts";
export type { Thrown } from "./ability.ts";

/** What the left hand can do. With two keys pressed in the same step, the later one here wins. */
export const HAND_ABILITIES: Partial<Record<AbilityId, new (host: Host) => HandAbility>> = { grenade: Grenade, melee: Blast };
