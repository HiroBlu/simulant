import { Color } from "three";
import type { Tone } from "./gunModels.ts";
import type { Palette } from "./palettes.ts";

/** The colours of guns and arms in a theme. */
export const toneColors = (p: Palette): Record<Tone, Color> => {
  // A black and gray skeleton under the white shell.
  const skeleton = (from: string, to: string, much: number) => new Color(from).lerp(new Color(to), much);
  return {
    shell: new Color(p.gunShell), gray: skeleton(p.slate, "#a3aaa9", 0.7), dark: skeleton(p.ink, "#5d6664", 0.4), ink: skeleton(p.ink, "#5d6664", 0.12),
    trim: new Color(p.accent), glow: new Color(p.core), cell: new Color(p.core),
  };
};
