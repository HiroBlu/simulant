import type { Curve, Layer, Mode, Random, Recipe } from "./synth.ts";

// Every sound in the game, as recipes. `level` sets how loud each one is against the rest, so balance is tuned here.
// Guns sit near -13, hits near -22, movement near -26 and menus near -32.

// ---------- Shapes that change over time (seconds) ----------
/** Falls from `a` toward `b`, fast at first. */
const drop = (a: number, b: number, tau: number): Curve => (t) => b + (a - b) * Math.exp(-t / tau);
/** Slides from `a` to `b` in `time`, evenly to the ear. */
const glide = (a: number, b: number, time: number): Curve => (t) => a * (b / a) ** Math.min(1, t / time);
const line = (a: number, b: number, time: number): Curve => (t) => a + (b - a) * Math.min(1, t / time);
const wobble = (mid: number, depth: number, hz: number, phase = 0): Curve => (t) => mid + depth * Math.sin(2 * Math.PI * hz * t + phase);
/** Holds each value in turn, `time` seconds each. */
/** Whole wobbles per loop, so a loop's end meets its start. */
const cycles = (mid: number, depth: number, count: number, loop: number, phase = 0) => wobble(mid, depth, count / loop, phase);

// ---------- Layers used again and again ----------
// The rules behind the character of the game: weight comes from pressure and noise, not from sliding tones.
// Pitch only moves in the first hundredth of a second. Energy is bowed metal, low and slow, never a melody.

/** The first few milliseconds: what makes a sound feel sharp. */
const click = (hz: number, gain: number, at = 0, d = 0.0025): Layer => ({ noise: "white", gain, at, a: 0.0003, d, drive: 1.5, filter: ["band", hz, 0.6] });
/** A deep push. `hz` is where it sits. */
const thump = (hz: number, d: number, gain: number, at = 0): Layer =>
  ({ pulse: 0.22 / hz, wave: "fold", morph: 0.03, gain, at, a: 0.0006, d, pitch: drop(hz * 1.7, hz, 0.007), drive: 1.6, filter: ["low", hz * 7] });
/** The dull knock of something solid. */
const knock = (hz: number, d: number, gain: number, at = 0, q = 1.3): Layer => ({ noise: "pink", gain, at, a: 0.0006, d, drive: 2, filter: ["band", hz, q] });
/** Air moving past: broad noise that swells and fades. */
const air = (from: number, to: number, time: number, gain: number, at = 0, q = 0.7): Layer =>
  ({ noise: "pink", gain, at, a: time * 0.3, h: time * 0.08, d: time * 0.22, wide: true, filter: ["band", glide(from, to, time), q] });
/** The rumble that rolls away over the land after something loud. */
const tail = (hz: number, d: number, gain: number, at = 0.015): Layer => ({ noise: "pink", gain, at, a: 0.02, d, wide: true, rough: [14, 0.55], filter: ["low", drop(hz, hz * 0.2, d * 0.8)] });
const grit = (hz: number, d: number, gain: number, at = 0, a = 0.01): Layer => ({ noise: "dust", gain, at, a, d, wide: true, rough: [30, 0.8], filter: ["band", hz, 0.7] });

const PLATE = [1, 1.59, 2.14, 2.65, 2.92, 3.5, 4.06, 5.13];
const modes = (hz: number, ratios: number[], decay: number, r: Random): Mode[] =>
  ratios.map((x, i) => [hz * x * (1 + (r() - 0.5) * 0.05), (0.5 + r() * 0.5) / (1 + i * 0.55), decay / (1 + i * 0.6)]);
/** Metal parts of a gun or a machine meeting. Mostly knock, with a short dark ring. */
const clank = (hz: number, gain: number, r: Random, at = 0, decay = 0.03, ratios = PLATE): Layer[] => [
  { modes: modes(hz * 0.62, ratios, decay * 0.7, r), gain: gain * 0.5, at, a: 0.0004, h: decay, d: decay * 0.8, drive: 1.5, filter: ["low", 5200] },
  knock(hz * 0.55, 0.012 + decay * 0.25, gain * 0.9, at),
  click(3300, gain * 0.45, at, 0.002),
];
/** A small motor under load: friction and vibration, no whine. */
const servo = (from: number, to: number, time: number, gain: number, at = 0): Layer =>
  ({ noise: "pink", gain: gain * 0.8, at, a: time * 0.25, h: time * 0.5, d: time * 0.1, am: [line(from * 0.22, to * 0.22, time), 0.75], filter: ["band", from * 2.6 + 300, 1.8] });
/** One metal part sliding along another. */
const slideMetal = (from: number, to: number, time: number, gain: number, at = 0): Layer =>
  ({ noise: "pink", gain: gain * 0.8, at, a: time * 0.35, h: time * 0.35, d: time * 0.12, rough: [120, 0.7], filter: ["band", glide(from * 0.8, from * 0.8 + (to - from) * 0.4, time), 1.4], comb: { hz: from * 0.21, feedback: 0.4 } });

/** Metal played with a bow: it swells, beats slowly and hangs in the air. This is the sound of the aliens' energy. */
const bowed = (hz: number, gain: number, a: number, h: number, d: number, at = 0, dark = 2400): Layer =>
  ({ modes: [1, 1.004, 2.003, 2.011, 2.99, 4.02].map((x, i): Mode => [hz * x, [1, 0.8, 0.45, 0.3, 0.16, 0.1][i], 6]), gain, at, a, h, d, wide: true, am: [3.1, 0.18], filter: ["low", dark] });
/** Raw current: a low, torn hum. */
const current = (hz: number, gain: number, a: number, h: number, d: number, at = 0, bright = 1100): Layer =>
  ({ wave: "reese", morph: wobble(0.5, 0.4, 2.3), pitch: hz, unison: 4, spread: 34, gain, at, a, h, d, wide: true, rough: [46, 0.6], drive: 2, filter: ["low", bright, 0.9] });
/** The laser in a shot: it falls `from` one pitch `to` another, most of the way in `time`. `glass` is how much it rings. */
interface Pew { from: number; to: number; time: number; gain: number; glass: number }
const pew = (r: Random, { from, to, time, gain, glass }: Pew): Layer[] => {
  const top = near(r, from, 0.05), end = near(r, to, 0.03);
  return [
    { wave: "glass", morph: drop(0.55, 0.1, time), pitch: drop(top, end, time), unison: 3, spread: 16, gain, a: 0.0008, h: time, d: time * 1.5, wide: true, drive: 1.3, filter: ["low", 9500] },
    // Thin glass struck at the pitch where the fall ends.
    { modes: [1, 2.32, 4.25, 6.63].map((x, i): Mode => [end * 1.5 * x * near(r, 1, 0.01), 1 / (1 + i * 0.6), time * (2.4 - i * 0.35)]), gain: glass, a: 0.0008, h: time * 2, d: time * 1.8, wide: true, filter: ["high", 700] },
  ];
};
/**
 * A bolt of plasma leaving a gun: a push, a burning body, a crackling trail, and a glassy "pew" mixed in.
 * `hz` is the size of the gun, `body` how long it burns, `arc` the electric edge and `trail` what hangs in the air.
 * Light guns sit high and fast, heavy ones low and slow. The pew alone would be a toy, so the body stays under it.
 */
const plasma = (r: Random, g: { hz: number; body: number; bright: number; arc: number; burn: number; trail: number; pew: Pew }): Layer[] => [
  ...pew(r, g.pew),
  { pulse: 0.26 / g.hz, gain: 0.8, a: 0.0015, d: g.body * 0.9, drive: 2, filter: ["low", 900] },
  thump(near(r, g.hz * 0.62), g.body * 1.3, 0.9),
  { wave: "reese", noise: "pink", morph: near(r, 0.42, 0.2), pitch: near(r, g.hz, 0.015), unison: 5, spread: 55, gain: 1, a: 0.0015, h: g.body * 0.35, d: g.body, wide: true, drive: 2.4, rough: [75, 0.5], filter: ["low", drop(g.bright, g.hz * 5, g.body * 0.7), 0.8] },
  { wave: "fold", morph: 0.3, pitch: near(r, g.hz * 3.03, 0.02), fm: { ratio: 1.414, depth: drop(6, 1, g.body * 0.6) }, gain: g.arc, a: 0.001, h: 0.006, d: g.body * 0.5, wide: true, rough: [140, 0.7], filter: ["band", near(r, 1900, 0.08), 0.5] },
  { noise: "white", gain: g.burn, a: 0.002, h: g.body * 0.4, d: g.body, wide: true, drive: 2, rough: [170, 0.95], filter: ["band", drop(near(r, 4800, 0.08), 1300, g.body), 0.6] },
  { noise: "pink", gain: g.trail * 0.6, at: 0.015, a: 0.02, d: g.body * 3, wide: true, rough: [60, 0.9], filter: ["band", drop(2000, 520, g.body * 2.5), 0.7] },
  current(near(r, g.hz * 0.5), g.trail * 0.5, 0.01, g.body, g.body * 2, 0.005, 900),
];
/** Rails throwing a slug: the air splits, a magnetic slam, then the charge burns off along its path. */
const rail = (r: Random, big: number): Layer[] => [
  ...pew(r, { from: 4200 / big, to: 620 / big, time: 0.035 * big, gain: 0.5, glass: 0.45 }),
  { pulse: 0.0028 * big, noise: "white", gain: 1, a: 0.0001, d: 0.03, drive: 4, filter: ["low", drop(16000, 700, 0.03)] },
  { noise: "white", gain: 0.7, a: 0.0001, d: 0.005, drive: 4, filter: ["high", 3000] },
  thump(near(r, 46 / big), 0.18 * big, 1),
  { wave: "reese", noise: "pink", morph: 0.4, pitch: near(r, 82 / big, 0.015), unison: 5, spread: 40, gain: 0.8, a: 0.001, h: 0.05, d: 0.13 * big, wide: true, drive: 2.6, rough: [95, 0.7], filter: ["low", drop(6500, 420, 0.1), 0.8] },
  { noise: "white", gain: 0.45, at: 0.015, a: 0.01, h: 0.1, d: 0.22 * big, wide: true, drive: 2, rough: [135, 0.96], filter: ["band", drop(3800, 850, 0.28), 0.6] },
  tail(1000, 0.7 * big, 0.4),
];

/** The machines speaking: a low metal throat full of breath. */
const voice = (hz: number, bend: number, a: number, h: number, d: number, gain: number, at = 0): Layer =>
  ({ wave: "reese", noise: "pink", morph: wobble(0.45, 0.35, 5.3), pitch: (t) => hz * (1 + (bend - 1) * Math.min(1, t / (a + h + d))), unison: 3, spread: 40, a, h, d, gain, at, wide: true, rough: [38, 0.75], drive: 2.6, filter: ["band", wobble(520, 160, 3.1), 0.7], comb: { hz: hz * 1.5, feedback: 0.5 } });

/**
 * Enemy fire. It is energy too, but built the other way round from the player's guns: theirs fall and ring like glass,
 * these swell, rise and come out of a hollow metal throat. There is no low thump, so a volley never sounds like drums.
 * `throat` is the size of the opening, `buzz` how fast it rattles, and `tear` how much air it rips.
 */
const spit = (r: Random, g: { from: number; to: number; time: number; hang: number; throat: number; buzz: number; tear: number }, at = 0): Layer[] => {
  const a = near(r, g.from, 0.04), b = near(r, g.to, 0.04);
  return [
    { wave: "vox", morph: line(0.2, 0.8, g.time), pitch: glide(a, b, g.time), unison: 3, spread: 34, gain: 1, at, a: g.time * 0.35, h: g.time * 0.4, d: g.hang, wide: true, drive: 2.4, rough: [g.buzz, 0.6], filter: ["low", 6000], comb: { hz: near(r, g.throat, 0.03), feedback: 0.74, damp: 0.3 } },
    { wave: "fold", morph: 0.25, pitch: glide(a * 2.01, b * 2.01, g.time), fm: { ratio: 1.73, depth: line(1, 4.5, g.time) }, gain: 0.6, at, a: g.time * 0.5, h: g.time * 0.3, d: g.hang * 0.7, wide: true, rough: [g.buzz * 1.6, 0.8], filter: ["band", g.throat * 3.2, 0.6] },
    { noise: "white", gain: g.tear, at, a: g.time * 0.8, h: g.time * 0.1, d: g.hang * 0.8, wide: true, drive: 2, rough: [g.buzz, 0.8], filter: ["band", glide(g.throat * 2.2, g.throat * 6, g.time), 0.9] },
  ];
};
/** Dry insect clicks: the drones. */
const chitter = (r: Random, hz: number, count: number, gap: number, gain: number, at = 0): Layer[] =>
  Array.from({ length: count }, (_, i): Layer => ({ wave: "fold", morph: 0.5, pitch: near(r, hz * (1 + i * 0.05), 0.05), fm: { ratio: 2.41, depth: 3.5 }, gain: gain * near(r, 1, 0.2), at: at + i * near(r, gap, 0.12), a: 0.002, h: 0.006, d: 0.008, wide: true, filter: ["band", hz * 2.2, 0.8] }));
/** Breath through glass: the stalkers. */
const whisper = (from: number, to: number, time: number, gain: number, at = 0): Layer[] => [
  { noise: "white", gain, at, a: time * 0.45, h: time * 0.15, d: time * 0.16, wide: true, rough: [11, 0.6], filter: ["band", glide(from, to, time), 3.2] },
  { noise: "white", gain: gain * 0.7, at: at + 0.02, a: time * 0.4, h: time * 0.15, d: time * 0.16, wide: true, rough: [17, 0.7], filter: ["band", glide(from * 1.62, to * 1.62, time), 5] },
];
/** A hollow purr that throbs from slow to fast, or back: the small cloaked one. */
const purr = (r: Random, from: number, to: number, time: number, gain: number, at = 0, throb: [number, number] = [17, 30]): Layer[] => {
  const a = near(r, from, 0.03), layers: Layer[] = [];
  for (let t = 0; t < time; t += 1 / (throb[0] + (throb[1] - throb[0]) * (t / time)))
    layers.push({ wave: "vox", noise: "pink", morph: 0.35, pitch: a * (to / from) ** (t / time), unison: 2, spread: 24, gain: gain * Math.sin(Math.PI * (0.2 + 0.7 * (t / time))), at: at + t, a: 0.007, h: 0.004, d: 0.012, wide: true, drive: 1.6, filter: ["band", 780, 0.8], comb: { hz: 290, feedback: 0.72, damp: 0.35 } });
  return layers;
};
/** Two horns a semitone apart: the knights. */
const horn = (hz: number, a: number, h: number, d: number, gain: number, at = 0): Layer[] => [hz, hz * 1.059].map((x, i): Layer =>
  ({ wave: "saw", morph: line(0.25, 0.75, a + h), pitch: x, unison: 3, spread: 18, gain: gain * (1 - i * 0.3), at, a, h, d, wide: true, drive: 1.8, rough: [27, 0.35], filter: ["low", glide(260, 1500, a + h * 0.5), 1] }));
/** A choir of struck metal on the devil's interval: the Sentry. */
const toll = (hz: number, gain: number, d: number, at = 0, a = 0.004): Layer[] => [hz, hz * 1.414].map((x, i): Layer =>
  ({ modes: [1, 2.02, 2.76, 4.07, 5.4].map((m, k): Mode => [x * m, 1 / (1 + k * 0.7), d * (1.4 - k * 0.2)]), gain: gain * (1 - i * 0.25), at, a, h: d * 0.3, d, wide: true, am: [6.3, 0.35], drive: 1.6, filter: ["low", 4200] }));

/** A curtain of energy that is open after a quarter of `time`; then metal gathers inside it, faster and faster. */
const curtain = (r: Random, time: number, deep: number): Layer[] => [
  { noise: "white", gain: 0.7, a: time * 0.26, h: time * 0.7, d: 0.04, wide: true, rough: [75, 0.8], filter: ["band", near(r, 2300 * deep, 0.08), 0.7] },
  { wave: "reese", morph: wobble(0.5, 0.4, 1.7), pitch: near(r, 110 * deep, 0.02), unison: 5, spread: 40, gain: 0.8, a: time * 0.3, h: time * 0.67, d: 0.03, wide: true, rough: [30, 0.6], drive: 1.6, filter: ["low", glide(400 * deep, 2600 * deep, time), 1] },
  bowed(near(r, 220 * deep, 0.01), 0.4, time * 0.55, time * 0.4, 0.04, 0, 2200),
  ...[0.32, 0.48, 0.61, 0.72, 0.81, 0.89, 0.96].flatMap((x) => clank(near(r, 560 * deep, 0.2), 0.3, r, x * time, 0.02)),
];

/** Ratios of a small steel part: crowded and uneven, so it rings without a note. */
const STEEL = [1, 1.47, 2.09, 2.56, 3.31, 4.17, 5.43, 6.79];
/** Two steel parts of a gun meeting: a hard tick, a short bright ring, and the chatter of a second contact. Nothing low, or it turns into a drum. */
const steel = (size: number, gain: number, r: Random, at = 0, decay = 0.03): Layer[] => {
  const hz = 900 * (size / 600) ** 0.6, ring = 0.03 + decay * 2.2;
  const hit = (g: number, t: number): Layer =>
    ({ modes: STEEL.map((x, i): Mode => [hz * x * near(r, 1, 0.035), near(r, 1 / (1 + i * 0.22), 0.3), ring * (1.5 - i * 0.13)]), gain: g, at: t, a: 0.0003, h: ring * 0.8, d: ring * 0.8, drive: 1.3, wide: true, filter: ["high", 480] });
  return [
    hit(gain, at),
    hit(gain * 0.45, at + near(r, 0.011, 0.35)),
    { noise: "white", gain: gain * 0.55, at, a: 0.0002, d: 0.003, filter: ["high", 3200] },
    { noise: "pink", gain: gain * 0.4, at, a: 0.0005, d: 0.012 + decay * 0.3, filter: ["band", hz * 0.9, 1.1] },
  ];
};

