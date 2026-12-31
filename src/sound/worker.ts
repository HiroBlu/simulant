import { BANK, SOUND_IDS, type SoundId } from "./bank.ts";
import { render, seeded } from "./synth.ts";

// Makes the sounds away from the game's own thread, so that preparing them never costs a frame.

/** One take of one sound: always the same samples for the same name and number. */
export function samplesOf(id: SoundId, take: number) {
  return render(...ingredients(id, take));
}
export function ingredients(id: SoundId, take: number) {
  const place = SOUND_IDS.indexOf(id);
  return [BANK[id].make(seeded(place * 97 + take * 7 + 1)), seeded(place * 131 + take + 5)] as const;
}
/** Every sound once, then the variations. */
export function everything(): [SoundId, number][] {
  return [
    ...SOUND_IDS.map((id): [SoundId, number] => [id, 0]),
    ...SOUND_IDS.flatMap((id) => Array.from({ length: (BANK[id].takes ?? 1) - 1 }, (_, i): [SoundId, number] => [id, i + 1])),
  ];
}

if (typeof document === "undefined" && typeof postMessage === "function" && typeof process === "undefined") {
  const send = postMessage as (message: unknown, transfer: Transferable[]) => void;
  for (const [id, take] of everything()) {
    const sides = samplesOf(id, take);
    send([id, take, sides], sides.map((s) => s.buffer as ArrayBuffer));
  }
}
