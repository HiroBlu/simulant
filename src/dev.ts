import { label, type Action } from "./bindings.ts";
import { Fly } from "./fly.ts";
import type { Game } from "./game.ts";
import type { Input } from "./input.ts";
import type { Tools } from "./main.ts";
import { MAPS, OBJECTS, readMap, readObjects, type GameMap } from "./map.ts";
import { FACTIONS } from "./factions.ts";
import { ENEMIES } from "./models.ts";
import { PREVIEWS } from "./previews.ts";
import { clear, jump, stops } from "./skip.ts";
import { DEFAULT_LOADOUT, WEAPONS, type WeaponId } from "./weapons.ts";

// Only for the test version, which the dev server has at /test/: the test maps, exploring without enemies, any map by its file name (?map=arena), any weapon (?weapon=tilida), the intro of a new player with their weapons (?intro), and a panel to try
// things out with. On a test map it is always there. ?enemy=brute calls that one at the start, ?faction=overseers picks a faction, and ?object=tree puts that in front of you. Add ?tools to get it on any other map.
// Without that panel, Alt+M shows a small menu to skip parts of a mission. Alt+G flies, on every map. A build leaves this file out.

const { files } = await (await fetch("/__editor/content")).json() as { files: Record<string, string> };
const asked = new URLSearchParams(location.search);

readObjects(Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith("objects/")).map(([path, text]) => [path.slice(8, -5), JSON.parse(text)])));
const all: Record<string, GameMap> = { ...MAPS }, shown = asked.get("object");
for (const [path, text] of Object.entries(files)) if (path.startsWith("maps/")) all[path.slice(5, -5)] ??= readMap(JSON.parse(text));

let withObject: GameMap | null = null;
export function chosenMap(): GameMap | null {
  const id = asked.get("map");
  if (!id) return null;
  if (!all[id]) throw new Error(`There is no map "${id}" in content/maps. There is ${Object.keys(all).join(", ")}.`);
  if (!shown || !OBJECTS[shown]) return all[id];
  const file = JSON.parse(files[`maps/${id}.json`]), { x, y, z } = file.spawn;
  return (withObject ??= readMap({ ...file, objects: [...file.objects, { id: "shown", object: shown, x, y, z: z - 9 }] }));
}

const weapon = asked.get("weapon") as WeaponId | null;
if (weapon && !(weapon in WEAPONS)) throw new Error(`There is no weapon "${weapon}" in content/weapons.`);

/** A switch or a button of the panel. Those with a key also work while the mouse is captured. */
interface Control { key?: string; words: () => string; act: () => void; on?: () => boolean }

/** Everything the panel can change about a running game. */
class Playtest {
  game: Game | null = null;
  still: boolean;
  safe = false;
  endless = false;
  slow = false;
  /** The faction you picked. The first one leaves every robot in its own colours. */
  private picked = asked.get("faction");
  get faction() { return this.game?.faction ?? Object.keys(FACTIONS)[0]; }
  shut = false;
  /** Called once the game runs. */
  first = asked.get("enemy");
  /** Damage dealt lately, for the readout: when, and how much. */
  private hits: { at: number; amount: number }[] = [];
  private left = new Map<object, number>();

  constructor(still: boolean) { this.still = still; }

  get speed() { return this.slow ? 0.25 : 1; }

  watch(game: Game) {
    this.game = game;
    if (this.picked) this.side(this.picked);
    this.shut = false;
    this.hits = [];
    this.left.clear();
  }

  /** Chooses the faction of those that come next. Until you do, it is the one of the map. */
  side(id: string) {
    this.picked = id;
    if (this.game && id in FACTIONS) this.game.faction = id === Object.keys(FACTIONS)[0] ? null : id;
  }

