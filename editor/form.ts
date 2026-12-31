import { CURVES, MOMENTS } from "../tools/check.ts";
import { fieldOf, type Field, type Key } from "../tools/fields.ts";
import { SOUND_FILES } from "../content/index.ts";
import { button, drag, h, select } from "./dom.ts";
import { play } from "./live.ts";
import { outlines } from "./outline.ts";
import { newPart, newPiece, newShape } from "./shapes.ts";
import { get, kindOf, store, type Op, type Path } from "./store.ts";

// Shows any value of any asset file with the right controls for it. There is no list of what a file has: a value that is in the file is
// shown, so nothing can be missing here. fields.ts only adds names, units and explanations.

export interface FormOptions {
  /** Keys that are shown somewhere else. */
  skip?: string[];
  /** Goes to a sound in the sound lab. */
  openSound?: (id: string) => void;
  /** The form has changed the file. */
  changed?: () => void;
}

const opened = new Set<string>(JSON.parse(localStorage.getItem("editor.open") ?? '["stats","fire","movement","colors","numbers","behaviours"]'));
const plain = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const numbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === "number");
const tidy = (n: number, digits = 5) => String(Math.round(n * 10 ** digits) / 10 ** digits);
const words = (list: readonly Key[]) => list.join(".");
/** Names under these are made up by whoever writes the file, so all of them are alike. */
const FREE = new Set(["sounds", "joints", "hinges", "tracks", "clips", "voice"]);
/** What says which of several designs an object follows. */
const TYPE = ["type", "shape", "kind"];

/** Every other object in a place like this one, in all files of its kind. */
function siblings(path: Path, at: readonly Key[]): any[] {
  const kind = kindOf(path);
  // Those that take their body from another file have little of their own, which says nothing about what others need.
  let found: any[] = store.list(kind).map((p) => store.files[p]).filter((f) => kind !== "enemies" || !f.basedOn === !store.files[path].basedOn), above: Key = "";
  if (kind === "abilities" && at.length) found = [Object.fromEntries(Object.entries(found[0]).filter(([, v]) => plain(v)))];
  for (const [i, k] of at.entries()) {
    const any = typeof k === "number" || (FREE.has(String(above)) && kind !== "weapons") || (kind === "abilities" && i === 0);
    found = found.flatMap((o) => (!o || typeof o !== "object" ? [] : any ? Object.values(o) : k in o ? [o[k]] : []));
    above = k;
  }
  const mine = get(store.files[path], at), type = plain(mine) && TYPE.find((t) => typeof mine[t] === "string");
  return found.filter((o) => plain(o) && (!type || o[type] === mine[type]));
}

/** An object of one design turned into another: it gets what every one of those has, and loses what none has. */
function redesign(path: Path, at: readonly Key[], key: string, to: string): any {
  const mine = get(store.files[path], at), kind = kindOf(path);
  const fresh: any = key === "type" ? newPiece(to as never, kind === "objects") : key === "shape" ? newPart(to, mine.bone) : key === "kind" && kind === "maps" && mine.kind in { frustum: 1, prism: 1, ring: 1, octa: 1 } ? newShape(to) : null;
  if (!fresh) return { ...mine, [key]: to };
  const shared = ["id", "pos", "rot", "x", "y", "z", "role", "tone", "color", "group", "bone", "mirror", "opacity", "pulse", "zone", "molt", "piece", "warn", "swing", "spin", "aim", "phase"];
  const out = Object.fromEntries(Object.entries(mine).filter(([k]) => shared.includes(k) || k in fresh));
  return { ...fresh, ...out, [key]: to };
}

export class Form {
  readonly el = h("div", { class: "form" });
  private path: Path = "";
  private ats: Key[][] = [[]];
  private options: FormOptions = {};
  /** The user is typing, so the form waits before it draws itself again. */
  private typing = false;
  private stale = false;

  constructor() {
    this.el.addEventListener("focusout", () => { if (this.typing) { this.typing = false; store.settle(); if (this.stale) setTimeout(() => { if (!this.typing) this.draw(); }); } });
  }

  /** Shows what is at these places of a file. A change goes to all of them, as far as they have that value. */
  show(path: Path, ats: Key[][], options: FormOptions = {}) {
    this.typing = false;
    Object.assign(this, { path, ats, options });
    this.draw();
  }
  /** The file has changed. */
  refresh() { if (this.typing) this.stale = true; else this.draw(); }

