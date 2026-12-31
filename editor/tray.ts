import { CLASSES } from "../tools/check.ts";
import { button, h } from "./dom.ts";
import { thumb } from "./objectModel.ts";
import { idOf, store } from "./store.ts";

export const CLASS_NAMES: Record<string, string> = { ground: "Ground", wall: "Walls", door: "Doors", plant: "Plants", machine: "Machines", cover: "Cover", decoration: "Decoration" };
/** Object files by class, with each variant after its original. */
export function objectsByClass(): [string, string[]][] {
  const list = store.list("objects"), place = (p: string): number[] => { const base = store.original(p); return [...(base && store.files[base] ? place(base) : []), store.files[p].order]; };
  const sorted = list.map((p) => ({ p, at: place(p) })).sort((a, b) => { for (let i = 0; ; i++) { const x = a.at[i] ?? -1, y = b.at[i] ?? -1; if (x !== y || i > 9) return x - y; } }).map((o) => o.p);
  return CLASSES.map((c): [string, string[]] => [c, sorted.filter((p) => store.files[p].class === c)]).filter(([, l]) => l.length > 0);
}

/** Pictures of all objects, to pick one and put it on the map. */
export class Tray {
  readonly el = h("section", { class: "tray", "aria-label": "Objects to place" });
  private drawn = "";
  private only = "";

  draw(chosen: string | null, pick: (id: string | null) => void) {
    const groups = objectsByClass(), key = JSON.stringify([chosen, this.only, groups.map(([, l]) => l.map((p) => store.text(p)?.length))]);
    if (key === this.drawn) return;
    this.drawn = key;
    if (!groups.some(([c]) => c === this.only)) this.only = "";
    const left = this.el.querySelector(".cards")?.scrollLeft ?? 0;
    const cards = h("div", { class: "cards" }, ...groups.filter(([c]) => !this.only || c === this.only).flatMap(([, l]) => l).map((p) => {
      const id = idOf(p);
      return h("button", { type: "button", class: "card", "aria-pressed": id === chosen, title: store.files[p].about, on: { click: () => pick(id === chosen ? null : id) } }, thumb(id), h("span", {}, store.files[p].name));
    }));
    this.el.replaceChildren(h("div", { class: "bar" }, h("div", { class: "choice", role: "group", "aria-label": "Kind of object" }, ...[["", "All"], ...groups.map(([c]) => [c, CLASS_NAMES[c]])].map(([c, name]) => button(name, () => { this.only = c; this.draw(chosen, pick); this.el.querySelector(".cards")!.scrollLeft = 0; }, { "aria-pressed": c === this.only }))),
      h("small", {}, chosen ? "Click on the map to put it down. Q turns it, Esc stops." : "Pick an object, then click on the map.")), cards);
    cards.scrollLeft = left;
  }
}