type Ground = "stone" | "grass" | "metal" | "glass";
/** What the ground itself says when a boot meets it with weight `w`. `long` stretches it for landings. */
const footing = (r: Random, on: Ground, w: number, at = 0, long = 1): Layer[] => {
  if (on === "grass") return [
    { noise: "dust", gain: 0.8 * w, at, a: 0.02, h: 0.01, d: 0.045 * long, wide: true, rough: [70, 0.8], filter: ["band", near(r, 3000, 0.25), 0.6] },
    { noise: "pink", gain: 0.7 * w, at, a: 0.01, d: 0.03 * long, filter: ["low", near(r, 560, 0.2)] },
    { noise: "white", gain: 0.2 * w, at: at + 0.03, a: 0.03, d: 0.04 * long, wide: true, filter: ["band", near(r, 5200, 0.2), 0.8] },
  ];
  if (on === "metal") return [
    // A thin plate over nothing: hollow, and it rings on.
    { modes: [1, 1.59, 2.14, 2.83, 3.6, 4.9, 6.3].map((x, i): Mode => [near(r, 395, 0.05) * x * near(r, 1, 0.03), 1 / (1 + i * 0.28), (0.13 - i * 0.012) * long]), gain: w, at, a: 0.0006, h: 0.07 * long, d: 0.07 * long, wide: true, filter: ["low", 4600] },
    { noise: "white", gain: 0.3 * w, at, a: 0.0003, d: 0.004, filter: ["high", 2400] },
    { noise: "pink", gain: 0.35 * w, at, a: 0.001, d: 0.02, filter: ["band", near(r, 900, 0.1), 0.8] },
  ];
  if (on === "glass") return [
    { modes: [1, 1.83, 2.71, 3.9].map((x, i): Mode => [near(r, 1750, 0.07) * x * near(r, 1, 0.02), 1 / (1 + i * 0.5), (0.055 - i * 0.008) * long]), gain: 0.75 * w, at, a: 0.0004, h: 0.03 * long, d: 0.04 * long, wide: true },
    { noise: "white", gain: 0.35 * w, at, a: 0.0002, d: 0.0025, filter: ["high", 4200] },
    // The thick pane under it answers, dull and short.
    { modes: [[near(r, 310, 0.06), 1, 0.03], [near(r, 735, 0.06), 0.5, 0.025]], gain: 0.45 * w, at, d: 0.03 * long },
  ];
  return [
    { noise: "pink", gain: w, at, a: 0.0006, d: 0.016 * long, filter: ["band", near(r, 620, 0.15), 0.7] },
    { noise: "white", gain: 0.3 * w, at, a: 0.0003, d: 0.004, filter: ["band", near(r, 2900, 0.15), 0.8] },
    { noise: "dust", gain: 0.5 * w, at: at + 0.012, a: 0.01, d: 0.035 * long, wide: true, rough: [95, 0.8], filter: ["band", near(r, 2100, 0.2), 0.7] },
  ];
};
/** A soft sole: the hard tick of the contact is gone, and what is left swells in instead of striking. */
const padded = (layers: Layer[], dark: number): Layer[] => layers
  .filter((l) => (l.d ?? 0) > 0.005)
  .map((l) => ({ ...l, a: Math.max(l.a ?? 0, l.modes ? 0.009 : 0.007), gain: (l.gain ?? 1) * (l.modes ? 0.5 : 1), modes: l.modes?.map(([hz, g, d]): Mode => [hz, g, d * 0.65]), filter: l.modes ? ["low", dark] : l.filter }));
const DARK: Record<Ground, number> = { stone: 2000, grass: 2600, metal: 1500, glass: 3000 };
/** Heel, then toe. At a sprint they come closer together, and the armour stirs. */
const footstep = (r: Random, on: Ground, run: boolean): Layer[] => [
  ...padded([...footing(r, on, 1), ...footing(r, on, near(r, 0.5, 0.25), near(r, run ? 0.05 : 0.08, 0.2))], DARK[on]),
  { noise: "pink", gain: run ? 0.45 : 0.4, a: 0.008, d: 0.03, filter: ["low", 420] },
  ...(run ? [{ noise: "dust", gain: 0.25, at: 0.02, a: 0.015, d: 0.03, wide: true, filter: ["band", near(r, 1500, 0.2), 0.8] } as Layer] : []),
];
const landing = (r: Random, on: Ground): Layer[] => [
  ...footing(r, on, 1, 0, 1.6), ...footing(r, on, 0.8, near(r, 0.03, 0.4), 1.5),
  { noise: "pink", gain: 0.8, a: 0.002, d: 0.045, filter: ["low", 240] },
  ...steel(near(r, 620, 0.12), 0.2, r, 0.015, 0.012),
];

export interface Sound {
  /** What it is, for the listening page. */
  about: string;
  group: Group;
  /** Different takes, so repeats don't sound copied. */
  takes?: number;
  make: (r: Random) => Recipe;
}
export type Group = "Movement" | "Weapons" | "Gear" | "Reloads" | "Hits" | "Enemies" | "Boss" | "Places" | "Music" | "World" | "Menu";

const near = (r: Random, x: number, by = 0.04) => x * (1 + (r() * 2 - 1) * by);

/** The moments of a reload, named as the weapon code names them. */
export type ReloadStep = "open" | "magOut" | "magIn" | "shell" | "close" | "rack";
const STEP_TEXT: Record<ReloadStep, string> = { open: "opens", magOut: "spent cell out", magIn: "full cell in", shell: "one charge in", close: "closes", rack: "racked, ready to fire" };
const reload = <N extends string, S extends ReloadStep>(name: N, label: string, make: Record<S, (r: Random) => Layer[]>) =>
  Object.fromEntries((Object.keys(make) as S[]).map((step) => [`${name}_${step}`, {
    group: "Reloads", takes: step === "shell" ? 4 : 2, about: `${label}: ${STEP_TEXT[step]}`,
    make: (r: Random) => ({ level: step === "rack" || step === "close" ? -20 : -22, layers: make[step](r) }),
  }])) as unknown as Record<`${N}_${S}`, Sound>;

