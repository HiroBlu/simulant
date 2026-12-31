import { ABILITY_FILE } from "../../content/index.ts";

/** Everything content/abilities.json says about one ability. */
export interface AbilityFile {
  /** As the menu calls it, and as the list of keys does. */
  name: string;
  action: string;
  /** Its keys, until the player changes them. */
  keys: string[];
  /** Shapes around the centre, one unit to each side, for the display on the arm. */
  icon: number[][][];
  sounds: { use: string; burst: string; ready: string; wait: string; pitch?: number };
}

const { id: _, name: __, ...files } = ABILITY_FILE;
export type AbilityId = keyof typeof files;
export const ABILITIES: Record<AbilityId, AbilityFile> = files;
export const ABILITY_IDS = Object.keys(files) as AbilityId[];
