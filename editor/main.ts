import type { Kind } from "../tools/fields.ts";
import { OBJECTS } from "../src/map.ts";
import { app, keyOf, placeOf, type Group, type Tab } from "./app.ts";
import { ask, button, choice, h, select, tell } from "./dom.ts";
import { Form } from "./form.ts";
import { refresh } from "./live.ts";
import { freeId } from "./parts.ts";
import { Stage, type Tool } from "./stage.ts";
import { get, idOf, kindOf, store, type Op, type Path } from "./store.ts";
import { Abilities } from "./tabs/abilities.ts";
import { Enemies } from "./tabs/enemies.ts";
import { Factions } from "./tabs/factions.ts";
import { Maps, named, variantOf } from "./tabs/maps.ts";
import { Objects } from "./tabs/objects.ts";
import { Player } from "./tabs/player.ts";
import { Sounds } from "./tabs/sounds.ts";
import { Weapons } from "./tabs/weapons.ts";
import { tidyClips } from "./timeline.ts";
import { CLASS_NAMES, objectsByClass } from "./tray.ts";

const TABS: Tab[] = [new Weapons(), new Enemies(), new Factions(), new Player(), new Abilities(), new Objects(), new Maps(), new Sounds()];
const $ = (id: string) => document.getElementById(id)!;
const stage = app.stage = new Stage($("stage")), form = new Form();
$("form").append(form.el);
let tab = TABS[0], saving = false, search = "", grid = true;
/** The file that was last open in each tab. */
const last: Partial<Record<Kind, Path>> = {};
/** Kinds with one file for each. */
const many = () => !["player", "abilities"].includes(tab.kind);
const nameOf = (path: Path) => (store.files[path]?.name ?? idOf(path)) as string;

// ---- What is open and selected

function open(path: Path, keys: string[] = []) {
  const to = TABS.find((t) => t.kind === kindOf(path))!;
  if (to !== tab) tab.leave();
  tab = to;
  if (app.path !== path) app.hidden.clear();
  app.path = last[tab.kind] = path;
  app.selected = keys;
  history.replaceState(null, "", `#${path.replace(".json", "")}`);
  picture(false);
  app.select(app.selected);
  $("parts").querySelector("div")?.scrollTo(0, 0);
}

/** Shows the open file. If the game can't read it at the moment, the last picture stays, with a note. */
function picture(stay: boolean) {
  try {
    tab.open(stay);
    $("broken").hidden = true;
  } catch (error) {
    console.warn(error);
    $("broken").textContent = `This can't be shown right now: ${(error as Error).message}`;
    $("broken").hidden = false;
  }
  stage.gridOn = grid;
  stage.select(app.selected);
}

app.select = (keys) => {
  const [file] = keys;
  if (file?.startsWith("@")) return open(file.slice(1));
  app.selected = keys;
  if (tab.moved) picture(false); else stage.select(keys);
  inspect();
  tab.picked();
  redraw();
};
app.redraw = () => redraw();
app.openSound = (id) => { const path = store.list("sounds").find((p) => id in store.files[p].sounds); if (path) open(path, [keyOf(["sounds", id])]); };

stage.onpick = (key, add) => {
  if (!key) { if (!add) app.select([]); return; }
  app.select(!add ? [key] : app.selected.includes(key) ? app.selected.filter((k) => k !== key) : [...app.selected, key]);
};
stage.onmove = (ops) => store.apply(app.path, ops, { translate: "Move", rotate: "Turn", scale: "Size" }[stage.tool]);

let waiting = false;
const changed = new Set<Path>();
store.onchange = (paths) => {
  for (const p of paths) changed.add(p);
  if (waiting) return;
  waiting = true;
  // Once for each picture, however quickly a slider is dragged.
  requestAnimationFrame(() => {
    waiting = false;
    const now = [...changed];
    changed.clear();
    let wrong: Error | null = null;
    try { refresh(now); } catch (error) { wrong = error as Error; }
    if (!store.files[app.path]) return open(store.list(tab.kind)[0]);
    const kept = app.selected.filter((k) => get(store.files[app.path], placeOf(k)) !== undefined);
    if (kept.length !== app.selected.length) { app.selected = kept; inspect(); } else form.refresh();
    if (wrong) { $("broken").textContent = `This can't be shown right now: ${wrong.message}`; $("broken").hidden = false; } else picture(true);
    redraw();
  });
};
store.onproblems = () => problems();