  /** After each frame of the game. */
  update(game: Game) {
    if (this.first && game.area) {
      if (this.first in ENEMIES) this.call(this.first);
      this.first = null;
    }
    game.peace = this.still;
    if (this.safe && !game.down) game.restore();
    if (this.endless) game.arms.refill();
    const seen = new Set<object>();
    for (const e of game.enemies) {
      const now = Math.max(0, e.hp) + e.shield, before = this.left.get(e) ?? now;
      if (now < before) this.hits.push({ at: game.time, amount: before - now });
      this.left.set(e, now);
      seen.add(e);
    }
    for (const [e, before] of this.left) if (!seen.has(e)) {
      if (before > 0) this.hits.push({ at: game.time, amount: before });
      this.left.delete(e);
    }
  }

  /** Damage in the last hit, and per second over the last five. */
  get readout() {
    const { game } = this;
    if (!game) return "";
    this.hits = this.hits.filter((h) => game.time - h.at < 5);
    const sum = this.hits.reduce((n, h) => n + h.amount, 0), time = Math.max(1, game.time - (this.hits[0]?.at ?? game.time));
    return `last hit ${Math.round(this.hits.at(-1)?.amount ?? 0)}, ${Math.round(sum / time)} a second, ${game.enemies.length} here`;
  }

  /** Puts an enemy this far ahead of the player, and to the side. The big ones that stand get more room. */
  call(kind: string, ahead = ENEMIES[kind].stand ? 22 : 12, aside = 0) {
    const { game } = this;
    if (!game?.area) return;
    const { x0, x1, z0, z1, top } = game.area.bounds, { x, z } = game.player.pos, yaw = game.facing, inside = (v: number, a: number, b: number) => Math.max(a + 5, Math.min(b - 5, v));
    game.place(kind, {
      x: inside(x - Math.sin(yaw) * ahead + Math.cos(yaw) * aside, x0, x1), y: top + (ENEMIES[kind].fly ? 3.2 : 0),
      z: inside(z - Math.cos(yaw) * ahead - Math.sin(yaw) * aside, z0, z1),
    }, !game.peace); // one that stands still stands on the ground
  }

  everyone() {
    const kinds = Object.keys(ENEMIES).filter((k) => !ENEMIES[k].stand);
    kinds.forEach((kind, i) => this.call(kind, 14, (i - (kinds.length - 1) / 2) * 3.6));
  }

  clear() {
    if (!this.game) return;
    this.game.enemies = [];
    this.game.boss = null;
    this.game.wrecks.clear();
  }
}

const testing = (!!chosenMap()?.test && !chosenMap()?.course) || asked.has("tools"), play = new Playtest(!!chosenMap()?.test);
// The pictures of the test maps are in a folder of their own, so that a build leaves them out too.
for (const [path, url] of Object.entries(import.meta.glob<string>("./previews/test/*.jpg", { eager: true, query: "?inline", import: "default" }))) PREVIEWS[path.slice("./previews/test/".length, -".jpg".length)] = url;

export const tools: Tools = {
  maps: Object.fromEntries(Object.entries(all).filter(([, m]) => m.test).sort(([a], [b]) => a.localeCompare(b))),
  menu(map, explore) {
    document.title = "SIMULANT // ERGO (test version)";
    const mark = document.createElement("p");
    mark.append("Test version. ", Object.assign(document.createElement("a"), { href: "/dev/", textContent: "Dev menu", style: "color: inherit" }));
    document.querySelector("#menu h1")!.after(mark);
    if (map.test) return; // there are no fights to leave out
    const b = document.createElement("button");
    b.className = "secondary";
    b.textContent = "Explore without enemies";
    b.addEventListener("click", explore);
    document.getElementById("play")!.after(b);
  },
  loadout: weapon ? { [WEAPONS[weapon].slot]: weapon } : asked.has("intro") ? DEFAULT_LOADOUT : {},
  watch(game, input) { play.watch(game); flight(game, input); cheats(game); },
  update(game) { if (testing) play.update(game); },
  get speed() { return play.speed; },
};

