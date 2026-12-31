import { loudness } from "../src/sound/synth.ts";
import { RATE } from "../src/sound/wavetable.ts";

// Turns a sound into pictures and numbers. The sound lab of the editor draws them, and `npm run sound` prints them, so that a sound can
// be judged without hearing it: where its weight sits, how sharp it starts, how its tone moves, and each click of a reload by itself.

/** The parts of what can be heard, with the words that people use for them. */
export const BANDS = [
  { name: "sub", from: 20, to: 80, about: "weight you feel" }, { name: "bass", from: 80, to: 250, about: "body" }, { name: "low mid", from: 250, to: 800, about: "knock and wood" },
  { name: "mid", from: 800, to: 2500, about: "metal and voice" }, { name: "presence", from: 2500, to: 6000, about: "click and bite" }, { name: "air", from: 6000, to: 20000, about: "hiss and sparkle" },
] as const;
const SIZE = 2048, HOP = 256;
export const ROWS = 96, LOW = 30, HIGH = 18000;
/** The pitch in the middle of a row of the spectrogram. Row 0 is the lowest. */
export const rowHz = (row: number) => LOW * (HIGH / LOW) ** ((row + 0.5) / ROWS);

/** One hit inside a sound, such as a magazine that locks in. */
export interface Hit { at: number; /** dB against the loudest one. */ level: number; /** Milliseconds to its peak, and until it has fallen by 20 dB. */ rise: number; ring: number; /** Where most of it lies. */ hz: number }

export interface Measured {
  seconds: number;
  /** dB: the loudest 50 ms as the ear hears it, and the highest sample. */
  loud: number;
  peak: number;
  /** One mono mix of it, and its volume every HOP samples in dB. */
  wave: Float32Array;
  volume: Float32Array;
  /** Decibels below the loudest spot, ROWS for each step in time. */
  spectrogram: Float32Array;
  steps: number;
  /** Seconds between two steps. */
  step: number;
  /** The share of the energy in each band over the whole sound, and over time for each step. */
  bands: number[];
  bandsOver: Float32Array[];
  /** The middle of its energy in Hz for each step: how bright it is. */
  bright: Float32Array;
  /** 0 is a pure tone and 1 is plain noise. */
  noise: number;
  /** Clear tones in it, strongest first, with the pitch each starts and ends at. */
  tones: { from: number; to: number; share: number }[];
  hits: Hit[];
  /** Milliseconds from the start to the peak, and from there until it is 20 and 40 dB softer. */
  attack: number;
  fall20: number;
  fall40: number;
  /** 0 is the same on both sides, 1 is unrelated. */
  width: number;
}

const WINDOW = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
        re[j] = re[i] - x; im[j] = im[i] - y;
        re[i] += x; im[i] += y;
      }
    }
  }
}
const db = (power: number) => 10 * Math.log10(Math.max(power, 1e-12));

