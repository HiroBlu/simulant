import { octaveFor, RATE, read, table, type TableName } from "./wavetable.ts";

// The synthesizer. A recipe is a stack of layers, and rendering one gives plain samples. Nothing here touches
// the browser, so sounds can be made and measured in tests.

/**
 * A fixed value, or one that changes with the seconds since its layer began. Written as a name and its numbers, so that it fits in a file:
 * - drop: falls from `a` toward `b`, fast at first; two thirds of the way after `time`
 * - glide: slides from `a` to `b` in `time`, evenly to the ear
 * - line: goes from `a` to `b` in `time`, evenly in numbers
 * - rise: goes from `a` to `b` in `time`, slowly at first
 * - wobble: swings by `depth` around `mid`, `rate` times a second, starting `phase` into the swing
 * - beat: jumps from `a` by `b` for a moment, `at` seconds into every `length`
 */
export type Curve = number | Shape;
export type Shape = ["drop" | "glide" | "line" | "rise", a: number, b: number, time: number] | ["wobble", mid: number, depth: number, rate: number, phase: number] | ["beat", a: number, b: number, at: number, length: number];
export const curve = (c: Curve): ((t: number) => number) => {
  if (typeof c === "number") return () => c;
  switch (c[0]) {
    case "drop": { const [, a, b, time] = c; return (t) => b + (a - b) * Math.exp(-t / time); }
    case "glide": { const [, a, b, time] = c; return (t) => a * (b / a) ** Math.min(1, t / time); }
    case "line": { const [, a, b, time] = c; return (t) => a + (b - a) * Math.min(1, t / time); }
    case "rise": { const [, a, b, time] = c; return (t) => a + (b - a) * Math.min(1, t / time) ** 2; }
    case "wobble": { const [, mid, depth, rate, phase] = c; return (t) => mid + depth * Math.sin(2 * Math.PI * rate * t + phase); }
    case "beat": { const [, a, b, at, length] = c; return (t) => a + b * Math.exp(-(((t % length) - at) ** 2) / 0.0028); }
  }
};
/** One ringing frequency of a struck object. */
export type Mode = [hz: number, gain: number, decay: number];

export interface Layer {
  /** What it adds to the sound, for whoever edits it. */
  name?: string;
  /** What makes the sound: a wavetable, noise, or a struck object. */
  wave?: TableName;
  noise?: "white" | "pink" | "dust";
  modes?: Mode[];
  /** The pressure wave of an explosion, this many seconds long: a hard push, then a longer pull. */
  pulse?: number;
  /** Loudest point of this layer against the others, measured after its filter. */
  gain: number;
  /** Start, fade-in, hold and fade-out time. After the hold it falls to a third every `d` seconds. */
  at?: number; a?: number; h?: number; d: number;
  pitch?: Curve;
  /** Place in the wavetable, 0 to 1. */
  morph?: Curve;
  unison?: number;
  /** Width of the unison voices in cents. */
  spread?: number;
  fm?: { ratio: number; depth: Curve };
  /** Volume wobble: rate and depth. */
  am?: [hz: Curve, depth: number];
  /** Irregular flutter: how many times a second, and how deep. It makes noise crackle and rumble. */
  rough?: [hz: number, depth: number];
  /** Different on the left and right, so it surrounds you. */
  wide?: boolean;
  drive?: number;
  filter?: [type: "low" | "band" | "high", cutoff: Curve, q?: number];
  /** A tuned echo, which gives noise the ring of a tube or barrel. */
  comb?: { hz: Curve; feedback: number; damp?: number };
  /** How much it differs from take to take, as shares: 0.05 is up to 5% higher or lower, later or earlier, louder or softer. */
  vary?: { pitch?: number; time?: number; gain?: number };
}