/** Alt+G flies, with or without a menu or a panel. Not Alt+F, which opens the menu of some browsers. */
const fly = new Fly();
let flight = (_: Game, __: Input) => {}, toggleFly = () => {};
{
  let game: Game | null = null, input: Input | null = null;
  const hud = document.getElementById("hud")!, hint = document.createElement("div");
  hint.style.cssText = "position:fixed;left:50%;top:84px;transform:translateX(-50%);padding:6px 12px;background:rgb(12 20 19 / .82);color:#fff;font-size:14px;white-space:nowrap;pointer-events:none;display:none";
  document.body.append(hint);
  const key = (a: Action) => { const codes = input!.bindings[a].filter(Boolean); return codes.length ? codes.map(label).join(" or ") : label(""); };
  const draw = () => {
    const shown = fly.on && !hud.hidden;
    hint.style.display = shown ? "block" : "none";
    if (shown) hint.textContent = `Flying. ${key("jump")} up, ${key("slide")} down, ${key("sprint")} faster, Alt+G to land`;
  };
  flight = (g, i) => { fly.forget(); [game, input] = [g, i]; draw(); };
  setInterval(draw, 200);
  toggleFly = () => {
    if (!game || !input) return;
    const keys = input, held = input["held"];
    if (fly.on) fly.stop();
    else fly.start(game, () => keys.bindings.slide.some((code) => held.has(code)));
    draw();
  };
  addEventListener("keydown", (e) => {
    if (hud.hidden || !e.altKey || e.code !== "KeyG") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) toggleFly();
  }, true);
  // Alone, Alt would take you out of the game and into the menu of the browser.
  for (const type of ["keydown", "keyup"] as const) addEventListener(type, (e) => { if (!hud.hidden && e.key === "Alt") e.preventDefault(); }, true);
}

/** The hidden menu: Alt+M shows it, and its keys also work while it is hidden. On a test map there is nothing to skip. */
let cheats = (_: Game) => {};
if (!testing) {
  let game: Game | null = null, drawn = "";
  const hud = document.getElementById("hud")!, box = document.createElement("div");
  box.id = "cheats";
  box.style.cssText = "position:fixed;left:16px;top:16px;display:grid;grid-template-columns:auto 1fr auto;gap:4px 14px;padding:12px 16px;background:rgb(12 20 19 / .82);color:#fff;font-size:14px;pointer-events:none";
  box.hidden = true;
  box.style.display = "none";
  document.body.append(box);
  const show = (on: boolean) => { box.hidden = !on; drawn = ""; draw(); };
  const draw = () => {
    box.style.display = box.hidden || hud.hidden || !game ? "none" : "grid";
    if (box.style.display === "none" || !game) return;
    const { cleared, map, area } = game, now = game.fight?.area ?? area;
    const skips = map.test ? [] : [["Alt+K", "Kill all and finish this area", ""], ...stops(map).slice(0, 10).map((s, i) => [`Alt+${i}`, s.name, s.area && cleared.has(s.area.id) ? "done" : s.area && s.area === now ? "here" : ""])];
    const rows = [...skips, ["Alt+G", "Fly, and through walls", fly.on ? "on" : ""], ["Alt+M", "Hide this menu", ""]];
    if (drawn === String(rows)) return;
    drawn = String(rows);
    box.replaceChildren(...rows.flat().map((words, i) => Object.assign(document.createElement(i % 3 ? "span" : "b"), { textContent: words })));
  };
  cheats = (g) => { game = g; draw(); };
  setInterval(draw, 200);
  const ours = (e: KeyboardEvent) => { e.preventDefault(); e.stopImmediatePropagation(); };
  for (const type of ["keydown", "keyup"] as const) addEventListener(type, (e) => {
    if (hud.hidden || !game) return;
    const n = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
    if (type === "keyup" || !e.altKey || !(e.code === "KeyM" || (!game.map.test && (n || e.code === "KeyK")))) return;
    ours(e);
    if (e.repeat) return;
    if (e.code === "KeyM") show(!!box.hidden);
    else if (n) {
      fly.stop();
      jump(game, Number(n[1]));
    }
    else clear(game);
    draw();
  }, true);
}

