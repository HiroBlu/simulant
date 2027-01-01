import { BALANCE, gainOf, hall, type Mixer } from "./mixer.ts";
import { SCORES, type Bowed, type Score, type ScoreMood } from "./scores.ts";

// The score. It is played live, note by note, so it never repeats exactly and can follow the mission:
// each mood has its own channel, and moods hand over on a beat. Everything is in D, so any two can overlap.

type Place = "menu" | "field" | "desert" | "reactor" | "jungle" | "arctic" | "servers" | "under" | "climb" | "summit" | "fight" | "fightUnder" | "boss" | "won";
/** A place, or what a mission outside the Spire plays in its fights, at its end and when it is won. */
export type Mood = Place | ScoreMood;
const scored = (mood: Mood): Score | null => (mood in SCORES ? SCORES[mood as ScoreMood] : null);
export const MOODS: Mood[] = [...(Object.keys(SCORES) as ScoreMood[]), "menu", "field", "desert", "reactor", "jungle", "arctic", "servers", "under", "climb", "summit", "fight", "fightUnder", "boss", "won"];

/** Seconds of a sixteenth note. The menu and the Dunes are slower than the rest, and the Falls run faster. */
const stepOf = (mood: Mood) => 15 / (mood.startsWith("desert") || mood === "menu" ? 72 : mood.startsWith("reactor") ? 96 : mood.startsWith("jungle") ? 88 : mood.startsWith("arctic") || mood === "servers" ? 78 : 84);
const HOT = /^(fight|boss)|(Fight|Final)$/;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Chords as MIDI notes, low to high, two bars each. */
const CHORDS: Record<Place, number[][]> = {
  // The theme of the game, on the chords of its first mission, the Spire.
  menu: [[38, 57, 60, 64, 65], [34, 57, 60, 62, 65], [41, 55, 60, 64, 69], [36, 55, 59, 62, 64], [38, 57, 60, 64, 65], [43, 57, 58, 62, 65], [34, 53, 57, 60, 62], [45, 55, 57, 62, 64]],
  // Wide and lonely: D minor 9, B flat major 7, F major 9, C.
  field: [[38, 57, 60, 64, 65], [34, 57, 60, 62, 65], [41, 55, 60, 64, 69], [36, 55, 59, 62, 64], [38, 57, 60, 64, 65], [43, 57, 58, 62, 65], [34, 53, 57, 60, 62], [45, 55, 57, 62, 64]],
  // Slower, distant and serene: wide chords on the scale of the desert's fight, so that one can turn into the other.
  desert: [[38, 50, 57, 62, 69], [39, 51, 58, 63, 67], [38, 50, 57, 62, 66], [36, 48, 55, 63, 67]],
  // Industrial-modern nuclear plant: brooding D Phrygian/suspended chords with tense low pulse.
  reactor: [[38, 50, 57, 63, 69], [34, 46, 53, 62, 65], [39, 51, 55, 62, 67], [33, 45, 52, 61, 64]],
  // Lush tropical jungle trail: warm verdant D Dorian / major-7th chords with plucked wooden marimba arpeggios.
  jungle: [[38, 50, 57, 62, 65], [43, 55, 59, 62, 69], [45, 57, 60, 64, 69], [36, 48, 55, 62, 64]],
  // Cold and clear: a minor scale whose seventh step, C sharp, always wants back to D. The fights of this map use it too.
  arctic: [[38, 57, 62, 64, 65], [34, 53, 58, 62, 69], [31, 55, 58, 62, 64], [33, 57, 61, 64, 69]],
  servers: [[38, 50, 57, 61, 64], [34, 50, 57, 58, 65], [38, 50, 55, 58, 64], [33, 49, 55, 57, 64]],
  // Hardly moves. The E flat rubs against the D.
  under: [[26, 45, 50, 51], [26, 45, 50, 53], [26, 44, 50, 51], [25, 44, 49, 52]],
  // Rises a little with every chord.
  climb: [[38, 53, 57, 62], [36, 55, 57, 62], [34, 53, 57, 65], [36, 55, 60, 67], [38, 57, 62, 69], [41, 57, 60, 69], [43, 58, 62, 70], [45, 57, 61, 69]],
  summit: [[26, 50, 57, 64, 69], [34, 50, 57, 62, 65], [31, 50, 55, 62, 70], [33, 49, 57, 64, 69]],
  fight: [[26, 50, 53, 57], [26, 50, 53, 58], [34, 50, 53, 58], [36, 48, 55, 60]],
  fightUnder: [[26, 50, 53, 57], [27, 51, 55, 58], [26, 50, 53, 56], [25, 49, 52, 55]],
  boss: [[26, 50, 53, 57], [27, 51, 54, 58], [26, 50, 56, 62], [25, 49, 55, 61], [22, 46, 53, 58], [24, 48, 55, 60], [26, 50, 53, 62], [33, 49, 55, 64]],
  won: [[38, 57, 62, 66, 69], [31, 55, 59, 62, 69], [38, 57, 62, 66, 76], [33, 57, 61, 64, 71]],
};
const LEVEL: Record<Place, number> = { menu: 1, field: 0.8, desert: 0.85, reactor: 0.76, jungle: 0.78, arctic: 0.84, servers: 0.78, under: 0.68, climb: 0.9, summit: 0.85, fight: 0.78, fightUnder: 0.78, boss: 0.85, won: 1 };
/** The melody of the title screen and the menu, two bars for each chord: bar, sixteenth, MIDI note, and its length in sixteenths. */
const MENU_THEME: Bowed[] = [
  [0, 0, 69, 8], [0, 8, 74, 8], [1, 0, 72, 14], [2, 8, 74, 8], [3, 0, 69, 14], [4, 0, 72, 8], [4, 8, 76, 8], [5, 0, 72, 14], [6, 0, 67, 8], [6, 8, 71, 8], [7, 0, 74, 14],
  [8, 0, 76, 8], [8, 8, 74, 8], [9, 0, 69, 14], [10, 8, 70, 8], [11, 0, 69, 14], [12, 0, 72, 14], [13, 0, 65, 14], [14, 0, 67, 8], [14, 8, 64, 8], [15, 0, 62, 14],
];
/** Low strings, in steps above the root. Null rests. */
const AREA_LINE = [0, null, null, null, 0, null, null, 3, null, null, 0, null, null, null, 1, null];
/** Added when the enemies lose patience. */
const PRESSED_LINE = [0, null, 0, null, 0, null, 3, null, 0, null, 0, null, 1, null, 3, null];
const BOSS_LINE = [0, null, 0, 1, 0, null, 0, 6, 0, null, 0, 1, 3, null, 1, 0];

