// Wavetables made from maths. Each table is a row of single-cycle waves that a voice can glide through,
// and each wave is stored once per octave with the harmonics that would alias at that pitch removed.

export const RATE = 44100;
const SIZE = 2048, FRAMES = 12, OCTAVES = 10;
const TAU = Math.PI * 2;

/** x is the place in the cycle (0 to 1), m the place in the table (0 to 1). */
type Shape = (x: number, m: number) => number;

const saw = (x: number) => 2 * (x - Math.floor(x + 0.5));
/** A saw with resonant peaks at chosen harmonics, which the ear hears as a vowel. */
const vowel = (peaks: (m: number) => [harmonic: number, width: number, gain: number][]): Shape => {
  const cache = new Map<number, number[]>();
  return (x, m) => {
    let h = cache.get(m);
    if (!h) {
      const p = peaks(m);
      h = Array.from({ length: 64 }, (_, i) => p.reduce((s, [at, w, g]) => s + g * Math.exp(-(((i + 1 - at) / w) ** 2)), 0.12 / (i + 1)));
      cache.set(m, h);
    }
    let y = 0;
    for (let k = 0; k < h.length; k++) if (h[k] > 0.002) y += h[k] * Math.sin(TAU * (k + 1) * x + k * k * 0.7);
    return y;
  };
};

const SHAPES = {
  /** Pure at 0, folded over itself into bright harmonics at 1. */
  fold: (x, m) => Math.sin((1 + m * 7) * Math.sin(TAU * x)),
  /** Hard sync: a faster wave restarted every cycle. Moving through it gives the classic tearing sweep. */
  sync: (x, m) => Math.sin(TAU * x * (1 + m * 9)) * (1 - x) ** 0.7,
  /** Few, widely spaced harmonics. Clear and brittle. */
  glass: (x, m) => Math.sin(TAU * x) + (0.3 + 0.5 * m) * Math.sin(TAU * 5 * x + 1) + 0.55 * m * Math.sin(TAU * 11 * x + 2) + 0.4 * m * m * Math.sin(TAU * 19 * x) + 0.3 * (1 - m) * Math.sin(TAU * 2 * x),
  /** Frequency modulation inside one cycle, from soft bell to clang. */
  bell: (x, m) => Math.sin(TAU * x + m * 2.6 * Math.sin(TAU * 3 * x)) + 0.35 * Math.sin(TAU * 2 * x + m * 1.5 * Math.sin(TAU * 5 * x)),
  /** A pulse that narrows, for motors and servos. */
  pulse: (x, m) => (x < 0.5 - 0.45 * m ? 1 : -1),
  /** Two saws sliding against each other, for engines and heavy drones. */
  reese: (x, m) => saw(x) + saw(x + 0.05 + m * 0.45) + 0.5 * saw(x * 2 + m),
  /** A sine cut into fewer and fewer steps. */
  bit: (x, m) => { const n = Math.round(16 - 13 * m); return Math.round(Math.sin(TAU * x) * n) / n + 0.35 * m * Math.sign(Math.sin(TAU * 6 * x)); },
  /** The machines' voice: it moves through closed, open and bright vowels. */
  vox: vowel((m) => [[2 + 6 * m, 1.3, 1], [8 + 9 * Math.sin(m * Math.PI), 1.8, 0.7], [22 + 10 * m, 3, 0.35]]),
  /** A saw losing its high harmonics toward 0. */
  saw: (x, m) => { let y = 0; for (let k = 1; k <= 24; k++) y += (Math.sin(TAU * k * x) / k) * Math.exp(-k * (1 - m) * 0.5); return y; },
} satisfies Record<string, Shape>;

export type TableName = keyof typeof SHAPES;

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const wr = Math.cos(TAU / len), wi = -Math.sin(TAU / len);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = i, h = len >> 1; k < i + h; k++) {
        const j = k + h, tr = re[j] * cr - im[j] * ci, ti = re[j] * ci + im[j] * cr;
        re[j] = re[k] - tr; im[j] = im[k] - ti;
        re[k] += tr; im[k] += ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
}

/** frames[octave][frame], each SIZE + 1 long so reading between samples never wraps. */
export type Table = Float32Array[][];
const built = new Map<TableName, Table>();

export function table(name: TableName): Table {
  const old = built.get(name);
  if (old) return old;
  const shape: Shape = SHAPES[name];
  const out: Table = Array.from({ length: OCTAVES }, () => []);
  for (let f = 0; f < FRAMES; f++) {
    const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
    for (let i = 0; i < SIZE; i++) re[i] = shape(i / SIZE, f / (FRAMES - 1));
    fft(re, im);
    let gain = 0;
    for (let o = 0; o < OCTAVES; o++) {
      const top = SIZE >> (o + 1), r = new Float64Array(SIZE), q = new Float64Array(SIZE);
      // Conjugate in, real part out: a forward transform run backward. Harmonic 0 is left out, so there is no offset.
      for (let k = 1; k < top; k++) { r[k] = 2 * re[k]; q[k] = -2 * im[k]; }
      fft(r, q);
      if (o === 0) gain = 1 / r.reduce((p, v) => Math.max(p, Math.abs(v)), 1e-9);
      const wave = new Float32Array(SIZE + 1);
      for (let i = 0; i < SIZE; i++) wave[i] = r[i] * gain;
      wave[SIZE] = wave[0];
      out[o].push(wave);
    }
  }
  built.set(name, out);
  return out;
}

/** Reads one sample. `phase` is 0 to 1, `step` the phase moved per sample, `morph` 0 to 1. */
export function read(t: Table, octave: number, phase: number, morph: number): number {
  const m = (morph < 0 ? 0 : morph > 1 ? 1 : morph) * (FRAMES - 1), f = m | 0, mix = m - f;
  const x = phase * SIZE, i = x | 0, k = x - i;
  const a = t[octave][f], va = a[i] + (a[i + 1] - a[i]) * k;
  if (mix === 0) return va;
  const b = t[octave][f + 1];
  return va + (b[i] + (b[i + 1] - b[i]) * k - va) * mix;
}

/** The stored octave whose harmonics all stay below half the sample rate at this pitch. */
export function octaveFor(step: number): number {
  const o = Math.ceil(Math.log2(Math.max(step * SIZE, 1)));
  return o < 0 ? 0 : o >= OCTAVES ? OCTAVES - 1 : o;
}
