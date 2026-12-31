import { BANK, SOUND_IDS, everything, ingredients, seedsOf, type Channel, type SoundId } from "./bank.ts";
import { loudness, renderSteps, seeded } from "./synth.ts";
import type { Job } from "./worker.ts";
import { RATE } from "./wavetable.ts";

export interface Place { x: number; y: number; z: number }
export interface PlayOptions {
  /** Where it happens. Without a place it is heard close by, in the middle. */
  at?: Place;
  /** 1 beside you, falling toward 0 with distance. Worked out from `at` when left out. */
  near?: number;
  /** -1 is left and 1 right, for something in the player's own hands. */
  side?: number;
  /** Speed, which moves the pitch with it. */
  rate?: number;
  gain?: number;
  /** Play only the last part, this many seconds long, so that it ends on time. */
  last?: number;
  /** Seconds from now. */
  delay?: number;
}

const CHANNELS: Channel[] = ["ambience", "movement", "weapons", "rest"];
/** The balance between them, in decibels, with every slider in its starting place. */
export const BALANCE: Record<Channel | "music", number> = { music: -1.5, ambience: 3, movement: 0, weapons: -1.5, rest: 0 };
/** Sliders feel even when the gain follows their square. 60% is the level everything is balanced for. */
export const gainOf = (slider: number, balance = 0) => (slider / 0.6) ** 2 * 10 ** (balance / 20);

/** At most this many copies of one sound, and of all sounds, at once. */
const COPIES = 5, VOICES = 40;
/** The echo of a hard-walled hall, made from fading noise. A soft one has no early slaps and swells before it fades. */
export function hall(seconds: number, rate: number, soft = false): AudioBuffer {
  const n = Math.round(seconds * rate), buffer = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: rate });
  for (let c = 0; c < 2; c++) {
    const d = buffer.getChannelData(c), r = seeded(91 + c);
    let dull = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      // High notes die first.
      dull += (r() * 2 - 1 - dull) * (soft ? 0.05 + 0.25 * Math.exp(-t * 1.5) : 0.1 + 0.5 * Math.exp(-t * 5));
      d[i] = dull * Math.exp((-4.6 * t) / seconds) * Math.min(1, t / (soft ? 0.09 : 0.008));
    }
    // A few early slaps from nearby walls.
    for (let k = 0; k < (soft ? 0 : 7); k++) d[Math.round((0.011 + r() * 0.075) * rate)] += (r() < 0.5 ? -1 : 1) * (0.9 - k * 0.1);
  }
  return buffer;
}

/** The mp3 with all recordings, as samples. It opens with a burst, and everything is counted from there, because decoders differ in the silence they add in front. */
export async function tape(url: string): Promise<Float32Array> {
  const text = atob(url.slice(url.indexOf(",") + 1)), bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
  const wave = (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.buffer)).getChannelData(0), first = wave.findIndex((v) => Math.abs(v) > 0.3);
  if (first < 0) throw new Error("The recordings have no burst to count from");
  return wave.slice(first);
}
/** One take of a recording, as loud as its sound asks. */
export function cutFrom(wave: Float32Array, [at, long]: [number, number], level: number): Float32Array {
  const cut = wave.slice(Math.round(at * RATE), Math.round((at + long) * RATE)), gain = 10 ** ((level - loudness(cut)) / 20);
  return cut.map((v) => v * gain);
}

export class Mixer {
  /** Finished sounds, by name and take. */
  readonly takes = new Map<SoundId, AudioBuffer[]>();
  private recorded = new Map<SoundId, AudioBuffer[]>();
  private tape: Float32Array | null = null;
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private hits!: GainNode;
  private bed!: GainNode;
  private echo!: GainNode;
  private volume = 0.6;
  private sliders: Record<Channel, number> = { ambience: 0.6, movement: 0.6, weapons: 0.6, rest: 0.6 };
  private channels = new Map<Channel, { hits: GainNode; bed: GainNode; echo: GainNode }>();
  private ear = { x: 0, y: 0, z: 0, yaw: 0 };
  private hasEar = false;
  private last = new Map<SoundId, { take: number; time: number }>();
  private voices: { id: SoundId; source: AudioBufferSourceNode; out: GainNode; loud: number; end: number }[] = [];
  private loops = new Map<string, { out: GainNode; pan: StereoPannerNode; tone: BiquadFilterNode; source: AudioBufferSourceNode }>();
  private roomy = 1;