export function measure(sides: Float32Array[]): Measured {
  const n = sides[0].length, wave = new Float32Array(n);
  for (const s of sides) for (let i = 0; i < n; i++) wave[i] += s[i] / sides.length;
  let ll = 1e-12, rr = 1e-12, lr = 0;
  if (sides[1]) for (let i = 0; i < n; i++) { ll += sides[0][i] ** 2; rr += sides[1][i] ** 2; lr += sides[0][i] * sides[1][i]; }

  const steps = Math.max(1, Math.ceil(n / HOP)), spectrogram = new Float32Array(steps * ROWS), bright = new Float32Array(steps), volume = new Float32Array(steps);
  const bandsOver = BANDS.map(() => new Float32Array(steps)), whole = new Float64Array(SIZE / 2);
  const re = new Float32Array(SIZE), im = new Float32Array(SIZE), power = new Float32Array(SIZE / 2), frames: Float32Array[] = [];
  let top = 1e-12, flat = 0, weight = 0;
  for (let t = 0; t < steps; t++) {
    const mid = t * HOP;
    im.fill(0);
    for (let i = 0; i < SIZE; i++) re[i] = (wave[mid + i - SIZE / 2] ?? 0) * WINDOW[i];
    fft(re, im);
    let sum = 1e-12, moment = 0, logs = 0;
    for (let k = 1; k < SIZE / 2; k++) {
      const p = power[k] = (re[k] ** 2 + im[k] ** 2) / SIZE, hz = (k * RATE) / SIZE;
      whole[k] += p;
      sum += p;
      moment += p * hz;
      logs += Math.log(p + 1e-12);
      const b = BANDS.findIndex((x) => hz >= x.from && hz < x.to);
      if (b >= 0) bandsOver[b][t] += p;
    }
    bright[t] = moment / sum;
    flat += Math.exp(logs / (SIZE / 2)) / (sum / (SIZE / 2)) * sum;
    weight += sum;
    frames.push(power.slice());
    for (let row = 0; row < ROWS; row++) {
      const a = (rowHz(row - 0.5) * SIZE) / RATE, b = (rowHz(row + 0.5) * SIZE) / RATE;
      let best = 0;
      if (b - a < 1) { const c = (a + b) / 2, k = Math.floor(c); best = power[k] + (power[Math.min(k + 1, SIZE / 2 - 1)] - power[k]) * (c - k); }
      else for (let k = Math.floor(a); k <= b && k < SIZE / 2; k++) best = Math.max(best, power[k]);
      spectrogram[t * ROWS + row] = best;
      top = Math.max(top, best);
    }
    let loud = 1e-12;
    for (let i = Math.max(0, mid - HOP / 2); i < Math.min(n, mid + HOP / 2); i++) loud = Math.max(loud, wave[i] ** 2);
    volume[t] = db(loud);
  }
  for (let i = 0; i < spectrogram.length; i++) spectrogram[i] = db(spectrogram[i] / top);
  const all = bandsOver.map((b) => b.reduce((x, y) => x + y, 0)), sum = all.reduce((x, y) => x + y, 1e-12);

  let peak = 0, peakAt = 0;
  for (let i = 0; i < n; i++) if (Math.abs(wave[i]) > peak) { peak = Math.abs(wave[i]); peakAt = i; }
  const env = envelope(wave), start = env.findIndex((v) => v > peak * 0.05), fallTo = (from: number, share: number, high = peak) => {
    for (let i = from; i < env.length; i++) if (env[i] < high * share) return ((i - from) / RATE) * 1000;
    return ((n - from) / RATE) * 1000;
  };
  return {
    seconds: n / RATE, loud: Math.max(...sides.map(loudness)), peak: db(Math.max(...sides.map((s) => s.reduce((m, v) => Math.max(m, v * v), 0)))), wave, volume, spectrogram, steps, step: HOP / RATE,
    bands: all.map((x) => x / sum), bandsOver, bright, noise: Math.min(1, Math.sqrt(flat / weight) * 1.6), tones: tonesIn(whole, frames), hits: hitsIn(env, peak, frames),
    attack: ((peakAt - Math.max(0, start)) / RATE) * 1000, fall20: fallTo(peakAt, 0.1), fall40: fallTo(peakAt, 0.01), width: sides[1] ? Math.max(0, 1 - Math.abs(lr / Math.sqrt(ll * rr))) : 0,
  };
}

/** Follows the peaks at once and lets go in about 4 ms, so that a click stays a click. */
function envelope(wave: Float32Array) {
  const out = new Float32Array(wave.length), fall = Math.exp(-1 / (0.004 * RATE));
  let e = 0;
  for (let i = 0; i < wave.length; i++) out[i] = e = Math.max(Math.abs(wave[i]), e * fall);
  return out;
}

const strongest = (p: ArrayLike<number>, from = 2) => { let best = from; for (let k = from; k < p.length; k++) if (p[k] > p[best]) best = k; return (best * RATE) / SIZE; };

/** Places where the volume jumps. */
function hitsIn(env: Float32Array, peak: number, frames: Float32Array[]): Hit[] {
  const ms = RATE / 1000, back = Math.round(6 * ms), hits: Hit[] = [];
  for (let i = 0; i < env.length; i += 32) {
    const before = env[Math.max(0, i - back)];
    if (env[i] < peak * 0.08 || (i > back && env[i] < before * 2.2)) continue;
    let top = i;
    for (let j = i; j < Math.min(env.length, i + 25 * ms); j++) if (env[j] > env[top]) top = j;
    let end = top;
    while (end < env.length && env[end] > env[top] * 0.1) end++;
    let begin = i;
    while (begin > 0 && env[begin] > env[top] * 0.2 && i - begin < 30 * ms) begin--;
    hits.push({ at: begin / RATE, level: db((env[top] / peak) ** 2), rise: (top - begin) / ms, ring: (end - top) / ms, hz: strongest(frames[Math.min(frames.length - 1, Math.round((top + 300) / HOP))]) });
    i = Math.max(top, i + Math.round(28 * ms));
  }
  return hits.slice(0, 24);
}