export class Music {
  private ctx: BaseAudioContext | null = null;
  private mixer: Mixer | null = null;
  private out!: GainNode;
  private veil!: BiquadFilterNode;
  private room!: GainNode;
  private repeat!: GainNode;
  private delay!: DelayNode;
  private buses = new Map<Mood, GainNode>();
  /** What each mood sends to the hall and to the repeats. It fades with its channel, or held chords would go on sounding in there, right through a fight. */
  private halls = new Map<Mood, GainNode>();
  private echoes = new Map<Mood, GainNode>();
  private volume = 0.6;
  private mood: Mood = "menu";
  private wanted: Mood = "menu";
  /** 0 to 1: how hard a fight presses. */
  private heat = 0;
  private muffled = false;
  private hushed = false;
  private step = 0;
  private since = 0;
  private next = 0;
  private fading = new Map<Mood, number>();
  private random: () => number;

  constructor(random: () => number = Math.random) { this.random = random; }

  start(mixer: Mixer) {
    if (this.ctx || !mixer.context) return;
    const ctx = (this.ctx = mixer.context);
    this.mixer = mixer;
    this.out = new GainNode(ctx, { gain: 0 });
    this.veil = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 16000, Q: 0.3 });
    this.room = new GainNode(ctx);
    this.repeat = new GainNode(ctx, { gain: 0.35 });
    // Less mud, more air, so it also carries on small speakers.
    const lows = new BiquadFilterNode(ctx, { type: "lowshelf", frequency: 140, gain: -4 }), highs = new BiquadFilterNode(ctx, { type: "highshelf", frequency: 900, gain: 7 });
    this.veil.connect(lows).connect(highs).connect(this.out).connect(mixer.output);
    // Notes come back three sixteenths later, softer and duller each time.
    const delay = (this.delay = new DelayNode(ctx, { delayTime: stepOf(this.wanted) * 3, maxDelayTime: 2 })), dull = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 1500, Q: 0.3 });
    this.repeat.connect(delay).connect(dull).connect(new GainNode(ctx, { gain: 0.45 })).connect(delay);
    dull.connect(this.veil);
    dull.connect(this.room);
    try {
      this.room.connect(new ConvolverNode(ctx, { buffer: hall(5, ctx.sampleRate, true) })).connect(new GainNode(ctx, { gain: 0.6 })).connect(this.veil);
    } catch (error) {
      console.warn("Music plays without its hall", error);
    }
    for (const m of MOODS) {
      const bus = new GainNode(ctx, { gain: 0 });
      bus.connect(this.veil);
      this.buses.set(m, bus);
      for (const [sends, to] of [[this.halls, this.room], [this.echoes, this.repeat]] as const) {
        const send = new GainNode(ctx, { gain: 0 });
        send.connect(to);
        sends.set(m, send);
      }
    }
    this.next = ctx.currentTime + 0.1;
    this.setVolume(this.volume);
    this.enter(this.wanted, this.next, 2);
    if (ctx instanceof AudioContext) setInterval(() => this.tick(ctx.currentTime + (document.hidden ? 1.6 : 0.35)), 90);
  }

  setVolume(v: number) {
    this.volume = v;
    this.level(0.05);
  }
  private level(tau: number) { if (this.ctx) this.out.gain.setTargetAtTime(this.hushed ? 0 : gainOf(this.volume, BALANCE.music) * 0.5, this.ctx.currentTime, tau); }

  /** No music at all, for test maps. */
  hush(on: boolean) {
    if (on === this.hushed) return;
    this.hushed = on;
    this.level(0.15);
  }

  /** What should be playing. It changes on the next beat for a fight, or the next bar for a place. */
  follow(mood: Mood, heat = 0) {
    this.wanted = mood;
    this.heat = heat;
  }

  /** Behind a wall: for the pause menu, and for when the player is down. */
  muffle(on: boolean) {
    if (on === this.muffled || !this.ctx) return;
    this.muffled = on;
    this.veil.frequency.setTargetAtTime(on ? 420 : 16000, this.ctx.currentTime, on ? 0.15 : 0.5);
  }

  private enter(mood: Mood, t: number, tau: number) {
    const old = this.buses.get(this.mood)!, bus = this.buses.get(mood)!;
    if (mood !== this.mood) {
      old.gain.cancelScheduledValues(t);
      old.gain.setTargetAtTime(0, t, tau);
      for (const send of [this.halls.get(this.mood)!, this.echoes.get(this.mood)!]) {
        send.gain.cancelScheduledValues(t);
        send.gain.setTargetAtTime(0, t, tau);
      }
      this.fading.set(this.mood, t + tau * 3);
    }
    bus.gain.cancelScheduledValues(t);
    bus.gain.setTargetAtTime(scored(mood)?.level ?? LEVEL[mood as Place], t, tau * 0.6);
    for (const send of [this.halls.get(mood)!, this.echoes.get(mood)!]) {
      send.gain.cancelScheduledValues(t);
      send.gain.setTargetAtTime(1, t, 0.02);
    }
    if (stepOf(mood) !== stepOf(this.mood)) this.delay.delayTime.setValueAtTime(stepOf(mood) * 3, t);
    this.mood = mood;
    this.since = 0;
  }

  /** Writes every note that starts before `until`. */
  tick(until: number) {
    const { ctx } = this;
    if (!ctx || this.hushed) return;
    // After a sleep, carry on from now and don't rush through what was missed.
    if (this.next < ctx.currentTime - 0.2) this.next = ctx.currentTime + 0.05;
    while (this.next < until) {
      const beat = this.step % 16, hot = (m: Mood) => HOT.test(m);
      // Out of the menu, a mission starts with its own music at once.
      const fresh = this.mood === "menu";
      if (this.wanted !== this.mood && (fresh || beat % (hot(this.wanted) ? 4 : 16) === 0)) {
        const before = this.mood;
        this.enter(this.wanted, this.next, hot(this.wanted) ? 0.3 : fresh ? 0.5 : hot(before) ? 2.2 : 1.6);
        // The new mood begins at its first chord.
        this.step = 0;
        if (hot(this.mood)) { const last = /boss|Final/.test(this.mood); this.hit("drumBig", this.next, last ? 1 : 0.55); this.brass((scored(this.mood)?.chords ?? CHORDS[this.mood as Place])[0], this.next, stepOf(this.mood) * 13, last ? 0.8 : 0.4); }
      }
      const score = scored(this.mood);
      if (score) this.perform(score, this.step, this.next, stepOf(this.mood));
      else this.write(this.mood as Place, this.step, this.next);
      this.step++;
      this.since++;
      this.next += stepOf(this.mood);
    }
  }

  // ---------- The parts ----------
  /** Plays a score from scores.ts. */
  private perform(score: Score, step: number, t: number, sixteenth: number) {
    const s = step % 16, bar = Math.floor(step / 16), chord = score.chords[(bar >> 1) % score.chords.length], long = sixteenth * 32, { heat, random } = this;
    if (s === 0 && bar % 2 === 0) {
      if (score.choir) this.choir(chord.slice(1), t, long, score.choir * (0.75 + 0.6 * heat));
      if (score.pad) this.pad(chord.slice(1), t, long, score.pad, score.bright);
      this.low(chord[0], t, long, score.low);
    }
    // Every root is brought into the same octave, so a figure stays in its range.
    const root = chord[0] < 34 ? chord[0] + 12 : chord[0];
    for (const { by, notes, gain, from = 0, chance = 1 } of score.lines) {
      const n = notes[s];
      if (n === null || heat < from || (chance < 1 && random() > chance)) continue;
      const loud = gain * (s % 4 ? 0.8 : 1);
      if (by === "strings") this.strings(root + n, t, loud);
      else if (by === "pulse") this.pulse(root + n, t, loud, 340 + 420 * heat, s % 2 ? 0.4 : -0.4);
      else this.marimba(root + n, t, loud, s % 2 ? 0.45 : -0.45);
    }
    for (const [at, from, note, held] of score.melody) if (at === bar % score.every && from === s) this.bow(note, t, held * sixteenth, score.bow);
    if (score.drum?.includes(s) && (s === 0 || bar % 2)) this.hit("drumLow", t, s ? 0.28 : 0.42);
    if (score.brass && s === 0 && this.since > 8 && bar % (heat >= score.brass.often ? 2 : 8) === 0) this.brass(chord, t, sixteenth * 14, score.brass.gain * (0.6 + 0.4 * heat));
  }

  private write(mood: Place, step: number, t: number) {
    const STEP = stepOf(mood), BAR = STEP * 16;
    const s = step % 16, bar = Math.floor(step / 16), list = CHORDS[mood], chord = list[(bar >> 1) % list.length], open = s === 0 && bar % 2 === 0;
    const { random } = this, chance = (p: number) => random() < p;
    switch (mood) {
      case "menu": {
        // Calm: each chord stays for three bars. The melody sings over the first two and rests in the third.
        const turn = Math.floor(bar / 3) % list.length, within = bar % 3, calm = list[turn];
        if (s === 0 && within === 0) { this.pad(calm.slice(1), t, BAR * 3, 0.55, 950); this.low(calm[0], t, BAR * 3, 0.35); }
        for (const [at, from, note, held] of MENU_THEME) if (within < 2 && at === turn * 2 + within && from === s) this.bow(note, t, STEP * held, 0.18);
        // After its first line, a few soft short notes walk through the chords below it.
        if (bar >= 6 && s % 8 === 0) this.pulse(calm[1 + ((s / 8 + bar) % 4)], t, s ? 0.045 : 0.065, 380, s ? 0.4 : -0.4);
        if (s === 12 && chance(0.15)) this.glass(calm[1 + Math.floor(random() * 4)] + 24, t, 0.035);
        break;
      }
      case "field":
        if (open) { this.pad(chord.slice(1), t, BAR * 2, 0.6, 1300 + 700 * random()); this.low(chord[0], t, BAR * 2, 0.4); }
        // A few held notes, far away, with long silences between.
        if (bar % 8 === 2 && s === 0) this.bow(chord[4] + 12, t, BAR * 0.75, 0.2);
        if (bar % 8 === 2 && s === 12) this.bow(chord[2] + 12, t, BAR * 1.2, 0.17);
        if (bar % 8 === 5 && s === 8) this.bow(chord[3] + 12, t, BAR * 1.4, 0.16);
        if (s % 6 === 0 && chance(0.12)) this.glass(chord[1 + Math.floor(random() * 4)] + 24, t, 0.05);
        break;
      case "desert": {
        // Half the pace: each wide, soft chord stays for four bars, with a lonely melody over it.
        const slow = list[(bar >> 2) % list.length];
        if (open) {
          this.pad(slow.slice(1), t, BAR * 2, 0.42, 720 + 340 * random());
          this.low(slow[0], t, BAR * 2, 0.3);
        }
        // The melody of the desert, which its fights and its end take up again. It opens the mission.
        const at = (bar % 16) * 16 + s;
        for (const [from, note, held] of [[0, 69, 12], [12, 70, 4], [16, 69, 20], [80, 67, 16], [96, 67, 8], [104, 63, 8], [112, 62, 20], [176, 66, 20]]) if (at === from) this.bow(note, t, STEP * held, 0.15);
        if (s === 0 && bar % 2 === 1 && chance(0.28)) this.glass(slow[1 + Math.floor(random() * 4)] + 24, t, 0.032);
        break;
      }
      case "reactor": {
        if (open) { this.pad(chord.slice(1), t, BAR * 2, 0.48, 840); this.low(chord[0], t, BAR * 2, 0.65); }
        // Steady muted industrial turbine pulse + sparse Cherenkov glass harmonic pings.
        if (s === 0 || s === 8) this.pulse(chord[0] + 12, t, s ? 0.09 : 0.13, 300, s ? 0.3 : -0.3);
        if (s === 12 && chance(0.28)) this.glass(chord[2 + (bar % 3)] + 24, t, 0.048);
        if ((bar % 6 === 4 || !bar) && s === 0) this.bow(chord[bar ? 3 : 1] + 12, t, BAR * 1.4, 0.14);
        break;
      }
      case "jungle": {
        if (open) { this.pad(chord.slice(1), t, BAR * 2, 0.52, 1450); this.low(chord[0], t, BAR * 2, 0.34); }
        // Warm wooden marimba pentatonic ripples.
        const pattern = [0, 3, 6, 10, 12];
        const idx = pattern.indexOf(s);
        if (idx >= 0 && (idx === 0 || chance(0.72))) {
          const note = chord[1 + ((idx + bar) % 4)] + (idx >= 3 ? 12 : 0);
          this.marimba(note, t, idx === 0 ? 0.16 : 0.11, (idx % 2 ? 0.45 : -0.45) * (0.5 + random() * 0.5));
        }
        if (bar % 4 === 0 && bar % 16 !== 8 && s === 0) this.bow(chord[bar % 16 ? 4 : 2] + 12, t, BAR * 1.3, 0.14);
        break;
      }
      case "arctic": {
        // Long chords that swell like wind, and one far voice with much silence after it.
        if (open) { this.pad(chord.slice(1), t, BAR * 2, 0.5, 900 + 500 * random()); this.low(chord[0], t, BAR * 2, 0.42); }
        const at = (bar % 16) * 16 + s;
        for (const [from, note, held] of [[16, 69, 14], [32, 70, 6], [38, 69, 20], [96, 65, 12], [108, 64, 4], [112, 61, 10], [122, 62, 22], [192, 69, 24]]) if (at === from) this.bow(note, t, STEP * held, 0.16);
        if (s === 8 && chance(0.18)) this.glass(chord[1 + Math.floor(random() * 4)] + 12, t, 0.035);
        break;
      }
      case "servers": {
        // Cold machinery: soft short notes that count through the chord, each bar a little differently.
        if (open) { this.pad(chord.slice(1), t, BAR * 2, 0.4, 760); this.low(chord[0], t, BAR * 2, 0.6); }
        const n = [0, 3, 6, 8, 11, 14].indexOf(s);
        if (n >= 0 && (n % 3 === 0 || chance(0.6))) this.pulse(chord[1 + ((n + bar) % 4)], t, n ? 0.08 : 0.12, 320 + 160 * Math.sin(step / 40), n % 2 ? 0.45 : -0.45);
        if (bar % 8 === 3 && s === 0) this.bow(chord[3] + 12, t, BAR * 1.3, 0.13);
        break;
      }
      case "under":
        if (open) { this.pad(chord.slice(1), t, BAR * 2, 0.55, 650); this.low(chord[0], t, BAR * 2, 0.8); }
        // A slow pulse, like something breathing in the walls.
        if (bar % 2 === 0 && (s === 0 || s === 4)) this.hit("drumLow", t, s ? 0.12 : 0.22);
        if (s === 8 && chance(0.3)) this.hit("scrape", t, 0.3, 0.6 + random() * 0.4);
        if (bar % 4 === 3 && s === 0) this.bow(chord[2] + 12, t, BAR * 1.1, 0.13);
        if (s % 8 === 4 && chance(0.18)) this.glass(chord[2] + 24 + (chance(0.5) ? 1 : 0), t, 0.035);
        break;
      case "climb": {
        if (open) { this.pad(chord.slice(1), t, BAR * 2, 0.5, 1300); this.low(chord[0], t, BAR * 2, 0.5); }
        const place = [0, 6, 12].indexOf(s);
        if (place >= 0) this.pulse(chord[1 + ((place + bar) % 3)] - (place === 0 ? 12 : 0), t, 0.15, 340 + 300 * (0.5 - 0.5 * Math.cos((step / 256) * Math.PI * 2)), place * 0.5 - 0.5);
        if (s === 0 && bar % 2 === 0) this.hit("drumLow", t, 0.2);
        if (bar % 8 === 6 && s === 0) this.bow(chord[3], t, BAR * 1.5, 0.2);
        break;
      }
      case "summit":
        if (open) { this.choir(chord.slice(1), t, BAR * 2, 0.4); this.pad(chord.slice(1, 4), t, BAR * 2, 0.45, 1300); this.low(chord[0], t, BAR * 2, 0.7); }
        if (s === 0 && bar % 2 === 0) this.hit("drumLow", t, 0.35);
        break;
      case "fight": case "fightUnder": {
        // Tension held back: long chords and a slow, heavy step. It only starts to drive when `heat` passes the middle.
        const { heat } = this, driven = heat > 0.75;
        if (open) { this.pad(chord.slice(1), t, BAR * 2, 0.42, 900); this.low(chord[0], t, BAR * 2, 0.55); }
        const n = (driven ? PRESSED_LINE : AREA_LINE)[s];
        if (n !== null) this.strings(chord[0] + 12 + n, t, (s % 8 === 0 ? 0.24 : 0.15) + (driven ? 0.05 : 0));
        if (s === 0 || (s === 10 && bar % 2)) this.hit("drumLow", t, s ? 0.32 : 0.5);
        if (s === 8 && heat > 0.4) this.hit("drumMid", t, 0.22);
        if (driven && (s === 4 || s === 12)) this.hit("drumMid", t, 0.3);
        if (driven && s % 4 === 2) this.hit("tick", t, 0.09);
        if (s === 0 && bar % 8 === 0 && this.since > 8) this.brass(chord, t, BAR * 1.4, 0.25 + 0.2 * heat);
        break;
      }
      case "boss": {
        if (open) { this.choir(chord.slice(1), t, BAR * 2, 0.3 + 0.25 * this.heat); this.low(chord[0], t, BAR * 2, 0.6); }
        const n = BOSS_LINE[s];
        if (n !== null) this.strings(chord[0] + 12 + n, t, s % 4 === 0 ? 0.36 : 0.24);
        if (this.heat > 0.6 && n !== null && s % 2 === 0) this.strings(chord[0] + 24 + n, t, 0.16);
        this.drums(s, bar, t);
        if ((s === 0 || (s === 10 && bar % 2)) && this.since > 8) this.brass(chord, t, s ? STEP * 5 : BAR * 0.7, s ? 0.45 : 0.75);
        break;
      }
      case "won":
        if (open) { this.pad(chord.slice(1), t, BAR * 2, 0.55, 1500); this.choir(chord.slice(1, 4), t, BAR * 2, 0.25); this.low(chord[0], t, BAR * 2, 0.5); }
        if (bar % 4 === 1 && s === 0) this.bow(chord[4] + 12, t, BAR * 1.6, 0.16);
        break;
    }
  }

  private drums(s: number, bar: number, t: number) {
    const { heat } = this;
    if (s === 0 || s === 6 || (s === 11 && bar % 2)) this.hit("drumLow", t, s ? 0.6 : 0.85);
    if (s === 4 || s === 12) this.hit("drumMid", t, 0.5);
    if (heat > 0.3 && [3, 7, 10, 14, 15].includes(s)) this.hit("drumMid", t, 0.18 + 0.12 * this.random(), 1.25);
    if (heat > 0.15 && s % 2 === 0) this.hit("tick", t, s % 4 ? 0.16 : 0.1);
    if (heat > 0.75 && s % 2) this.hit("tick", t, 0.09);
    if (bar % 4 === 3 && s >= 12) this.hit("drumMid", t, 0.25 + (s - 12) * 0.12, 0.85);
    if (bar % 8 === 0 && s === 0 && this.since > 8) this.hit("drumBig", t, 0.7);
  }

  // ---------- The instruments ----------
  /** A gain that rises, holds and falls, already connected to its channel, the hall and, if wanted, the repeats. */
  private shape(t: number, a: number, hold: number, r: number, gain: number, hallShare: number, repeats = 0): GainNode {
    const g = new GainNode(this.ctx!, { gain: 0 }), bus = this.buses.get(this.mood)!;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + a);
    g.gain.setValueAtTime(gain, t + a + hold);
    g.gain.setTargetAtTime(0, t + a + hold, r / 4);
    g.connect(bus);
    // Only what is already in the hall rings on when a channel fades.
    if (hallShare) g.connect(new GainNode(this.ctx!, { gain: hallShare })).connect(this.halls.get(this.mood)!);
    if (repeats) g.connect(new GainNode(this.ctx!, { gain: repeats })).connect(this.echoes.get(this.mood)!);
    return g;
  }

  private tone(type: OscillatorType, note: number, cents: number, t: number, end: number, to: AudioNode, pan = 0) {
    const o = new OscillatorNode(this.ctx!, { type, frequency: hz(note), detune: cents });
    (pan ? o.connect(new StereoPannerNode(this.ctx!, { pan })) : o).connect(to);
    o.start(t);
    o.stop(end);
    return o;
  }

  /** Slow, warm and wide: the ground everything stands on. */
  private pad(notes: number[], t: number, time: number, gain: number, bright: number) {
    // The first chord of a place is there quickly.
    const a = this.since ? time * 0.4 : Math.min(1, time * 0.4), r = time * 0.7, end = t + time + r * 1.4, { ctx } = this;
    const g = this.shape(t, a, time - a, r, gain * 0.075, 0.55);
    const f = new BiquadFilterNode(ctx!, { type: "lowpass", frequency: bright * 0.4, Q: 0.5 });
    f.frequency.setValueAtTime(bright * 0.4, t);
    f.frequency.linearRampToValueAtTime(bright, t + time * 0.55);
    f.frequency.linearRampToValueAtTime(bright * 0.45, end);
    f.connect(g);
    notes.forEach((n, i) => {
      const side = notes.length > 1 ? (i / (notes.length - 1)) * 1.2 - 0.6 : 0;
      this.tone("sawtooth", n, -7 - 4 * this.random(), t, end, f, side - 0.3);
      this.tone("sawtooth", n, 6 + 4 * this.random(), t, end, f, side + 0.3);
    });
  }

  /** The deepest voice. */
  private low(note: number, t: number, time: number, gain: number) {
    const deep = note < 30 ? note + 12 : note, end = t + time + 2.4;
    const g = this.shape(t, 0.9, time - 0.9, 2, gain * 0.2, 0.05);
    this.tone("sine", deep, 0, t, end, g);
    const f = new BiquadFilterNode(this.ctx!, { type: "lowpass", frequency: 210, Q: 0.5 });
    f.connect(g);
    this.tone("sawtooth", deep, 5, t, end, f);
    this.tone("sawtooth", deep, -6, t, end, f);
  }

  /** A single bowed string, heard across a valley. */
  private bow(note: number, t: number, time: number, gain: number) {
    const { ctx } = this, end = t + time + 2.5, g = this.shape(t, time * 0.45, time * 0.4, 2, gain * 0.16, 1.4, 0.5);
    const f = new BiquadFilterNode(ctx!, { type: "lowpass", frequency: 1500, Q: 0.4 });
    f.connect(g);
    const sway = new OscillatorNode(ctx!, { frequency: 4.6 }), depth = new GainNode(ctx!, { gain: 0 });
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(9, t + time * 0.7);
    sway.connect(depth);
    sway.start(t);
    sway.stop(end);
    for (const cents of [-5, 4]) depth.connect(this.tone("sawtooth", note, cents, t, end, f, cents / 12).detune);
    this.tone("sine", note, 0, t, end, g);
  }

  /** A faint glint. */
  private glass(note: number, t: number, gain: number) {
    const g = this.shape(t, 0.02, 0, 1.6, gain * 0.4, 2, 0.8);
    this.tone("sine", note, 0, t, t + 2.4, g, this.random() * 1.4 - 0.7);
  }

  /** Warm wooden marimba pluck for the lush jungle theme. */
  private marimba(note: number, t: number, gain: number, pan: number) {
    const g = this.shape(t, 0.005, 0.02, 0.55, gain * 0.42, 0.75, 0.45);
    const f = new BiquadFilterNode(this.ctx!, { type: "lowpass", frequency: 2400, Q: 0.7 });
    f.connect(g);
    this.tone("triangle", note, 0, t, t + 0.9, f, pan);
    const over = new GainNode(this.ctx!, { gain: 0.22 });
    over.connect(f);
    this.tone("sine", note + 12, 3, t, t + 0.45, over, pan);
  }

  /** The heartbeat of the climb: short, dark and repeating. */
  private pulse(note: number, t: number, gain: number, bright: number, pan: number) {
    const g = this.shape(t, 0.006, 0.03, 0.42, gain * 0.36, 0.3, 0.6);
    const f = new BiquadFilterNode(this.ctx!, { type: "lowpass", frequency: bright, Q: 3 });
    f.frequency.setValueAtTime(bright * 1.8, t);
    f.frequency.setTargetAtTime(bright * 0.5, t, 0.09);
    f.connect(new StereoPannerNode(this.ctx!, { pan })).connect(g);
    this.tone("sawtooth", note, -6, t, t + 0.8, f);
    this.tone("square", note - 12, 5, t, t + 0.8, f);
  }

  /** A section of low strings playing short, hard notes. */
  private strings(note: number, t: number, gain: number) {
    const g = this.shape(t, 0.012, 0.045, 0.24, gain * 0.34, 0.22);
    const f = new BiquadFilterNode(this.ctx!, { type: "lowpass", frequency: 1700, Q: 0.6 });
    f.frequency.setValueAtTime(1300 + 900 * this.heat, t);
    f.frequency.setTargetAtTime(420, t + 0.03, 0.07);
    f.connect(g);
    for (const cents of [-11, 1, 12]) this.tone("sawtooth", note, cents, t, t + 0.5, f, cents / 16);
    this.tone("sawtooth", note + 12, 4, t, t + 0.5, f);
  }

  /** Low horns that open as they swell. */
  private brass(chord: number[], t: number, time: number, gain: number) {
    const { ctx } = this, end = t + time + 1.6, g = this.shape(t, 0.07, time * 0.6, 1.2, gain * 0.16, 0.5);
    const f = new BiquadFilterNode(ctx!, { type: "lowpass", frequency: 180, Q: 0.8 });
    f.frequency.setValueAtTime(180, t);
    f.frequency.linearRampToValueAtTime(900 + 500 * this.heat, t + 0.16);
    f.frequency.setTargetAtTime(260, t + 0.2, time * 0.4);
    const bend = new WaveShaperNode(ctx!, { curve: Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.2) / 2) });
    f.connect(bend).connect(g);
    const root = chord[0] < 34 ? chord[0] + 12 : chord[0];
    for (const [n, pan] of [[root, 0], [root + 7, -0.3], [root + 12, 0.3]]) for (const cents of [-9, 8]) {
      const level = new GainNode(ctx!, { gain: 0.3 });
      level.connect(f);
      this.tone("sawtooth", n, cents, t, end, level, pan);
    }
  }

  /** Voices without words. */
  private choir(notes: number[], t: number, time: number, gain: number) {
    const { ctx } = this, a = time * 0.35, end = t + time + 3, g = this.shape(t, a, time - a, 2.2, gain * 0.3, 0.9);
    const all = new GainNode(ctx!, { gain: 0.25 });
    for (const [at, q, level] of [[480, 5, 1], [800, 6, 0.55], [2500, 8, 0.12]]) all.connect(new BiquadFilterNode(ctx!, { type: "bandpass", frequency: at, Q: q })).connect(new GainNode(ctx!, { gain: level })).connect(g);
    notes.forEach((n, i) => {
      const sway = new OscillatorNode(ctx!, { frequency: 4.2 + this.random() * 1.3 }), depth = new GainNode(ctx!, { gain: 11 });
      sway.connect(depth);
      sway.start(t);
      sway.stop(end);
      for (const cents of [-8, 7]) depth.connect(this.tone("sawtooth", n, cents, t, end, all, i * 0.35 - 0.5 + cents / 40).detune);
    });
  }

  /** A drum from the bank, once it is ready. */
  private hit(id: "drumLow" | "drumMid" | "drumBig" | "tick" | "scrape", t: number, gain: number, rate = 1) {
    const { ctx } = this, buffer = this.mixer!.ready(id);
    if (!buffer) return;
    const source = new AudioBufferSourceNode(ctx!, { buffer, playbackRate: rate * (0.98 + 0.04 * this.random()) });
    const g = new GainNode(ctx!, { gain });
    source.connect(g).connect(this.buses.get(this.mood)!);
    g.connect(new GainNode(ctx!, { gain: 0.25 })).connect(this.halls.get(this.mood)!);
    source.start(t);
  }
}