export interface Recipe {
  layers: Layer[];
  /** Loudness target in dB: the loudest 50 ms, weighted for how the ear hears. */
  level: number;
  drive?: number;
  /** 0 to 1: evens out loud and quiet parts, which makes a sound dense and heavy. */
  squash?: number;
  /** Copies thrown back by distant walls: delay, gain, and how dull they are. */
  slaps?: [seconds: number, gain: number, hz: number][];
  /** Removes rumble below this. */
  low?: number;
  /** Seconds, for a sound that repeats without a seam. */
  loop?: number;
}

/** Another take of a sound: the same layers, each a little different, by as much as its `vary` says. The first take is the recipe itself. */
export function varied(recipe: Recipe, random: Random): Recipe {
  const by = (spread = 0) => 1 + (random() * 2 - 1) * spread;
  const tune = (c: Curve, k: number): Curve => typeof c === "number" ? c * k
    : c[0] === "beat" ? c : c[0] === "wobble" ? ["wobble", c[1] * k, c[2] * k, c[3], c[4]] : [c[0], c[1] * k, c[2] * k, c[3]];
  return {
    ...recipe,
    layers: recipe.layers.map((l) => {
      if (!l.vary) return l;
      const pitch = by(l.vary.pitch), time = by(l.vary.time), out = { ...l, gain: l.gain * by(l.vary.gain) };
      if (l.at) out.at = l.at * time;
      if (l.pitch !== undefined) out.pitch = tune(l.pitch, pitch);
      if (l.modes) out.modes = l.modes.map(([hz, gain, decay]): Mode => [hz * pitch, gain, decay]);
      if (l.filter) out.filter = [l.filter[0], tune(l.filter[1], pitch), ...l.filter.slice(2) as [number?]];
      if (l.comb) out.comb = { ...l.comb, hz: tune(l.comb.hz, pitch) };
      return out;
    }),
  };
}