function inspect() {
  form.show(app.path, app.selected.length ? app.selected.map(placeOf) : [[]], { skip: app.selected.length ? [] : tab.skip, openSound: app.openSound });
}

// ---- Changing lists

const LIST = (key: string) => { const at = placeOf(key); return typeof at.at(-1) === "number" ? at : null; };
/** What can be copied and removed: things in a list, and sounds. */
const movable = () => app.selected.length > 0 && app.selected.every((k) => { const at = placeOf(k); return at[0] === "sounds" ? at.length === 2 || at.length === 4 : !!LIST(k); });

function remove() {
  if (!movable()) return;
  const file = store.files[app.path], places = app.selected.map(placeOf);
  if (places[0][0] === "clips") {
    const [, moment, , target] = places[0] as string[], gone = new Set(places.map((p) => p[4])), { tracks } = file.clips[moment];
    store.apply(app.path, tidyClips(file.clips, moment, { ...tracks, [target]: tracks[target].filter((_: unknown, i: number) => !gone.has(i)) }), "Remove key");
  } else store.apply(app.path, places.map((at): Op => [at]), "Remove");
  app.hidden.clear();
  app.select([]);
}

let copied: { kind: Kind; list: string; values: any[] } | null = null;
function copy() {
  if (!movable() || app.selected.some((k) => placeOf(k)[0] === "clips")) return false;
  const places = app.selected.map(placeOf), of = places[0].length === 2 && places[0][0] === "sounds" ? "sounds" : keyOf(places[0].slice(0, -1));
  copied = { kind: tab.kind, list: of, values: places.map((at) => structuredClone(get(store.files[app.path], at))) };
  return true;
}
async function paste() {
  if (!copied || copied.kind !== tab.kind) return;
  const { values, kind } = copied;
  let { list } = copied;
  const file = store.files[app.path];
  if (kind === "sounds" && list === "sounds") {
    const id = await ask("Name of the new sound", { value: "newSound", yes: "Add" });
    if (!id) return;
    if (!/^[a-z][A-Za-z0-9_]*$/.test(id) || store.list("sounds").some((p) => id in store.files[p].sounds)) return tell("That name is taken, or has something else in it than letters, numbers and _", true);
    store.apply(app.path, [[["sounds", id], values[0]]], "Add sound");
    return app.select([keyOf(["sounds", id])]);
  }
  // A layer goes into the sound that is open now.
  if (kind === "sounds") { const [, id] = placeOf(app.selected[0] ?? ""); if (id) list = keyOf(["sounds", id, "layers"]); }
  const at = placeOf(list), all = [...(get(file, at) ?? [])], start = all.length;
  for (const v of values) {
    const one = structuredClone(v);
    if (typeof one.id === "string") one.id = freeId(all, one.id);
    // Next to the first one. Tiles stay on their grid.
    if (kind === "maps" && typeof one.x === "number") one.x += (list === "objects" && OBJECTS[one.object]?.file.grid) || 1;
    all.push(one);
  }
  store.apply(app.path, [[at, all]], "Paste");
  app.select(values.map((_, i) => keyOf([...at, start + i])));
}
const duplicate = () => { const before = copied; if (copy()) void paste().finally(() => { copied = before; }); };

