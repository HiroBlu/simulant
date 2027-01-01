import { cutFrom, tape } from "../../src/sound/mixer.ts";
import recordings from "../../src/sound/samples/reloads.mp3?inline";
import { BANK, ingredients, type Sound, type SoundId } from "../../src/sound/bank.ts";
import { layerLength, render, seeded, type Curve, type Layer } from "../../src/sound/synth.ts";
import { RATE } from "../../src/sound/wavetable.ts";
import { app, keyOf, Tab, type Group } from "../app.ts";
import { button, choice, drag, h, select } from "../dom.ts";
import { mixer, play } from "../live.ts";
import { BANDS, character, compare, HIGH, LOW, measure, report, ROWS, shade, type Measured } from "../measure.ts";
import { store } from "../store.ts";

const COLORS = ["#00a868", "#2f7bd9", "#d9480f", "#8a4fd0", "#b8860b", "#0c8599", "#c2255c", "#5c7c2a"];
const layerName = (l: Layer, i: number) => l.name ?? `${l.wave ?? (l.noise ? `${l.noise} noise` : l.modes ? "ringing" : l.pulse ? "push" : "layer")} ${i + 1}`;
const at0 = (c: Curve | undefined) => (c === undefined ? undefined : typeof c === "number" ? c : c[1]);
let wave: Promise<Float32Array> | null = null;

/** The sound lab: everything there is to see about a sound, and its layers. */
export class Sounds extends Tab {
  readonly kind = "sounds";
  readonly label = "Sounds";
  readonly el = h("div", { class: "lab" });
  private id = "";
  private made: Measured | null = null;
  private other: { id: string; is: Measured } | null = null;
  private solo: number | null = null;
  private source: "made" | "recorded" = "made";
  private last: AudioBufferSourceNode | null = null;
  private version = 0;
  private again = 0;

  /** The sound that is open. Selecting one of its layers keeps it open. */
  get sound(): Sound | undefined { return store.files[app.path]?.sounds[this.id]; }
  private pick() {
    const [, id] = app.selected[0]?.split("/") ?? [], all = Object.keys(store.files[app.path].sounds);
    const to = id && all.includes(id) ? id : all.includes(this.id) ? this.id : all[0];
    if (to !== this.id) { this.id = to; this.solo = null; this.source = this.sound?.recorded ? "recorded" : "made"; return true; }
    return false;
  }

  open(stay: boolean) {
    const other = this.pick();
    if (!app.selected.length) app.selected = [keyOf(["sounds", this.id])];
    if (other || !stay) { this.made = null; void this.work(); } else { clearTimeout(this.again); this.again = window.setTimeout(() => void this.work(), 120); }
  }
  override page() { return this.el; }
  override picked() { this.draw(); }
  override get moved() { const [, id] = app.selected[0]?.split("/") ?? []; return !!id && id !== this.id; }
  override leave() { this.stop(); }

  private async make(id: string, solo: number | null, source: "made" | "recorded"): Promise<Float32Array[]> {
    const s = BANK[id as SoundId];
    if (source === "recorded" && s.recorded) return [cutFrom(await (wave ??= tape(recordings)), s.recorded[0], s.level)];
    if (solo === null || !s.layers[solo]) return render(...ingredients(id as SoundId, 0));
    // One layer as loud as it is in the whole: it is made with all of them, with the others silent.
    return render({ ...s, layers: [s.layers[solo]] }, seeded(s.seed));
  }
  private async work() {
    const now = ++this.version, sides = await this.make(this.id, this.solo, this.source);
    if (now !== this.version) return;
    this.made = measure(sides);
    this.draw();
  }