export type Random = () => number;
export function seeded(seed: number): Random {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Curves are read this many samples apart and smoothed between. */
const BLOCK = 16;

export const layerLength = (l: Layer) => (l.at ?? 0) + (l.a ?? 0.001) + (l.h ?? 0) + l.d * 5.5;

/** Very close to tanh, and several times faster. */
const bend = (x: number) => (x > 4.97 ? 1 : x < -4.97 ? -1 : (x * (135135 + x * x * (17325 + x * x * (378 + x * x)))) / (135135 + x * x * (62370 + x * x * (3150 + 28 * x * x))));

function renderLayer(l: Layer, seconds: number, loop: boolean, random: Random): Float32Array {
  const fixed = { pitch: 220, morph: 0, depth: 0, cutoff: 1000, hz: 200, am: 0 };
  const pitchAt = curve(l.pitch ?? fixed.pitch), morphAt = curve(l.morph ?? fixed.morph), depthAt = curve(l.fm?.depth ?? fixed.depth);
  const cutoffAt = curve(l.filter?.[1] ?? fixed.cutoff), combAt = curve(l.comb?.hz ?? fixed.hz), amAt = curve(l.am?.[0] ?? fixed.am);
  const n = Math.max(1, Math.round((loop ? seconds : Math.min(seconds, layerLength(l) - (l.at ?? 0))) * RATE));
  const out = new Float32Array(n);

  if (l.wave) {
    const t = table(l.wave), voices = l.unison ?? 1, spread = l.spread ?? 14;
    for (let v = 0; v < voices; v++) {
      const cents = voices > 1 ? (v / (voices - 1) - 0.5) * spread : 0;
      const tune = 2 ** (cents / 1200) / RATE;
      let phase = voices > 1 ? random() : 0, mod = 0;
      let step = pitchAt(0) * tune, morph = morphAt(0), depth = depthAt(0);
      for (let i = 0; i < n; i += BLOCK) {
        const time = (i + BLOCK) / RATE;
        const step1 = pitchAt(time) * tune, morph1 = morphAt(time), depth1 = depthAt(time);
        const ds = (step1 - step) / BLOCK, dm = (morph1 - morph) / BLOCK, dd = (depth1 - depth) / BLOCK;
        // FM widens the spectrum, so it borrows a duller octave of the table.
        const octave = octaveFor(Math.max(step, step1) * (1 + (l.fm ? depth * l.fm.ratio : 0)));
        for (let j = i, end = Math.min(n, i + BLOCK); j < end; j++) {
          let p = phase;
          if (l.fm) {
            p += (depth * Math.sin(2 * Math.PI * mod)) / (2 * Math.PI);
            p -= Math.floor(p);
            mod += step * l.fm.ratio;
            mod -= Math.floor(mod);
          }
          out[j] += read(t, octave, p, morph);
          phase += step;
          phase -= Math.floor(phase);
          step += ds; morph += dm; depth += dd;
        }
      }
    }
  }
  if (l.noise) {
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      const w = random() * 2 - 1;
      if (l.noise === "white") out[i] += w;
      else if (l.noise === "dust") out[i] += random() < 0.02 ? w * 2 : w * 0.06;
      else {
        b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0527;
        out[i] += (b0 + b1 + b2 + w * 0.1848) * 0.25;
      }
    }
  }
  if (l.pulse) {
    const push = l.pulse * RATE;
    for (let i = 0, end = Math.min(n, push * 9); i < end; i++) out[i] += (1 - i / push) * Math.exp((-1.1 * i) / push) * 1.6;
  }
  for (const [hz, gain, decay] of l.modes ?? []) {
    if (hz >= RATE / 2) continue;
    // A damped spinning point: cheap, and it can't drift.
    const r = Math.exp(-1 / (decay * RATE)), w = (2 * Math.PI * hz) / RATE;
    let x = 0, y = gain;
    const c = r * Math.cos(w), s = r * Math.sin(w);
    for (let i = 0, end = Math.min(n, decay * 9 * RATE); i < end; i++) { out[i] += x; const nx = x * c + y * s; y = y * c - x * s; x = nx; }
  }

  if (l.drive) for (let i = 0; i < n; i++) out[i] = bend(out[i] * l.drive);

  if (l.filter) {
    const [type, , q = 0.7] = l.filter;
    // Each kind of filter is a different mix of the same three signals.
    const direct = type === "high" ? 1 : 0, first = type === "high" ? -1 / q : type === "band" ? 1 / q : 0, second = type === "low" ? 1 : type === "high" ? -1 : 0;
    let s1 = 0, s2 = 0;
    for (let i = 0; i < n; i += BLOCK) {
      const g = Math.tan(Math.PI * Math.min(0.45, Math.max(10, cutoffAt(i / RATE)) / RATE)), k = 1 / q, a = 1 / (1 + g * (g + k));
      for (let j = i, end = Math.min(n, i + BLOCK); j < end; j++) {
        const v3 = out[j] - s2, v1 = a * (s1 + g * v3), v2 = s2 + g * v1;
        s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
        out[j] = direct * out[j] + first * v1 + second * v2;
      }
    }
  }
  if (l.comb) {
    const { feedback, damp = 0.4 } = l.comb, line = new Float32Array(4096);
    let dull = 0;
    for (let i = 0; i < n; i++) {
      const back = Math.min(4000, RATE / combAt(i / RATE)), from = i - back, k = Math.floor(from), f = from - k;
      const tap = line[k & 4095] * (1 - f) + line[(k + 1) & 4095] * f;
      dull += (tap - dull) * (1 - damp);
      out[i] += dull * feedback;
      line[i & 4095] = out[i];
    }
  }

  const a = (l.a ?? 0.001) * RATE, hold = a + (l.h ?? 0) * RATE, fall = Math.exp(-1 / (l.d * RATE));
  let peak = 1e-9, turn = 0, wave = 1, waveStep = 0;
  let level = 1, goal = 1, until = 0, fade = 1;
  for (let i = 0; i < n; i++) {
    let e = 1;
    if (!loop) {
      if (i < a) e = (i / a) ** 2;
      else if (i >= hold) e = fade *= fall;
      if (n - i < 400) e *= (n - i) / 400;
    }
    if (l.am) {
      if (i % BLOCK === 0) {
        if (!i) wave = 1;
        turn += (amAt(i / RATE) * BLOCK) / RATE;
        waveStep = (1 - l.am[1] * (0.5 - 0.5 * Math.cos(2 * Math.PI * turn)) - wave) / BLOCK;
      }
      e *= wave += waveStep;
    }
    if (l.rough) {
      if (--until <= 0) {
        until = (RATE / l.rough[0]) * (0.3 + 1.4 * random());
        goal = 1 - l.rough[1] * random();
      }
      level += (goal - level) * 0.004;
      e *= level;
    }
    const x = (out[i] *= e), size = x < 0 ? -x : x;
    if (size > peak) peak = size;
  }
  for (let i = 0; i < n; i++) out[i] *= l.gain / peak;
  return out;
}