/** The least that an object or a map needs. A new map is a test map until that is switched off. */
const blank = (kind: Kind, from: any) => (kind === "objects" ? { class: from.class, parts: [{ id: "box", type: "box", tone: "mid", pos: [0, 0.5, 0], scale: [1, 1, 1] }], solids: [{ id: "box", pos: [0, 0.5, 0], size: [1, 1, 1], surface: "mid" }] } : {
  test: true, about: "", goal: "Look around", spawn: { x: 0, y: 0, z: 12, yaw: 0 }, fall: { below: 10, damagePct: 20 }, checkpoints: [{ id: "start", x: 0, y: 0, z: 12, yaw: 0 }], platforms: [{ id: "start", x0: -16, x1: 16, z0: -16, z1: 16, top: 0 }],
  areas: [{ id: "start", name: "start", shuts: [], opens: [], bounds: { id: "start", x0: -16, x1: 16, z0: -16, z1: 16, top: 0 }, ground: [[0, -8]], air: [[0, 5, -8]], perches: [] }], climbDrones: [],
  objects: [{ object: "stoneTile", x: 0, y: 0, z: 0, scale: [8, 1, 8] }], blocks: [], grass: [],
});

async function add() {
  const kind = tab.kind, from = store.files[app.path], empty = kind === "objects" || kind === "maps", start = h("select", { "aria-label": "Start with" }, h("option", { value: "blank" }, kind === "maps" ? "An empty floor" : "One box"), h("option", { value: "copy" }, `A copy of ${nameOf(app.path)}`));
  const id = await ask(`New ${{ weapons: "weapon", enemies: "enemy", factions: "faction", objects: "object", maps: "map", sounds: "group of sounds" }[kind as "maps"]}`, { more: empty ? start : undefined, words: `${empty ? "" : `It starts as a copy of ${nameOf(app.path)}. `}This is its name in the files: small first letter, no spaces.`, value: empty ? kind === "maps" ? "newMap" : "newObject" : `${idOf(app.path)}2`, yes: "Create" });
  if (!id) return;
  const path = `${kind}/${id}.json`, { basedOn: _, ...copy } = structuredClone(from);
  if (!/^[a-z][A-Za-z0-9_]*$/.test(id) || store.files[path]) return tell("That name is taken, or has something else in it than letters, numbers and _", true);
  const file = { ...(kind === "enemies" ? structuredClone(from) : empty && start.value === "blank" ? {} : copy), id, order: Math.max(...store.list(kind).map((p) => store.files[p].order)) + 1, name: named(id), ...(empty && start.value === "blank" && blank(kind, from)) };
  // Every sound has a name of its own, so a new group starts with one.
  if (kind === "sounds") file.sounds = { [`${id}1`]: Object.values(from.sounds)[0] };
  store.step({ [path]: file }, `New ${id}`);
  requestAnimationFrame(() => open(path));
}
async function vary() {
  const from = idOf(app.path), id = await ask(`Variant of ${nameOf(app.path)}`, { words: "What you don't change in it keeps following the original. This is its name in the files: small first letter, no spaces.", value: `${from}2`, yes: "Create" });
  if (!id) return;
  const path = `objects/${id}.json`;
  if (!/^[a-z][A-Za-z0-9_]*$/.test(id) || store.files[path]) return tell("That name is taken, or has something else in it than letters, numbers and _", true);
  store.step({ [path]: variantOf(from, id) }, `New ${id}`);
  requestAnimationFrame(() => open(path));
}
async function drop() {
  const { path } = app, on = tab.kind === "objects" ? store.list("maps").filter((p) => store.files[p].objects.some((o: { object: string }) => o.object === idOf(path))) : [];
  if (on.length) return tell(`${nameOf(path)} is still placed on ${on.map(nameOf).join(" and ")}`, true);
  if (await ask(`Delete ${nameOf(path)}?`, { words: "Its file is removed when you save. Until you close the editor you can undo this.", yes: "Delete" }) === null) return;
  store.step({ [path]: null }, `Delete ${nameOf(path)}`);
}

// ---- Saving and playing

