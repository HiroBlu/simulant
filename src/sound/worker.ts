import { render, seeded, varied, type Recipe } from "./synth.ts";

// Makes sounds away from the game's own thread, so that preparing them never costs a frame.

/** One take to make. `seeds` are for how it differs from the first take, if it does, and for its noise. */
export interface Job { id: string; take: number; recipe: Recipe; seeds: [vary: number | null, noise: number] }

if (typeof document === "undefined" && typeof postMessage === "function" && typeof process === "undefined") {
  const send = postMessage as (message: unknown, transfer: Transferable[]) => void;
  addEventListener("message", ({ data }: MessageEvent<Job[]>) => {
    for (const { id, take, recipe, seeds: [vary, noise] } of data) {
      const sides = render(vary === null ? recipe : varied(recipe, seeded(vary)), seeded(noise));
      send([id, take, sides], sides.map((s) => s.buffer as ArrayBuffer));
    }
  });
}
