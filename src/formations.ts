import type { Role } from "./map.ts";

/** What each formation is made of: x, y, z, w, h, d and the colour of every block. */
export const FORMATIONS = {
  rock: [[0, 1, 0, 2.8, 2, 2.4, "deep"], [1.5, 0.7, 0.6, 1.9, 1.4, 1.7, "mid"], [-1.3, 0.6, -0.4, 1.7, 1.2, 1.5, "deep"]],
  pillar: [[0, 0.4, 0, 2.4, 0.8, 2.4, "deep"], [0, 4.4, 0, 1.5, 7.2, 1.5, "base"], [0, 8.2, 0, 2.1, 0.45, 2.1, "green"], [0, 8.8, 0, 2.5, 0.75, 2.5, "mid"]],
  cover: [[0, 0.9, 0, 4.6, 1.8, 0.7, "mid"], [2, 0.7, 1.2, 0.7, 1.4, 2.2, "deep"], [0, 1.85, 0, 4.7, 0.14, 0.76, "green"]],
} satisfies Record<string, [number, number, number, number, number, number, Role][]>;