/** Loudest 50 ms in dB, with the ear's weaker bass and stronger presence range (the K curve used for loudness). */
export function loudness(s: Float32Array): number {
  const stages = [
    [1.5308412300503478, -2.6509799951547297, 1.169079079921587, -1.6636551132560204, 0.7125954280732254],
    [1, -2, 1, -1.9891696736297957, 0.9891990357870394],
  ].map((c) => ({ c, x1: 0, x2: 0, y1: 0, y2: 0 }));
  const window = Math.round(0.05 * RATE), hop = window >> 2, power = new Float64Array(s.length + 1);
  for (let i = 0; i < s.length; i++) {
    let x = s[i];
    for (const q of stages) {
      const y = q.c[0] * x + q.c[1] * q.x1 + q.c[2] * q.x2 - q.c[3] * q.y1 - q.c[4] * q.y2;
      q.x2 = q.x1; q.x1 = x; q.y2 = q.y1; q.y1 = y;
      x = y;
    }
    power[i + 1] = power[i] + x * x;
  }
  let best = 1e-12;
  for (let i = 0; i === 0 || i + window <= s.length; i += hop) best = Math.max(best, power[Math.min(s.length, i + window)] - power[i]);
  return 10 * Math.log10(best / window);
}

const CEILING = 0.94;

/** Fades the overrun into the start, so the end runs straight on into the beginning. */
function seamless(s: Float32Array, n: number) {
  const b = s.length - n, joined = s.slice(0, n);
  for (let i = 0; i < b; i++) joined[i] = s[i] * Math.sin((i / b) * Math.PI / 2) + s[n + i] * Math.cos((i / b) * Math.PI / 2);
  return joined;
}

/** The whole sound at once: one channel, or two when any layer is wide. */
export function render(recipe: Recipe, random: Random): Float32Array[] {
  const work = renderSteps(recipe, random);
  for (;;) { const r = work.next(); if (r.done) return r.value; }
}