if (testing) {
  const doors = chosenMap()?.objects.filter((o) => o.gate && o.object.file.class === "door") ?? [];
  const controls: Control[] = [
    { key: "KeyH", words: () => "Stand still", on: () => play.still, act: () => { play.still = !play.still; } },
    { key: "KeyO", words: () => "Can't be hurt", on: () => play.safe, act: () => { play.safe = !play.safe; } },
    { key: "KeyP", words: () => "Endless ammo", on: () => play.endless, act: () => { play.endless = !play.endless; } },
    { key: "KeyL", words: () => "Slow motion", on: () => play.slow, act: () => { play.slow = !play.slow; } },
    { key: "KeyU", words: () => "Fill ultimate", act: () => { if (play.game) play.game.charge = 1; } },
    { key: "KeyJ", words: () => "One of each", act: () => play.everyone() },
    ...(doors.length ? [{ key: "KeyG", words: () => "Doors shut", on: () => play.shut, act: () => { play.shut = !play.shut; for (const d of doors) play.game?.setGate(d.name, play.shut); } }] : []),
    { key: "KeyK", words: () => "Clear", act: () => play.clear() },
  ];
  const kinds = Object.keys(ENEMIES);
  const box = document.createElement("div"), rows = [0, 1, 2].map(() => document.createElement("div")), said = document.createElement("small");
  box.style.cssText = "position:fixed;left:12px;bottom:12px;display:grid;gap:6px;max-width:46vw;padding:8px 10px;background:rgb(12 20 19 / .72);color:#fff;font-size:13px";
  for (const r of rows) r.style.cssText = "display:flex;flex-wrap:wrap;gap:6px";
  box.append(...rows, said);
  const draw: (() => void)[] = [];
  const button = (row: number, c: Control, hint: string) => {
    const b = document.createElement("button");
    b.style.cssText = "padding:4px 9px;border:1px solid rgb(255 255 255 / .35);background:none;font-size:13px";
    b.textContent = `${hint} ${c.words()}`.trim();
    b.addEventListener("click", () => { c.act(); redraw(); });
    if (c.on) draw.push(() => { b.setAttribute("aria-pressed", String(c.on!())); b.style.background = c.on!() ? "rgb(87 242 175 / .35)" : "none"; });
    rows[row].append(b);
  };
  const redraw = () => draw.forEach((d) => d());
  for (const c of controls) button(0, c, c.key!.slice(3));
  button(0, { words: () => "Fly", on: () => fly.on, act: () => toggleFly() }, "Alt+G");
  const sides = Object.keys(FACTIONS), faction = document.createElement("span");
  faction.textContent = "Faction";
  faction.style.cssText = "align-self:center;margin-right:2px";
  rows[1].append(faction);
  sides.forEach((id) => button(1, { words: () => FACTIONS[id].name, on: () => play.faction === id, act: () => play.side(id) }, ""));
  controls.push({ key: "KeyN", words: () => "Next faction", act: () => play.side(sides[(sides.indexOf(play.faction) + 1) % sides.length]) });
  button(1, controls.at(-1)!, "N");
  kinds.forEach((kind, i) => button(2, { words: () => ENEMIES[kind].name, act: () => play.call(kind) }, `Alt+${i + 1}`));
  redraw();
  document.body.append(box);
  setInterval(() => { said.textContent = play.readout; redraw(); }, 200);
  // It is shown with the rest of the display.
  const hud = document.getElementById("hud")!, follow = () => { box.hidden = hud.hidden; box.style.display = hud.hidden ? "none" : "grid"; };
  new MutationObserver(follow).observe(hud, { attributeFilter: ["hidden"] });
  follow();
  addEventListener("keydown", (e) => {
    if (e.repeat || hud.hidden) return;
    const n = /^(?:Numpad|Digit)([1-9])$/.exec(e.code), kind = n && (e.altKey || e.code.startsWith("Numpad")) && kinds[Number(n[1]) - 1];
    if (kind) {
      e.preventDefault();
      e.stopImmediatePropagation();
      play.call(kind);
    } else controls.find((c) => c.key === e.code)?.act();
    redraw();
  }, true);
}
