// The controls and what you carry, as simple white pictures. The intro and the paused game show it, always with the keys that are really set.
import { ABILITIES } from "./abilities/files.ts";
import { label, type Action, type Bindings } from "./bindings.ts";
import { SLOTS, weapon, type Loadout, type WeaponId } from "./weapons.ts";

/** Lines on a field of 24 by 24. */
const ICONS = {
  move: "M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3",
  jump: "M6 10l6-6 6 6M6 16l6-6 6 6M5 21h14",
  float: "M4 8h16M8 12v4M12 12v8M16 12v4",
  sprint: "M5 6l6 6-6 6M13 6l6 6-6 6",
  dash: "M2 7h7M2 17h7M5 12h16M16 7l5 5-5 5",
  slide: "M3 4l9 10h9M17 10l4 4-4 4M3 21h18",
  grenade: "M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M5.2 5.2a9.6 9.6 0 0 1 9.3-2.5M21.5 10.8a9.6 9.6 0 0 1-4.7 9M9.5 21.3a9.6 9.6 0 0 1-7-7.6",
  blast: "M3 8l5 4-5 4zM11.5 8a6.5 6.5 0 0 1 0 8M15.5 5.5a10.5 10.5 0 0 1 0 13M19.5 3a14.5 14.5 0 0 1 0 18",
  dome: "M3 19a9 9 0 0 1 18 0M1 19h22M12 12.2a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 0 0 0-2.8M12 15v4",
  fire: "M9 8.5h6c3 0 5 1.5 6.5 3.5-1.5 2-3.5 3.5-6.5 3.5H9zM5.5 8.5v7M2 8.5v7",
  aim: "M12 5a7 7 0 1 0 0 14a7 7 0 0 0 0-14M12 2v6M12 16v6M2 12h6M16 12h6",
  reload: "M20 12a8 8 0 1 1-2.5-5.800M18 2v5h-5",
  swap: "M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4",
};

interface Item {
  icon: keyof typeof ICONS;
  name: string;
  /** Each shows all of its keys, or only the first if there are more actions than one. */
  actions: Action[];
  /** What to do with the key, if it isn't just a press. */
  hold?: boolean;
  /** Works too, and can't be changed. */
  also?: string;
}

export const CONTROLS: Record<string, Item[]> = {
  Movement: [
    { icon: "move", name: "Move", actions: ["forward", "left", "back", "right"] }, { icon: "jump", name: "Jump, double jump", actions: ["jump"] },
    { icon: "float", name: "Float", actions: ["jump"], hold: true }, { icon: "sprint", name: "Sprint", actions: ["sprint"] },
    { icon: "dash", name: "Dash", actions: ["dash"] }, { icon: "slide", name: "Slide", actions: ["slide"] },
  ],
  Abilities: [
    { icon: "grenade", name: ABILITIES.grenade.name, actions: ["grenade"] }, { icon: "blast", name: ABILITIES.melee.name, actions: ["melee"] },
    { icon: "dome", name: `${ABILITIES.ultimate.name} (ultimate)`, actions: ["ultimate"] },
  ],
  Shooting: [
    { icon: "fire", name: "Fire", actions: ["fire"] }, { icon: "aim", name: "Aim", actions: ["aim"] },
    { icon: "reload", name: "Reload", actions: ["reload"] }, { icon: "swap", name: "Switch weapon", actions: ["last"], also: "Wheel" },
  ],
};

/** Word for word from Blu. */
export const RULE = "Always kill all enemies in an area to progress";

const el = (tag: string, className = "", text = "", ...inside: Node[]) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  e.append(...inside);
  return e;
};
const iconOf = (id: Item["icon"]) => {
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[id]}"/></svg>`;
  return t.content.firstChild!;
};
/** The keys of an action as caps. With `one`, only the first. */
const caps = (b: Bindings, action: Action, one = false) => {
  const codes = b[action].filter(Boolean);
  return (codes.length ? codes.slice(0, one ? 1 : 2) : [""]).map((code) => el("kbd", "", label(code)));
};

/** Fills `box`. `picture` gives the outline of a gun as an image. */
export function drawOverview(box: HTMLElement, b: Bindings, loadout: Loadout, picture: (id: WeaponId) => string) {
  const groups = Object.entries(CONTROLS).map(([title, items]) => el("section", "", "", el("h2", "", title), ...items.map(({ icon, name, actions, hold, also }) =>
    el("div", "row", "", iconOf(icon), el("b", "", name), el("div", "caps", "", ...(hold ? [el("span", "", "Hold")] : []), ...actions.flatMap((a) => caps(b, a, actions.length > 1)), ...(also ? [el("kbd", "", also)] : []))))));
  const guns = el("section", "guns", "", el("h2", "", "Loadout"), ...SLOTS.map((slot) => {
    const w = weapon(loadout[slot]), image = Object.assign(new Image(), { src: picture(loadout[slot]), alt: "" });
    return el("div", "row", "", image, el("p", "", "", el("b", "", w.name), el("span", "", w.type)), el("div", "caps", "", ...caps(b, slot, true)));
  }));
  box.replaceChildren(el("p", "rule", RULE), el("div", "column", "", groups[0], groups[1]), el("div", "column", "", groups[2], guns));
}
