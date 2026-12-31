import { SOUND_FILES } from "../../content/index.ts";
import { seeded, varied, type Random, type Recipe } from "./synth.ts";

// Every sound in the game, from content/sounds: one file for each group, and a recipe for each sound in it.
// `level` sets how loud a sound is against the rest, so balance is tuned there. Guns sit near -13, hits near -22, movement near -26 and menus near -32.

/** What the player can turn up and down by itself. Everything else only follows the main volume. */
export type Channel = "ambience" | "movement" | "weapons" | "rest";

export interface Sound extends Recipe {
  /** What it is for, in a few words. */
  about: string;
  /** How many versions there are, so that a sound heard often never repeats itself. */
  takes?: number;
  /** Picks the noise in it. Another number gives other noise. */
  seed: number;
  /** The volume slider it follows, if that isn't the one of its group. */
  channel?: Channel;
  /** Takes of a real recording that is played instead: where each starts in samples/reloads.mp3 and how long it lasts, in seconds. */
  recorded?: [start: number, length: number][];
}
export interface SoundFile { id: string; order: number; name: string; channel: Channel; sounds: Record<string, Sound> }

type Files = typeof SOUND_FILES;
export type SoundId = { [K in keyof Files]: Extract<keyof Files[K]["sounds"], string> }[keyof Files];
const files = Object.values(SOUND_FILES) as unknown as SoundFile[];
/** Sounds by name. The editor puts a changed one in here to play it with everything else as in the game. */
export const BANK = Object.fromEntries(files.flatMap((f) => Object.entries(f.sounds).map(([id, s]) => [id, { ...s, channel: s.channel ?? f.channel, group: f.id }]))) as
  Record<SoundId, Sound & { channel: Channel; group: string }>;
export const SOUND_IDS = Object.keys(BANK) as SoundId[];

/** What the synthesizer needs for one take: always the same samples for the same sound and number. */
export function ingredients(id: SoundId, take: number): [Recipe, Random] { return ingredientsOf(BANK[id], take); }
export function ingredientsOf(sound: Sound, take: number): [Recipe, Random] {
  const [vary, noise] = seedsOf(sound, take);
  return [vary === null ? sound : varied(sound, seeded(vary)), seeded(noise)];
}
export const seedsOf = ({ seed }: Sound, take: number): [vary: number | null, noise: number] => [take ? seed * 97 + take * 7 + 1 : null, seed * 131 + take + 5];
/** Every sound once, then the other takes. Drafts are made when something plays them. */
export function everything(): [SoundId, number][] {
  const used = SOUND_IDS.filter((id) => BANK[id].group !== "drafts");
  return [
    ...used.map((id): [SoundId, number] => [id, 0]),
    ...used.flatMap((id) => Array.from({ length: (BANK[id].takes ?? 1) - 1 }, (_, i): [SoundId, number] => [id, i + 1])),
  ];
}
