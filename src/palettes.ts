import type { Role } from "./map.ts";

export interface Palette {
  label: string;
  skyTop: string;
  /** Also the horizon colour. */
  fog: string;
  /** Flat two-tone clouds, the sun, mountains, both moons, and how bright the stars are. */
  sky: { cloud: string; shade: string; sun: string; stars: number; mountain: string; moon: string };
  roles: Record<Role, string>;
  mint: string;
  accent: string;
  /** Ammo and core pickups. */
  core: string;
  /** Enemy shots, warnings and hits only. Enemy bodies have their own colours in the enemy file. */
  threatPeak: string;
  /** Dark gun parts and unlit gun lights. */
  slate: string;
  gunShell: string;
  hudText: string;
  /** HUD plate opacity. */
  plate: string;
  ink: string;
  signage: string;
}

/** Decided by Blu: one blue for everything electric that stuns and for every energy shield, in every theme. `face` fills a shield, and `bolt` is its edge. */
export const ELECTRIC = { core: "#eafaff", bolt: "#3fb4ff", face: "#9ad8ff", halo: "#1f7dff", spark: "#58c4ff" };

// Decided by Blu: the 2D lab's brighter emerald colours (elysium_lab_v3.html).
// The palette and HUD spec is the source for exact values.
export const DEFAULT_PALETTE: PaletteKey = "atrium";

export const PALETTES = {
  atrium: {
    label: "Atrium",
    skyTop: "#9CCFE0", fog: "#E6F4F1",
    sky: { cloud: "#FBFEFD", shade: "#D3E9EA", sun: "#FFFFFF", stars: 0, mountain: "#A9CCD6", moon: "#F1FAFA" },
    roles: {
      base: "#F5F9F7", mid: "#DCE7E2", deep: "#B8CBC3", mullion: "#182422", glass: "#9ED7C3",
      green: "#00B56A", leafA: "#1B7D4E", leafB: "#2AA367", leafC: "#55C489", door: "#00E07A", water: "#4CC3DC",
    },
    mint: "#57F2AF", accent: "#00B56A", core: "#6BEBFF", threatPeak: "#FF4778",
    slate: "#3A4D48", gunShell: "#F5F9F7", hudText: "#F5F9F7", plate: "86%", ink: "#182422", signage: "#182422",
  },
  labs: {
    label: "Labs",
    skyTop: "#86BCD6", fog: "#D6E9F0",
    sky: { cloud: "#F2FAFB", shade: "#B3D5DD", sun: "#FFFFFF", stars: 0, mountain: "#93B9CB", moon: "#EDF6FA" },
    roles: {
      base: "#EFF6F7", mid: "#CEE0E3", deep: "#9EB9BE", mullion: "#112022", glass: "#7AC7B8",
      green: "#00C885", leafA: "#156E55", leafB: "#239172", leafC: "#47BA97", door: "#00E07A", water: "#3DAFC9",
    },
    mint: "#60FFC2", accent: "#00C885", core: "#70E6FF", threatPeak: "#FF4D8D",
    slate: "#2D474B", gunShell: "#EFF6F7", hudText: "#EFF6F7", plate: "88%", ink: "#112022", signage: "#112022",
  },
  night: {
    label: "Night",
    skyTop: "#081413", fog: "#182C28",
    sky: { cloud: "#24443D", shade: "#1B352F", sun: "#D6FFF0", stars: 0.9, mountain: "#2C4A48", moon: "#CFEDE4" },
    roles: {
      base: "#1D2C29", mid: "#14211F", deep: "#0E1A18", mullion: "#0A1110", glass: "#1E4D45",
      green: "#14F095", leafA: "#125E3F", leafB: "#1D8759", leafC: "#3CB37C", door: "#2BFF9A", water: "#17505C",
    },
    mint: "#8CFFD0", accent: "#14F095", core: "#94F3FF", threatPeak: "#FF6B8F",
    slate: "#3E5953", gunShell: "#DCE9E3", hudText: "#DCE9E3", plate: "90%", ink: "#0A1110", signage: "#8CFFD0",
  },
} satisfies Record<string, Palette>;

/** The theme as a map shows it, which can have an accent of its own. */
export function themeOf(p: Palette, accent?: { trim: string; lamp: string; glow: string }): Palette {
  return accent ? { ...p, mint: accent.glow, accent: accent.trim, roles: { ...p.roles, green: accent.trim, door: accent.lamp } } : p;
}

export type PaletteKey = keyof typeof PALETTES;