  private draw() {
    this.stale = false;
    const { path, ats } = this, value = get(store.files[path], ats[0]), top = this.el.parentElement?.scrollTop ?? 0;
    const focus = (document.activeElement as HTMLElement | null)?.dataset.at;
    if (value === undefined) return this.el.replaceChildren();
    this.el.replaceChildren(...(plain(value) ? this.section(value, []) : [this.row(value, [])]));
    if (focus) this.el.querySelector<HTMLElement>(`[data-at="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    if (this.el.parentElement) this.el.parentElement.scrollTop = top;
  }

  private field(rel: Key[]): Field { return fieldOf(kindOf(this.path), [...this.ats[0], ...rel]); }
  private set(rel: Key[], value: unknown, tag?: string) {
    const ops: Op[] = this.ats.filter((at, i) => !i || get(store.files[this.path], [...at, ...rel.slice(0, -1)]) !== undefined).map((at) => [[...at, ...rel], value]);
    store.apply(this.path, ops, this.field(rel).label || "Change", tag);
    this.options.changed?.();
  }
  private all() { return store.content; }

  /** Every value of an object, then what else it could have. */
  private section(value: Record<string, any>, rel: Key[]): Node[] {
    const at = [...this.ats[0], ...rel], field = this.field(rel), many = this.ats.length > 1, skip = rel.length ? [] : this.options.skip ?? [];
    const keys = Object.keys(value).filter((k) => !skip.includes(k) && !(k === "id" && (!at.length || many)) && !(k === "clips" || k === "tracks") && this.field([...rel, k]).as !== "hidden" && (!many || this.ats.every((a) => get(store.files[this.path], [...a, ...rel, k]) !== undefined)));
    const like = siblings(this.path, at), simple = keys.filter((k) => !this.nested(value[k], [...rel, k])), deep = keys.filter((k) => this.nested(value[k], [...rel, k]));
    const mayGo = (k: string) => !!field.keys || !!(FREE.has(String(at.at(-1))) && at.at(-1) !== "sounds") || at.at(-1) === "behaviours" || like.some((o) => !(k in o));
    const out: Node[] = [...simple, ...deep].map((k) => this.row(value[k], [...rel, k], mayGo(k) ? () => { this.set([...rel, k], undefined); this.draw(); } : undefined));
    // What others like it have and this one doesn't, with the value from there.
    const more = new Map<string, any>();
    for (const o of like) for (const [k, v] of Object.entries(o)) if (!(k in value) && !more.has(k) && k !== "id" && k !== "clips" && !skip.includes(k)) more.set(k, v);
    const listed = field.keys?.(this.all(), store.files[this.path]) ?? (at.at(-1) === "voice" ? MOMENTS : []);
    for (const k of listed) if (!(k in value) && !more.has(k)) more.set(k, at.at(-1) === "voice" ? { sound: Object.keys(SOUND_FILES.enemies.sounds)[0], gain: 1 } : 1);
    if (field.keys) for (const k of [...more.keys()]) if (!listed.includes(k)) more.delete(k);
    // A joint of another object would not be there.
    if (kindOf(this.path) === "objects") for (const k of ["group", "parent"]) if (more.has(k)) { const mine = Object.keys(store.files[this.path].joints ?? {}).filter((j) => j !== at.at(-1)); if (mine.length) more.set(k, mine[0]); else more.delete(k); }
    if (more.size) out.push(select([["", "Add…"], ...[...more.keys()].map((k): [string, string] => [k, this.field([...rel, k]).label])], "", (k) => { if (k) { this.set([...rel, k], structuredClone(more.get(k))); opened.add(k); this.draw(); } }, { class: "add", "aria-label": `Add to ${field.label || "this"}` }));
    return out;
  }

  private nested(v: unknown, rel: Key[]) {
    if (this.curved(rel)) return false;
    if (plain(v)) return true;
    return Array.isArray(v) && v.length > 0 && !numbers(v) && !v.every((x) => typeof x === "string") && !this.special(rel);
  }
  /** A number that may change over time. */
  private curved(rel: Key[]) {
    const at = [...this.ats[0], ...rel];
    if (kindOf(this.path) !== "sounds" || !at.includes("layers") || at.includes("vary")) return false;
    const [a, b] = [at.at(-2), at.at(-1)];
    return b === "pitch" || b === "morph" || (a === "comb" && b === "hz") || (a === "fm" && b === "depth") || (a === "filter" && b === 1) || (a === "am" && b === 0);
  }
  private special(rel: Key[]) { const at = [...this.ats[0], ...rel]; return at.includes("layers") && ["filter", "am"].includes(String(at.at(-1))) || this.jointed(at); }
  /** Joints of enemies are lists: what they hang from, and where they are. */
  private jointed(at: Key[]) { return at.at(-2) === "joints" && kindOf(this.path) === "enemies"; }

  private row(v: any, rel: Key[], remove?: () => void): HTMLElement {
    const field = this.field(rel), id = words(rel), key = String(rel.at(-1) ?? ""), gone = remove && button("×", remove, { class: "icon", title: `Remove ${field.label.toLowerCase()}`, "aria-label": `Remove ${field.label.toLowerCase()}` });
    if (!this.nested(v, rel)) {
      const label = h("label", { title: field.help }, field.label, field.unit && h("small", {}, field.unit === "rad" ? "°" : field.unit)), control = this.control(v, rel, field);
      const wide = control.classList.contains("wide"), row = h("div", { class: wide ? "field tall" : "field" }, label, h("div", { class: "control" }, control, gone));
      if (typeof v === "number") this.scrub(label, control.querySelector("input") ?? control as HTMLInputElement);
      return row;
    }
    const list = Array.isArray(v), inner = h("div", { class: "inner" }), remember = key || "list";
    const fill = () => inner.replaceChildren(...(list ? this.list(v, rel) : this.section(v, rel)));
    const box = h("details", { open: opened.has(remember), on: { toggle: () => { if (box.open) { opened.add(remember); if (!inner.firstChild) fill(); } else opened.delete(remember); localStorage.setItem("editor.open", JSON.stringify([...opened])); } } },
      h("summary", { title: field.help }, h("span", {}, field.label), h("small", {}, list ? String(v.length) : this.brief(v)), gone), inner);
    box.dataset.at = id;
    if (box.open) fill();
    return box;
  }
  /** A few words about a closed section. */
  private brief(v: Record<string, any>) {
    const first = v.sound ?? v.kind ?? v.where ?? v.mode ?? v.scene;
    return typeof first === "string" ? first : "";
  }

  /** Lists of objects, or of points. */
  private list(v: any[], rel: Key[]): Node[] {
    const field = this.field(rel), one = field.label.replace(/s$/, ""), add = (value: unknown) => { this.set([...rel, v.length], value); this.draw(); }, drop = (i: number) => () => { this.set(rel, v.filter((_, j) => j !== i)); this.draw(); };
    if (field.as === "outline") return [this.outline(rel)];
    if (v.every(plain)) return [...v.map((x, i) => {
      const name = `${rel.join(".")}.${i}`, inner = h("div", { class: "inner" }, ...this.section(x, [...rel, i]));
      return h("details", { open: opened.has(name) || v.length < 3, class: "card", on: { toggle: (e) => { if ((e.target as HTMLDetailsElement).open) opened.add(name); else opened.delete(name); } } },
        h("summary", {}, h("span", {}, x.name ?? x.id ?? `${one} ${i + 1}`), h("small", {}, field.keys ? Object.entries(x).map(([k, n]) => `${n} ${k}`).join(", ") : this.brief(x)), button("×", drop(i), { class: "icon", "aria-label": `Remove ${one.toLowerCase()} ${i + 1}` })), inner);
    }), button(`Add ${one.toLowerCase()}`, () => add(structuredClone(v.at(-1) ?? {})), { class: "add" })];
    // Rows of numbers, which may start with a name.
    return [h("div", { class: "table" }, field.parts && h("div", { class: "line head" }, ...field.parts.map((p) => h("small", {}, p)), h("span", {})), ...v.map((x: any[], i) => h("div", { class: "line" }, ...x.map((_, j) => this.control(x[j], [...rel, i, j], typeof x[j] === "string" ? field : { ...field, options: undefined }, `${field.label} ${i + 1}`)),
      button("×", drop(i), { class: "icon", "aria-label": `Remove row ${i + 1}` })))), button("Add row", () => add(structuredClone(v.at(-1) ?? [0, 0, 0])), { class: "add" })];
  }

  private control(v: any, rel: Key[], field: Field, label = field.label): HTMLElement {
    const id = words(rel), again = (value: unknown) => { this.set(rel, value); this.draw(); };
    const again2 = (to: string, type: string) => { const parent = rel.slice(0, -1); this.set(parent, redesign(this.path, [...this.ats[0], ...parent], type, to)); this.draw(); };
    if (v === null) return h("div", { class: "row" }, h("span", {}, "Off"), button("Turn on", () => again({ sound: "step", gain: 1 })));
    if (this.curved(rel)) return this.curve(v, rel, field);
    if (typeof v === "boolean") return h("input", { type: "checkbox", checked: v, "aria-label": label, "data-at": id, on: { change: (e) => again((e.target as HTMLInputElement).checked) } });
    if (typeof v === "number") return this.number(v, rel, field, label);
    if (typeof v === "string") {
      if (field.as === "sound") return this.sound(v, rel, label);
      if (field.options) { const list = field.options(this.all(), store.files[this.path]), type = String(rel.at(-1)); return select(list.includes(v) ? list : [v, ...list], v, (to) => { if (TYPE.includes(type) && this.ats.length === 1) again2(to, type); else again(to); }, { "data-at": id, "aria-label": label }); }
      if (/^#[0-9a-f]{6}$/i.test(v)) return this.color(v, rel, label);
      if (field.as === "text") return h("textarea", { rows: 2, class: "wide", "aria-label": label, "data-at": id, on: { input: (e) => { this.typing = true; this.set(rel, (e.target as HTMLTextAreaElement).value, id); } } }, v);
      return h("input", { value: v, "aria-label": label, "data-at": id, spellcheck: "false", on: { input: (e) => { this.typing = true; this.set(rel, (e.target as HTMLInputElement).value, id); } } });
    }
    if (field.as === "key") return h("div", { class: "row" }, ...(v as string[]).map((k, i) => this.key(k, [...rel, i])));
    if (rel.length && this.special(rel) || this.jointed([...this.ats[0], ...rel])) return this.mixed(v, rel, field);
    if (numbers(v)) return h("div", { class: "vector" }, ...v.map((n, i) => h("span", {}, field.parts?.[i] && h("small", {}, field.parts[i]), this.number(n, [...rel, i], field, `${label} ${field.parts?.[i] ?? i + 1}`))));
    // Names, such as the gates of a fight.
    const list = v as string[], options = field.options?.(this.all(), store.files[this.path]) ?? [];
    return h("div", { class: "tags" }, ...list.map((x, i) => h("span", {}, options.length ? select(options.includes(x) ? options : [x, ...options], x, (to) => again(list.map((y, j) => (j === i ? to : y))), { "aria-label": `${label} ${i + 1}` }) : x, button("×", () => again(list.filter((_, j) => j !== i)), { class: "icon", "aria-label": `Remove ${x}` }))),
      options.length > 0 && button("+", () => again([...list, options.find((o) => !list.includes(o)) ?? options[0]]), { class: "icon", "aria-label": `Add to ${label.toLowerCase()}` }));
  }

  private number(v: number, rel: Key[], field: Field, label: string): HTMLInputElement {
    const turn = field.unit === "rad" ? 180 / Math.PI : 1, id = words(rel), shown = v * turn, step = field.step ?? (turn !== 1 ? 1 : Math.abs(shown) < 1 ? 0.01 : Math.abs(shown) < 20 ? 0.1 : 1);
    const put = (n: number) => this.set(rel, turn === 1 ? n : n / turn, id);
    const input = h("input", { class: "number", inputmode: "decimal", value: tidy(shown, turn === 1 ? 5 : 2), "aria-label": label, "data-at": id, on: {
      input: () => { this.typing = true; const n = Number(input.value.replace(",", ".")); const ok = input.value.trim() !== "" && Number.isFinite(n); input.classList.toggle("bad", !ok); if (ok) put(n); },
      keydown: (e) => {
        if (e.key === "Enter") input.blur();
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        this.typing = true;
        const n = Number(input.value) + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
        input.value = tidy(n);
        put(n);
      },
      focus: () => input.select(),
    } });
    input.dataset.step = String(step);
    return input;
  }
  /** Drag a name sideways to change its number. */
  private scrub(label: HTMLElement, input: HTMLInputElement) {
    if (!input.classList.contains("number")) return;
    label.classList.add("scrub");
    label.addEventListener("pointerdown", (e) => {
      const from = Number(input.value), step = Number(input.dataset.step);
      drag(e, (dx, _, now) => {
        const n = from + Math.round(dx / 4) * step * (now.shiftKey ? 10 : 1);
        if (tidy(n) === input.value) return;
        input.value = tidy(n);
        input.dispatchEvent(new Event("input"));
      }, () => { this.typing = false; store.settle(); if (this.stale) this.draw(); });
    });
  }

  private sound(v: string, rel: Key[], label: string) {
    const groups = store.list("sounds").map((p) => store.files[p]);
    const pick = h("select", { "aria-label": label, "data-at": words(rel), on: { change: () => { this.set(rel, pick.value); void play(pick.value); } } },
      ...groups.map((g) => h("optgroup", { label: g.name }, ...Object.keys(g.sounds).map((s) => h("option", { value: s, selected: s === v }, s)))));
    return h("div", { class: "row" }, pick, button("▶", () => void play(pick.value), { class: "icon", "aria-label": "Play" }), this.options.openSound && button("Edit", () => this.options.openSound!(pick.value), { class: "link" }));
  }

  private color(v: string, rel: Key[], label: string) {
    const id = words(rel), text = h("input", { value: v, class: "hex", "aria-label": `${label} as text`, "data-at": id, on: { input: () => { this.typing = true; const ok = /^#[0-9a-f]{6}$/i.test(text.value); text.classList.toggle("bad", !ok); if (ok) { well.value = text.value; this.set(rel, text.value, id); } } } });
    const well = h("input", { type: "color", value: v, "aria-label": label, on: { input: () => { this.typing = true; text.value = well.value; this.set(rel, well.value, id); }, change: () => { this.typing = false; store.settle(); if (this.stale) this.draw(); } } });
    return h("div", { class: "row" }, well, text);
  }

  private key(v: string, rel: Key[]) {
    const b = button(v || "none", () => {
      b.textContent = "Press a key…";
      const take = (e: Event, code: string) => { e.preventDefault(); e.stopPropagation(); stop(); this.set(rel, code); this.draw(); };
      const key = (e: KeyboardEvent) => take(e, e.code === "Escape" ? v : e.code === "Delete" || e.code === "Backspace" ? "" : e.code), mouse = (e: MouseEvent) => take(e, `Mouse${e.button}`);
      const stop = () => { removeEventListener("keydown", key, true); removeEventListener("mousedown", mouse, true); };
      addEventListener("keydown", key, true);
      setTimeout(() => addEventListener("mousedown", mouse, true));
    });
    return b;
  }

  /** A number, or how it moves from one to another. */
  private curve(v: number | [string, ...number[]], rel: Key[], field: Field): HTMLElement {
    const NAMES: Record<string, string[]> = { drop: ["from", "to", "in s"], glide: ["from", "to", "in s"], line: ["from", "to", "in s"], rise: ["from", "to", "in s"], wobble: ["around", "by", "a second", "starts at"], beat: ["usually", "then", "at s", "for s"] };
    const SHAPES: [string, string][] = [["steady", "Steady"], ["drop", "Drops fast, then slowly"], ["glide", "Glides"], ["line", "In a line"], ["rise", "Rises faster and faster"], ["wobble", "Wobbles"], ["beat", "Jumps for a moment"]];
    const shape = typeof v === "number" ? "steady" : v[0], from = typeof v === "number" ? v : v[1];
    const pick = select(SHAPES, shape, (to) => {
      const old = Array.isArray(v) ? v.slice(1) as number[] : [from, from * 0.5, 0.1];
      this.set(rel, to === "steady" ? from : [to, ...(CURVES[to] === old.length ? old : to === "wobble" ? [from, from * 0.1, 5, 0] : to === "beat" ? [from, from * 1.5, 0.05, 0.05] : [from, from * 0.5, 0.1])]);
      this.draw();
    }, { "aria-label": `How ${field.label.toLowerCase()} moves` });
    const row = Array.isArray(v) ? (v.slice(1) as number[]).map((n, i) => h("span", {}, h("small", {}, NAMES[v[0]][i]), this.number(n, [...rel, i + 1], { ...field, step: undefined }, `${field.label} ${NAMES[v[0]][i]}`))) : [h("span", {}, this.number(from, rel, field, field.label))];
    return h("div", { class: "wide curve" }, pick, h("div", { class: "vector" }, ...row));
  }

  /** Lists with something else in each place: a filter, a pulse, or a joint. */
  private mixed(v: any[], rel: Key[], field: Field): HTMLElement {
    const at = String(rel.at(-1)), options = field.options?.(this.all(), store.files[this.path]) ?? [];
    if (at === "filter") return h("div", { class: "wide" }, select([["low", "Lets the low through"], ["band", "Only around a pitch"], ["high", "Lets the high through"]], v[0], (to) => { this.set([...rel, 0], to); this.draw(); }, { "aria-label": "Filter" }), this.curve(v[1], [...rel, 1], { ...field, label: "Filter pitch", options: undefined }),
      h("div", { class: "vector" }, h("span", {}, h("small", {}, "sharpness"), this.number(v[2] ?? 0.7, [...rel, 2], { label: "Sharpness", step: 0.1 }, "Sharpness"))));
    if (at === "am") return h("div", { class: "wide" }, this.curve(v[0], [...rel, 0], { ...field, label: "Pulses" }), h("div", { class: "vector" }, h("span", {}, h("small", {}, "depth"), this.number(v[1], [...rel, 1], { label: "Depth", step: 0.05 }, "Depth"))));
    return h("div", { class: "wide" }, select([["", "hangs from nothing"], ...options.filter((o) => o !== at)], v[0] ?? "", (to) => { this.set([...rel, 0], to || null); this.draw(); }, { "aria-label": `${at} hangs from` }),
      h("div", { class: "vector" }, ...(v.slice(1) as number[]).map((n, i) => h("span", {}, h("small", {}, "xyz"[i]), this.number(n, [...rel, i + 1], { label: at }, `${at} ${"xyz"[i]}`)))));
  }

  /** Points that can be dragged. The two ends of a block share one picture. */
  private outline(rel: Key[]): HTMLElement {
    const file = store.files[this.path], at = this.ats[0], key = String(rel.at(-1)), pair = key === "bottom" || key === "top", value = get(file, [...at, ...rel]);
    const change = (where: Key[]) => (points: number[][], done: boolean) => {
      this.typing = !done;
      this.set(where, points, words(where));
      if (done) { store.settle(); this.draw(); }
    };
    if (key === "icon") {
      const list = value as number[][][];
      return h("div", {}, outlines(list.map((points) => ({ points, across: 0, up: ~1 })), (n, points, done) => change([...rel, n])(points, done)) as unknown as Node, h("div", { class: "row" }, button("Add shape", () => { this.set([...rel, list.length], [[-0.3, 0.3], [0, -0.3], [0.3, 0.3]]); this.draw(); }), list.length > 1 && button("Remove last", () => { this.set(rel, list.slice(0, -1)); this.draw(); })));
    }
    const both = pair ? ["bottom", "top"].map((k) => [...rel.slice(0, -1), k]) : [rel], lists = both.map((w) => get(file, [...at, ...w]) as number[][]), three = lists[0][0].length === 3;
    const map = (points: number[][], color?: string) => (three ? { points, across: 0, up: 2, color } : pair ? { points, across: 0, up: ~1, color } : { points, across: ~0, up: 1, color });
    return h("div", {}, outlines(lists.map((l, i) => map(l, pair && i ? "var(--ink)" : undefined)), (n, points, done) => {
      // Both ends need as many corners, so a corner that is added or removed changes both.
      const other = lists[1 - n];
      if (pair && points.length !== other.length) {
        const now = lists[n], i = points.length > now.length ? points.findIndex((p, j) => p.join() !== now[j]?.join()) : now.findIndex((p, j) => p.join() !== points[j]?.join());
        const mate = points.length > now.length ? [...other.slice(0, i), other[(i - 1 + other.length) % other.length].map((v, k) => (v + other[i % other.length][k]) / 2), ...other.slice(i)] : other.filter((_, j) => j !== i);
        store.apply(this.path, [[[...at, ...both[n]], points], [[...at, ...both[1 - n]], mate]], "Corners");
        this.options.changed?.();
        return this.draw();
      }
      change(both[n])(points, done);
    }) as unknown as Node, h("small", { class: "hint" }, `${pair ? "Bottom in green, top in black, seen from above. " : ""}Double-click an edge to add a point, or a point to remove it.`));
  }
}
