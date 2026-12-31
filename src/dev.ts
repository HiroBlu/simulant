import type { Game } from "./game.ts";
import type { Tools } from "./main.ts";
import { MAPS, OBJECTS, readMap, readObjects, type GameMap } from "./map.ts";
import { ENEMIES } from "./models.ts";
import { WEAPONS, type WeaponId } from "./weapons.ts";

// Only for playing from the source: any map by its file name (?map=arena), any weapon (?weapon=tilida), and a panel to try
// things out with. On a test map it is always there. ?enemy=brute calls that one at the start, and ?object=tree puts that in front of you. Add ?tools to get it on any other map. A build leaves this file out.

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
    this.shut = false;
    this.hits = [];
    this.left.clear();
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

  /** Puts an enemy this far ahead of the player, and to the side. */
  call(kind: string, ahead = 12, aside = 0) {
    const { game } = this;
    if (!game?.area) return;
    const { x0, x1, z0, z1, top } = game.area.bounds, { x, z } = game.player.pos, yaw = game.facing, inside = (v: number, a: number, b: number) => Math.max(a + 5, Math.min(b - 5, v));
    game.place(kind, {
      x: inside(x - Math.sin(yaw) * ahead + Math.cos(yaw) * aside, x0, x1), y: top + (ENEMIES[kind].fly ? 3.2 : 0),
      z: inside(z - Math.cos(yaw) * ahead - Math.sin(yaw) * aside, z0, z1),
    });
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

const testing = !!chosenMap()?.test || asked.has("tools"), play = new Playtest(!!chosenMap()?.test);
export const tools: Tools = {
  loadout: weapon ? { [WEAPONS[weapon].slot]: weapon } : {},
  watch(game) { play.watch(game); },
  update(game) { if (testing) play.update(game); },
  get speed() { return play.speed; },
};

if (testing) {
  const controls: Control[] = [
    { key: "KeyH", words: () => "Stand still", on: () => play.still, act: () => { play.still = !play.still; } },
    { key: "KeyO", words: () => "Can't be hurt", on: () => play.safe, act: () => { play.safe = !play.safe; } },
    { key: "KeyP", words: () => "Endless ammo", on: () => play.endless, act: () => { play.endless = !play.endless; } },
    { key: "KeyL", words: () => "Slow motion", on: () => play.slow, act: () => { play.slow = !play.slow; } },
    { key: "KeyU", words: () => "Fill ultimate", act: () => { if (play.game) play.game.charge = 1; } },
    { key: "KeyJ", words: () => "One of each", act: () => play.everyone() },
    ...(chosenMap()?.gates.length ? [{ key: "KeyG", words: () => "Doors shut", on: () => play.shut, act: () => { play.shut = !play.shut; for (const g of play.game?.map.gates ?? []) play.game!.setGate(g.id, play.shut); } }] : []),
    { key: "KeyK", words: () => "Clear", act: () => play.clear() },
  ];
  const kinds = Object.keys(ENEMIES);
  const box = document.createElement("div"), rows = [document.createElement("div"), document.createElement("div")], said = document.createElement("small");
  box.style.cssText = "position:fixed;left:12px;bottom:12px;display:grid;gap:6px;max-width:46vw;padding:8px 10px;background:rgb(12 20 19 / .72);color:#fff;font-size:13px";
  for (const r of rows) r.style.cssText = "display:flex;flex-wrap:wrap;gap:6px";
  box.append(...rows, said);
  const draw: (() => void)[] = [];
  const button = (row: number, c: Control, hint: string) => {
    const b = document.createElement("button");
    b.style.cssText = "padding:4px 9px;border:1px solid rgb(255 255 255 / .35);background:none;font-size:13px";
    b.textContent = `${hint} ${c.words()}`;
    b.addEventListener("click", () => { c.act(); redraw(); });
    if (c.on) draw.push(() => { b.setAttribute("aria-pressed", String(c.on!())); b.style.background = c.on!() ? "rgb(87 242 175 / .35)" : "none"; });
    rows[row].append(b);
  };
  const redraw = () => draw.forEach((d) => d());
  for (const c of controls) button(0, c, c.key!.slice(3));
  kinds.forEach((kind, i) => button(1, { words: () => ENEMIES[kind].name, act: () => play.call(kind) }, `Alt+${i + 1}`));
  redraw();
  document.body.append(box);
  setInterval(() => { said.textContent = play.readout; }, 200);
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