/** Narrow peaks that stand well above what is around them. */
function tonesIn(whole: Float64Array, frames: Float32Array[]) {
  const total = whole.reduce((a, b) => a + b, 1e-12), found: { k: number; share: number }[] = [];
  for (let k = 3; k < whole.length - 8; k++) {
    if (whole[k] < whole[k - 1] || whole[k] < whole[k + 1]) continue;
    const wide = Math.max(6, Math.round(k * 0.12));
    let around = 0, count = 0;
    for (let j = Math.max(1, k - wide); j <= Math.min(whole.length - 1, k + wide); j++) if (Math.abs(j - k) > 2) { around += whole[j]; count++; }
    if (whole[k] > (around / count) * 6) found.push({ k, share: (whole[k - 1] + whole[k] + whole[k + 1]) / total });
  }
  found.sort((a, b) => b.share - a.share);
  const kept = found.filter((f, i) => f.share > 0.01 && !found.slice(0, i).some((o) => Math.abs(o.k - f.k) < 3)).slice(0, 5);
  return kept.map(({ k, share }) => {
    // Follow it from frame to frame while it is there.
    const follow = (order: Float32Array[]) => {
      let at = k;
      const top = Math.max(...frames.map((f) => f[k]));
      for (const f of order) { let best = at; for (let j = Math.max(2, at - 4); j <= at + 4; j++) if (f[j] > f[best]) best = j; if (f[best] > top * 0.02) at = best; }
      return (at * RATE) / SIZE;
    };
    const mid = frames.reduce((b, f, i) => (f[k] > frames[b][k] ? i : b), 0);
    return { from: follow(frames.slice(0, mid + 1).reverse()), to: follow(frames.slice(mid)), share };
  });
}

const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v < 10000 ? 1 : 0)} kHz` : `${Math.round(v)} Hz`);
const ms = (v: number) => (v < 10 ? `${v.toFixed(1)} ms` : v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(2)} s`);

/** What stands out, in a few words. */
export function character(m: Measured): string[] {
  const [sub, bass, , , presence, air] = m.bands, out: string[] = [], active = [...m.bright.keys()].filter((i) => m.volume[i] > Math.max(...m.volume) - 30);
  out.push(m.attack < 4 ? "starts sharp" : m.attack < 25 ? "starts quickly" : m.attack < 150 ? "swells" : "swells slowly");
  if (sub + bass > 0.6) out.push(sub > bass ? "very heavy" : "heavy"); else if (sub + bass < 0.15) out.push("thin"); else out.push("balanced weight");
  if (presence + air > 0.35) out.push("bright"); else if (presence + air < 0.03) out.push("dull");
  out.push(m.noise > 0.45 ? "noisy" : m.noise < 0.12 ? "tonal" : "part tone, part noise");
  if (active.length > 6) {
    const third = Math.ceil(active.length / 3), mean = (list: number[]) => list.reduce((s, i) => s + m.bright[i], 0) / list.length, a = mean(active.slice(0, third)), b = mean(active.slice(-third));
    if (b < a * 0.65) out.push("gets darker"); else if (b > a * 1.5) out.push("gets brighter");
  }
  if (m.hits.length > 1) out.push(`${m.hits.length} hits`);
  out.push(m.fall20 < 60 ? "dry" : m.fall20 > 500 ? "long tail" : "short tail");
  if (m.width > 0.5) out.push("wide");
  return out;
}