async function save(): Promise<boolean> {
  (document.activeElement as HTMLElement | null)?.blur?.();
  if (saving) return false;
  if (!store.dirty.length) { tell("Everything is saved"); return true; }
  saving = true;
  let wrong: string[];
  try { wrong = await store.save(); } catch { wrong = ["The editor can't reach its server. Is `npm run editor` still running?"]; }
  saving = false;
  redraw();
  tell(wrong.length ? `Not saved. ${wrong[0]}${wrong.length > 1 ? `, and ${wrong.length - 1} more` : ""}` : "Saved. The game has it now", wrong.length > 0);
  return !wrong.length;
}
async function tryOut() { if (!store.dirty.length || await save()) window.open(tab.play(), "simulant-game"); }

let soon = 0;
import.meta.hot?.on("simulant:content", function again() {
  clearTimeout(soon);
  soon = window.setTimeout(async () => {
    if (saving) return again();
    const both = await store.refresh();
    if (both.length) tell(`${both.map(nameOf).join(", ")} also changed outside the editor. Undo your changes to it, or reload the editor, to get that version`, true);
  }, 400);
});
// The page would start again when code of the game changes, and lose what isn't saved.
import.meta.hot?.on("vite:beforeFullReload", () => {
  if (!store.dirty.length) return;
  tell("The game's code has changed. Save, then load this page again to use it.");
  throw new Error("Not loaded again: there are changes that aren't saved");
});
addEventListener("beforeunload", (e) => { if (store.dirty.length) e.preventDefault(); });

// ---- The panels

let listed = "";
function redraw() {
  const { dirty } = store;
  $("top").replaceChildren(h("a", { href: "/dev/", class: "home", title: "All versions of the game" }, "Dev menu"), h("nav", { "aria-label": "Kinds of files" }, ...TABS.map((t) => button(t.label, () => { if (t !== tab) open(last[t.kind] && store.files[last[t.kind]!] ? last[t.kind]! : store.list(t.kind)[0]); }, { "aria-current": t === tab && "page" }))),
    button("Undo", () => undo(false), { disabled: !store.canUndo, title: `${store.canUndo ?? "Nothing to undo"} (Ctrl+Z)` }), button("Redo", () => undo(true), { disabled: !store.canRedo, title: `${store.canRedo ?? "Nothing to redo"} (Ctrl+Y)` }),
    button(dirty.length ? `Save ${dirty.length} ${dirty.length === 1 ? "file" : "files"}` : "Saved", () => void save(), { disabled: !dirty.length, title: dirty.map(nameOf).join(", ") || "Nothing has changed" }),
    button("Play", () => void tryOut(), { class: "main", title: "Saves, and opens this in the game" }));
  const at = $("files").firstElementChild?.scrollTop ?? 0;
  const entry = (p: Path) => h("div", { class: p === app.path ? "item on" : "item" }, h("button", { type: "button", "aria-current": p === app.path && "true", on: { click: () => open(p) } }, h("span", {}, nameOf(p)), dirty.includes(p) && h("b", { title: "Not saved yet" }, "●"), store.files[p].test && h("small", {}, "only here"), store.original(p) && h("small", {}, "variant")));
  const entries = () => (tab.kind === "objects" ? objectsByClass().flatMap(([c, list]) => [h("h3", {}, CLASS_NAMES[c]), ...list.map(entry)]) : store.list(tab.kind).map(entry));
  $("files").replaceChildren(...(many() ? [h("div", {}, ...entries()),
    h("div", { class: "row" }, button("New", () => void add()), tab.kind === "objects" && button("Variant", () => void vary(), { title: "Starts like this one, and follows it in what you don't change" }), button("Delete", () => void drop(), { disabled: store.list(tab.kind).length < 2 }))] : []));
  $("files").firstElementChild?.scrollTo(0, at);
  const has = stage.view, page = tab.page(), below = tab.below(), over = tab.over();
  $("bar").replaceChildren(...(page ? [] : [
    tab.modes.length > 0 && choice(tab.modes, tab.mode, (m) => { tab.mode = m; app.selected = []; picture(false); inspect(); redraw(); }, "View"),
    ...(has?.items.length ? [choice([["translate", "Move"], ["rotate", "Turn"], ["scale", "Size"]] as const, stage.tool, (t: Tool) => { stage.tool = t; redraw(); }, "Tool"),
      button("Snap", () => { stage.snap = !stage.snap; redraw(); }, { "aria-pressed": stage.snap, title: "Move and turn in steps" })] : []),
    ...tab.tools(), h("span", { class: "gap" }),
    ...(has && !has.render ? [select([["", "Look from…"], ["1,0,0", "The right"], ["-1,0,0", "The left"], ["0,0,-1", "The front"], ["0,0,1", "Behind"], ["0,1,0.001", "Above"]], "", (v) => { if (v) stage.lookFrom(v.split(",").map((n, i) => (i !== 1 && ["enemies", "factions"].includes(tab.kind) ? -n : +n)) as [number, number, number]); redraw(); }, { "aria-label": "Look from" }), button("Frame", () => stage.frameSelection(), { title: "Fill the picture with what is selected (F)" }), button("Grid", () => { stage.gridOn = grid = !grid; redraw(); }, { "aria-pressed": grid })] : []),
  ].filter((n): n is HTMLElement => !!n)));
  $("view").hidden = !!page;
  if ($("page").firstChild !== page) $("page").replaceChildren(...(page ? [page] : []));
  if ($("below").firstChild !== below) $("below").replaceChildren(...(below ? [below] : []));
  $("over").replaceChildren(...(over ? [over] : []));
  let groups: Group[] = [];
  try { groups = tab.groups(); } catch { /* the note over the picture says what is wrong */ }
  list(groups);
  head(groups);
  problems();
}

