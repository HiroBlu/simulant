// What the Dunes, the Falls and the Canopy play when it gets serious, and when you win. The Spire's own music is in
// music.ts, and these belong to it: the same orchestra, all around D, with a rhythm, a scale and a lead of their own.

/** A repeating figure: sixteenth notes, in steps above the root of the chord. Null rests. */
export interface Line {
  by: "strings" | "pulse" | "marimba";
  notes: (number | null)[];
  gain: number;
  /** Heard from this heat on. */
  from?: number;
  /** Not every note every time. */
  chance?: number;
}
/** One bowed note of a melody: the bar and sixteenth it starts on, the MIDI note, and its length in sixteenths. */
export type Bowed = [bar: number, step: number, note: number, long: number];
export interface Score {
  /** As MIDI notes, low to high, two bars each. */
  chords: number[][];
  level: number;
  pad: number; bright: number; low: number;
  choir?: number;
  lines: Line[];
  /** The melody comes back after this many bars. */
  every: number;
  melody: Bowed[];
  bow: number;
  /** A soft low drum on these sixteenths. */
  drum?: number[];
  /** Horns on every eighth bar, or every second one once it is this hot. */
  brass?: { gain: number; often: number };
}
const _ = null;

export const SCORES = {
  // The Dunes: slow and wide, on a scale with a half step above the root, in groups of three and two.
  desertFight: {
    chords: [[26, 50, 57, 62], [26, 50, 57, 63], [27, 51, 55, 63], [24, 48, 55, 63]], level: 0.8, pad: 0.42, bright: 800, low: 0.55,
    lines: [
      { by: "strings", notes: [0, _, _, 1, _, _, 0, _, 4, _, _, 1, _, _, 0, _], gain: 0.22 },
      { by: "strings", notes: [_, _, 12, _, _, 12, _, _, _, _, 13, _, _, 12, _, _], gain: 0.13, from: 0.7 },
    ],
    every: 8, melody: [[2, 0, 69, 12], [2, 12, 70, 4], [3, 0, 69, 14], [6, 0, 67, 8], [6, 8, 66, 8], [7, 0, 63, 6], [7, 6, 62, 10]], bow: 0.17,
    drum: [0], brass: { gain: 0.3, often: 0.8 },
  },
  desertFinal: {
    chords: [[26, 50, 57, 62], [27, 51, 58, 63], [26, 50, 54, 62], [24, 48, 55, 63], [22, 46, 53, 62], [24, 51, 55, 60], [26, 50, 57, 63], [26, 50, 54, 62]], level: 0.85, pad: 0, bright: 0, low: 0.6, choir: 0.4,
    lines: [
      { by: "strings", notes: [0, _, 0, 1, _, 0, 4, _, 5, _, 4, 1, _, 1, 0, _], gain: 0.3 },
      { by: "strings", notes: [12, _, _, 13, _, _, 12, _, 16, _, _, 13, _, _, 12, _], gain: 0.16, from: 0.5 },
    ],
    every: 8, melody: [[0, 0, 74, 12], [0, 12, 75, 4], [1, 0, 74, 14], [4, 0, 74, 8], [4, 8, 72, 8], [5, 0, 70, 12], [6, 0, 69, 14], [7, 0, 66, 14]], bow: 0.2,
    drum: [0, 10], brass: { gain: 0.6, often: 0.35 },
  },
  desertWon: {
    chords: [[38, 57, 62, 66, 69], [39, 55, 58, 63, 70], [31, 55, 59, 62, 69], [38, 57, 62, 66, 74]], level: 1, pad: 0.55, bright: 1400, low: 0.45, choir: 0.22,
    lines: [], every: 8, melody: [[0, 0, 74, 12], [0, 12, 75, 4], [1, 0, 74, 16], [4, 0, 71, 16], [6, 0, 74, 28]], bow: 0.17,
  },

  // The Falls: a machine that never stops. The pulse of the plant runs through everything, and climbs as the reactor melts.
  reactorFight: {
    chords: [[26, 50, 53, 57], [26, 50, 56, 62], [34, 50, 53, 58], [33, 49, 55, 61]], level: 0.8, pad: 0.4, bright: 850, low: 0.55,
    lines: [
      { by: "pulse", notes: [12, _, 19, 12, _, 12, 24, _, 12, _, 19, 12, _, 22, 19, _], gain: 0.13 },
      { by: "strings", notes: [0, _, _, _, 0, _, _, _, 0, _, _, _, 0, _, 3, _], gain: 0.2 },
      { by: "strings", notes: [_, _, 0, _, _, _, 0, _, _, _, 0, _, _, _, 6, _], gain: 0.17, from: 0.7 },
    ],
    every: 8, melody: [[3, 0, 65, 8], [3, 8, 68, 8], [4, 0, 67, 14], [7, 0, 62, 14]], bow: 0.15,
    drum: [0], brass: { gain: 0.3, often: 0.8 },
  },
  reactorFinal: {
    // The top note of the chords climbs from D to C sharp and starts again.
    chords: [[26, 50, 57, 62], [26, 50, 57, 64], [34, 50, 58, 65], [31, 50, 58, 67], [29, 53, 57, 69], [34, 53, 58, 70], [28, 52, 55, 70], [33, 52, 57, 73]], level: 0.85, pad: 0, bright: 0, low: 0.6, choir: 0.38,
    lines: [
      { by: "pulse", notes: [12, 19, 24, 12, 19, 24, 12, 19, 24, 12, 19, 24, 27, 24, 19, 24], gain: 0.13 },
      { by: "strings", notes: [0, _, 0, _, _, 0, _, 0, 0, _, 0, _, _, 0, 3, _], gain: 0.28 },
      { by: "strings", notes: [12, _, _, _, 12, _, _, _, 12, _, _, _, 15, _, 12, _], gain: 0.2, from: 0.5 },
    ],
    every: 16, melody: [[4, 0, 69, 14], [6, 0, 70, 14], [8, 0, 69, 14], [12, 0, 70, 14], [14, 0, 73, 14], [15, 0, 74, 12]], bow: 0.17,
    drum: [0, 6], brass: { gain: 0.6, often: 0.5 },
  },
  reactorWon: {
    chords: [[38, 57, 62, 66, 69], [35, 54, 59, 62, 69], [31, 55, 59, 62, 66], [33, 57, 62, 64, 69]], level: 1, pad: 0.55, bright: 1500, low: 0.5, choir: 0.22,
    lines: [{ by: "pulse", notes: [12, _, _, 19, _, _, 24, _, _, _, 19, _, _, _, _, _], gain: 0.09 }],
    every: 8, melody: [[1, 0, 69, 14], [3, 0, 71, 14], [5, 0, 74, 28]], bow: 0.15,
  },

  // The Canopy: wood that answers wood, over the same low strings. Its scale is minor with a bright sixth.
  jungleFight: {
    chords: [[26, 50, 57, 60], [26, 50, 55, 59], [29, 53, 57, 60], [31, 50, 55, 59]], level: 0.82, pad: 0.4, bright: 950, low: 0.5,
    lines: [
      { by: "marimba", notes: [24, _, 31, _, _, 24, _, 34, _, 31, _, _, 24, _, 31, _], gain: 0.17 },
      { by: "marimba", notes: [_, 36, _, _, 34, _, _, _, 36, _, _, 33, _, _, _, 31], gain: 0.12, chance: 0.75 },
      { by: "strings", notes: [0, _, _, _, _, _, 0, _, _, _, 0, _, _, _, _, _], gain: 0.22 },
      { by: "strings", notes: [_, _, _, 0, _, _, _, _, 3, _, _, _, 0, _, 2, _], gain: 0.18, from: 0.7 },
    ],
    every: 8, melody: [[2, 0, 69, 6], [2, 6, 71, 10], [3, 0, 69, 14], [6, 0, 64, 6], [6, 6, 65, 10], [7, 0, 62, 14]], bow: 0.15,
    drum: [0], brass: { gain: 0.28, often: 0.8 },
  },
  jungleFinal: {
    chords: [[26, 50, 57, 62], [28, 52, 55, 62], [29, 53, 57, 64], [31, 55, 59, 65], [33, 52, 57, 67], [31, 55, 59, 67], [29, 53, 57, 65], [33, 52, 57, 61]], level: 0.85, pad: 0, bright: 0, low: 0.6, choir: 0.38,
    lines: [
      { by: "marimba", notes: [24, _, 31, 24, _, 31, 36, _, 24, _, 31, 24, _, 36, 31, _], gain: 0.2 },
      { by: "marimba", notes: [_, 36, _, _, 43, _, _, 36, _, 43, _, _, 36, _, _, 43], gain: 0.12, from: 0.4 },
      { by: "strings", notes: [0, _, _, 0, _, _, 0, _, 0, _, _, 0, _, _, 3, _], gain: 0.3 },
    ],
    every: 8, melody: [[0, 0, 69, 6], [0, 6, 71, 10], [1, 0, 72, 14], [3, 0, 74, 14], [4, 0, 76, 14], [6, 0, 72, 8], [6, 8, 71, 8], [7, 0, 69, 14]], bow: 0.19,
    drum: [0, 10], brass: { gain: 0.6, often: 0.45 },
  },
  jungleWon: {
    chords: [[38, 57, 62, 66, 69], [31, 55, 59, 62, 71], [40, 55, 59, 64, 71], [33, 57, 62, 64, 69]], level: 1, pad: 0.5, bright: 1500, low: 0.45, choir: 0.2,
    lines: [{ by: "marimba", notes: [24, _, _, 31, _, _, 36, _, _, _, 31, _, 36, _, _, _], gain: 0.13, chance: 0.8 }],
    every: 8, melody: [[1, 0, 69, 6], [1, 6, 71, 10], [2, 0, 74, 16], [5, 0, 71, 14], [6, 0, 69, 26]], bow: 0.15,
  },

  // The Arctic: a cold march in minor with a sharp seventh. A figure of short strings turns around one note and never lets go.
  arcticFight: {
    chords: [[26, 50, 53, 57], [26, 50, 55, 58], [34, 50, 53, 58], [33, 49, 52, 57]], level: 0.8, pad: 0.4, bright: 850, low: 0.55,
    lines: [
      { by: "strings", notes: [0, _, _, 0, _, _, 2, _, 3, _, _, 2, _, _, 0, _], gain: 0.22 },
      { by: "pulse", notes: [12, _, _, _, 19, _, _, _, 12, _, _, _, 19, _, 15, _], gain: 0.11 },
      { by: "strings", notes: [_, _, 12, _, _, 12, _, _, _, _, 15, _, _, 14, _, _], gain: 0.14, from: 0.65 },
    ],
    every: 8, melody: [[2, 0, 69, 12], [2, 12, 70, 4], [3, 0, 69, 14], [6, 0, 65, 8], [6, 8, 64, 8], [7, 0, 61, 6], [7, 6, 62, 10]], bow: 0.16,
    drum: [0], brass: { gain: 0.3, often: 0.8 },
  },
  arcticFinal: {
    chords: [[26, 50, 57, 62], [34, 50, 58, 65], [31, 50, 55, 67], [33, 49, 57, 64], [26, 53, 57, 69], [29, 53, 57, 65], [31, 52, 58, 67], [33, 52, 57, 61]], level: 0.85, pad: 0, bright: 0, low: 0.6, choir: 0.42,
    lines: [
      { by: "strings", notes: [0, _, 0, 0, _, 2, 3, _, 0, _, 0, 0, _, 3, 2, _], gain: 0.3 },
      { by: "pulse", notes: [12, 19, _, 12, 19, _, 24, _, 12, 19, _, 12, 19, _, 15, _], gain: 0.12 },
      { by: "strings", notes: [12, _, _, 12, _, _, 15, _, 12, _, _, 19, _, _, 15, _], gain: 0.17, from: 0.5 },
    ],
    every: 8, melody: [[0, 0, 74, 12], [0, 12, 76, 4], [1, 0, 77, 14], [3, 0, 76, 14], [4, 0, 74, 8], [4, 8, 77, 8], [5, 0, 81, 14], [6, 0, 79, 14], [7, 0, 73, 14]], bow: 0.2,
    drum: [0, 10], brass: { gain: 0.62, often: 0.4 },
  },
  // The end of the whole story, so it takes its time and ends in D major.
  arcticWon: {
    chords: [[38, 57, 62, 66, 69], [35, 54, 59, 62, 66], [31, 55, 59, 62, 71], [33, 57, 61, 64, 69]], level: 1, pad: 0.55, bright: 1500, low: 0.5, choir: 0.26,
    lines: [], every: 8, melody: [[0, 0, 69, 12], [0, 12, 71, 4], [1, 0, 74, 16], [3, 0, 73, 14], [4, 0, 71, 14], [5, 0, 74, 8], [5, 8, 76, 8], [6, 0, 78, 30]], bow: 0.17,
  },
} satisfies Record<string, Score>;
export type ScoreMood = keyof typeof SCORES;