/** The whole measurement as text. */
export function report(name: string, m: Measured, about = ""): string {
  const bar = (v: number, wide = 24) => "#".repeat(Math.round(v * wide)).padEnd(wide, "."), lines = [
    `SOUND ${name}${about && `: ${about}`}`,
    `Character: ${character(m).join(", ")}`,
    `Length ${m.seconds.toFixed(2)} s, loudness ${m.loud.toFixed(1)} dB, peak ${m.peak.toFixed(1)} dB, ${ms(m.attack)} to its peak, then 20 dB softer after ${ms(m.fall20)} and 40 dB after ${ms(m.fall40)}`,
    `Noise ${Math.round(m.noise * 100)}% (0 is a pure tone), stereo width ${Math.round(m.width * 100)}%`, "Energy:",
    ...BANDS.map((b, i) => `  ${b.name.padEnd(8)} ${String(b.from).padStart(5)}-${String(b.to).padEnd(5)} Hz ${bar(m.bands[i])} ${(m.bands[i] * 100).toFixed(0).padStart(3)}%  ${b.about}`),
  ];
  const ends = [...m.bright.keys()].filter((i) => m.volume[i] > Math.max(...m.volume) - 35), spots = [0, 0.1, 0.25, 0.5, 0.75, 1].map((k) => ends[Math.round(k * (ends.length - 1))] ?? 0);
  lines.push(`Brightness over time: ${spots.map((i) => `${(i * m.step).toFixed(2)} s ${hz(m.bright[i])}`).join(", ")}`);
  lines.push(m.tones.length ? `Tones: ${m.tones.map((t) => `${hz(t.from)}${Math.abs(t.to / t.from - 1) > 0.04 ? ` to ${hz(t.to)}` : ""} (${(t.share * 100).toFixed(0)}%)`).join(", ")}` : "Tones: none stand out");
  if (m.hits.length) lines.push("Hits (start, level, time to peak, ring, main pitch):", ...m.hits.map((h) => `  ${h.at.toFixed(3)} s  ${h.level.toFixed(0).padStart(4)} dB  ${ms(h.rise).padStart(7)}  ${ms(h.ring).padStart(7)}  ${hz(h.hz)}`));
  // A spectrogram in letters: time to the right, pitch up. Each step darker is 12 dB more.
  const wide = 64, high = 14, shades = " .:-=+*#%@";
  lines.push(`Spectrogram (${m.seconds.toFixed(2)} s from left to right, darker is louder):`);
  for (let r = high - 1; r >= 0; r--) {
    const rows = [Math.floor((r * ROWS) / high), Math.floor(((r + 1) * ROWS) / high)];
    let line = "";
    for (let c = 0; c < wide; c++) {
      let best = -120;
      for (let t = Math.floor((c * m.steps) / wide); t < Math.max(Math.floor((c * m.steps) / wide) + 1, ((c + 1) * m.steps) / wide) && t < m.steps; t++) for (let row = rows[0]; row < rows[1]; row++) best = Math.max(best, m.spectrogram[t * ROWS + row]);
      line += shades[Math.max(0, Math.min(9, Math.round(9 + best / 7)))];
    }
    lines.push(`${hz(rowHz((rows[0] + rows[1]) / 2)).padStart(8)} |${line}|`);
  }
  return lines.join("\n");
}

/** How two sounds differ, most important first. */
export function compare(a: Measured, b: Measured): string[] {
  const out: [number, string][] = [], more = (v: number) => (v > 0 ? "more" : "less");
  BANDS.forEach((band, i) => { const d = a.bands[i] - b.bands[i]; if (Math.abs(d) > 0.05) out.push([Math.abs(d) * 3, `${Math.round(Math.abs(d) * 100)}% ${more(d)} ${band.name} (${band.about})`]); });
  const ratio = (x: number, y: number, longer: string, shorter: string) => { const r = Math.log2((x + 1) / (y + 1)); if (Math.abs(r) > 0.4) out.push([Math.abs(r) / 3, `${(2 ** Math.abs(r)).toFixed(1)} times ${r > 0 ? longer : shorter}`]); };
  ratio(a.fall20, b.fall20, "longer tail", "shorter tail");
  ratio(a.attack, b.attack, "slower start", "faster start");
  if (Math.abs(a.loud - b.loud) > 1) out.push([Math.abs(a.loud - b.loud) / 6, `${Math.abs(a.loud - b.loud).toFixed(1)} dB ${a.loud > b.loud ? "louder" : "softer"}`]);
  if (Math.abs(a.noise - b.noise) > 0.1) out.push([Math.abs(a.noise - b.noise), a.noise > b.noise ? "noisier" : "more tonal"]);
  return out.sort((x, y) => y[0] - x[0]).map(([, s]) => s);
}

/** White, through the green of the game, to ink. `level` is in dB below the top. */
export function shade(level: number, floor = -72): [number, number, number] {
  const k = Math.max(0, Math.min(1, 1 - level / floor)) ** 1.3, stops: [number, number, number][] = [[250, 252, 251], [176, 232, 207], [31, 168, 112], [16, 74, 66], [12, 20, 19]];
  const x = k * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  return [0, 1, 2].map((c) => stops[i][c] + (stops[i + 1][c] - stops[i][c]) * f) as [number, number, number];
}