  /** `helper` starts worker.ts. Without one, or where the page may not start one, the sounds are made here in small slices. */
  constructor(prepare = true, helper?: () => Worker) {
    if (!prepare || typeof setTimeout !== "function") return;
    if (!helper || typeof Worker === "undefined") { this.prepare(); return; }
    let here = false;
    const doItHere = () => { if (!here) { here = true; this.prepare(); } };
    try {
      const worker = helper();
      const jobs = everything().map(([id, take]): Job => ({ id, take, recipe: BANK[id], seeds: seedsOf(BANK[id], take) }));
      let left = jobs.length;
      worker.onerror = doItHere;
      worker.onmessage = ({ data: [id, n, sides] }: MessageEvent<[SoundId, number, Float32Array[]]>) => {
        this.store(id, n, sides);
        clearTimeout(silent);
        if (--left === 0) worker.terminate();
      };
      worker.postMessage(jobs);
      const silent = setTimeout(doItHere, 4000);
    } catch {
      doItHere();
    }
  }

  /** Makes every sound a little at a time while the menu is showing. */
  private prepare() {
    const queue = everything();
    let job: Generator<void, AudioBuffer> | null = null;
    const work = () => {
      // Take less of each frame once the player is in the game.
      const until = performance.now() + (this.hasEar ? 2 : 5);
      while ((job || queue.length) && performance.now() < until) {
        job ??= this.make(...queue.shift()!);
        if (job.next().done) job = null;
      }
      if (job || queue.length) setTimeout(work, this.hasEar ? 14 : 4);
    };
    setTimeout(work, 200);
  }

  /**
   * Real recordings, all in one mp3 given as a data URL. Each is set to the loudness of the made sound that it replaces.
   * If they can't be read, the made sounds stay.
   */
  async addRecordings(url: string) {
    try {
      this.tape = await tape(url);
      for (const id of SOUND_IDS) this.record(id);
    } catch (error) {
      console.warn("Playing without recordings", error);
    }
  }

  /** Cuts the takes of one sound from the recordings, if it has any there. */
  private record(id: SoundId) {
    const { recorded, level } = BANK[id];
    if (!recorded?.length || !this.tape) return void this.recorded.delete(id);
    this.recorded.set(id, recorded.map((take) => {
      const cut = cutFrom(this.tape!, take, level), buffer = new AudioBuffer({ length: cut.length, numberOfChannels: 1, sampleRate: RATE });
      buffer.getChannelData(0).set(cut);
      return buffer;
    }));
  }

  /** Forgets the finished takes of a sound whose recipe has changed, so that the next one is new. */
  changed(id: SoundId) {
    this.takes.delete(id);
    this.levels.delete(id);
    this.record(id);
  }

  private store(id: SoundId, n: number, sides: Float32Array[]): AudioBuffer {
    let list = this.takes.get(id);
    if (!list) this.takes.set(id, (list = []));
    if (list[n]) return list[n];
    const buffer = new AudioBuffer({ length: sides[0].length, numberOfChannels: sides.length, sampleRate: RATE });
    sides.forEach((side, c) => buffer.getChannelData(c).set(side));
    return (list[n] = buffer);
  }

  /** One take of a sound, made now if it isn't ready. */
  take(id: SoundId, n: number): AudioBuffer {
    const real = this.recorded.get(id);
    if (real) return real[n % real.length];
    const work = this.make(id, n);
    for (;;) { const r = work.next(); if (r.done) return r.value; }
  }

  private *make(id: SoundId, n: number): Generator<void, AudioBuffer> {
    const done = this.takes.get(id)?.[n];
    return done ?? this.store(id, n, yield* renderSteps(...ingredients(id, n)));
  }