const bank = {
  // ---------- Movement ----------
  step: { group: "Movement", takes: 8, about: "Footstep on stone: hard and gritty", make: (r) => ({ level: -34, layers: footstep(r, "stone", false) }) },
  stepGrass: { group: "Movement", takes: 8, about: "Footstep in grass: soft, with a rustle", make: (r) => ({ level: -34.5, layers: footstep(r, "grass", false) }) },
  stepMetal: { group: "Movement", takes: 8, about: "Footstep on metal, such as the platforms of the spire: hollow, and it rings", make: (r) => ({ level: -34, layers: footstep(r, "metal", false) }) },
  stepGlass: { group: "Movement", takes: 8, about: "Footstep on glass, the floor of the final arena: a clear, hard tick", make: (r) => ({ level: -35, layers: footstep(r, "glass", false) }) },
  sprintStep: { group: "Movement", takes: 8, about: "Sprint on stone, with the rattle of the armour", make: (r) => ({ level: -31, layers: footstep(r, "stone", true) }) },
  sprintGrass: { group: "Movement", takes: 8, about: "Sprint through grass", make: (r) => ({ level: -31.5, layers: footstep(r, "grass", true) }) },
  sprintMetal: { group: "Movement", takes: 8, about: "Sprint on metal", make: (r) => ({ level: -31, layers: footstep(r, "metal", true) }) },
  sprintGlass: { group: "Movement", takes: 8, about: "Sprint on glass", make: (r) => ({ level: -32, layers: footstep(r, "glass", true) }) },
  jump: { group: "Movement", takes: 4, about: "Jump: legs push off", make: (r) => ({ level: -28, layers: [{ noise: "pink", gain: 0.6, a: 0.003, d: 0.03, filter: ["low", 420] }, air(near(r, 380), 760, 0.26, 0.8), ...steel(near(r, 700, 0.1), 0.15, r, 0.03, 0.01)] }) },
  doubleJump: { group: "Movement", takes: 4, about: "Second jump: a burst of thrust", make: (r) => ({ level: -26, squash: 0.3, layers: [thump(near(r, 62), 0.09, 1), { noise: "white", gain: 0.7, a: 0.004, h: 0.02, d: 0.075, drive: 2, wide: true, rough: [60, 0.4], filter: ["low", drop(3200, 420, 0.07), 0.6] }, air(900, 420, 0.4, 0.5, 0.03), bowed(near(r, 147, 0.01), 0.22, 0.04, 0.06, 0.14, 0.02, 1200)] }) },
  dash: { group: "Movement", takes: 4, about: "Dash: the air is torn aside", make: (r) => ({ level: -26, squash: 0.35, drive: 1.2, layers: [thump(near(r, 54), 0.12, 1), { noise: "white", gain: 0.9, a: 0.008, h: 0.035, d: 0.085, wide: true, drive: 2, rough: [80, 0.45], filter: ["band", drop(near(r, 2100, 0.1), 320, 0.09), 0.5] }, knock(180, 0.05, 0.6), current(49, 0.4, 0.006, 0.05, 0.12, 0, 900), tail(700, 0.22, 0.35, 0.05)] }) },
  dashReady: { group: "Movement", about: "A dash has recharged", make: () => ({ level: -37, layers: [bowed(294, 0.8, 0.05, 0.02, 0.09, 0, 1500), knock(500, 0.01, 0.5, 0.05)] }) },
  slideStart: { group: "Movement", takes: 3, about: "Slide begins: armour meets the floor", make: (r) => ({ level: -28, layers: [...steel(near(r, 430, 0.1), 0.25, r, 0.006, 0.02), { noise: "pink", gain: 0.8, a: 0.03, h: 0.06, d: 0.12, wide: true, rough: [90, 0.6], filter: ["band", near(r, 950), 0.5] }] }) },
  slideLoop: { group: "Movement", about: "Sliding (repeats while you slide)", make: () => ({ level: -35, loop: 2.4, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, rough: [70, 0.6], filter: ["band", cycles(820, 120, 3, 2.4), 0.5] }, { noise: "dust", gain: 0.4, d: 1, wide: true, rough: [40, 0.8], filter: ["band", 2300, 0.8] }, { noise: "pink", gain: 0.7, d: 1, rough: [22, 0.5], filter: ["low", 170] }] }) },
  slideLoopMetal: { group: "Movement", about: "Sliding on metal (repeats)", make: () => ({ level: -35, loop: 2, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, rough: [110, 0.7], filter: ["band", cycles(1500, 260, 3, 2), 1.2] }, { noise: "white", gain: 0.3, d: 1, wide: true, rough: [60, 0.8], filter: ["band", cycles(3700, 500, 2, 2), 3] }] }) },
  slideLoopGrass: { group: "Movement", about: "Sliding through grass (repeats)", make: () => ({ level: -35, loop: 2, layers: [{ noise: "dust", gain: 1, d: 1, wide: true, rough: [35, 0.7], filter: ["band", cycles(2700, 500, 3, 2), 0.6] }, { noise: "pink", gain: 0.6, d: 1, filter: ["low", 480] }] }) },
  slideLoopGlass: { group: "Movement", about: "Sliding on glass (repeats)", make: () => ({ level: -36, loop: 2, layers: [{ noise: "white", gain: 0.6, d: 1, wide: true, filter: ["band", cycles(3100, 400, 2, 2), 2] }, { noise: "pink", gain: 0.6, d: 1, wide: true, rough: [28, 0.4], filter: ["band", 1250, 1] }] }) },
  slideEnd: { group: "Movement", takes: 3, about: "Slide ends: back on your feet", make: (r) => ({ level: -33, layers: [{ noise: "pink", gain: 0.7, a: 0.004, d: 0.06, wide: true, rough: [70, 0.5], filter: ["band", 800, 0.6] }, ...steel(520, 0.15, r, 0.07, 0.01)] }) },
  land: { group: "Movement", takes: 4, about: "Landing on stone", make: (r) => ({ level: -29, layers: landing(r, "stone") }) },
  landGrass: { group: "Movement", takes: 4, about: "Landing in grass", make: (r) => ({ level: -30, layers: landing(r, "grass") }) },
  landMetal: { group: "Movement", takes: 4, about: "Landing on metal", make: (r) => ({ level: -29, layers: landing(r, "metal") }) },
  landGlass: { group: "Movement", takes: 4, about: "Landing on glass", make: (r) => ({ level: -29.5, layers: landing(r, "glass") }) },
  landHard: { group: "Movement", takes: 3, about: "Landing from high up", make: (r) => ({ level: -17, squash: 0.3, layers: [thump(near(r, 52), 0.07, 0.6), { noise: "pink", gain: 1, a: 0.001, d: 0.06, filter: ["band", 420, 0.6] }, ...steel(near(r, 420, 0.1), 0.3, r, 0.01, 0.04), grit(1400, 0.16, 0.5, 0.03), tail(480, 0.28, 0.5)] }) },
  ledgeGrab: { group: "Movement", takes: 4, about: "Hands catch the edge", make: (r) => ({ level: -23, layers: [...steel(near(r, 560, 0.1), 0.35, r, 0.004, 0.02), grit(2300, 0.05, 0.3, 0.02)] }) },
  ledgeClimb: { group: "Movement", takes: 3, about: "You pull yourself up: armour drags over the edge, then a boot lands", make: (r) => ({ level: -25, layers: [{ noise: "pink", gain: 0.9, a: 0.1, h: 0.1, d: 0.06, wide: true, rough: [60, 0.7], filter: ["band", near(r, 780), 0.6] }, servo(near(r, 95), 140, 0.3, 0.4), ...steel(near(r, 430, 0.1), 0.3, r, near(r, 0.16, 0.15), 0.02)] }) },
  windLoop: { group: "Movement", about: "Rushing air (louder the faster you move)", make: () => ({ level: -32, loop: 6, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, rough: [5, 0.5], filter: ["band", cycles(420, 110, 3, 6), 0.5] }, { noise: "white", gain: 0.12, d: 1, wide: true, rough: [7, 0.6], filter: ["band", cycles(1900, 350, 2, 6, 1), 0.7] }] }) },
  fall: { group: "Movement", about: "Falling off the map", make: () => ({ level: -20, layers: [air(300, 900, 1.6, 1, 0, 0.5), { noise: "pink", gain: 0.7, a: 0.9, h: 0.2, d: 0.25, wide: true, filter: ["low", 180] }, bowed(73.4, 0.5, 0.7, 0.3, 0.3, 0, 700)] }) },

  // ---------- Weapons ----------
  tizona: { group: "Weapons", takes: 5, about: "TIZONA, paired hand cannons: a heavy, burning bolt from each hand", make: (r) => ({ level: -10.5, drive: 1.4, squash: 0.4, slaps: [[0.09, 0.26, 1700], [0.2, 0.17, 1100], [0.35, 0.1, 750]], layers: plasma(r, { hz: 110, body: 0.085, bright: 5200, arc: 0.55, burn: 0.55, trail: 0.6, pew: { from: 1900, to: 360, time: 0.042, gain: 0.65, glass: 0.3 } }) }) },
  joyeuse: { group: "Weapons", takes: 8, about: "JOYEUSE, auto rifle: a steady stream of bright bolts", make: (r) => ({ level: -15, drive: 1.3, squash: 0.25, slaps: [[0.08, 0.14, 1400]], layers: plasma(r, { hz: 155.6, body: 0.034, bright: 6500, arc: 0.4, burn: 0.4, trail: 0.3, pew: { from: 2500, to: 640, time: 0.028, gain: 0.7, glass: 0.28 } }) }) },
  colada: { group: "Weapons", takes: 8, about: "COLADA, pulse rifle: one sharp, electric pew of the burst", make: (r) => ({ level: -14, drive: 1.4, squash: 0.3, slaps: [[0.09, 0.2, 2000], [0.21, 0.1, 1200]], layers: plasma(r, { hz: 196, body: 0.032, bright: 9500, arc: 1, burn: 0.75, trail: 0.4, pew: { from: 3100, to: 820, time: 0.025, gain: 0.8, glass: 0.45 } }) }) },
  curtana: { group: "Weapons", takes: 8, about: "CURTANA, SMG: fast, high and glassy, a quick pew over a tight spark", make: (r) => ({ level: -17.5, drive: 1.3, squash: 0.2, layers: plasma(r, { hz: 220, body: 0.019, bright: 9000, arc: 0.6, burn: 0.7, trail: 0.15, pew: { from: 3600, to: 980, time: 0.02, gain: 0.85, glass: 0.4 } }) }) },
  // Blu's own recipe from the editor: a falling saw, a snap of noise and a deep tail.
  tilida: { group: "Weapons", takes: 5, about: "TILIDA, scout rifle: one hard crack with a deep push under it", make: (r) => ({ level: -11, drive: 1.35, squash: 0.35, slaps: [[0.1, 0.2, 1500], [0.24, 0.12, 900]], layers: [
    { wave: "saw", morph: 1, pitch: glide(near(r, 520, 0.03), 64, 0.24), gain: 0.72, a: 0.002, d: 0.03, filter: ["low", 1650, 1.8] },
    { noise: "white", gain: 0.52, a: 0.001, d: 0.011, wide: true, filter: ["band", near(r, 2600, 0.05), 1.3] },
    { wave: "fold", morph: 0, pitch: glide(135, 38, 0.32), gain: 0.55, a: 0.003, d: 0.04, filter: ["low", 280, 1] },
  ] }) },
  durendal: { group: "Weapons", takes: 5, about: "DURENDAL, shotgun: a wide wall of plasma tears loose", make: (r) => ({ level: -9, drive: 1.8, squash: 0.5, slaps: [[0.07, 0.28, 1600], [0.17, 0.2, 1000], [0.31, 0.12, 700]], layers: [...plasma(r, { hz: 87.3, body: 0.12, bright: 7000, arc: 0.6, burn: 0.8, trail: 0.7, pew: { from: 1700, to: 300, time: 0.05, gain: 0.5, glass: 0.25 } }), ...[0.006, 0.013, 0.021, 0.03].map((at): Layer => ({ noise: "white", gain: 0.6, at: near(r, at, 0.3), a: 0.0008, d: 0.016, wide: true, drive: 3, rough: [200, 0.8], filter: ["band", near(r, 2600, 0.35), 0.8] }))] }) },
  hauteclere: { group: "Weapons", takes: 4, about: "HAUTECLERE, railgun: the air splits, and the charge burns off across the valley", make: (r) => ({ level: -8.5, drive: 1.9, squash: 0.5, slaps: [[0.13, 0.36, 2400], [0.29, 0.2, 1500]], layers: rail(r, 1.15) }) },
  hauteclere_charge: { group: "Weapons", about: "HAUTECLERE's rails charge for a moment, ending at the shot", make: () => ({ level: -21, layers: [...steel(900, 0.5, () => 0.5, 0, 0.012), { wave: "reese", morph: line(0.2, 0.8, 0.29), pitch: glide(233, 466, 0.29), unison: 4, spread: 26, gain: 0.9, a: 0.23, h: 0.05, d: 0.012, wide: true, rough: [95, 0.5], drive: 1.6, filter: ["band", glide(700, 2600, 0.29), 0.8] }, { noise: "white", gain: 0.5, a: 0.26, h: 0.03, d: 0.012, wide: true, rough: [120, 0.7], filter: ["band", glide(1200, 4200, 0.3), 1] }] }) },
  almace: { group: "Weapons", takes: 4, about: "ALMACE, grenade launcher: a heavy ball of plasma is pushed out", make: (r) => ({ level: -13, drive: 1.4, squash: 0.3, slaps: [[0.11, 0.18, 900]], layers: [...pew(r, { from: 1000, to: 210, time: 0.07, gain: 0.55, glass: 0.18 }), thump(near(r, 56), 0.15, 1), { wave: "reese", morph: 0.5, pitch: near(r, 77.8, 0.015), unison: 5, spread: 40, gain: 0.9, a: 0.012, h: 0.05, d: 0.09, wide: true, drive: 2.4, rough: [38, 0.7], filter: ["low", drop(1900, 260, 0.11), 1] }, { noise: "white", gain: 0.35, a: 0.01, h: 0.03, d: 0.07, wide: true, rough: [130, 0.95], filter: ["band", 1700, 0.6] }, air(500, 260, 0.35, 0.5, 0.03)] }) },
  balmung: { group: "Weapons", takes: 3, about: "BALMUNG, rocket launcher: a deep discharge, then the drive burns away from you", make: (r) => ({ level: -9, drive: 1.9, squash: 0.5, slaps: [[0.12, 0.26, 1300], [0.31, 0.18, 800], [0.58, 0.11, 500]], layers: [...plasma(r, { hz: 55, body: 0.17, bright: 4200, arc: 0.4, burn: 0.5, trail: 0.8, pew: { from: 1100, to: 170, time: 0.11, gain: 0.45, glass: 0.12 } }), { noise: "white", gain: 0.8, at: 0.05, a: 0.06, h: 0.14, d: 0.26, drive: 3, wide: true, rough: [70, 0.8], filter: ["low", drop(3400, 600, 0.3), 0.6] }, current(49, 0.7, 0.05, 0.2, 0.28, 0.05, 1100)] }) },
  hrunting: { group: "Weapons", takes: 8, about: "HRUNTING, heavy machine gun: chest-deep plasma, hammering without a pause", make: (r) => ({ level: -13.5, drive: 1.8, squash: 0.4, slaps: [[0.09, 0.18, 1100], [0.2, 0.1, 700]], layers: plasma(r, { hz: 98, body: 0.05, bright: 6000, arc: 0.45, burn: 0.55, trail: 0.4, pew: { from: 1700, to: 430, time: 0.032, gain: 0.6, glass: 0.18 } }) }) },
  hauteclere_cool: { group: "Weapons", takes: 3, about: "HAUTECLERE cools down after a shot: heat hisses off, the coils wind down, and the last charge crackles away", make: (r) => ({ level: -24, layers: [
    { noise: "white", gain: 0.8, a: 0.07, h: 0.12, d: 0.17, wide: true, filter: ["band", drop(near(r, 6200, 0.06), 2600, 0.45), 0.7] },
    { wave: "glass", morph: line(0.5, 0.1, 0.6), pitch: drop(near(r, 1240, 0.03), 392, 0.4), unison: 3, spread: 18, gain: 0.35, a: 0.05, h: 0.2, d: 0.14, wide: true, am: [23, 0.3], filter: ["low", 4200] },
    { wave: "reese", morph: 0.4, pitch: drop(near(r, 466, 0.02), 233, 0.4), unison: 4, spread: 26, gain: 0.4, a: 0.06, h: 0.2, d: 0.14, wide: true, rough: [70, 0.5], filter: ["band", 1100, 0.6] },
    ...Array.from({ length: 9 }, (_, i): Layer => ({ noise: "white", gain: 0.5 * near(r, 1, 0.5) * (1 - i * 0.07), at: near(r, 0.08 + i * 0.055, 0.2), a: 0.0004, d: 0.004, wide: true, filter: ["band", near(r, 4800, 0.3), 1.2] })),
  ] }) },
  empty: { group: "Weapons", takes: 3, about: "Trigger pulled with no charge left", make: (r) => ({ level: -28, layers: [...steel(1100, 0.8, r, 0, 0.006)] }) },
  lowAmmo: { group: "Weapons", takes: 3, about: "Added to each of the last shots of a cell: the charge sputters", make: (r) => ({ level: -25, layers: [{ noise: "white", gain: 1, at: 0.02, a: 0.004, h: 0.03, d: 0.04, wide: true, rough: [55, 0.98], filter: ["band", near(r, 2600), 0.9] }, current(near(r, 104), 0.5, 0.005, 0.03, 0.04, 0.02, 1500)] }) },
  swap: { group: "Weapons", takes: 4, about: "Switch weapon", make: (r) => ({ level: -28, layers: [air(420, 800, 0.16, 0.6), ...steel(near(r, 760, 0.1), 0.45, r, 0.1, 0.012)] }) },
  swapHeavy: { group: "Weapons", takes: 3, about: "Pull out the heavy weapon", make: (r) => ({ level: -22, layers: [air(260, 480, 0.3, 0.6), ...steel(near(r, 340), 0.8, r, 0.17, 0.05), ...steel(near(r, 520), 0.4, r, 0.27, 0.03), current(164, 0.25, 0.12, 0.05, 0.14, 0.2, 1800)] }) },
  explosion: { group: "Weapons", takes: 4, about: "Explosion", make: (r) => ({ level: -9.5, drive: 2, squash: 0.55, slaps: [[0.11, 0.25, 1000], [0.27, 0.18, 650]], layers: [{ pulse: near(r, 0.008, 0.1), noise: "white", gain: 1, a: 0.0003, d: 0.1, drive: 3, wide: true, filter: ["low", drop(8000, 240, 0.07)] }, thump(near(r, 42, 0.08), 0.24, 1), { noise: "pink", gain: 0.9, a: 0.01, h: 0.05, d: 0.24, wide: true, drive: 2.5, rough: [26, 0.7], filter: ["low", drop(1100, 170, 0.25)] }, grit(near(r, 1900, 0.15), 0.35, 0.3, 0.08, 0.05), tail(420, 0.6, 0.6)] }) },
  explosionBig: { group: "Weapons", takes: 3, about: "Rocket explosion: the ground moves", make: (r) => ({ level: -7.5, drive: 2.4, squash: 0.65, slaps: [[0.14, 0.32, 900], [0.35, 0.24, 550], [0.66, 0.15, 380]], layers: [{ pulse: near(r, 0.013, 0.1), noise: "white", gain: 1, a: 0.0003, d: 0.15, drive: 4, wide: true, filter: ["low", drop(9000, 180, 0.1)] }, thump(near(r, 32, 0.06), 0.42, 1), { pulse: 0.006, noise: "white", gain: 0.6, at: near(r, 0.06, 0.2), a: 0.001, d: 0.12, wide: true, drive: 3, filter: ["low", 1600] }, { noise: "pink", gain: 1, a: 0.02, h: 0.12, d: 0.42, wide: true, drive: 3, rough: [18, 0.75], filter: ["low", drop(900, 130, 0.4)] }, grit(near(r, 1500, 0.15), 0.6, 0.3, 0.15, 0.12), tail(340, 1.05, 0.7)] }) },
  grenadeBounce: { group: "Weapons", takes: 5, about: "Grenade bounces", make: (r) => ({ level: -27, layers: [...steel(near(r, 720, 0.12), 1, r, 0, 0.025)] }) },
  rocketLoop: { group: "Weapons", about: "Rocket in flight (repeats)", make: () => ({ level: -20, loop: 2, layers: [{ noise: "white", gain: 0.9, d: 1, wide: true, drive: 2, rough: [48, 0.65], filter: ["low", cycles(1300, 200, 3, 2), 0.6] }, current(49, 0.5, 0, 1, 1, 0, 600)] }) },

  // ---------- Reloads ----------
  reload: { group: "Reloads", takes: 3, about: "Any reload begins: the gun is tipped", make: (r) => ({ level: -29, layers: [air(500, 1500, 0.14, 0.7), ...steel(near(r, 1700, 0.1), 0.35, r, 0.04, 0.008), servo(near(r, 210), 300, 0.12, 0.25)] }) },
  loaded: { group: "Reloads", about: "Any reload is finished: you can fire", make: (r) => ({ level: -30, layers: [...steel(1500, 0.8, r, 0, 0.006)] }) },
  ...reload("tizona", "TIZONA", {
    open: (r) => [...steel(1250, 0.7, r, 0, 0.014), slideMetal(1600, 2300, 0.05, 0.4, 0.01), ...steel(840, 0.6, r, 0.055, 0.025)],
    magOut: (r) => [...steel(980, 0.7, r, 0, 0.02), slideMetal(1500, 2600, 0.1, 0.4, 0.02), ...[0, 1, 2, 3].flatMap((i) => steel(near(r, 2900, 0.12), 0.22, r, 0.13 + i * near(r, 0.038, 0.25), 0.03))],
    magIn: (r) => [...[0, 1, 2].flatMap((i) => steel(near(r, 1500, 0.06), 0.4, r, i * 0.06, 0.009)), ...steel(700, 0.8, r, 0.19, 0.02)],
    close: (r) => [...[0, 1, 2, 3, 4, 5].flatMap((i) => steel(near(r, 2100, 0.03), 0.3 + i * 0.03, r, i * (0.018 + i * 0.002), 0.004)), ...steel(620, 1, r, 0.17, 0.035)],
  }),
  ...reload("joyeuse", "JOYEUSE", {
    magOut: (r) => [...steel(1500, 0.6, r, 0, 0.01), slideMetal(1900, 1100, 0.09, 0.6, 0.02), ...steel(820, 0.4, r, 0.1, 0.018)],
    magIn: (r) => [slideMetal(1100, 2000, 0.07, 0.5), ...steel(760, 1, r, 0.07, 0.02)],
    rack: (r) => [slideMetal(1700, 2500, 0.06, 0.5), ...steel(1250, 0.6, r, 0.06, 0.012), ...steel(900, 1, r, 0.14, 0.02), servo(330, 520, 0.09, 0.2, 0.13)],
  }),
  ...reload("colada", "COLADA", {
    magOut: (r) => [...steel(1350, 0.5, r, 0, 0.012), current(233, 0.3, 0.005, 0.05, 0.06, 0, 2400), slideMetal(2000, 1200, 0.09, 0.4, 0.05)],
    magIn: (r) => [...steel(880, 0.9, r, 0.03, 0.02), slideMetal(1300, 2300, 0.05, 0.4)],
    rack: (r) => [slideMetal(1500, 2300, 0.06, 0.6), ...steel(980, 1, r, 0.07, 0.02), current(262, 0.25, 0.03, 0.04, 0.07, 0.08, 2600)],
  }),
  ...reload("curtana", "CURTANA", {
    magOut: (r) => [...steel(2100, 0.7, r, 0, 0.008), slideMetal(2600, 1700, 0.05, 0.5, 0.01), air(1500, 3000, 0.09, 0.2, 0.03)],
    magIn: (r) => [slideMetal(1700, 2800, 0.04, 0.5), ...steel(1300, 1, r, 0.04, 0.012)],
    rack: (r) => [...steel(1900, 0.7, r, 0, 0.007), ...steel(1450, 1, r, 0.055, 0.011)],
  }),
  ...reload("durendal", "DURENDAL", {
    open: (r) => [...steel(560, 0.8, r, 0, 0.025), slideMetal(900, 1500, 0.09, 0.4, 0.02)],
    shell: (r) => [slideMetal(1200, 750, 0.05, 0.45), ...steel(near(r, 640, 0.05), 0.9, r, 0.05, 0.016)],
    rack: (r) => [slideMetal(1100, 600, 0.09, 0.8), ...steel(480, 0.8, r, 0.08, 0.025), slideMetal(700, 1300, 0.08, 0.7, 0.17), ...steel(590, 1, r, 0.25, 0.03)],
  }),
  ...reload("hauteclere", "HAUTECLERE", {
    magOut: (r) => [...steel(1150, 0.7, r, 0, 0.018), slideMetal(1300, 2400, 0.13, 0.7, 0.03), ...steel(3100, 0.35, r, 0.2, 0.07)],
    magIn: (r) => [...steel(690, 1, r, 0.05, 0.028), slideMetal(1000, 1700, 0.06, 0.4)],
    rack: (r) => [...steel(near(r, 900), 1, r, 0.03, 0.03), current(near(r, 233), 0.4, 0.2, 0.05, 0.08, 0.04, 2600)],
  }),
  ...reload("almace", "ALMACE", {
    open: (r) => [...steel(520, 0.9, r, 0, 0.03), servo(230, 130, 0.16, 0.35, 0.02)],
    magOut: (r) => [...steel(460, 0.8, r, 0, 0.03), { noise: "pink", gain: 0.6, at: 0.03, a: 0.01, d: 0.05, filter: ["band", 2100, 0.7], comb: { hz: 640, feedback: 0.8 } }],
    magIn: (r) => [{ noise: "pink", gain: 0.8, a: 0.03, d: 0.035, filter: ["band", 1900, 0.7], comb: { hz: glide(520, 840, 0.12), feedback: 0.8 } }, ...steel(540, 0.5, r, 0.09, 0.02)],
    close: (r) => [...steel(400, 1, r, 0, 0.04), servo(140, 260, 0.14, 0.3, 0.04)],
  }),
  ...reload("balmung", "BALMUNG", {
    open: (r) => [servo(190, 85, 0.3, 0.6), { noise: "white", gain: 0.5, at: 0.05, a: 0.02, h: 0.06, d: 0.07, filter: ["band", drop(5000, 1800, 0.1), 0.8] }, ...steel(350, 0.8, r, 0.3, 0.04)],
    magIn: (r) => [{ noise: "pink", gain: 0.6, a: 0.12, h: 0.04, d: 0.03, filter: ["band", glide(400, 900, 0.18)], comb: { hz: glide(90, 150, 0.2), feedback: 0.86 } }, ...steel(300, 1, r, 0.19, 0.05)],
    close: (r) => [servo(85, 230, 0.24, 0.5), ...steel(420, 0.9, r, 0.24, 0.035), current(196, 0.4, 0.1, 0.05, 0.08, 0.26, 2200)],
  }),
  ...reload("hrunting", "HRUNTING", {
    open: (r) => [...steel(510, 0.8, r, 0, 0.03), slideMetal(500, 900, 0.1, 0.4, 0.02), ...steel(360, 0.7, r, 0.12, 0.05)],
    close: (r) => [...steel(310, 1, r, 0, 0.055), ...steel(690, 0.4, r, 0.05, 0.02)],
    magOut: (r) => [...steel(400, 0.9, r, 0, 0.035), slideMetal(800, 500, 0.12, 0.5, 0.04), ...steel(300, 0.8, r, 0.2, 0.045)],
    magIn: (r) => [...Array.from({ length: 9 }, (_, i) => steel(near(r, 1500, 0.15), 0.3, r, i * near(r, 0.03, 0.2), 0.012)).flat(), ...steel(380, 0.9, r, 0.31, 0.035)],
    rack: (r) => [slideMetal(600, 1200, 0.09, 0.7), ...steel(560, 0.7, r, 0.07, 0.02), slideMetal(1100, 700, 0.07, 0.6, 0.13), ...steel(430, 1, r, 0.2, 0.04), servo(70, 190, 0.22, 0.3, 0.2)],
  }),

  // ---------- Grenade, arm blaster, shield ----------
  throwGrenade: { group: "Gear", takes: 3, about: "You throw the shock grenade", make: (r) => ({ level: -24, layers: [air(near(r, 420), 950, 0.24, 0.9), ...steel(near(r, 760), 0.35, r, 0, 0.012), current(98, 0.25, 0.05, 0.05, 0.08, 0.04, 1600)] }) },
  armOpen: { group: "Gear", takes: 2, about: "Your left hand folds away and three plates slide out", make: (r) => ({ level: -22, layers: [0.01, 0.045, 0.08, 0.13].flatMap((at) => steel(near(r, 1100, 0.1), 0.8, r, at, 0.012)) }) },
  armCharge: { group: "Gear", takes: 2, about: "The arm blaster charges for a little over a second, at its peak just as it fires", make: (r) => ({ level: -18, drive: 1.3, layers: [{ wave: "glass", morph: line(0.05, 0.65, 1.18), pitch: glide(near(r, 220, 0.02), 1174.7, 1.18), unison: 3, spread: 22, gain: 0.6, at: 0.08, a: 1.08, h: 0.03, d: 0.006, wide: true, am: [(t) => 7 + 22 * (t / 1.12) ** 2, 0.45], filter: ["low", glide(1400, 7000, 1.12)] }, { wave: "reese", morph: wobble(0.5, 0.35, 2.7), pitch: glide(near(r, 98, 0.01), 196, 1.12), unison: 4, spread: 36, gain: 0.8, at: 0.08, a: 1.06, h: 0.05, d: 0.006, wide: true, drive: 1.8, rough: [52, 0.5], filter: ["low", glide(500, 3600, 1.12), 0.9] }, { noise: "white", gain: 0.6, at: 0.3, a: 0.86, h: 0.03, d: 0.006, wide: true, rough: [120, 0.75], filter: ["band", glide(1100, 5600, 0.9), 1] }] }) },
  armBlast: { group: "Gear", takes: 4, about: "The arm blaster fires one wide blast of energy", make: (r) => ({ level: -12.5, drive: 1.7, squash: 0.35, slaps: [[0.09, 0.2, 2200], [0.21, 0.12, 1500]], layers: [...pew(r, { from: 2600, to: 330, time: 0.09, gain: 0.7, glass: 0.35 }), { wave: "reese", noise: "pink", morph: near(r, 0.45, 0.15), pitch: drop(near(r, 233, 0.02), 116, 0.12), unison: 5, spread: 50, gain: 1, a: 0.002, h: 0.07, d: 0.12, wide: true, drive: 2.2, rough: [62, 0.6], filter: ["low", drop(7000, 700, 0.14), 0.8] }, { noise: "white", gain: 0.7, a: 0.003, h: 0.05, d: 0.12, wide: true, drive: 2, rough: [130, 0.9], filter: ["band", drop(near(r, 5200, 0.08), 1500, 0.16), 0.6] }, { pulse: 0.0022, gain: 0.6, a: 0.0006, d: 0.05, drive: 2, filter: ["low", 1400] }] }) },
  armClose: { group: "Gear", takes: 2, about: "The plates fold back into your hand", make: (r) => ({ level: -25, layers: [0.03, 0.07, 0.13].flatMap((at) => steel(near(r, 900, 0.1), 0.8, r, at, 0.012)) }) },
  shockBounce: { group: "Gear", takes: 5, about: "The shock grenade bounces", make: (r) => ({ level: -26, layers: [...clank(near(r, 580, 0.1), 1, r, 0, 0.025), current(98, 0.25, 0.004, 0.01, 0.04, 0, 2000)] }) },
  shockBig: { group: "Gear", takes: 4, about: "The shock grenade goes off: one wave of energy bursts outward and washes past you", make: (r) => ({ level: -10, drive: 1.8, squash: 0.45, slaps: [[0.33, 0.2, 1500], [0.5, 0.12, 900]], layers: [{ pulse: 0.004, noise: "white", gain: 0.9, a: 0.0004, d: 0.06, drive: 3, wide: true, filter: ["low", drop(9000, 600, 0.05)] }, { wave: "reese", noise: "pink", morph: 0.5, pitch: drop(near(r, 196, 0.02), 65.4, 0.13), unison: 5, spread: 48, gain: 1, a: 0.003, h: 0.12, d: 0.26, wide: true, drive: 2.2, rough: [48, 0.5], filter: ["low", drop(6000, 500, 0.18), 0.8] }, { noise: "white", gain: 0.9, at: 0.01, a: 0.16, h: 0.09, d: 0.22, wide: true, drive: 2, rough: [85, 0.45], filter: ["band", glide(5200, 700, 0.42), 0.6] }, { wave: "glass", morph: 0.35, pitch: drop(near(r, 1175, 0.03), 294, 0.14), unison: 4, spread: 34, gain: 0.45, a: 0.003, h: 0.1, d: 0.28, wide: true, filter: ["low", 6000] }, bowed(near(r, 147, 0.01), 0.3, 0.05, 0.1, 0.4, 0.05, 1700)] }) },
  grenadeCharge: { group: "Gear", takes: 2, about: "The grenade touches down, lifts off and hovers, then spins faster and faster and draws in energy, ending as it goes off", make: (r) => ({ level: -18, drive: 1.3, layers: [...steel(near(r, 520), 0.6, r, 0.035, 0.03), { noise: "pink", gain: 0.7, at: 0.05, a: 0.2, h: 0.05, d: 0.2, wide: true, filter: ["band", glide(280, 1100, 0.4), 0.8] }, { wave: "reese", morph: wobble(0.5, 0.35, 1.9), pitch: glide(near(r, 82.4, 0.01), 196, 1.95), unison: 4, spread: 34, gain: 0.8, at: 0.05, a: 1.8, h: 0.13, d: 0.008, wide: true, drive: 1.8, am: [(t) => 4 + 30 * (t / 1.95) ** 2, 0.6], filter: ["low", glide(420, 3400, 1.95), 0.9] }, { wave: "glass", morph: line(0.05, 0.55, 1.6), pitch: glide(near(r, 247, 0.01), 988, 1.6), unison: 3, spread: 24, gain: 0.45, at: 0.38, a: 1.45, h: 0.14, d: 0.008, wide: true, am: [(t) => 5 + 30 * ((t + 0.33) / 1.95) ** 2, 0.6], filter: ["low", 5200] }, { noise: "white", gain: 0.6, at: 0.4, a: 1.5, h: 0.07, d: 0.008, wide: true, rough: [95, 0.8], filter: ["band", glide(800, 5000, 1.58), 0.9] }] }) },
  shockSmall: { group: "Gear", takes: 4, about: "The arm blaster's shot bursts: a ball of current that stuns", make: (r) => ({ level: -15, drive: 1.5, squash: 0.3, slaps: [[0.08, 0.16, 1900]], layers: [{ noise: "white", gain: 0.9, a: 0.001, d: 0.02, drive: 3, filter: ["high", 900] }, { noise: "white", gain: 0.6, a: 0.004, h: 0.09, d: 0.13, wide: true, drive: 2, rough: [135, 0.95], filter: ["band", near(r, 2600), 0.6] }, { wave: "glass", morph: 0.4, pitch: drop(near(r, 1500, 0.05), 520, 0.12), unison: 3, spread: 30, gain: 0.5, a: 0.002, h: 0.06, d: 0.14, wide: true, am: [31, 0.5], filter: ["low", 6500] }, current(near(r, 147), 0.5, 0.004, 0.08, 0.12, 0, 2300)] }) },
  stunned: { group: "Gear", takes: 5, about: "A robot seizes up", make: (r) => ({ level: -21, squash: 0.3, layers: [voice(near(r, 74, 0.1), 0.8, 0.004, 0.22, 0.14, 0.9), { noise: "white", gain: 0.4, a: 0.002, h: 0.25, d: 0.1, wide: true, rough: [60, 0.98], filter: ["band", near(r, 2000, 0.15), 0.7] }, ...clank(near(r, 360, 0.15), 0.4, r, near(r, 0.05, 0.4), 0.03), ...clank(near(r, 300, 0.15), 0.3, r, near(r, 0.2, 0.3), 0.03)] }) },
  gearReady: { group: "Gear", about: "Grenade or arm blaster has recharged", make: () => ({ level: -31, layers: [bowed(220, 0.9, 0.09, 0.04, 0.14, 0, 1500), knock(380, 0.015, 0.6, 0.09)] }) },
  gearWait: { group: "Gear", takes: 2, about: "Grenade or arm blaster is still recharging", make: (r) => ({ level: -30, layers: [knock(260, 0.02, 1), { noise: "white", gain: 0.3, at: 0.01, a: 0.002, d: 0.03, rough: [130, 0.9], filter: ["band", near(r, 1800), 0.8] }] }) },
  superReady: { group: "Gear", about: "Your ultimate is charged: light gathers and opens into a wide chord", make: () => ({ level: -20, squash: 0.2, layers: [{ noise: "white", gain: 0.4, a: 0.42, h: 0.02, d: 0.25, wide: true, rough: [60, 0.6], filter: ["band", glide(700, 4200, 0.45), 0.8] }, current(73.4, 0.6, 0.42, 0.1, 0.35, 0, 1500), ...[146.8, 220, 329.6, 440].map((hz, i) => bowed(hz, 0.6 - i * 0.08, 0.12, 0.25, 0.55, 0.3 + i * 0.05, 2800)), { wave: "glass", morph: 0.3, pitch: 880, unison: 3, spread: 14, gain: 0.25, at: 0.45, a: 0.03, h: 0.05, d: 0.4, wide: true, filter: ["low", 5000] }] }) },
  superWait: { group: "Gear", takes: 2, about: "Your ultimate is still charging", make: (r) => ({ level: -29, layers: [current(73.4, 0.8, 0.02, 0.04, 0.07, 0, 1400), { noise: "white", gain: 0.3, at: 0.01, a: 0.004, d: 0.05, rough: [90, 0.9], filter: ["band", near(r, 1500), 0.8] }] }) },
  domeUp: { group: "Gear", takes: 2, about: "The dome opens: a wave of energy spreads and hexagons of light lock into place around you", make: (r) => ({ level: -13, drive: 1.4, squash: 0.3, slaps: [[0.13, 0.2, 1900], [0.29, 0.12, 1300]], layers: [{ wave: "reese", noise: "pink", morph: wobble(0.5, 0.35, 3), pitch: glide(near(r, 73.4, 0.01), 146.8, 0.36), unison: 5, spread: 44, gain: 1, a: 0.04, h: 0.32, d: 0.4, wide: true, drive: 1.8, rough: [48, 0.5], filter: ["low", glide(500, 4200, 0.4), 0.9] }, { noise: "white", gain: 0.7, a: 0.1, h: 0.2, d: 0.3, wide: true, rough: [95, 0.7], filter: ["band", glide(900, 5200, 0.42), 0.7] }, ...[0.07, 0.14, 0.2, 0.25, 0.3, 0.34, 0.37, 0.4].flatMap((at, i): Layer[] => [{ modes: [[near(r, 880 + i * 95, 0.02), 1, 0.09], [near(r, 2350 + i * 160, 0.02), 0.45, 0.05]], gain: 0.4, at, a: 0.002, d: 0.08, wide: true }, click(3200, 0.2, at)]), ...[146.8, 220, 293.7].map((hz) => bowed(hz, 0.5, 0.06, 0.2, 0.7, 0.38, 2600))] }) },
  domeLoop: { group: "Gear", about: "The dome hums around you while it mends you (repeats)", make: () => ({ level: -33, loop: 4, layers: [{ wave: "reese", morph: cycles(0.45, 0.35, 1, 4), pitch: 73.5, unison: 4, spread: 10, gain: 0.9, d: 1, wide: true, am: [0.5, 0.35], filter: ["low", cycles(640, 200, 2, 4), 0.8] }, { wave: "glass", morph: cycles(0.2, 0.15, 1, 4), pitch: 220, unison: 3, spread: 8, gain: 0.35, d: 1, wide: true, am: [1, 0.5], filter: ["low", 1800] }, { noise: "pink", gain: 0.35, d: 1, wide: true, am: [0.5, 0.6], filter: ["band", 2300, 0.8] }] }) },
  domeHit: { group: "Gear", takes: 6, about: "The dome stops a shot: it splashes on a pane of light, far from the sound of your own shield being hurt", make: (r) => ({ level: -22, layers: [{ noise: "white", gain: 0.8, a: 0.001, h: 0.01, d: 0.05, wide: true, drive: 2, rough: [140, 0.8], filter: ["band", drop(near(r, 4600, 0.1), 1900, 0.04), 0.7] }, { modes: [[near(r, 740, 0.08), 1, 0.12], [near(r, 1610, 0.08), 0.6, 0.08], [near(r, 3100, 0.08), 0.35, 0.05]], gain: 0.6, a: 0.002, d: 0.12, wide: true }, { wave: "glass", morph: 0.3, pitch: drop(near(r, 1250, 0.08), 620, 0.05), unison: 3, spread: 26, gain: 0.35, a: 0.002, h: 0.01, d: 0.09, wide: true, filter: ["low", 5500] }] }) },
  domeEnding: { group: "Gear", about: "Two seconds of dome left: it flickers faster and faster, and its tone sinks", make: () => ({ level: -20, drive: 1.3, layers: [current(73.4, 0.4, 0.3, 1.5, 0.15, 0, 1300), ...[0, 0.45, 0.83, 1.13, 1.37, 1.56, 1.71, 1.83].flatMap((at, i): Layer[] => [{ wave: "glass", morph: 0.5, pitch: 587.3 * 2 ** (-i / 12), unison: 3, spread: 18, gain: 0.7, at, a: 0.008, h: 0.05 - i * 0.003, d: 0.06 - i * 0.004, wide: true, filter: ["low", 3800] }, { noise: "white", gain: 0.4, at, a: 0.004, h: 0.02, d: 0.05, wide: true, rough: [110, 0.9], filter: ["band", 2600, 0.8] }])] }) },
  domeDown: { group: "Gear", takes: 2, about: "The dome closes: its panes go out one after another and the energy drains away", make: (r) => ({ level: -17, squash: 0.2, layers: [{ wave: "reese", noise: "pink", morph: wobble(0.5, 0.35, 3), pitch: glide(near(r, 146.8, 0.01), 61.7, 0.6), unison: 5, spread: 40, gain: 1, a: 0.01, h: 0.2, d: 0.45, wide: true, drive: 1.6, rough: [40, 0.6], filter: ["low", glide(3600, 350, 0.6), 0.9] }, { noise: "white", gain: 0.5, a: 0.01, h: 0.12, d: 0.35, wide: true, rough: [80, 0.8], filter: ["band", glide(4800, 900, 0.55), 0.7] }, ...[0.02, 0.07, 0.13, 0.2, 0.28, 0.37].map((at, i): Layer => ({ modes: [[near(r, 1400 - i * 120, 0.03), 1, 0.08], [near(r, 3300 - i * 260, 0.03), 0.4, 0.05]], gain: 0.4, at, a: 0.002, d: 0.08, wide: true }))] }) },
  shieldHurt: { group: "Gear", takes: 5, about: "Your shield takes a hit", make: (r) => ({ level: -19, squash: 0.2, layers: [thump(near(r, 72), 0.06, 0.9), { noise: "white", gain: 0.6, a: 0.001, d: 0.035, wide: true, drive: 2, filter: ["band", near(r, 1500, 0.1), 0.5] }, bowed(near(r, 185, 0.03), 0.3, 0.004, 0.01, 0.09, 0, 2200)] }) },
  shieldGone: { group: "Gear", about: "Your shield collapses", make: (r) => ({ level: -13, drive: 1.5, squash: 0.45, layers: [thump(48, 0.18, 1), { pulse: 0.004, noise: "white", gain: 0.8, a: 0.0005, d: 0.08, wide: true, drive: 3, filter: ["low", drop(8000, 700, 0.06)] }, grit(3200, 0.2, 0.5, 0.02), bowed(92.5, 0.5, 0.01, 0.1, 0.35, 0, 1600), bowed(97.99, 0.4, 0.01, 0.1, 0.35, 0, 1600), ...clank(near(r, 340), 0.2, r, 0.03, 0.05)] }) },
  shieldFill: { group: "Gear", about: "Your shield is back", make: () => ({ level: -25, layers: [bowed(146.8, 0.8, 0.5, 0.15, 0.3, 0, 1300), bowed(220, 0.5, 0.65, 0.1, 0.35, 0, 1500), air(300, 800, 0.9, 0.35), knock(300, 0.03, 0.5, 0.62)] }) },
  shieldAlarm: { group: "Gear", about: "Your shield is gone, get to cover: a low beep, twice a second until it starts to recharge", make: () => ({ level: -20, drive: 1.3, layers: [
    { wave: "saw", morph: 0.55, pitch: 587, gain: 1, a: 0.004, h: 0.075, d: 0.012, filter: ["low", 2100, 0.8] },
    { wave: "saw", morph: 0.4, pitch: 293.7, gain: 0.8, a: 0.004, h: 0.075, d: 0.014, filter: ["low", 1200] }, thump(98, 0.03, 0.4)] }) },
  shieldRise: { group: "Gear", about: "Your shield starts to recharge", make: () => ({ level: -26, layers: [current(73.4, 0.8, 0.5, 0.2, 0.2, 0, 1200), bowed(146.8, 0.5, 0.5, 0.1, 0.25, 0, 1300), air(300, 900, 0.9, 0.5)] }) },
  glideLoop: { group: "Gear", about: "Floating after a jump (repeats)", make: () => ({ level: -27, loop: 3, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, rough: [12, 0.4], filter: ["band", cycles(620, 120, 2, 3), 0.6] }, { wave: "reese", morph: cycles(0.5, 0.4, 1, 3), pitch: 73.4, unison: 4, spread: 16, gain: 0.35, d: 1, wide: true, filter: ["low", cycles(480, 120, 2, 3)] }, { noise: "white", gain: 0.1, d: 1, wide: true, filter: ["band", 2600, 0.6] }] }) },

  // ---------- Hits ----------
  hit: { group: "Hits", takes: 6, about: "Your shot burns into armour", make: (r) => ({ level: -26, layers: [click(near(r, 2300, 0.1), 0.8, 0, 0.005), knock(near(r, 430, 0.15), 0.022, 1), { noise: "white", gain: 0.55, a: 0.001, h: 0.006, d: 0.03, wide: true, rough: [160, 0.95], filter: ["band", near(r, 3300, 0.12), 0.8] }] }) },
  hitHead: { group: "Hits", takes: 5, about: "Critical hit, your shot hits the head: a hard snap and a short ring of metal", make: (r) => ({ level: -20, squash: 0.2, layers: [click(3800, 1.4, 0, 0.012), ...clank(near(r, 620, 0.06), 0.9, r, 0, 0.07), knock(near(r, 620, 0.06), 0.022, 0.7), grit(3600, 0.06, 0.45, 0.004, 0.002)] }) },
  hitShield: { group: "Hits", takes: 6, about: "Your shot is stopped by an energy shield", make: (r) => ({ level: -26, layers: [{ noise: "white", gain: 0.8, a: 0.001, d: 0.03, wide: true, filter: ["band", near(r, 1300, 0.12), 0.7] }, thump(near(r, 82), 0.03, 0.6), bowed(near(r, 233, 0.03), 0.25, 0.003, 0.01, 0.06, 0, 1800)] }) },
  wallHit: { group: "Hits", takes: 6, about: "A shot burns into a wall", make: (r) => ({ level: -29, layers: [knock(near(r, 420, 0.25), 0.02, 0.9), { noise: "white", gain: 0.7, a: 0.001, h: 0.01, d: 0.06, wide: true, rough: [150, 0.95], filter: ["band", drop(near(r, 4200, 0.2), 1500, 0.06), 0.7] }] }) },
  kill: { group: "Hits", takes: 4, about: "Kill confirmed: a short, final thud", make: (r) => ({ level: -20, squash: 0.25, layers: [thump(near(r, 58), 0.1, 1), knock(near(r, 340), 0.03, 0.8), click(2400, 0.6, 0, 0.005), grit(2200, 0.1, 0.25, 0.02)] }) },
  killCore: { group: "Hits", takes: 4, about: "Headshot kill: the kill's thud, with the head ringing as it bursts", make: (r) => ({ level: -17, squash: 0.35, drive: 1.2, layers: [thump(near(r, 48), 0.13, 0.8), click(3400, 1.2, 0, 0.009), knock(near(r, 420), 0.04, 0.8), ...clank(near(r, 620, 0.06), 0.7, r, 0.004, 0.11), { noise: "white", gain: 0.6, a: 0.003, d: 0.1, wide: true, rough: [70, 0.7], filter: ["low", drop(7000, 800, 0.08)] }, bowed(near(r, 146.8, 0.005), 0.2, 0.02, 0.05, 0.25, 0.01, 1300)] }) },
  hurt: { group: "Hits", takes: 5, about: "You are hit", make: (r) => ({ level: -17, squash: 0.35, drive: 1.4, layers: [thump(near(r, 60), 0.09, 1), knock(near(r, 230), 0.05, 1), { noise: "pink", gain: 0.5, a: 0.001, d: 0.05, drive: 3, filter: ["low", 1800] }] }) },
  lowHealthLoop: { group: "Hits", about: "Health is low (repeats)", make: () => {
    const beat = (at: number, gain: number): Layer => ({ wave: "fold", morph: 0.05, gain, d: 1, drive: 1.6, pitch: 47, filter: ["low", (t) => 20 + 300 * Math.exp(-(((t % 1.7) - at) ** 2) / 0.0028)] });
    return { level: -26, loop: 1.7, layers: [beat(0.42, 1), beat(0.72, 0.7), { noise: "pink", gain: 0.12, d: 1, wide: true, am: [1 / 1.7, 0.8], filter: ["band", 420, 0.8] }] };
  } },
  regen: { group: "Hits", about: "Health starts to return", make: () => ({ level: -30, layers: [bowed(110, 0.8, 0.5, 0.1, 0.35, 0, 900), air(260, 520, 0.9, 0.4)] }) },

  // ---------- Enemies ----------
  spawn: { group: "Enemies", takes: 3, about: "An enemy arrives: space tears open", make: (r) => ({ level: -18, squash: 0.35, layers: [{ noise: "white", gain: 0.6, a: 0.34, d: 0.02, wide: true, rough: [50, 0.6], filter: ["low", glide(260, 3000, 0.34), 0.8] }, current(near(r, 46), 0.6, 0.32, 0.02, 0.08, 0, 900), thump(near(r, 42), 0.2, 1, 0.35), knock(170, 0.08, 0.7, 0.35), bowed(near(r, 87.3, 0.01), 0.35, 0.05, 0.1, 0.45, 0.35, 900)] }) },
  tentacles: { group: "Enemies", takes: 6, about: "Tentacles writhe (soft, close up)", make: (r) => ({ level: -31, layers: [{ noise: "pink", gain: 1, a: 0.15, h: 0.12, d: 0.14, wide: true, rough: [near(r, 24, 0.3), 0.9], filter: ["band", wobble(near(r, 380, 0.2), 130, 2.6, r() * 6), 1.6] }, knock(near(r, 150, 0.2), 0.03, 0.4, near(r, 0.16, 0.5)), servo(near(r, 120, 0.2), 90, 0.4, 0.35)] }) },
  tentacleBurst: { group: "Enemies", takes: 4, about: "Tentacles burst from a broken neck", make: (r) => ({ level: -17, squash: 0.3, layers: [0, near(r, 0.1, 0.2), near(r, 0.21, 0.2)].flatMap((at): Layer[] => [{ noise: "pink", gain: 0.9, at, a: 0.004, d: 0.055, wide: true, drive: 2, rough: [80, 0.8], filter: ["band", near(r, 620, 0.25), 0.9] }, thump(near(r, 68, 0.15), 0.06, 0.8, at), ...clank(near(r, 380, 0.2), 0.3, r, at, 0.02)]) }) },
  teleport: { group: "Enemies", takes: 3, about: "An enemy teleports in: a curtain of energy opens, a body builds up inside it, ending as it stands there", make: (r) => ({ level: -20, squash: 0.2, layers: curtain(r, 1.12, 1) }) },
  teleportBig: { group: "Boss", takes: 2, about: "A Giant Knight or the Sentry teleports in: a wider, deeper curtain that takes twice as long", make: (r) => ({ level: -16, squash: 0.25, layers: [...curtain(r, 2.3, 0.6), current(near(r, 49), 0.7, 2, 0.28, 0.03, 0, 1300)] }) },
  awakeDrone: { group: "Enemies", takes: 4, about: "Drone awake: a quick double chitter", make: (r) => ({ level: -23, layers: [...chitter(r, near(r, 900), 4, 0.032, 1), ...chitter(r, near(r, 1150), 5, 0.028, 1, 0.19)] }) },
  awakeSoldier: { group: "Enemies", takes: 4, about: "Soldier awake: a hollow metal bark", make: (r) => ({ level: -20, layers: [...spit(r, { from: 150, to: 196, time: 0.09, hang: 0.03, throat: 330, buzz: 55, tear: 0.2 }), ...spit(r, { from: 175, to: 147, time: 0.2, hang: 0.08, throat: 330, buzz: 48, tear: 0.25 }, 0.15)] }) },
  awakeKnight: { group: "Enemies", takes: 3, about: "Knight awake: a call on two low horns", make: (r) => ({ level: -17, squash: 0.2, slaps: [[0.24, 0.25, 900]], layers: [...horn(near(r, 69.3, 0.02), 0.09, 0.22, 0.06, 0.9), ...horn(near(r, 92.5, 0.02), 0.08, 0.42, 0.16, 1, 0.36)] }) },
  awakeStalker: { group: "Enemies", takes: 3, about: "Stalker awake: a whisper and a scrape of glass", make: (r) => ({ level: -23, layers: [...whisper(near(r, 1100), 2700, 0.35, 1), ...whisper(near(r, 2900), 1500, 0.4, 0.8, 0.3), bowed(near(r, 466, 0.01), 0.35, 0.2, 0.05, 0.15, 0.25, 2800)] }) },
  deathStalker: { group: "Enemies", takes: 3, about: "Stalker is destroyed: the glass inside it gives way", make: (r) => ({ level: -18, squash: 0.25, layers: [...whisper(3200, 700, 0.6, 0.8), ...[0, 0.05, 0.11, 0.2, 0.31].map((at): Layer => ({ modes: [[near(r, 1300, 0.3), 1, 0.07], [near(r, 3100, 0.2), 0.5, 0.04]], gain: 0.5, at: near(r, at, 0.2), d: 0.06, wide: true })), { noise: "white", gain: 0.8, a: 0.0005, d: 0.05, wide: true, drive: 2, filter: ["high", 1200] }, thump(near(r, 72), 0.07, 0.6)] }) },
  breakApart: { group: "Enemies", takes: 3, about: "A destroyed robot bursts into pieces", make: (r) => ({ level: -18, squash: 0.2, layers: [0, 0.05, 0.11, 0.2].flatMap((at) => steel(near(r, 420, 0.3), 1, r, at, 0.05)) }) },
  debrisSmall: { group: "Enemies", takes: 4, about: "A small piece of a robot hits the ground", make: (r) => ({ level: -26, layers: steel(near(r, 900, 0.2), 1, r, 0, 0.025) }) },
  debrisMedium: { group: "Enemies", takes: 4, about: "A limb of a robot hits the ground", make: (r) => ({ level: -22, layers: steel(near(r, 520, 0.2), 1, r, 0, 0.045) }) },
  debrisBig: { group: "Enemies", takes: 3, about: "The body of a big robot hits the ground", make: (r) => ({ level: -17, layers: steel(near(r, 320, 0.15), 1, r, 0, 0.07) }) },
  spiderLand: { group: "Enemies", takes: 2, about: "The spider lands next to you: the first you hear of its jump", make: (r) => ({ level: -22, layers: [0, 0.03, 0.06, 0.1].flatMap((at) => steel(near(r, 1200, 0.15), 0.9, r, at, 0.012)) }) },
  spiderStrike: { group: "Enemies", takes: 4, about: "Two small arms hit, one just after the other, and a snap of current goes through you", make: (r) => ({ level: -15, squash: 0.25, drive: 1.3, layers: [...[0, 0.055].flatMap((at, i): Layer[] => [{ noise: "white", gain: 0.8 - i * 0.2, at, a: 0.012, h: 0.006, d: 0.02, wide: true, drive: 2, filter: ["band", drop(near(r, 4800, 0.1), 1500, 0.04), 0.8] }, ...steel(near(r, 900, 0.1), 0.8 - i * 0.15, r, at + 0.018, 0.025)]), { noise: "white", gain: 0.7, at: 0.075, a: 0.002, h: 0.07, d: 0.09, wide: true, drive: 2, rough: [118, 0.95], filter: ["band", near(r, 2500), 0.6] }, current(near(r, 185), 0.6, 0.003, 0.07, 0.1, 0.075, 2600)] }) },

  // The Lurker and the spider make no sound until they attack
  seekerShot: { group: "Enemies", takes: 4, about: "The Lurker fires, the first you hear of it: a homing shot swells out of a hollow throat", make: (r) => ({ level: -18, drive: 1.3, layers: [...spit(r, { from: 262, to: 440, time: 0.1, hang: 0.06, throat: 520, buzz: 74, tear: 0.35 }), { noise: "white", gain: 0.5, at: 0.05, a: 0.05, h: 0.03, d: 0.16, wide: true, rough: [44, 0.7], filter: ["band", glide(1300, 3200, 0.22), 1] }] }) },
  seekerLoop: { group: "Enemies", about: "A homing shot in the air: a throbbing whine that gets higher as it closes in (repeats)", make: () => ({ level: -23, loop: 2, layers: [{ wave: "vox", morph: cycles(0.5, 0.2, 2, 2), pitch: 330, unison: 3, spread: 26, gain: 1, d: 1, wide: true, drive: 1.5, am: [9, 0.75], filter: ["band", cycles(1300, 300, 2, 2), 0.8] }, { noise: "white", gain: 0.5, d: 1, wide: true, rough: [44, 0.8], am: [9, 0.6], filter: ["band", 2700, 1] }] }) },
  deathLurker: { group: "Enemies", takes: 3, about: "The small one is destroyed: its purr chokes and the shell cracks open", make: (r) => ({ level: -19, squash: 0.25, drive: 1.3, layers: [...purr(r, 294, 98, 0.4, 0.8, 0.03, [50, 11]), { pulse: 0.0025, noise: "white", gain: 0.8, a: 0.0004, d: 0.05, drive: 3, wide: true, filter: ["low", drop(7000, 700, 0.04)] }, grit(near(r, 2600), 0.16, 0.4, 0.03), ...steel(near(r, 800), 0.5, r, near(r, 0.16, 0.2), 0.03)] }) },

  dazed: { group: "Hits", takes: 3, about: "You are stunned for two seconds: a crack of electricity, then your armour hums and stutters until the current sinks away", make: (r) => ({ level: -19, squash: 0.2, layers: [
    { noise: "white", gain: 1.3, a: 0.0006, d: 0.022, drive: 3, wide: true, filter: ["high", 1100] },
    { noise: "white", gain: 1, at: 0.045, a: 0.0008, d: 0.03, drive: 3, wide: true, rough: [140, 0.9], filter: ["band", near(r, 3400), 0.6] },
    { wave: "reese", morph: wobble(0.5, 0.35, 1.7), pitch: glide(near(r, 196, 0.02), 87, 2), unison: 4, spread: 36, gain: 0.8, a: 0.03, h: 1.15, d: 0.27, wide: true, rough: [23, 0.8], drive: 1.6, filter: ["low", glide(2400, 380, 1.9), 0.9] },
    { noise: "white", gain: 0.3, a: 0.005, h: 0.9, d: 0.3, wide: true, rough: [31, 0.97], filter: ["band", glide(2600, 1300, 1.8), 0.7] },
    // Arcs jump at irregular moments, further and further apart.
    ...[0.24, 0.41, 0.7, 0.86, 1.18, 1.52].map((at, i): Layer => ({ noise: "white", gain: near(r, 0.75 - i * 0.09, 0.2), at: near(r, at, 0.12), a: 0.001, h: 0.012, d: 0.03, wide: true, drive: 2.5, rough: [near(r, 130, 0.2), 0.95], filter: ["band", near(r, 3000, 0.2), 0.7] })),
    bowed(1174.7, 0.12, 0.05, 0.6, 0.4, 0.02, 3000),
  ] }) },
  charge: { group: "Enemies", takes: 4, about: "A blade soldier has seen you and starts to run: a torn metal cry", make: (r) => ({ level: -16, drive: 1.6, squash: 0.4, layers: [voice(near(r, 98, 0.06), 1.1, 0.04, 0.26, 0.12, 1), voice(near(r, 147, 0.06), 1.08, 0.06, 0.2, 0.1, 0.5), { noise: "white", gain: 0.35, a: 0.05, h: 0.18, d: 0.08, wide: true, drive: 2, rough: [80, 0.85], filter: ["band", 1700, 0.6] }, ...clank(near(r, 700, 0.08), 0.5, r, 0.02, 0.05)] }) },
  chargeStep: { group: "Enemies", takes: 6, about: "A blade soldier's running step", make: (r) => ({ level: -23, layers: [knock(near(r, 230, 0.12), 0.028, 1), thump(near(r, 72, 0.08), 0.04, 0.8), ...clank(near(r, 560, 0.15), 0.4, r, near(r, 0.012, 0.3), 0.016)] }) },
  bladeAim: { group: "Enemies", takes: 3, about: "A blade soldier draws back to strike, ending at the blow", make: (r) => ({ level: -22, layers: [bowed(near(r, 220, 0.03), 0.7, 0.32, 0.04, 0.015, 0, 3200), { noise: "white", gain: 0.6, a: 0.33, h: 0.03, d: 0.015, wide: true, rough: [70, 0.6], filter: ["band", glide(700, 2600, 0.36), 1.1] }, servo(near(r, 120), 170, 0.32, 0.4)] }) },
  bladeStrike: { group: "Enemies", takes: 4, about: "The blade comes through: a hard, sharp cut of air", make: (r) => ({ level: -15, squash: 0.25, layers: [{ noise: "white", gain: 0.9, a: 0.035, h: 0.015, d: 0.03, wide: true, drive: 2, filter: ["band", drop(near(r, 4200, 0.1), 900, 0.05), 0.8] }, air(near(r, 500), 1300, 0.18, 0.7), thump(near(r, 66), 0.06, 0.9, 0.05), ...clank(near(r, 820, 0.08), 0.35, r, 0.05, 0.07)] }) },
  trooperAim: { group: "Enemies", takes: 4, about: "Soldier: a two-part metal growl, about to fire", make: (r) => ({ level: -25, layers: [...spit(r, { from: 118, to: 128, time: 0.1, hang: 0.03, throat: 260, buzz: 48, tear: 0.15 }), ...spit(r, { from: 142, to: 168, time: 0.14, hang: 0.04, throat: 330, buzz: 62, tear: 0.25 }, 0.18)] }) },
  trooperShot: { group: "Enemies", takes: 6, about: "Soldier fires: a hollow bark that rises", make: (r) => ({ level: -19, drive: 1.4, squash: 0.2, slaps: [[0.09, 0.14, 1600]], layers: spit(r, { from: 205, to: 262, time: 0.05, hang: 0.045, throat: 370, buzz: 105, tear: 0.55 }) }) },
  droneAim: { group: "Enemies", takes: 4, about: "Drone: a rising insect chitter, about to fire", make: (r) => ({ level: -26, layers: chitter(r, near(r, 760), 7, 0.045, 1) }) },
  droneShot: { group: "Enemies", takes: 6, about: "Drone fires: a short, stinging buzz", make: (r) => ({ level: -22, drive: 1.2, layers: [...spit(r, { from: 560, to: 760, time: 0.03, hang: 0.022, throat: 880, buzz: 210, tear: 0.5 }), ...chitter(r, 1250, 2, 0.028, 0.5, 0.025)] }) },
  droneDart: { group: "Enemies", takes: 4, about: "A drone dodges", make: (r) => ({ level: -28, layers: [air(near(r, 700), 1300, 0.2, 1), servo(near(r, 260), 380, 0.18, 0.5)] }) },
  droneLoop: { group: "Enemies", about: "Drone hovers: fast, dry wings (repeats)", make: () => ({ level: -31, loop: 3, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, am: [38, 0.85], filter: ["band", cycles(1500, 250, 3, 3), 0.9] }, { wave: "vox", morph: cycles(0.4, 0.2, 2, 3), pitch: 220, unison: 3, spread: 26, gain: 0.5, d: 1, wide: true, am: [38, 0.6], filter: ["band", cycles(1100, 180, 3, 3), 0.8] }] }) },
  heavyAim: { group: "Enemies", takes: 3, about: "Knight: two low horns swell, about to fire its cannon", make: (r) => ({ level: -18, squash: 0.2, layers: [...horn(near(r, 69.3), 0.5, 0.1, 0.04, 1), { noise: "pink", gain: 0.4, a: 0.56, d: 0.04, wide: true, rough: [30, 0.6], filter: ["band", glide(400, 1800, 0.6), 0.8] }] }) },
  heavyShot: { group: "Enemies", takes: 4, about: "Knight's cannon: a horn blast that tears the air open", make: (r) => ({ level: -13, drive: 1.7, squash: 0.4, slaps: [[0.13, 0.25, 1300], [0.29, 0.16, 850]], layers: [...horn(near(r, 92.5), 0.02, 0.12, 0.13, 1), ...spit(r, { from: 98, to: 132, time: 0.13, hang: 0.12, throat: 185, buzz: 58, tear: 0.9 }), tail(1200, 0.35, 0.3, 0.1)] }) },
  lobAim: { group: "Enemies", takes: 3, about: "A knight raises its grenade launchers", make: (r) => ({ level: -22, layers: [servo(near(r, 85), 130, 0.6, 0.9), ...clank(near(r, 300), 0.6, r, 0.02, 0.035), ...clank(near(r, 380), 0.9, r, 0.55, 0.035), thump(64, 0.05, 0.6, 0.55)] }) },
  heavyLob: { group: "Enemies", takes: 4, about: "Knight's launcher: a hollow gulp, then the shell howls upward", make: (r) => ({ level: -16, drive: 1.4, squash: 0.3, slaps: [[0.11, 0.2, 1000]], layers: [...spit(r, { from: 88, to: 176, time: 0.11, hang: 0.06, throat: 150, buzz: 44, tear: 0.4 }), { noise: "pink", gain: 0.7, at: 0.07, a: 0.06, h: 0.06, d: 0.12, wide: true, filter: ["band", glide(500, 1500, 0.3), 1.4] }, ...clank(near(r, 260), 0.35, r, 0, 0.05)] }) },
  shellFall: { group: "Enemies", takes: 3, about: "A shell comes down on you, ending as it lands", make: (r) => ({ level: -20, layers: [{ noise: "white", gain: 1, a: 0.82, h: 0.07, d: 0.012, wide: true, rough: [40, 0.45], filter: ["band", glide(near(r, 1500, 0.06), 520, 0.9), 1.6] }, { noise: "pink", gain: 0.6, a: 0.85, h: 0.04, d: 0.012, wide: true, filter: ["low", 240] }] }) },
  heavyStep: { group: "Enemies", takes: 5, about: "A knight's footstep", make: (r) => ({ level: -23, layers: [thump(near(r, 38, 0.08), 0.12, 1), knock(near(r, 125, 0.12), 0.06, 0.9), ...clank(near(r, 240, 0.12), 0.28, r, 0.018, 0.04), servo(near(r, 80), 70, 0.22, 0.3, 0.07)] }) },
  slash: { group: "Enemies", takes: 4, about: "A robot swings at you up close", make: (r) => ({ level: -19, layers: [air(near(r, 420, 0.1), 1100, 0.2, 1), ...clank(near(r, 420, 0.1), 0.4, r, 0.1, 0.03), thump(75, 0.05, 0.6, 0.1)] }) },
  swing: { group: "Enemies", takes: 4, about: "A knight swings its arms at you", make: (r) => ({ level: -17, squash: 0.2, layers: [air(near(r, 200, 0.1), 520, 0.32, 1), servo(near(r, 90), 120, 0.25, 0.4), thump(near(r, 48), 0.11, 1, 0.15), knock(150, 0.05, 0.7, 0.15)] }) },
  stalkerBladeAim: { group: "Enemies", takes: 3, about: "You are too close to a stalker: a glass blade slides out and current climbs along it, ending at the cut", make: (r) => ({ level: -18, layers: [slideMetal(near(r, 1500), 2600, 0.16, 0.6), ...whisper(near(r, 1200), 3200, 0.6, 0.5), bowed(near(r, 466, 0.005), 0.6, 0.42, 0.1, 0.01, 0.06, 3800), bowed(near(r, 494, 0.005), 0.5, 0.42, 0.1, 0.01, 0.06, 3800), current(near(r, 185, 0.02), 0.6, 0.42, 0.05, 0.01, 0.11, 3200), { noise: "white", gain: 0.7, at: 0.12, a: 0.42, h: 0.04, d: 0.01, wide: true, rough: [112, 0.9], filter: ["band", glide(1600, 5400, 0.46), 0.9] }] }) },
  stalkerBlade: { group: "Enemies", takes: 4, about: "The stalker cuts: a thin, fast sweep of glass with current behind it", make: (r) => ({ level: -15.5, squash: 0.2, layers: [{ noise: "white", gain: 0.9, a: 0.035, h: 0.012, d: 0.05, wide: true, drive: 2, filter: ["band", drop(near(r, 6200, 0.08), 1700, 0.06), 0.9] }, { wave: "glass", morph: 0.3, pitch: glide(near(r, 1480, 0.04), 740, 0.14), unison: 3, spread: 36, gain: 0.6, a: 0.03, h: 0.05, d: 0.09, wide: true, filter: ["low", 6500] }, { noise: "white", gain: 0.5, at: 0.03, a: 0.02, h: 0.08, d: 0.12, wide: true, drive: 2, rough: [112, 0.95], filter: ["band", near(r, 3000), 0.7] }] }) },
  stalkerBladeHit: { group: "Enemies", takes: 4, about: "The stalker's blade cuts you: a crack of electricity and splitting glass", make: (r) => ({ level: -13.5, squash: 0.35, drive: 1.5, layers: [{ noise: "white", gain: 1, a: 0.0004, d: 0.022, drive: 4, wide: true, filter: ["high", 1000] }, { modes: [[near(r, 932, 0.03), 1, 0.12], [near(r, 1480, 0.03), 0.6, 0.1], [near(r, 2793, 0.03), 0.4, 0.06]], gain: 0.6, a: 0.0006, h: 0.02, d: 0.1, wide: true, drive: 1.6, rough: [85, 0.6] }, { noise: "white", gain: 0.7, at: 0.03, a: 0.002, h: 0.1, d: 0.12, wide: true, drive: 2, rough: [126, 0.97], filter: ["band", near(r, 2300), 0.6] }, current(near(r, 185), 0.6, 0.003, 0.08, 0.12, 0.02, 2600)] }) },
  smashAim: { group: "Enemies", takes: 3, about: "You are too close to a knight: it hauls its gun arm up, one horn climbing, ending as it swings", make: (r) => ({ level: -15.5, squash: 0.25, layers: [servo(near(r, 85), 175, 0.72, 0.8), ...horn(near(r, 92.5, 0.02), 0.58, 0.14, 0.012, 0.8, 0.06), { wave: "reese", morph: 0.6, pitch: glide(near(r, 69.3, 0.02), 104, 0.74), unison: 3, spread: 30, gain: 0.6, at: 0.04, a: 0.6, h: 0.12, d: 0.012, wide: true, drive: 1.6, rough: [27, 0.5], filter: ["low", glide(300, 1900, 0.74), 0.9] }, slideMetal(near(r, 620), 1100, 0.5, 0.5, 0.2), ...steel(near(r, 380), 0.5, r, 0.68, 0.03)] }) },
  smash: { group: "Enemies", takes: 4, about: "The knight brings its gun arm down: a wide, heavy rush of air", make: (r) => ({ level: -15.5, squash: 0.2, layers: [air(near(r, 700, 0.1), 220, 0.3, 1), { noise: "pink", gain: 0.6, a: 0.09, h: 0.03, d: 0.08, wide: true, rough: [27, 0.5], filter: ["band", glide(1700, 480, 0.2), 0.7] }, ...horn(near(r, 87.3, 0.02), 0.03, 0.08, 0.09, 0.5), servo(near(r, 150), 80, 0.2, 0.5)] }) },
  smashHit: { group: "Enemies", takes: 4, about: "The knight's gun arm crushes into you: heavy metal that grinds and buckles", make: (r) => ({ level: -11.5, squash: 0.45, drive: 1.7, slaps: [[0.12, 0.18, 1000]], layers: [{ pulse: 0.005, noise: "white", gain: 0.9, a: 0.0004, d: 0.06, wide: true, drive: 3, filter: ["low", drop(6000, 500, 0.04)] }, ...steel(near(r, 260), 1, r, 0, 0.07), ...steel(near(r, 340), 0.7, r, 0.035, 0.05), { noise: "pink", gain: 0.9, a: 0.003, h: 0.06, d: 0.14, wide: true, drive: 2.4, rough: [44, 0.75], filter: ["band", drop(near(r, 900), 320, 0.1), 0.6] }, ...horn(near(r, 69.3, 0.02), 0.004, 0.08, 0.16, 0.6), ...clank(near(r, 420, 0.1), 0.35, r, 0.16, 0.04)] }) },
  smashGround: { group: "Enemies", takes: 4, about: "The knight's guns hit the ground: one deep blow, cracked stone and ringing metal", make: (r) => ({ level: -13, squash: 0.4, drive: 1.5, slaps: [[0.14, 0.2, 900], [0.31, 0.12, 600]], layers: [thump(near(r, 44), 0.16, 0.9), { noise: "pink", gain: 1, a: 0.001, h: 0.02, d: 0.14, wide: true, drive: 2.2, filter: ["low", drop(3200, 260, 0.07)] }, ...steel(near(r, 300), 0.7, r, 0.004, 0.06), grit(near(r, 1700), 0.3, 0.5, 0.03, 0.02)] }) },
  sniperAim: { group: "Enemies", about: "Stalker's railgun charges: two glass notes grind against each other, ending as it fires", make: () => ({ level: -20, layers: [bowed(466, 0.8, 1.1, 0.15, 0.012, 0, 3600), bowed(494, 0.7, 1.15, 0.1, 0.012, 0, 3800), { noise: "white", gain: 0.6, a: 1.2, h: 0.05, d: 0.012, wide: true, rough: [23, 0.7], filter: ["band", glide(900, 3600, 1.25), 3] }, current(116.5, 0.35, 1.15, 0.1, 0.012, 0, 1500)] }) },
  sniperShot: { group: "Enemies", takes: 3, about: "Stalker's railgun fires: a white crack, then a shriek of glass that hangs in the air", make: (r) => ({ level: -11.5, drive: 1.6, squash: 0.4, slaps: [[0.14, 0.32, 3000], [0.33, 0.24, 2000], [0.6, 0.15, 1300]], layers: [{ noise: "white", gain: 1, a: 0.0001, d: 0.012, drive: 4, filter: ["high", 1400] }, { modes: [[932, 1, 0.4], [988, 0.9, 0.38], [1480, 0.5, 0.3], [2793, 0.35, 0.2], [4186, 0.2, 0.14]], gain: 0.9, a: 0.0008, h: 0.05, d: 0.16, wide: true, drive: 2, rough: [85, 0.6], filter: ["high", 500] }, { noise: "white", gain: 0.6, at: 0.01, a: 0.02, h: 0.08, d: 0.2, wide: true, drive: 2, rough: [140, 0.9], filter: ["band", glide(1500, 4200, 0.25), 1.2] }, current(near(r, 98), 0.45, 0.002, 0.06, 0.12, 0, 1400)] }) },
  cloak: { group: "Enemies", takes: 3, about: "Stalker turns invisible: a breath drawn in through glass", make: (r) => ({ level: -23, layers: [...whisper(near(r, 3400), 900, 0.75, 1), bowed(near(r, 466, 0.01), 0.35, 0.35, 0.1, 0.16, 0, 2600), bowed(near(r, 494, 0.01), 0.3, 0.4, 0.05, 0.16, 0, 2600)] }) },
  reveal: { group: "Enemies", takes: 3, about: "Stalker becomes visible: the breath let out", make: (r) => ({ level: -22, layers: [...whisper(near(r, 900), 3400, 0.4, 1), bowed(near(r, 494, 0.01), 0.4, 0.05, 0.05, 0.2, 0.1, 3000), click(3600, 0.4, 0.1, 0.004)] }) },
  stalkerLeap: { group: "Enemies", takes: 3, about: "A hidden stalker leaps to another block", make: (r) => ({ level: -27, layers: [air(near(r, 520), 1200, 0.32, 1), servo(near(r, 130), 210, 0.16, 0.5), ...clank(near(r, 620), 0.25, r, 0, 0.015)] }) },
  stalkerLand: { group: "Enemies", takes: 3, about: "A hidden stalker lands: claws on stone", make: (r) => ({ level: -25, layers: [0, 0.03, 0.055, 0.1].flatMap((at) => [knock(near(r, 520, 0.15), 0.012, 0.9, near(r, at, 0.2)), click(near(r, 3200, 0.1), 0.5, at, 0.003)]).concat([thump(near(r, 88), 0.045, 0.7)]) }) },
  sniperLoop: { group: "Enemies", about: "The whisper that gives a hidden stalker away (repeats)", make: () => ({ level: -28, loop: 4, layers: [{ noise: "white", gain: 1, d: 1, wide: true, am: [1, 0.75], filter: ["band", cycles(1500, 420, 2, 4), 4] }, { wave: "glass", morph: 0.1, pitch: 466, unison: 3, spread: 22, gain: 0.35, d: 1, wide: true, am: [1, 0.7], filter: ["low", 1800] }] }) },
  enrage: { group: "Enemies", takes: 4, about: "Head gone: a broken enemy rushes you with a torn metal roar", make: (r) => ({ level: -15, drive: 1.7, squash: 0.45, layers: [...clank(near(r, 330), 0.5, r, 0, 0.06), voice(near(r, 62, 0.06), 1.2, 0.05, 0.4, 0.2, 1, 0.03), voice(near(r, 93, 0.06), 1.15, 0.08, 0.3, 0.18, 0.6, 0.03), { noise: "white", gain: 0.4, at: 0.04, a: 0.08, h: 0.2, d: 0.14, wide: true, drive: 2, rough: [65, 0.8], filter: ["band", 1500, 0.5] }] }) },
  death: { group: "Enemies", takes: 5, about: "A machine is put down", make: (r) => ({ level: -18, squash: 0.35, drive: 1.3, layers: [{ pulse: 0.003, noise: "white", gain: 0.7, a: 0.0005, d: 0.06, drive: 2, wide: true, filter: ["low", drop(4000, 400, 0.05)] }, voice(near(r, 72, 0.12), 0.7, 0.02, 0.25, 0.2, 0.8, 0.02), ...clank(near(r, 260, 0.2), 0.55, r, near(r, 0.26, 0.2), 0.05), ...clank(near(r, 340, 0.2), 0.4, r, near(r, 0.38, 0.15), 0.04), thump(near(r, 55), 0.08, 0.8, 0.27), { noise: "pink", gain: 0.35, at: 0.1, a: 0.08, d: 0.25, wide: true, filter: ["band", 2100, 0.6] }] }) },
  deathSmall: { group: "Enemies", takes: 4, about: "A drone breaks apart", make: (r) => ({ level: -19, squash: 0.3, drive: 1.3, layers: [{ pulse: 0.0025, noise: "white", gain: 1, a: 0.0004, d: 0.055, drive: 3, wide: true, filter: ["low", drop(6500, 500, 0.04)] }, thump(near(r, 74), 0.08, 0.8), grit(near(r, 2400), 0.16, 0.45, 0.03), ...clank(near(r, 560, 0.15), 0.35, r, near(r, 0.14, 0.2), 0.03), ...clank(near(r, 690, 0.15), 0.25, r, near(r, 0.25, 0.2), 0.03)] }) },
  deathHeavy: { group: "Enemies", takes: 3, about: "A knight falls", make: (r) => ({ level: -13, drive: 1.7, squash: 0.45, layers: [{ pulse: 0.006, noise: "white", gain: 0.8, a: 0.0005, d: 0.13, drive: 3, wide: true, filter: ["low", drop(4000, 220, 0.09)] }, voice(near(r, 46, 0.06), 0.68, 0.05, 0.6, 0.3, 0.9), thump(near(r, 33), 0.3, 1, 0.85), knock(110, 0.13, 0.9, 0.85), ...clank(near(r, 170), 0.6, r, 0.86, 0.1), ...clank(near(r, 230), 0.4, r, 1.02, 0.08), grit(1500, 0.3, 0.3, 0.88), tail(380, 0.55, 0.5, 0.86)] }) },
  shieldUp: { group: "Enemies", about: "An energy shield forms", make: () => ({ level: -20, layers: [current(49, 0.8, 0.6, 0.15, 0.25, 0, 1000), bowed(98, 0.6, 0.6, 0.2, 0.4, 0, 1200), air(240, 900, 0.9, 0.5), thump(48, 0.12, 0.7, 0.6)] }) },
  hexUp: { group: "Enemies", takes: 3, about: "Knight raises its shield: horns, and plates that lock one by one", make: (r) => ({ level: -17, squash: 0.25, layers: [...horn(near(r, 69.3), 0.3, 0.12, 0.12, 0.8), ...[0, 0.11, 0.2, 0.28, 0.34, 0.39].flatMap((at) => [knock(near(r, 420, 0.15), 0.025, 0.6, at), click(near(r, 2300, 0.1), 0.4, at)]), thump(near(r, 52), 0.14, 1, 0.45), knock(180, 0.07, 0.8, 0.45), current(near(r, 61.7), 0.6, 0.35, 0.12, 0.22, 0.08, 1500), bowed(near(r, 123.5, 0.01), 0.35, 0.1, 0.1, 0.4, 0.43, 1500)] }) },
  hexUpStalker: { group: "Enemies", takes: 3, about: "Stalker raises its shield: a whisper, and thin plates of glass", make: (r) => ({ level: -20, layers: [...whisper(1200, 3000, 0.45, 0.8), ...[0.05, 0.14, 0.22, 0.29, 0.35, 0.4, 0.45].flatMap((at, i): Layer[] => [{ modes: [[near(r, 1480 + i * 130, 0.03), 1, 0.05], [near(r, 3500 + i * 200, 0.03), 0.4, 0.03]], gain: 0.4, at, d: 0.05, wide: true }, click(3800, 0.25, at)]), bowed(466, 0.4, 0.06, 0.08, 0.2, 0.43, 2600)] }) },
  hexUpSentry: { group: "Boss", about: "The Sentry raises its shield: bells, one over another", make: (r) => ({ level: -15, squash: 0.25, layers: [...[0, 0.24, 0.45, 0.63].flatMap((at, i) => toll(98 * [1, 1.189, 1.414, 1.682][i], 0.5, 0.12, at)), ...toll(near(r, 98, 0.005), 1, 0.5, 0.8), current(49, 0.6, 0.65, 0.2, 0.35, 0.15, 1400)] }) },
  hexHit: { group: "Enemies", takes: 6, about: "A hexagonal shield swallows your grenade or arm blast: dense and dead, so you know it did nothing", make: (r) => ({ level: -22, layers: [knock(near(r, 190, 0.08), 0.045, 1, 0, 2.2), thump(near(r, 92), 0.04, 0.8), { noise: "white", gain: 0.4, a: 0.001, d: 0.03, wide: true, rough: [120, 0.8], filter: ["band", near(r, 1500, 0.1), 0.8] }] }) },
  hexBreak: { group: "Enemies", takes: 3, about: "A hexagonal shield shatters: the plates fall away", make: (r) => ({ level: -12.5, drive: 1.7, squash: 0.45, slaps: [[0.11, 0.2, 1400]], layers: [{ pulse: 0.004, noise: "white", gain: 1, a: 0.0003, d: 0.06, wide: true, drive: 3, filter: ["low", drop(11000, 800, 0.05)] }, thump(near(r, 46), 0.18, 0.9), ...[0.04, 0.11, 0.17, 0.26, 0.38].flatMap((at) => clank(near(r, 720, 0.3), 0.3, r, near(r, at, 0.2), 0.03)), grit(near(r, 3400), 0.25, 0.5, 0.02), current(61.7, 0.4, 0.002, 0.06, 0.18, 0, 1500)] }) },
  needleAim: { group: "Enemies", takes: 3, about: "Needles unfold with a dry rattle, about to stream at you", make: (r) => ({ level: -24, layers: [...chitter(r, 1500, 6, 0.045, 0.8), { noise: "white", gain: 0.5, a: 0.3, d: 0.03, wide: true, rough: [90, 0.6], filter: ["band", glide(1400, 3200, 0.32), 1] }] }) },
  needleShot: { group: "Enemies", takes: 8, about: "One homing needle of a stream: thin and sharp, hissing past", make: (r) => ({ level: -23, drive: 1.2, layers: [...spit(r, { from: 940, to: 1180, time: 0.018, hang: 0.012, throat: 1400, buzz: 260, tear: 0.4 }), { noise: "white", gain: 0.7, at: 0.006, a: 0.014, h: 0.02, d: near(r, 0.045, 0.25), wide: true, rough: [150, 0.6], filter: ["band", glide(near(r, 2600, 0.1), 5200, 0.07), 1.4] }] }) },
  hexReady: { group: "Enemies", about: "A hexagonal shield can be raised again: a warning", make: () => ({ level: -25, layers: [current(61.7, 0.9, 0.3, 0.06, 0.1, 0, 1300), knock(300, 0.03, 0.8, 0.34), knock(360, 0.03, 0.8, 0.43)] }) },
  hexLoop: { group: "Enemies", about: "Hexagonal shield hum (repeats)", make: () => ({ level: -34, loop: 3, layers: [{ wave: "reese", morph: cycles(0.5, 0.4, 1, 3), pitch: 61.7, unison: 4, spread: 14, gain: 1, d: 1, wide: true, am: [6, 0.45], filter: ["low", cycles(620, 140, 2, 3), 1] }, { noise: "pink", gain: 0.4, d: 1, wide: true, rough: [40, 0.8], filter: ["band", 1700, 0.7] }] }) },
  backup: { group: "Enemies", about: "Backup arrives: a horn from the city, then something heavy comes down", make: () => ({ level: -13, drive: 1.6, squash: 0.4, slaps: [[0.28, 0.35, 800], [0.61, 0.25, 520]], layers: [voice(55, 0.97, 0.12, 0.6, 0.25, 1), voice(82.4, 0.97, 0.16, 0.55, 0.25, 0.7), bowed(110, 0.4, 0.2, 0.5, 0.3, 0, 1200), { noise: "pink", gain: 0.5, at: 0.6, a: 0.7, d: 0.05, wide: true, rough: [30, 0.6], filter: ["low", glide(200, 1500, 0.7)] }, thump(35, 0.4, 1, 1.35), knock(120, 0.1, 0.8, 1.35)] }) },
  fuse: { group: "Enemies", about: "About to explode: get away (1 s)", make: () => ({ level: -17, squash: 0.3, layers: [current(55, 1, 0.5, 0.48, 0.012, 0, 2200), { noise: "white", gain: 0.7, a: 0.9, h: 0.08, d: 0.012, wide: true, rough: [60, 0.7], filter: ["low", glide(300, 4500, 1), 0.8] }, ...[0, 0.3, 0.54, 0.73, 0.87].map((at) => thump(62, 0.05, 0.7, at))] }) },

  // ---------- Boss ----------
  bossIntro: { group: "Boss", about: "The Sentry wakes up", make: () => ({ level: -10.5, drive: 1.7, squash: 0.45, layers: [thump(29, 0.7, 1), knock(80, 0.2, 0.7), voice(41, 0.92, 0.7, 1.3, 0.6, 1, 0.3), voice(61.7, 0.94, 1, 1, 0.6, 0.6, 0.3), bowed(82.4, 0.5, 1.2, 0.8, 0.8, 0.2, 1100), bowed(87.3, 0.45, 1.4, 0.7, 0.8, 0.2, 1100), { noise: "pink", gain: 0.6, a: 1.8, h: 0.3, d: 0.4, wide: true, rough: [14, 0.7], filter: ["low", glide(90, 700, 2.2)] }, thump(31, 0.6, 1, 2.2)] }) },
  bossPhase: { group: "Boss", about: "The Sentry changes phase", make: () => ({ level: -10, drive: 1.9, squash: 0.5, slaps: [[0.18, 0.2, 700]], layers: [{ pulse: 0.012, noise: "white", gain: 0.9, a: 0.0005, d: 0.2, wide: true, drive: 3, filter: ["low", drop(5000, 200, 0.12)] }, thump(30, 0.5, 1), voice(49, 0.8, 0.12, 0.8, 0.5, 1, 0.1), voice(73.4, 0.78, 0.2, 0.6, 0.5, 0.6, 0.1), tail(360, 0.8, 0.5)] }) },
  bossAim: { group: "Boss", takes: 3, about: "The Sentry charges: a choir of metal swells", make: (r) => ({ level: -18, squash: 0.25, layers: [...toll(near(r, 98, 0.01), 1, 0.05, 0, 0.6), current(near(r, 49), 0.7, 0.6, 0.1, 0.04, 0, 1500), { noise: "pink", gain: 0.4, a: 0.68, d: 0.04, wide: true, rough: [34, 0.7], filter: ["band", glide(500, 2200, 0.7), 0.8] }] }) },
  bossShot: { group: "Boss", takes: 5, about: "The Sentry fires: a great bell struck and torn", make: (r) => ({ level: -14, drive: 1.6, squash: 0.35, slaps: [[0.13, 0.22, 1500]], layers: [...toll(near(r, 147, 0.02), 1, 0.13), ...spit(r, { from: 147, to: 208, time: 0.07, hang: 0.08, throat: 294, buzz: 76, tear: 0.8 })] }) },
  bossMortar: { group: "Boss", takes: 5, about: "The Sentry launches a shell from a blade", make: (r) => ({ level: -16, drive: 1.4, squash: 0.3, layers: [...toll(near(r, 110, 0.02), 0.8, 0.1), ...spit(r, { from: 98, to: 196, time: 0.12, hang: 0.06, throat: 165, buzz: 44, tear: 0.5 }), air(500, 1100, 0.3, 0.6, 0.06)] }) },
  bossBeamLoop: { group: "Boss", about: "Sweeping beam (repeats)", make: () => ({ level: -18, loop: 2.4, layers: [{ wave: "reese", noise: "white", morph: cycles(0.5, 0.45, 2, 2.4), pitch: 55, unison: 4, spread: 36, gain: 1, d: 1, wide: true, drive: 2.5, rough: [50, 0.5], filter: ["low", cycles(1500, 400, 1, 2.4), 0.8] }, { noise: "pink", gain: 0.6, d: 1, wide: true, rough: [28, 0.6], filter: ["low", 160] }] }) },
  bossStunned: { group: "Boss", about: "The Sentry is stunned: attack now", make: (r) => ({ level: -15, squash: 0.4, drive: 1.4, layers: [thump(36, 0.35, 1), voice(55, 0.6, 0.05, 0.7, 0.4, 1), { noise: "white", gain: 0.5, a: 0.01, h: 0.6, d: 0.25, wide: true, rough: [40, 0.97], filter: ["band", 1700, 0.5] }, ...clank(near(r, 180), 0.4, r, 0.12, 0.09), ...clank(near(r, 220), 0.35, r, 0.46, 0.08)] }) },
  bossDeath: { group: "Boss", about: "The Sentry is destroyed", make: (r) => ({ level: -8, drive: 2.2, squash: 0.6, slaps: [[0.2, 0.25, 700], [0.48, 0.18, 450]], layers: [voice(46, 0.6, 0.1, 1.5, 0.4, 0.8), ...[0, 0.42, 0.75, 1.15].flatMap((at, i): Layer[] => [{ pulse: 0.006, noise: "white", gain: 0.35 + i * 0.08, at, a: 0.0005, d: 0.13, wide: true, drive: 3, filter: ["low", drop(5000, 260, 0.09)] }, thump(near(r, 42), 0.2, 0.5 + i * 0.08, at)]), { pulse: 0.018, noise: "white", gain: 1, at: 1.9, a: 0.0005, d: 0.35, wide: true, drive: 4, filter: ["low", drop(8000, 130, 0.25)] }, thump(27, 0.8, 1, 1.9), { noise: "pink", gain: 0.9, at: 1.92, a: 0.05, h: 0.3, d: 0.7, wide: true, drive: 3, rough: [16, 0.75], filter: ["low", drop(900, 110, 0.7)] }, grit(1700, 0.9, 0.35, 2, 0.2), bowed(73.4, 0.35, 0.5, 0.6, 1.4, 2, 900)] }) },

  // ---------- Places ----------
  fieldLoop: { group: "Places", about: "Landing field: wind moving through the grass", make: () => ({ level: -31, loop: 16, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, am: [3 / 16, 0.55], filter: ["band", cycles(330, 130, 2, 16), 0.5] }, { noise: "white", gain: 0.2, d: 1, wide: true, rough: [6, 0.7], am: [2 / 16, 0.75], filter: ["band", cycles(3000, 700, 3, 16, 2), 0.6] }, { noise: "pink", gain: 0.5, d: 1, wide: true, filter: ["low", 110] }] }) },
  underLoop: { group: "Places", about: "The under areas: still air, and something large humming behind the walls", make: () => ({ level: -31, loop: 16, layers: [{ wave: "reese", morph: cycles(0.5, 0.45, 1, 16), pitch: 36.7, unison: 4, spread: 12, gain: 0.8, d: 1, wide: true, am: [2 / 16, 0.5], filter: ["low", cycles(170, 60, 2, 16), 0.8] }, { noise: "pink", gain: 0.9, d: 1, wide: true, am: [3 / 16, 0.35], filter: ["low", 210] }, { noise: "pink", gain: 0.22, d: 1, wide: true, am: [1 / 16, 0.7], filter: ["band", 950, 0.9], comb: { hz: 73, feedback: 0.7 } }] }) },
  spireLoop: { group: "Places", about: "The alien city around the spire: air between towers and distant machinery", make: () => ({ level: -31, loop: 16, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, am: [3 / 16, 0.45], filter: ["band", cycles(260, 90, 3, 16), 0.6] }, { wave: "reese", morph: cycles(0.5, 0.45, 1, 16), pitch: 41.2, unison: 4, spread: 14, gain: 0.55, d: 1, wide: true, filter: ["low", cycles(230, 80, 2, 16), 0.9] }, { noise: "pink", gain: 0.4, d: 1, wide: true, am: [18 / 16, 0.8], filter: ["band", 480, 1] }] }) },
  summitLoop: { group: "Places", about: "Glass arena at the top: thin, high wind", make: () => ({ level: -31, loop: 16, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, am: [5 / 16, 0.45], filter: ["band", cycles(560, 190, 3, 16), 0.9] }, { noise: "white", gain: 0.16, d: 1, wide: true, am: [3 / 16, 0.8], filter: ["band", cycles(2300, 500, 2, 16), 1.6] }, { noise: "pink", gain: 0.5, d: 1, wide: true, filter: ["low", 130] }] }) },
  rotorLoop: { group: "Places", about: "A large rotating machine, heard as you come near (repeats)", make: () => ({ level: -29, loop: 6, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, am: [4 / 6, 0.85], filter: ["low", cycles(420, 160, 4, 6), 0.7] }, { wave: "reese", morph: cycles(0.5, 0.4, 2, 6), pitch: 49, unison: 4, spread: 18, gain: 0.7, d: 1, wide: true, am: [4 / 6, 0.4], filter: ["low", 300] }, { noise: "pink", gain: 0.4, d: 1, wide: true, am: [24, 0.7], rough: [8, 0.5], filter: ["band", 780, 1.2] }] }) },
  machineLoop: { group: "Places", about: "A small, fast machine, heard as you come near (repeats)", make: () => ({ level: -32, loop: 4, layers: [{ noise: "pink", gain: 1, d: 1, wide: true, am: [16, 0.6], filter: ["band", 520, 1] }, { wave: "reese", morph: cycles(0.4, 0.3, 2, 4), pitch: 98, unison: 3, spread: 12, gain: 0.45, d: 1, wide: true, am: [16, 0.3], filter: ["low", 520] }, { noise: "dust", gain: 0.25, d: 1, wide: true, rough: [14, 0.8], filter: ["band", 2100, 0.8] }] }) },
  gust: { group: "Places", takes: 4, about: "A gust passes", make: (r) => ({ level: -29, layers: [{ noise: "pink", gain: 1, a: near(r, 1.3, 0.2), h: 0.3, d: 0.6, wide: true, rough: [7, 0.5], filter: ["band", wobble(near(r, 420, 0.2), 130, 0.35, r() * 6), 0.6] }, { noise: "white", gain: 0.2, a: 1.4, h: 0.2, d: 0.5, wide: true, rough: [12, 0.8], filter: ["band", near(r, 3000, 0.15), 0.7] }] }) },
  creature: { group: "Places", takes: 6, about: "Something alive, far off in the field", make: (r) => { const hz = near(r, 235, 0.25), n = 2 + Math.floor(r() * 3); return { level: -34, slaps: [[0.21, 0.4, 1200], [0.47, 0.25, 800]], layers: Array.from({ length: n }, (_, i): Layer => ({ wave: "fold", noise: "pink", morph: 0.1, pitch: (t) => hz * (1 + 0.1 * Math.sin(Math.min(1, t / 0.4) * Math.PI)) * (1 + 0.012 * Math.sin(t * 43)), gain: 0.9 - i * 0.2, at: i * near(r, 0.62, 0.2), a: 0.12, h: 0.12, d: 0.09, rough: [34, 0.6], filter: ["band", hz * 2.2, 1.1] })) }; } },
  insects: { group: "Places", takes: 4, about: "Insects in the grass", make: (r) => ({ level: -37, layers: [{ noise: "white", gain: 1, a: 0.5, h: near(r, 0.9, 0.3), d: 0.35, wide: true, am: [near(r, 21, 0.2), 0.9], filter: ["band", near(r, 4300, 0.12), 5] }] }) },
  drip: { group: "Places", takes: 5, about: "Water falls somewhere in the dark", make: (r) => ({ level: -34, slaps: [[0.13, 0.5, 2000], [0.29, 0.35, 1400], [0.5, 0.22, 900]], layers: [{ modes: [[near(r, 880, 0.25), 1, 0.018], [near(r, 1310, 0.25), 0.4, 0.012]], gain: 1, d: 0.02 }, knock(near(r, 420, 0.2), 0.012, 0.4)] }) },
  farGroan: { group: "Places", takes: 5, about: "The structure shifts, far away", make: (r) => ({ level: -30, slaps: [[0.3, 0.4, 500], [0.7, 0.28, 380]], layers: [bowed(near(r, 58, 0.2), 0.9, 0.7, 0.4, 0.7, 0, 600), { noise: "pink", gain: 0.6, a: 0.5, h: 0.3, d: 0.5, wide: true, rough: [22, 0.9], filter: ["band", near(r, 190, 0.2), 1.6] }, thump(near(r, 40), 0.25, 0.6, near(r, 0.5, 0.4))] }) },
  farMachine: { group: "Places", takes: 4, about: "A distant machine turns over", make: (r) => ({ level: -31, slaps: [[0.26, 0.4, 600], [0.55, 0.25, 420]], layers: [servo(near(r, 60, 0.2), 80, 1.4, 1), thump(near(r, 46), 0.18, 0.9, 1.35), ...clank(near(r, 190, 0.2), 0.6, r, 1.36, 0.09)] }) },

  // ---------- World ----------
  pickup: { group: "World", takes: 3, about: "Ammo picked up", make: (r) => ({ level: -24, layers: [...steel(near(r, 700), 0.8, r, 0, 0.015), ...steel(near(r, 860), 0.7, r, 0.075, 0.015), bowed(146.8, 0.3, 0.05, 0.04, 0.15, 0.04, 1300)] }) },
  dropPrimary: { group: "World", takes: 4, about: "A small grey box of primary ammo lands", make: (r) => ({ level: -26, layers: [0, near(r, 0.13, 0.1), near(r, 0.21, 0.1)].flatMap((at, i): Layer[] => [...steel(near(r, 760, 0.08), 0.8 - i * 0.28, r, at, 0.018)]) }) },
  dropSecondary: { group: "World", takes: 4, about: "A small green box of secondary ammo lands: thicker, with shells inside", make: (r) => ({ level: -24, layers: [...[0, near(r, 0.15, 0.1)].flatMap((at, i): Layer[] => [...steel(near(r, 520, 0.08), 0.8 - i * 0.35, r, at, 0.028)]), ...[0.05, 0.09, 0.19, 0.24].flatMap((at) => steel(near(r, 1150, 0.12), 0.2, r, near(r, at, 0.15), 0.01))] }) },
  dropHeavy: { group: "World", takes: 3, about: "A small purple box of heavy ammo lands: dense, with a charge inside", make: (r) => ({ level: -20, squash: 0.2, layers: [...steel(near(r, 330), 0.7, r, 0, 0.05), ...steel(near(r, 330), 0.3, r, 0.19, 0.04), current(65, 0.4, 0.1, 0.15, 0.3, 0.05, 1200), bowed(130.8, 0.3, 0.15, 0.1, 0.4, 0.05, 1300)] }) },
  dropRegen: { group: "World", takes: 3, about: "A regen orb is left behind: it settles softly and starts to glow", make: (r) => ({ level: -23, layers: [thump(near(r, 74), 0.06, 0.8), knock(near(r, 240), 0.03, 0.6), bowed(near(r, 146.8, 0.005), 0.7, 0.2, 0.15, 0.4, 0, 1300), bowed(near(r, 220, 0.005), 0.45, 0.28, 0.1, 0.4, 0.05, 1500), air(300, 700, 0.5, 0.35)] }) },
  regenLoop: { group: "World", about: "A regen orb waits, heard as you come near (repeats)", make: () => ({ level: -28, loop: 4, layers: [{ wave: "reese", morph: cycles(0.5, 0.4, 1, 4), pitch: 146.8, unison: 4, spread: 9, gain: 0.8, d: 1, wide: true, am: [0.5, 0.6], filter: ["low", cycles(700, 220, 2, 4), 0.8] }, { noise: "pink", gain: 0.3, d: 1, wide: true, am: [0.5, 0.7], filter: ["band", 1000, 0.8] }] }) },
  regenOrb: { group: "World", about: "You take a regen orb: warmth floods in, health and shield are full", make: () => ({ level: -17, squash: 0.25, layers: [thump(52, 0.14, 1), { noise: "pink", gain: 0.7, a: 0.05, h: 0.08, d: 0.2, wide: true, filter: ["low", drop(3200, 500, 0.25)] }, current(73.4, 0.5, 0.03, 0.15, 0.3, 0, 1300), bowed(146.8, 0.6, 0.08, 0.25, 0.6, 0.02, 1500), bowed(220, 0.5, 0.12, 0.25, 0.6, 0.05, 1700), bowed(370, 0.25, 0.2, 0.2, 0.6, 0.1, 1900), knock(200, 0.04, 0.5, 0.3)] }) },
  pickSecondary: { group: "World", takes: 3, about: "Secondary ammo picked up", make: (r) => ({ level: -23, layers: [...[0, 0.06, 0.115].flatMap((at) => steel(near(r, 560, 0.08), 0.7, r, at, 0.02)), bowed(110, 0.35, 0.05, 0.05, 0.18, 0.04, 1300)] }) },
  pickHeavy: { group: "World", takes: 3, about: "Heavy ammo picked up: a weight locks in and hums", make: (r) => ({ level: -19, squash: 0.2, layers: [...steel(near(r, 350), 0.8, r, 0, 0.03), ...steel(near(r, 290), 0.9, r, 0.07, 0.05), current(55, 0.5, 0.08, 0.12, 0.25, 0.08, 1200), bowed(110, 0.4, 0.1, 0.1, 0.4, 0.08, 1300), bowed(164.8, 0.25, 0.14, 0.1, 0.4, 0.08, 1500)] }) },
  door: { group: "World", takes: 2, about: "A door opens", make: (r) => ({ level: -18, squash: 0.25, layers: [...clank(180, 0.7, r, 0, 0.08), thump(44, 0.12, 0.8), { noise: "pink", gain: 0.8, at: 0.08, a: 0.25, h: 0.6, d: 0.08, wide: true, drive: 2, rough: [32, 0.6], filter: ["low", 340] }, servo(70, 80, 0.9, 0.5, 0.08), { noise: "white", gain: 0.25, at: 0.05, a: 0.04, d: 0.25, wide: true, filter: ["band", 1900, 0.5] }, thump(36, 0.2, 1, 1.02), ...clank(210, 0.6, r, 1.02, 0.08)] }) },
  checkpoint: { group: "World", about: "Checkpoint reached", make: () => ({ level: -23, layers: [bowed(146.8, 0.8, 0.25, 0.3, 0.7, 0, 1300), bowed(220, 0.6, 0.35, 0.3, 0.7, 0, 1500), bowed(329.6, 0.3, 0.5, 0.2, 0.7, 0, 1600), thump(55, 0.15, 0.6)] }) },
  objective: { group: "World", about: "New objective", make: () => ({ level: -26, layers: [thump(62, 0.09, 0.8), bowed(146.8, 0.7, 0.1, 0.1, 0.4, 0, 1200), bowed(196, 0.4, 0.16, 0.1, 0.4, 0, 1300)] }) },
  wave: { group: "World", about: "A fight begins", make: () => ({ level: -15, drive: 1.5, squash: 0.35, layers: [thump(33, 0.5, 1), knock(95, 0.14, 0.8), voice(55, 0.94, 0.15, 0.6, 0.4, 0.7), bowed(73.4, 0.5, 0.15, 0.5, 0.6, 0, 900), bowed(77.8, 0.4, 0.2, 0.4, 0.6, 0, 900)] }) },
  cleared: { group: "World", about: "The fight is over", make: () => ({ level: -21, layers: [bowed(98, 0.8, 0.4, 0.4, 1, 0, 1100), bowed(146.8, 0.6, 0.5, 0.4, 1, 0, 1300), bowed(246.9, 0.3, 0.7, 0.3, 1, 0, 1400), thump(41, 0.3, 0.7), air(700, 260, 1.2, 0.3)] }) },
  won: { group: "World", about: "Mission won", make: () => ({ level: -16, layers: [thump(36.7, 0.6, 0.9), bowed(73.4, 0.8, 0.5, 1.4, 1.2, 0, 900), bowed(146.8, 0.7, 0.8, 1.2, 1.2, 0, 1300), bowed(220, 0.55, 1.1, 1, 1.2, 0, 1600), bowed(370, 0.35, 1.5, 0.7, 1.2, 0, 1900), { noise: "pink", gain: 0.3, a: 1.4, h: 0.4, d: 0.8, wide: true, filter: ["band", 900, 0.6] }] }) },
  lost: { group: "World", about: "You fall", make: () => ({ level: -15, drive: 1.4, squash: 0.3, layers: [thump(34, 0.5, 1), { noise: "pink", gain: 0.6, a: 0.01, h: 0.1, d: 0.5, wide: true, filter: ["low", drop(1800, 140, 0.4)] }, bowed(77.8, 0.7, 0.1, 0.6, 1, 0, 800), bowed(82.4, 0.6, 0.2, 0.6, 1, 0, 800)] }) },
  orb: { group: "World", about: "The revive orb comes out and opens, flies to the start of the area, then gathers light, ending as you return", make: (r) => ({ level: -19, squash: 0.2, layers: [
    air(260, 620, 0.5, 0.5), ...[0.45, 0.57, 0.68, 0.82].map((at, i) => knock(near(r, 300 + i * 40, 0.08), 0.03, 0.6, at)),
    bowed(110, 0.7, 2.4, 1.25, 0.05, 0, 1100), bowed(164.8, 0.45, 2, 0.9, 0.05, 0.8, 1500),
    thump(62, 0.08, 0.7, 1.5), { noise: "pink", gain: 0.9, at: 1.5, a: 1.5, h: 0.25, d: 0.09, wide: true, rough: [16, 0.4], filter: ["band", glide(300, 1300, 1.8), 0.7] },
    knock(260, 0.04, 0.7, 3.4), current(55, 0.6, 0.25, 0.03, 0.02, 3.4, 1500), { noise: "white", gain: 0.6, at: 3.4, a: 0.27, h: 0.03, d: 0.03, wide: true, rough: [60, 0.6], filter: ["low", glide(400, 4200, 0.3), 0.7] }] }) },
  orbHome: { group: "World", about: "The orb closes and returns to your arm", make: (r) => ({ level: -27, layers: [air(600, 300, 0.25, 0.7), ...clank(near(r, 460), 0.7, r, 0.16, 0.025), thump(80, 0.05, 0.6, 0.16)] }) },
  orbLoop: { group: "World", about: "The revive orb waits (repeats)", make: () => ({ level: -26, loop: 4, layers: [{ wave: "reese", morph: cycles(0.5, 0.45, 1, 4), pitch: 110, unison: 4, spread: 10, gain: 0.8, d: 1, wide: true, am: [0.5, 0.6], filter: ["low", cycles(520, 200, 2, 4), 0.8] }, { noise: "pink", gain: 0.4, d: 1, wide: true, am: [0.5, 0.8], filter: ["band", 1200, 0.8] }] }) },
  revive: { group: "World", about: "You are back: a flash, your heart, then your armour as you get up", make: (r) => ({ level: -16, squash: 0.3, layers: [thump(46, 0.2, 1), { noise: "white", gain: 0.6, a: 0.002, d: 0.14, wide: true, filter: ["low", drop(6000, 500, 0.12)] }, bowed(146.8, 0.5, 0.05, 0.3, 0.6, 0, 1400), bowed(220, 0.4, 0.1, 0.3, 0.6, 0, 1600), thump(52, 0.08, 0.7, 0.45), thump(48, 0.08, 0.5, 0.64), servo(90, 130, 0.5, 0.35, 0.5), ...clank(near(r, 420), 0.3, r, 0.7, 0.03), knock(200, 0.04, 0.6, 0.88)] }) },
  respawn: { group: "World", about: "Back at the checkpoint", make: () => ({ level: -22, layers: [air(260, 800, 0.9, 0.8), bowed(110, 0.7, 0.5, 0.2, 0.5, 0, 1200), thump(50, 0.14, 0.9, 0.6), knock(200, 0.04, 0.5, 0.6)] }) },

  // ---------- Menu ----------
  uiHover: { group: "Menu", takes: 2, about: "Pointer moves over a button", make: (r) => ({ level: -40, layers: [knock(near(r, 900), 0.006, 1), { noise: "pink", gain: 0.3, a: 0.004, d: 0.012, filter: ["band", 1800, 0.8] }] }) },
  uiClick: { group: "Menu", takes: 2, about: "Button pressed", make: (r) => ({ level: -31, layers: [knock(near(r, 420), 0.012, 1), thump(110, 0.02, 0.6), click(2200, 0.4)] }) },
  uiBack: { group: "Menu", takes: 2, about: "Back or pause", make: (r) => ({ level: -32, layers: [knock(near(r, 260), 0.018, 1), thump(82, 0.03, 0.7)] }) },
  uiEquip: { group: "Menu", takes: 3, about: "Weapon placed in a slot", make: (r) => ({ level: -23, layers: [...clank(near(r, 420), 0.9, r, 0, 0.03), thump(62, 0.07, 0.8), ...clank(near(r, 620), 0.5, r, 0.09, 0.02), air(300, 600, 0.2, 0.3, 0.02)] }) },
  uiBind: { group: "Menu", about: "Key assigned in settings", make: (r) => ({ level: -29, layers: [...clank(780, 0.7, r, 0, 0.01), knock(360, 0.02, 0.8, 0.05)] }) },
  uiDeny: { group: "Menu", about: "Not allowed", make: () => ({ level: -29, layers: [knock(170, 0.03, 1), knock(150, 0.035, 0.9, 0.1)] }) },
  start: { group: "Menu", about: "Mission starts", make: () => ({ level: -15, squash: 0.25, layers: [thump(33, 0.55, 1), knock(100, 0.12, 0.6), air(900, 220, 1.3, 0.5), bowed(73.4, 0.6, 0.3, 0.7, 1, 0, 1000), bowed(110, 0.45, 0.5, 0.6, 1, 0, 1200)] }) },

  // ---------- Drums for the score ----------
  drumLow: { group: "Music", takes: 3, about: "Score: the large drum", make: (r) => ({ level: -16, squash: 0.2, layers: [thump(near(r, 48, 0.03), 0.22, 1), knock(near(r, 150), 0.05, 0.6), { noise: "pink", gain: 0.2, a: 0.002, d: 0.12, wide: true, filter: ["low", 700] }] }) },
  drumMid: { group: "Music", takes: 3, about: "Score: struck wood and skin", make: (r) => ({ level: -18, squash: 0.2, layers: [thump(near(r, 92, 0.03), 0.09, 0.9), knock(near(r, 330), 0.05, 0.9), { noise: "white", gain: 0.25, a: 0.001, d: 0.05, wide: true, filter: ["band", 1700, 0.6] }, tail(900, 0.18, 0.2)] }) },
  drumBig: { group: "Music", about: "Score: the strike that opens a fight", make: () => ({ level: -12, squash: 0.35, drive: 1.3, layers: [thump(36, 0.55, 1), knock(110, 0.12, 0.8), { noise: "white", gain: 0.3, a: 0.003, d: 0.3, wide: true, rough: [30, 0.5], filter: ["low", drop(3000, 400, 0.2)] }, tail(480, 0.8, 0.5)] }) },
  tick: { group: "Music", takes: 4, about: "Score: a dry metal tick", make: (r) => ({ level: -26, layers: [{ noise: "white", gain: 1, a: 0.0006, d: near(r, 0.014, 0.3), filter: ["band", near(r, 5200, 0.1), 0.9] }, click(2600, 0.3)] }) },
  scrape: { group: "Music", takes: 3, about: "Score: metal dragged in the distance", make: (r) => ({ level: -25, slaps: [[0.27, 0.3, 900]], layers: [bowed(near(r, 92, 0.03), 0.6, 0.6, 0.3, 0.6, 0, 1100), { noise: "pink", gain: 0.7, a: 0.7, h: 0.2, d: 0.4, wide: true, rough: [36, 0.9], filter: ["band", near(r, 520, 0.2), 1.6] }] }) },
} satisfies Record<string, Sound>;

export type SoundId = keyof typeof bank;
export const BANK: Record<SoundId, Sound> = bank;
export const SOUND_IDS = Object.keys(bank) as SoundId[];