const shut = new Set<string>();
function list(groups: Group[]) {
  const key = JSON.stringify([app.path, groups, [...app.hidden], search]);
  if (key !== listed) {
    listed = key;
    const box = $("parts"), top = box.querySelector("div")?.scrollTop ?? 0, find = search.toLowerCase();
    let input = box.querySelector("input");
    if (!input) { input = h("input", { type: "search", placeholder: "Search", "aria-label": "Search parts" }); input.addEventListener("input", () => { search = input!.value; redraw(); }); box.append(input, h("div", {})); }
    input.hidden = groups.reduce((n, g) => n + g.rows.length, 0) < 9;
    const inner = box.querySelector("div")!;
    inner.replaceChildren(...groups.map((g) => {
      const rows = g.rows.filter((r) => !find || r.label.toLowerCase().includes(find) || r.note?.toLowerCase().includes(find)), name = `${tab.kind}${g.name}`;
      if (find && !rows.length) return h("span", {});
      const el = h("details", { open: !!find || !shut.has(name), on: { toggle: () => { if (el.open) shut.delete(name); else if (!find) shut.add(name); } } },
        h("summary", {}, h("span", {}, g.name), h("small", {}, String(rows.length)), g.add && select([["", "Add"], ...g.add.options], "", (o) => { if (o) g.add!.make(o); listed = ""; redraw(); }, { "aria-label": `Add to ${g.name}` })),
        ...rows.map((r) => {
          const off = app.hidden.has(r.key), row = h("div", { class: off ? "item hidden" : "item" }, h("button", { type: "button", title: r.note, on: { click: (e) => pickRow(r.key, e) } }, r.color && h("i", { style: `--c:${r.color}` }), h("span", {}, r.label), r.note && h("small", {}, r.note)),
            r.part && button(off ? "show" : "hide", () => { if (off) app.hidden.delete(r.key); else app.hidden.add(r.key); picture(true); redraw(); }, { class: "icon", "aria-pressed": off, "aria-label": `${off ? "Show" : "Hide"} ${r.label}`, title: "Only in the editor" }));
          row.dataset.key = r.key;
          return row;
        }));
      return el;
    }));
    inner.scrollTop = top;
  }
  const on = new Set(app.selected);
  let first = true;
  for (const row of $("parts").querySelectorAll<HTMLElement>(".item")) {
    // A selected layer also marks the sound it is in.
    const now = on.has(row.dataset.key!) || (tab.kind === "sounds" && app.selected.some((k) => k.startsWith(`${row.dataset.key}/`)));
    if (now && !row.classList.contains("on") && first) { row.scrollIntoView({ block: "nearest" }); first = false; }
    row.classList.toggle("on", now);
  }
}
function pickRow(key: string, e: MouseEvent) {
  if (tab.kind === "sounds" || !app.selected.length || !(e.shiftKey || e.ctrlKey || e.metaKey)) return app.select([key]);
  if (!e.shiftKey) return stage.onpick(key, true);
  const all = [...$("parts").querySelectorAll<HTMLElement>("details[open] .item")].map((r) => r.dataset.key!), a = all.indexOf(app.selected.at(-1)!), b = all.indexOf(key);
  app.select([...new Set([...app.selected, ...all.slice(Math.min(a, b), Math.max(a, b) + 1)])]);
}