  stop() { try { this.last?.stop(); } catch { /* it had ended */ } this.last = null; }
  /** Plays what is in the picture. `k` starts later, as a share of it. */
  async listen(rate = 1, k = 0) {
    this.stop();
    if (!mixer.running) mixer.start();
    const ctx = mixer.context as AudioContext, sides = await this.make(this.id, this.solo, this.source);
    await ctx.resume();
    const buffer = new AudioBuffer({ length: sides[0].length, numberOfChannels: sides.length, sampleRate: RATE });
    sides.forEach((side, c) => buffer.getChannelData(c).set(side));
    const source = this.last = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate, loop: !!this.sound?.loop });
    source.connect(ctx.destination);
    source.start(0, k * buffer.duration);
    const head = this.el.querySelector<HTMLElement>(".playhead"), from = ctx.currentTime;
    const follow = () => { if (this.last !== source || !head?.isConnected) return; const t = (k + ((ctx.currentTime - from) * rate) / buffer.duration) % (source.loop ? 1 : 9); head.style.left = `${Math.min(100, t * 100)}%`; head.hidden = t >= 1; if (t < 1) requestAnimationFrame(follow); };
    follow();
  }

  private draw() {
    const { made: m1, sound } = this;
    if (!m1 || !sound) return;
    const wide = 900, dpr = 2;
    const canvas = (high: number, paint: (c: CanvasRenderingContext2D, w: number, h: number) => void, label: string) => { const el = h("canvas", { width: wide * dpr, height: high * dpr, role: "img", "aria-label": label, style: `height:${high}px` }), c = el.getContext("2d")!; c.scale(dpr, dpr); paint(c, wide, high); return el; };
    const css = getComputedStyle(document.documentElement), ink = css.getPropertyValue("--ink"), accent = css.getPropertyValue("--accent");
    const waveform = canvas(110, (c, w, hi) => {
      c.fillStyle = accent;
      const top = m1.wave.reduce((a, v) => Math.max(a, Math.abs(v)), 1e-6);
      for (let x = 0; x < w; x++) {
        const a = Math.floor((x / w) * m1.wave.length), b = Math.max(a + 1, Math.floor(((x + 1) / w) * m1.wave.length));
        let lo = 0, up = 0;
        for (let i = a; i < b; i++) { lo = Math.min(lo, m1.wave[i]); up = Math.max(up, m1.wave[i]); }
        c.fillRect(x, hi / 2 - (up / top) * (hi / 2 - 4), 1, Math.max(1, ((up - lo) / top) * (hi / 2 - 4)));
      }
      c.fillStyle = "#d9480f";
      for (const hit of m1.hits) { const x = (hit.at / m1.seconds) * w; c.beginPath(); c.moveTo(x - 4, 0); c.lineTo(x + 4, 0); c.lineTo(x, 7); c.fill(); }
    }, "Waveform. The marks at the top are single hits");
    const yOf = (hz: number, hi: number) => hi - (Math.log(hz / LOW) / Math.log(HIGH / LOW)) * hi;
    const spectrogram = (is: Measured, hi: number, seconds: number) => canvas(hi, (c, w, high) => {
      const img = new ImageData(is.steps, ROWS), cut = document.createElement("canvas");
      for (let t = 0; t < is.steps; t++) for (let r = 0; r < ROWS; r++) { const [a, b, d] = shade(is.spectrogram[t * ROWS + r]); img.data.set([a, b, d, 255], ((ROWS - 1 - r) * is.steps + t) * 4); }
      Object.assign(cut, { width: is.steps, height: ROWS });
      cut.getContext("2d")!.putImageData(img, 0, 0);
      c.fillStyle = "#fafcfb";
      c.fillRect(0, 0, w, high);
      c.imageSmoothingQuality = "high";
      c.drawImage(cut, 0, 0, (w * is.seconds) / seconds, high);
      // How bright it is, as a line, and the tones that stand out.
      c.strokeStyle = "#ff7a1a";
      c.lineWidth = 2;
      c.beginPath();
      const loud = is.volume.reduce((a, v) => Math.max(a, v), -120);
      let on = false;
      is.bright.forEach((hz, t) => { if (is.volume[t] < loud - 40) { on = false; return; } const x = ((t * is.step) / seconds) * w, y = yOf(Math.max(LOW, hz), high); if (on) c.lineTo(x, y); else c.moveTo(x, y); on = true; });
      c.stroke();
      c.font = "11px sans-serif";
      for (const hz of [100, 1000, 10000]) { const y = yOf(hz, high); c.fillStyle = "rgb(24 36 34 / .25)"; c.fillRect(0, y, w, 1); const words = hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`; c.lineWidth = 3; c.strokeStyle = "#fff"; c.strokeText(words, 4, y - 4); c.fillStyle = ink; c.fillText(words, 4, y - 4); }
    }, "Spectrogram: time to the right, pitch up, darker is louder. The orange line is how bright it is");
    const bands = h("div", { class: "bands" }, ...BANDS.map((b, i) => {
      const line = canvas(20, (c, w, hi) => { const top = Math.max(...m1.bandsOver.map((x) => x.reduce((p, q) => Math.max(p, q), 1e-12))); c.fillStyle = accent; for (let x = 0; x < w; x++) { const v = Math.max(0, 1 + Math.log10(m1.bandsOver[i][Math.min(m1.steps - 1, Math.floor((x / w) * m1.steps))] / top + 1e-12) / 5); c.fillRect(x, hi - v * hi, 1, v * hi); } }, `${b.name} over time`);
      const theirs = this.other?.is.bands[i];
      return h("div", {}, h("span", { title: `${b.from} to ${b.to} Hz` }, b.name, h("small", {}, b.about)), line, h("b", {}, `${Math.round(m1.bands[i] * 100)}%`), h("small", {}, theirs === undefined ? "" : `${Math.round(theirs * 100)}%`));
    }));
    const seconds = Math.max(m1.seconds, this.other?.is.seconds ?? 0);
    const picture = h("div", { class: "sight" }, waveform, spectrogram(m1, 200, m1.seconds), h("i", { class: "playhead", hidden: true }));
    picture.addEventListener("click", (e) => { const r = picture.getBoundingClientRect(); void this.listen(1, (e.clientX - r.left) / r.width); });
    const groups = store.list("sounds").map((p) => store.files[p]);
    const pickOther = select([["", "Compare with…"], ...groups.flatMap((g) => Object.keys(g.sounds).map((id): [string, string] => [id, `${g.name}: ${id}`]))], this.other?.id ?? "", (id) => {
      if (!id) { this.other = null; return this.draw(); }
      void this.make(id, null, BANK[id as SoundId].recorded ? "recorded" : "made").then((x) => { this.other = { id, is: measure(x) }; this.draw(); });
    }, { "aria-label": "Compare with" });
    const text = () => report(this.id, m1, sound.about) + (this.other ? `\n\nAgainst ${this.other.id}: ${compare(m1, this.other.is).join(", ") || "nearly the same"}` : "");
    const facts = [["Loudness", `${m1.loud.toFixed(1)} dB`], ["Length", `${m1.seconds.toFixed(2)} s`], ["To its peak", `${m1.attack.toFixed(1)} ms`], ["20 dB softer after", `${Math.round(m1.fall20)} ms`], ["Noise", `${Math.round(m1.noise * 100)}%`], ["Tones", m1.tones.slice(0, 3).map((t) => `${Math.round(t.from)}${Math.abs(t.to / t.from - 1) > 0.04 ? `→${Math.round(t.to)}` : ""} Hz`).join(", ") || "none"]];
    this.el.replaceChildren(
      h("div", { class: "bar" }, h("h2", {}, this.id), h("div", { class: "row" }, button("▶ Play", () => void this.listen(), { class: "main", title: "Space" }), button("½ speed", () => void this.listen(0.5)), button("Stop", () => this.stop()), button("As in the game", () => void play(this.id), { title: "With the hall, the volume sliders, and another take each time" }),
        !!sound.recorded && choice([["recorded", "Recording"], ["made", "Made"]] as const, this.source, (v) => { this.source = v; void this.work(); }, "Which one"))),
      h("p", { class: "character" }, character(m1).join(", ")), picture, this.source === "made" ? this.lanes(sound, m1.seconds) : h("p", { class: "hint" }, "The game plays this recording. The made sound behind it is what its layers are for, and plays if the recording can't be read."),
      h("dl", { class: "facts" }, ...facts.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])), bands,
      h("div", { class: "row" }, pickOther, button("Copy as text", () => void navigator.clipboard.writeText(text()), { title: "Everything here in words and numbers, to paste into a chat with Claude" })),
      ...(this.other ? [h("p", { class: "character" }, `Against ${this.other.id}: ${compare(m1, this.other.is).join(", ") || "nearly the same"}`), spectrogram(this.other.is, 120, seconds)] : []));
  }

  /** When each layer sounds, under the waveform. Drag one to move it, or its end to make it longer. */
  private lanes(s: Sound, seconds: number) {
    const box = h("div", { class: "lanes" });
    s.layers.forEach((l, i) => {
      const at = ["sounds", this.id, "layers", i], key = keyOf(at), start = l.at ?? 0, long = Math.min(seconds - start, layerLength(l) - start), color = COLORS[i % COLORS.length], pct = (v: number) => `${Math.min(100, (v / seconds) * 100)}%`;
      const bar = h("button", { type: "button", style: `left:${pct(start)};width:${pct(Math.max(0.004, long))};--c:${color};opacity:${this.solo === null || this.solo === i ? 1 : 0.3}`, title: `${layerName(l, i)}, from ${start} s`, "aria-pressed": app.selected.includes(key), "aria-label": layerName(l, i) }, h("i", {}));
      const grab = (end: boolean) => (e: PointerEvent) => {
        e.stopPropagation();
        const full = box.getBoundingClientRect().width - 150, to = (v: number) => Math.round(v * 1e4) / 1e4;
        let moved = false;
        drag(e, (dx) => {
          if (!moved && Math.abs(dx) < 3) return;
          moved = true;
          const by = (dx / full) * seconds;
          if (end) { const d = Math.max(0.0005, to(l.d + by / 5.5)); bar.style.width = pct(long + (d - l.d) * 5.5); store.apply(app.path, [[[...at, "d"], d]], "Length of a layer", `${key}d`); } else { const t = Math.max(0, to(start + by)); bar.style.left = pct(t); store.apply(app.path, [[[...at, "at"], t]], "Start of a layer", `${key}at`); }
        }, () => { store.settle(); app.select([key]); });
      };
      bar.addEventListener("pointerdown", grab(false));
      bar.querySelector("i")!.addEventListener("pointerdown", grab(true));
      box.append(h("div", {}, h("span", {}, button(layerName(l, i), () => app.select([key]), { class: "link" }), button("S", () => { this.solo = this.solo === i ? null : i; void this.work().then(() => this.listen()); }, { class: "icon", title: "Hear only this one", "aria-label": `Hear only ${layerName(l, i)}`, "aria-pressed": this.solo === i })), h("div", { class: "lane" }, bar)));
    });
    return box;
  }

  groups(): Group[] {
    const { sounds } = store.files[app.path] as { sounds: Record<string, Sound> }, s = sounds[this.id] ?? Object.values(sounds)[0];
    const layer = (kind: string): Layer => ({ ...(kind === "noise" ? { noise: "white", filter: ["band", 2000, 1] } : kind === "ringing" ? { modes: [[900, 1, 0.08], [2100, 0.6, 0.05], [3700, 0.4, 0.03]] } : kind === "push" ? { pulse: 0.02 } : { wave: "fold", pitch: 200, morph: 0.3 }), gain: 0.5, at: 0, d: 0.05 }) as Layer;
    return [
      { name: `Layers of ${this.id}`, rows: s.layers.map((l, i) => ({ key: keyOf(["sounds", this.id, "layers", i]), label: layerName(l, i), note: [at0(l.pitch) && `${Math.round(at0(l.pitch)!)} Hz`, `${Math.round(l.gain * 100) / 100}`].filter(Boolean).join(", "), color: COLORS[i % COLORS.length] })),
        add: { options: [["wave", "Wave"], ["noise", "Noise"], ["ringing", "Struck object"], ["push", "Push of an explosion"]], make: (kind) => { store.apply(app.path, [[["sounds", this.id, "layers", s.layers.length], layer(kind)]], "Add layer"); app.select([keyOf(["sounds", this.id, "layers", s.layers.length])]); } } },
      { name: "Sounds", rows: Object.entries(sounds).map(([id, x]) => ({ key: keyOf(["sounds", id]), label: id, note: x.recorded ? "recorded" : x.about })) },
    ];
  }
  play() { return "/test/?map=arena"; }
}