  /** Call from a click, because browsers keep audio off until then. A test can pass its own context. */
  start(context?: BaseAudioContext) {
    if (this.ctx) {
      if (this.ctx instanceof AudioContext && this.ctx.state !== "running") void this.ctx.resume();
      return;
    }
    let ctx: BaseAudioContext;
    try {
      ctx = context ?? new AudioContext({ latencyHint: "interactive" });
    } catch {
      return; // play on in silence
    }
    this.master = ctx.createGain();
    this.hits = ctx.createGain();
    this.bed = ctx.createGain();
    this.echo = ctx.createGain();
    for (const c of CHANNELS) {
      const gain = gainOf(this.sliders[c], BALANCE[c]);
      const one = { hits: new GainNode(ctx, { gain }), bed: new GainNode(ctx, { gain }), echo: new GainNode(ctx, { gain }) };
      one.hits.connect(this.hits);
      one.bed.connect(this.bed);
      one.echo.connect(this.echo);
      this.channels.set(c, one);
    }
    this.hits.connect(this.master);
    this.bed.connect(this.master);
    // Holds back pile-ups of loud sounds. Browsers add gain after a compressor, so take that off again.
    const limit = new DynamicsCompressorNode(ctx, { threshold: -9, knee: 4, ratio: 12, attack: 0.002, release: 0.14 });
    const trim = new GainNode(ctx, { gain: 0.68 });
    const soft = new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1, o = Math.abs(x) - 0.75; return o <= 0 ? x : Math.sign(x) * (0.75 + 0.22 * Math.tanh(o / 0.22)); }) });
    this.master.connect(limit).connect(trim).connect(soft).connect(ctx.destination);
    this.ctx = ctx;
    this.setVolume(this.volume);
    try {
      // The echo must be made at the sound card's own rate, often 48000. Browsers refuse any other.
      const room = new ConvolverNode(ctx, { buffer: hall(1.5, ctx.sampleRate) });
      this.echo.connect(room).connect(new GainNode(ctx, { gain: 0.5 })).connect(this.master);
    } catch (error) {
      console.warn("Playing without echo", error);
    }
  }

  get running() { return this.ctx !== null; }
  get context() { return this.ctx; }
  /** Where other players, such as the score, connect. */
  get output(): AudioNode { return this.master; }
  /** Any finished take of a sound, or nothing if it isn't made yet. */
  ready(id: SoundId): AudioBuffer | undefined {
    const list = this.takes.get(id)?.filter(Boolean);
    return list?.[Math.floor(Math.random() * list.length)];
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(gainOf(v), this.ctx.currentTime, 0.02);
  }

  setChannel(name: Channel, v: number) {
    this.sliders[name] = v;
    const one = this.channels.get(name);
    if (one) for (const g of [one.hits, one.bed, one.echo]) g.gain.setTargetAtTime(gainOf(v, BALANCE[name]), this.ctx!.currentTime, 0.02);
  }

  /** Where the player's ears are. `yaw` is the view: 0 looks along -z, and it grows turning left. */
  listen(at: Place, yaw: number) {
    this.ear = { x: at.x, y: at.y, z: at.z, yaw };
    this.hasEar = true;
  }

  /** 0 is open air, 1 a hall. */
  setRoom(size: number) {
    this.roomy = size;
    if (this.ctx) this.echo.gain.setTargetAtTime(size, this.ctx.currentTime, 0.6);
  }

  private hear(o: PlayOptions) {
    const { at } = o;
    if (!at || !this.hasEar) return { near: o.near ?? 1, pan: o.side ?? 0, behind: 0 };
    const x = at.x - this.ear.x, z = at.z - this.ear.z, y = at.y - this.ear.y, flat = Math.hypot(x, z);
    const near = o.near ?? 1 / (1 + Math.hypot(flat, y) / 9);
    if (flat < 0.3) return { near, pan: 0, behind: 0 };
    const s = Math.sin(this.ear.yaw), c = Math.cos(this.ear.yaw);
    const right = (x * c - z * s) / flat, ahead = (-x * s - z * c) / flat;
    return { near, pan: right * 0.85 * Math.min(1, flat / 2), behind: Math.max(0, -ahead) };
  }

  /** Far and hidden sounds lose their highs. */
  private toneFor = (near: number, behind: number) => Math.max(500, 19000 * near ** 1.15 * (1 - 0.45 * behind));

  play(id: SoundId, o: PlayOptions = {}): number {
    const { ctx } = this;
    if (!ctx || (ctx instanceof AudioContext && ctx.state !== "running")) return 0;
    const now = ctx.currentTime + (o.delay ?? 0), before = this.last.get(id);
    // Two at the same instant would only be twice as loud.
    if (before && Math.abs(now - before.time) < 0.012) return 0;
    const { near, pan, behind } = this.hear(o);
    const loud = near * (o.gain ?? 1);
    if (loud < 0.02) return 0;

    this.voices = this.voices.filter((v) => v.end > ctx.currentTime);
    const same = this.voices.filter((v) => v.id === id);
    if (same.length >= COPIES) this.stop(same[0]);
    if (this.voices.length >= VOICES) {
      const quietest = this.voices.reduce((a, b) => (b.loud < a.loud ? b : a));
      if (quietest.loud > loud) return 0;
      this.stop(quietest);
    }

    // Never the same take twice running.
    const real = this.recorded.get(id), count = real?.length ?? BANK[id].takes ?? 1;
    let take = count > 1 ? Math.floor(Math.random() * (before ? count - 1 : count)) : 0;
    if (count > 1 && before && take >= before.take) take++;
    // Use one that is ready, if there is one, so play never waits.
    const ready = real ?? this.takes.get(id);
    if (ready && !ready[take]) take = Math.max(0, ready.findIndex(Boolean));
    this.last.set(id, { take, time: now });

    const buffer = this.take(id, take), rate = o.rate ?? 1;
    const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
    const out = new GainNode(ctx, { gain: loud });
    let end: AudioNode = source;
    if (near < 0.95 || behind) end = end.connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: this.toneFor(near, behind), Q: 0.4 }));
    if (pan) end = end.connect(new StereoPannerNode(ctx, { pan }));
    const channel = this.channels.get(BANK[id].channel)!;
    end.connect(out).connect(channel.hits);
    // The hall gets louder against the sound itself as it moves away.
    if (BANK[id].group !== "menu" && this.roomy > 0) out.connect(new GainNode(ctx, { gain: 0.16 + 0.3 * (1 - near) })).connect(channel.echo);
    const skip = o.last === undefined ? 0 : Math.max(0, buffer.duration - o.last * rate);
    if (skip) {
      out.gain.setValueAtTime(0, now);
      out.gain.linearRampToValueAtTime(loud, now + 0.03);
    }
    // One that is too short for its moment starts later, so it still ends on time.
    const wait = o.last === undefined ? 0 : Math.max(0, o.last - buffer.duration / rate);
    source.start(now + wait, skip);
    this.voices.push({ id, source, out, loud, end: now + wait + (buffer.duration - skip) / rate });
    // Big sounds push the background down for a moment.
    if (loud > 0.5 && BANK[id].group !== "menu") this.duck(id);
    return (buffer.duration - skip) / rate;
  }

  private duck(id: SoundId) {
    const big = this.loudest(id);
    if (big < -13) return;
    const g = this.bed.gain, t = this.ctx!.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(big > -10.6 ? 0.35 : 0.6, t, 0.01);
    g.setTargetAtTime(1, t + 0.12, 0.25);
  }

  private levels = new Map<SoundId, number>();
  private loudest(id: SoundId) {
    let l = this.levels.get(id);
    if (l === undefined) this.levels.set(id, (l = BANK[id].level));
    return l;
  }

  private stop(v: (typeof this.voices)[number]) {
    const t = this.ctx!.currentTime;
    v.out.gain.cancelScheduledValues(t);
    v.out.gain.setTargetAtTime(0, t, 0.008);
    v.source.stop(t + 0.05);
    this.voices.splice(this.voices.indexOf(v), 1);
  }

  /** Fades out every playing copy of these, for a cancelled reload or a hidden enemy. */
  cut(match: (id: SoundId) => boolean) {
    for (const v of this.voices.filter((v) => match(v.id))) this.stop(v);
  }

  /**
   * Keeps a repeating sound going. Call it every frame while it should be heard: it fades out by itself
   * soon after the calls stop, so pausing the game needs nothing more. Give each its own `name` to hear one sound from several places.
   */
  keep(id: SoundId, o: PlayOptions = {}, name: string = id) {
    const { ctx } = this;
    if (!ctx) return;
    const { near, pan, behind } = this.hear(o), loud = near * (o.gain ?? 1), t = ctx.currentTime;
    let l = this.loops.get(name);
    if (!l) {
      if (loud < 0.01) return;
      const buffer = this.takes.get(id)?.[0];
      // A long loop that isn't ready yet can start a moment later.
      if (!buffer && ctx instanceof AudioContext) return void setTimeout(() => this.take(id, 0), 0);
      const source = new AudioBufferSourceNode(ctx, { buffer: buffer ?? this.take(id, 0), loop: true });
      l = { source, out: new GainNode(ctx, { gain: 0 }), pan: new StereoPannerNode(ctx), tone: new BiquadFilterNode(ctx, { type: "lowpass", Q: 0.4 }) };
      source.connect(l.tone).connect(l.pan).connect(l.out).connect(this.channels.get(BANK[id].channel)!.bed);
      source.start(t, Math.random() * source.buffer!.duration);
      this.loops.set(name, l);
    }
    const g = l.out.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(loud, t, 0.06);
    g.setTargetAtTime(0, t + 0.3, 0.12);
    l.pan.pan.setTargetAtTime(pan, t, 0.04);
    l.tone.frequency.setTargetAtTime(this.toneFor(near, behind), t, 0.06);
    l.source.playbackRate.setTargetAtTime(o.rate ?? 1, t, 0.08);
  }
}
