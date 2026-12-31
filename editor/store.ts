import { check, type Content } from "../tools/check.ts";
import type { Key, Kind } from "../tools/fields.ts";
import { format } from "../tools/format.ts";

// The asset files as they are being edited. The editor has no format of its own: this is the JSON of the files, and what is saved is
// what the game reads. Every change goes through `apply`, which never touches the old value, so that undo only has to put it back.

export type Path = string;
/** One change: where, and the new value. Without a value it is removed. A key one past the end of a list adds to it. */
export type Op = [at: readonly Key[], value?: unknown];
interface Step { label: string; before: Record<Path, any>; after: Record<Path, any>; tag?: string; when: number }

export const get = (v: any, at: readonly Key[]): any => at.reduce((o, k) => o?.[k], v);
export const kindOf = (path: Path) => path.split(/[/.]/)[0] as Kind;
export const idOf = (path: Path) => path.replace(/^.*\/|\.json$/g, "");
const FOLDERS = ["weapons", "enemies", "factions", "maps", "sounds"] as const;

function put(o: any, at: readonly Key[], value: unknown): any {
  if (!at.length) return value;
  const [k, ...rest] = at, copy = Array.isArray(o) ? [...o] : o === undefined && typeof k === "number" ? [] : { ...o };
  if (!rest.length && value === undefined) { if (Array.isArray(copy)) copy.splice(Number(k), 1); else delete copy[k]; }
  else copy[k] = put(o?.[k], rest, value);
  return copy;
}

export class Store {
  /** The files by their path in content/. */
  files: Record<Path, any> = {};
  /** What is wrong with them at the moment. */
  problems: string[] = [];
  /** Called with the paths that changed. */
  onchange: (paths: Path[]) => void = () => {};
  onproblems: () => void = () => {};
  private saved: Record<Path, string> = {};
  private texts = new Map<Path, { of: any; text: string }>();
  private past: Step[] = [];
  private future: Step[] = [];
  private checking = 0;

  async load() {
    const { files, problems } = await (await fetch("/__editor/content")).json() as { files: Record<Path, string>; problems: string[] };
    this.saved = files;
    this.files = Object.fromEntries(Object.entries(files).map(([p, text]) => [p, JSON.parse(text)]));
    this.problems = problems;
  }

  /** Files changed on disk by someone else, such as Claude. Takes those that are not being edited here. Returns those that are. */
  async refresh(): Promise<Path[]> {
    const { files } = await (await fetch("/__editor/content")).json() as { files: Record<Path, string> }, both: Path[] = [], changed: Path[] = [];
    for (const p of new Set([...Object.keys(files), ...Object.keys(this.saved)])) {
      if (files[p] === this.saved[p]) continue;
      if (this.isDirty(p)) { both.push(p); continue; }
      changed.push(p);
      if (files[p] === undefined) { delete this.files[p]; delete this.saved[p]; } else {
        try { this.files[p] = JSON.parse(files[p]); this.saved[p] = files[p]; } catch { both.push(p); }
      }
    }
    if (changed.length) {
      // Undoing past this point would bring back the old file.
      this.past = this.past.filter((s) => !changed.some((p) => p in s.before));
      this.future = [];
      this.changed(changed);
    }
    return both;
  }

  text(path: Path): string | undefined {
    const file = this.files[path];
    if (!file) return undefined;
    const known = this.texts.get(path);
    if (known && known.of === file) return known.text;
    const text = format(file);
    this.texts.set(path, { of: file, text });
    return text;
  }
  isDirty(path: Path) { return this.text(path) !== this.saved[path]; }
  get dirty(): Path[] { return [...new Set([...Object.keys(this.files), ...Object.keys(this.saved)])].filter((p) => this.isDirty(p)); }

  get content(): Content {
    const out: Content = { weapons: {}, enemies: {}, factions: {}, maps: {}, sounds: {}, player: this.files["player.json"], abilities: this.files["abilities.json"] };
    for (const [p, f] of Object.entries(this.files)) { const kind = kindOf(p); if (kind !== "player" && kind !== "abilities") out[kind][idOf(p)] = f; }
    return out;
  }
  /** The files of one kind, in their order. */
  list(kind: Kind): Path[] {
    if (!(FOLDERS as readonly string[]).includes(kind)) return [`${kind}.json`];
    return Object.keys(this.files).filter((p) => p.startsWith(`${kind}/`)).sort((a, b) => this.files[a].order - this.files[b].order);
  }

  /** Makes changes as one step to undo. Steps with the same tag that follow each other closely become one, such as while a number is dragged. */
  apply(path: Path, ops: Op[], label: string, tag?: string) {
    // From the end of a list, so that a removal doesn't move the ones still to come.
    const removals = ops.filter((o) => o[1] === undefined).sort((a, b) => Number(b[0].at(-1)) - Number(a[0].at(-1)) || 0);
    let file = this.files[path];
    for (const [at, value] of [...ops.filter((o) => o[1] !== undefined), ...removals]) file = put(file, at, value);
    this.step({ [path]: file }, label, tag);
  }
  /** Adds, replaces or (with null) removes whole files. */
  step(files: Record<Path, any>, label: string, tag?: string) {
    const last = this.past.at(-1), now = performance.now(), before = Object.fromEntries(Object.keys(files).map((p) => [p, this.files[p] ?? null]));
    if (tag && last?.tag === tag && now - last.when < 1200 && !this.future.length) Object.assign(last, { after: files, when: now });
    else {
      this.past.push({ label, before, after: files, tag, when: now });
      if (this.past.length > 300) this.past.shift();
    }
    this.future = [];
    this.put(files);
  }
  /** Ends a drag, so that the next one is a step of its own. */
  settle() { const last = this.past.at(-1); if (last) last.tag = undefined; }

  get canUndo() { return this.past.at(-1)?.label; }
  get canRedo() { return this.future.at(-1)?.label; }
  undo() { const s = this.past.pop(); if (s) { this.future.push(s); this.put(s.before); } return s; }
  redo() { const s = this.future.pop(); if (s) { this.past.push(s); s.tag = undefined; this.put(s.after); } return s; }

  private put(files: Record<Path, any>) {
    for (const [p, f] of Object.entries(files)) if (f === null) delete this.files[p]; else this.files[p] = f;
    this.changed(Object.keys(files));
  }
  private changed(paths: Path[]) {
    clearTimeout(this.checking);
    this.checking = window.setTimeout(() => { this.problems = check(this.content); this.onproblems(); }, 250);
    this.onchange(paths);
  }

  /** Writes every change to content/. Returns what is wrong, or nothing. */
  async save(): Promise<string[]> {
    const dirty = this.dirty, files = Object.fromEntries(dirty.filter((p) => this.files[p]).map((p) => [p, this.files[p]])), removed = dirty.filter((p) => !this.files[p]);
    if (!dirty.length) return [];
    const res = await fetch("/__editor/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ files, removed, before: Object.fromEntries(dirty.map((p) => [p, this.saved[p] ?? ""])) }) });
    const answer = await res.json() as { problems: string[]; files?: Record<Path, string> };
    // A change made while it was saving stays unsaved, because it is compared with this.
    if (!answer.problems.length) this.saved = answer.files!;
    return answer.problems;
  }
}
export const store = new Store();
