import type { Key as Frame, Clip } from "../src/clips.ts";
import { app, keyOf } from "./app.ts";
import { button, choice, drag, h, select } from "./dom.ts";
import { get, store, type Op } from "./store.ts";

export interface MomentInfo {
  id: string;
  label: string;
  /** How long the game takes for it, in seconds. */
  length: number;
  /** Goes on for as long as it lasts, so it starts over without a rest. */
  repeats?: boolean;
  /** Times in the file that can be dragged along with it, such as the steps of a reload. */
  steps?: { at: (string | number)[]; label: string; time: number }[];
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** Plays a moment of a gun, a hand or an enemy, and has its keyframes. */
export class Timeline {
  readonly el = h("section", { class: "timeline", "aria-label": "Timeline" });
  moment = "idle";
  time = 0;
  playing = true;
  speed = 1;
  /** Seconds until it starts again. */
  length = 1;
  private moments: MomentInfo[] = [];
  private targets: string[] = [];
  private head = h("i", { class: "now" });
  private clock = h("output", {});
  onmoment: () => void = () => {};

  show(moments: MomentInfo[], targets: string[]) {
    this.moments = moments;
    this.targets = targets;
    if (!moments.some((m) => m.id === this.moment)) { this.moment = moments[0].id; this.time = 0; }
    this.draw();
  }
  private get info() { return this.moments.find((m) => m.id === this.moment)!; }
  private get clip(): Clip | undefined { return get(store.files[app.path], ["clips", this.moment]); }

  start(moment: string) { this.moment = moment; this.time = 0; this.playing = true; this.onmoment(); this.draw(); }

  /** Moves on. Returns the times it went from and to, or null when it stands still. */
  tick(dt: number): [from: number, to: number] | null {
    if (!this.playing) return null;
    const from = this.time;
    this.time += dt * this.speed;
    // A short rest before it starts over, so that the end can be seen.
    if (this.time > this.length + (this.info.repeats ? 0 : 0.35)) this.time = 0;
    this.place();
    return [from > this.time ? -1 : from, this.time];
  }
  private place() {
    this.head.style.left = `${Math.min(100, (this.time / this.length) * 100)}%`;
    this.clock.textContent = `${Math.min(this.time, this.length).toFixed(2)} / ${this.length.toFixed(2)} s`;
  }

  draw() {
    const { info, clip } = this;
    this.length = Math.max(0.05, info.length, clip?.length ?? 0);
    const lane = (...inside: Node[]) => h("div", { class: "lane" }, ...inside), at = (t: number) => `left:${(t / this.length) * 100}%`;
    const seek = (e: PointerEvent, area: HTMLElement) => {
      const box = area.getBoundingClientRect(), to = (x: number) => { this.time = Math.max(0, Math.min(this.length, ((x - box.left) / box.width) * this.length)); this.place(); };
      this.playing = false;
      to(e.clientX);
      drag(e, (_x, _y, now) => to(now.clientX), () => this.draw());
    };
    const ruler = lane(...Array.from({ length: 10 }, (_, i) => h("small", { style: `left:${i * 10}%` }, ((this.length * i) / 10).toFixed(this.length < 2 ? 2 : 1))));
    ruler.classList.add("ruler");
    ruler.addEventListener("pointerdown", (e) => seek(e, ruler));
    const move = (e: PointerEvent, el: HTMLElement, from: number, low: number, high: number, write: (t: number) => Op[], tag: string, done?: () => void) => {
      const wide = el.parentElement!.getBoundingClientRect().width;
      let moved = false;
      drag(e, (dx) => {
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        const t = round(Math.max(low, Math.min(high, from + (dx / wide) * this.length)));
        el.style.left = `${(t / this.length) * 100}%`;
        if (el.classList.contains("key")) { this.time = t; this.place(); }
        store.apply(app.path, write(t), "Timing", tag);
      }, () => { store.settle(); if (moved) this.draw(); else done?.(); });
    };
    const steps = info.steps?.length ? h("div", { class: "track" }, h("span", {}, "Steps"), lane(...info.steps.map((st, i, all) => {
      const flag = h("button", { type: "button", class: "step", style: at(st.time), title: `${st.label}, drag to move` }, st.label);
      flag.addEventListener("pointerdown", (e) => move(e, flag, st.time, (all[i - 1]?.time ?? 0) + 0.005, (all[i + 1]?.time ?? info.length) - 0.005, (t) => [[st.at, t]], keyOf(st.at)));
      return flag;
    }))) : null;
    const tracks = Object.entries(clip?.tracks ?? {}).map(([target, keys]) => {
      const row = lane(...keys.map((k, i) => {
        const place = ["clips", this.moment, "tracks", target, i], key = keyOf(place), dot = h("button", { type: "button", class: "key", style: at(k.at), "aria-label": `${target} at ${k.at} seconds`, "aria-pressed": app.selected.includes(key) });
        dot.addEventListener("pointerdown", (e) => {
          this.playing = false;
          move(e, dot, k.at, i ? keys[i - 1].at + 0.005 : 0, keys[i + 1] ? keys[i + 1].at - 0.005 : this.length, (t) => [[[...place, "at"], t]], key);
          this.time = k.at;
          this.place();
          app.select(e.shiftKey ? [...app.selected, key] : [key]);
        });
        return dot;
      }));
      return h("div", { class: "track" }, h("span", {}, target, button("◆", () => this.add(target), { class: "icon", title: "Add a key at the green line", "aria-label": `Add a key to ${target}` }), button("×", () => this.clear(target), { class: "icon", "aria-label": `Remove ${target}` })), row);
    });
    const free = this.targets.filter((t) => !clip?.tracks[t]);
    this.head.remove();
    const area = h("div", { class: "tracks" }, h("div", { class: "track" }, h("span", {}, ""), ruler), steps, ...tracks, h("div", { class: "over" }, this.head));
    const top = this.el.querySelector(".tracks")?.scrollTop ?? 0;
    this.el.replaceChildren(h("div", { class: "bar" },
      choice(this.moments.map((m) => [m.id, m.label + (get(store.files[app.path], ["clips", m.id]) ? " ◆" : "")] as const), this.moment, (m) => this.start(m), "Moment"),
      button(this.playing ? "Pause" : "Play", () => { this.playing = !this.playing; if (this.playing && this.time >= this.length) this.time = 0; this.draw(); }, { class: "main", title: "Space" }),
      choice([["1", "1×"], ["0.25", "¼×"], ["0.1", "⅒×"]] as const, String(this.speed) as "1", (v) => { this.speed = Number(v); this.draw(); }, "Speed"), this.clock,
      free.length > 0 && select([["", "Animate…"], ...free.map((t): [string, string] => [t, t])], "", (t) => { if (t) this.add(t); }, { "aria-label": "Add keyframes to" })), area);
    area.scrollTop = top;
    this.place();
  }