function head(groups: Group[]) {
  const n = app.selected.length, [key] = app.selected, row = groups.flatMap((g) => g.rows).find((r) => r.key === key), at = key ? placeOf(key) : [];
  const title = n > 1 ? `${n} selected` : row?.label ?? (at[0] === "clips" ? `${at[3]}, key ${Number(at[4]) + 1}` : key ? String(at.at(-1)) : nameOf(app.path));
  $("head").replaceChildren(h("div", { class: "row" }, h("h2", {}, title), h("span", { class: "gap" }), n > 0 && many() && button("Whole file", () => app.select([]), { class: "link", title: "Esc" })),
    ...(movable() || tab.extras().length ? [h("div", { class: "row" }, ...(movable() ? [at[0] !== "clips" && button("Duplicate", duplicate, { title: "Ctrl+D" }), button("Remove", remove, { title: "Delete" })] : []), ...tab.extras())] : []));
}

function problems() {
  const mine = `content/${app.path}`, all = [...store.problems].sort((a, b) => Number(b.startsWith(mine)) - Number(a.startsWith(mine)));
  $("problems").replaceChildren(...all.slice(0, 20).map((p) => button(p.replace(/^content\//, ""), () => { const path = Object.keys(store.files).find((f) => p.startsWith(`content/${f}`)); if (path && path !== app.path) open(path); })));
}

function undo(again: boolean) {
  (document.activeElement as HTMLElement | null)?.blur?.();
  const step = again ? store.redo() : store.undo();
  if (!step) return;
  const [path] = Object.keys(step.after);
  // Shows where something has changed.
  if (path !== app.path && store.files[path]) requestAnimationFrame(() => open(path));
}

addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]")) return;
  const el = e.target as HTMLElement, typing = el.matches("input:not([type=checkbox], [type=color]), textarea, select"), key = e.key.toLowerCase(), t = tab.timeline;
  const act = (f: () => void) => { e.preventDefault(); f(); };
  if (e.ctrlKey || e.metaKey) {
    if (key === "s") return act(() => void save());
    if (key === "z") return act(() => undo(e.shiftKey));
    if (key === "y") return act(() => undo(true));
    if (typing) return;
    if (key === "d") return act(duplicate);
    if (key === "c" && !getSelection()?.toString()) return void copy();
    if (key === "v") return act(() => void paste());
    return;
  }
  if (typing || e.altKey) return;
  if (tab.key(e)) return e.preventDefault();
  if (key === " " && !el.matches("button, summary")) return act(() => { if (tab instanceof Sounds) void tab.listen(); else if (t) { t.playing = !t.playing; t.draw(); } });
  if (key === "delete" || key === "backspace") return act(remove);
  if (key === "escape") return app.select([]);
  if (key === "f") return stage.frameSelection();
  const tool = ({ w: "translate", e: "rotate", r: "scale" } as Record<string, Tool>)[key];
  if (tool && stage.view?.items.length) { stage.tool = tool; redraw(); }
});

await store.load();
refresh(Object.keys(store.files));
const wanted = `${location.hash.slice(1)}.json`;
open(store.files[wanted] ? wanted : store.list("weapons")[0]);