/** Makes a sound with a pause after each layer, so a long one can be spread over several frames. */
export function* renderSteps(recipe: Recipe, random: Random): Generator<void, Float32Array[]> {
  const { layers, loop, slaps = [] } = recipe;
  const blend = loop ? Math.min(0.4, loop / 3) : 0;
  const longest = Math.max(...layers.map(layerLength));
  const seconds = loop ? loop + blend : longest + Math.max(0, ...slaps.map((x) => x[0]));
  const stereo = slaps.length > 0 || layers.some((l) => l.wide);
  let mix = Array.from({ length: stereo ? 2 : 1 }, () => new Float32Array(Math.ceil(seconds * RATE)));
  if (loop && stereo) {
    // A repeating sound uses the same layer for both sides, half a turn apart.
    const n = Math.round(loop * RATE), half = n >> 1;
    for (const l of layers) {
      const one = seamless(renderLayer(l, seconds, true, random), n);
      yield;
      for (let i = 0; i < n; i++) { mix[0][i] += one[i]; mix[1][i] += one[l.wide ? (i + half) % n : i]; }
    }
    mix = mix.map((side) => side.slice(0, n));
  } else  for (const l of layers) {
    const from = loop ? 0 : Math.round((l.at ?? 0) * RATE);
    let one: Float32Array | null = null;
    for (const side of mix) {
      if (!one || l.wide) { one = renderLayer(l, seconds, !!loop, random); yield; }
      for (let i = 0; i < one.length && from + i < side.length; i++) side[from + i] += one[i];
    }
  }
  if (recipe.squash) {
    let env = 0, top = 1e-9, g = 1, goal = 1;
    for (const side of mix) for (let i = 0; i < side.length; i++) top = Math.max(top, Math.abs(side[i]));
    const up = 1 - Math.exp(-1 / (0.0015 * RATE)), down = 1 - Math.exp(-1 / (0.09 * RATE));
    const left = mix[0], right = mix[1] ?? left;
    for (let i = 0; i < left.length; i++) {
      const now = Math.max(Math.abs(left[i]), Math.abs(right[i])) / top;
      env += (now - env) * (now > env ? up : down);
      if (i % BLOCK === 0) goal = (env + 0.06) ** -(recipe.squash * 0.7) / top;
      g = i ? g + (goal - g) * 0.12 : goal;
      left[i] *= g;
      if (right !== left) right[i] *= g;
    }
    yield;
  }
  if (recipe.drive) for (const side of mix) for (let i = 0; i < side.length; i++) side[i] = bend(side[i] * recipe.drive);
  if (slaps.length) {
    const dry = mix.map((side) => side.slice());
    slaps.forEach(([delay, gain, hz], k) => mix.forEach((side, c) => {
      // Each echo leans to one side.
      const lean = (k + c) % 2 ? 0.55 : 1, from = Math.round((delay + c * 0.007) * RATE), soft = 1 - Math.exp((-2 * Math.PI * hz) / RATE);
      let y = 0, z = 0;
      for (let i = 0; i + from < side.length; i++) { y += (dry[c][i] - y) * soft; z += (y - z) * soft; side[i + from] += z * gain * lean; }
    }));
    yield;
  }
  if (loop && !stereo) mix = [seamless(mix[0], Math.round(loop * RATE))];
  // Two gentle high-passes remove rumble and any offset from the drive. A loop runs round twice so it stays seamless.
  const r = Math.exp((-2 * Math.PI * (recipe.low ?? 28)) / RATE);
  for (const side of mix) for (let pass = 0; pass < 2; pass++) {
    const src = side.slice();
    let px = loop ? src[src.length - 1] : 0, y = 0;
    for (let turn = loop ? 0 : 1; turn < 2; turn++) for (let i = 0; i < src.length; i++) { y = r * (y + src[i] - px); px = src[i]; side[i] = y; }
  }
  yield;
  const gain = 10 ** ((recipe.level - Math.max(...mix.map(loudness))) / 20);
  for (const side of mix) for (let i = 0; i < side.length; i++) {
    // Round off only what would pass the ceiling, starting at 70% of it.
    const x = side[i] * gain, over = Math.abs(x) - CEILING * 0.7;
    side[i] = over <= 0 ? x : Math.sign(x) * CEILING * (0.7 + 0.3 * Math.tanh(over / (CEILING * 0.3)));
  }
  if (loop) return mix;
  // Drop the silent end.
  let end = mix[0].length;
  while (end > 1 && mix.every((side) => Math.abs(side[end - 1]) < 0.0004)) end--;
  return mix.map((side) => {
    const cut = side.slice(0, Math.min(side.length, end + 64));
    for (let i = 0; i < 64 && i < cut.length; i++) cut[cut.length - 1 - i] *= i / 64;
    return cut;
  });
}