  /** A key where the time is, with what the motion is there. */
  private add(target: string) {
    const { clip, info } = this, length = clip?.length ?? round(info.length), keys = clip?.tracks[target] ?? [];
    let t = round(Math.min(this.time, length));
    if (!keys.length) {
      if (t < 0.01 || t > length - 0.01) t = round(length / 2);
      const track: Frame[] = [{ at: 0 }, { at: t, move: [0, 0, 0], turn: [0, 0, 0] }, { at: length }];
      store.apply(app.path, clip ? [[["clips", this.moment, "tracks", target], track]] : [[["clips"], { ...store.files[app.path].clips, [this.moment]: { length, tracks: { [target]: track } } }]], `Animate ${target}`);
      app.select([keyOf(["clips", this.moment, "tracks", target, 1])]);
      return;
    }
    if (keys.some((k) => Math.abs(k.at - t) < 0.004)) return;
    const i = keys.findIndex((k) => k.at > t), n = i < 0 ? keys.length : i, a = keys[Math.max(0, n - 1)], b = keys[Math.min(n, keys.length - 1)], k = b.at > a.at ? (t - a.at) / (b.at - a.at) : 0;
    const between = (p: "move" | "turn") => [0, 1, 2].map((j) => round((a[p]?.[j] ?? 0) + ((b[p]?.[j] ?? 0) - (a[p]?.[j] ?? 0)) * k)) as [number, number, number];
    const size = (a.size || b.size) && [0, 1, 2].map((j) => round((a.size?.[j] ?? 1) + ((b.size?.[j] ?? 1) - (a.size?.[j] ?? 1)) * k)) as [number, number, number];
    store.apply(app.path, [[["clips", this.moment, "tracks", target], [...keys.slice(0, n), { at: t, move: between("move"), turn: between("turn"), ...(size && { size }) }, ...keys.slice(n)]]], `Key for ${target}`);
    app.select([keyOf(["clips", this.moment, "tracks", target, n])]);
  }
  private clear(target: string) {
    const rest = { ...this.clip!.tracks };
    delete rest[target];
    store.apply(app.path, tidyClips(store.files[app.path].clips, this.moment, rest), `Remove ${target}`);
    app.select([]);
  }
}

/** Leaves out what has become empty, so that nothing useless stays in the file. */
export function tidyClips(clips: Record<string, Clip>, moment: string, tracks: Clip["tracks"]): Op[] {
  const left = Object.fromEntries(Object.entries(tracks).filter(([, keys]) => keys.length));
  if (Object.keys(left).length) return [[["clips", moment, "tracks"], left]];
  const rest = { ...clips };
  delete rest[moment];
  return [Object.keys(rest).length ? [["clips"], rest] : [["clips"], undefined]];
}
