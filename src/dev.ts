import type { EnemyKind } from "./config.ts";
import type { Game } from "./game.ts";
import { ENEMIES } from "./models.ts";
import type { Tools } from "./main.ts";
import { MAPS, readMap, type GameMap } from "./map.ts";
import { WEAPONS, type WeaponId } from "./weapons.ts";

// Only for playing from the source: any map by its file name (?map=arena), any weapon (?weapon=tilida), and buttons to
// call enemies on a test map. A build leaves this file out.

const { files } = await (await fetch("/__editor/content")).json() as { files: Record<string, string> };
const asked = new URLSearchParams(location.search);
const KINDS = Object.keys(ENEMIES);

const all: Record<string, GameMap> = { ...MAPS };
for (const [path, text] of Object.entries(files)) if (path.startsWith("maps/")) all[path.slice(5, -5)] ??= readMap(JSON.parse(text));

export function chosenMap(): GameMap {
  const id = asked.get("map") ?? "spire";
  if (!all[id]) throw new Error(`There is no map "${id}" in content/maps. There is ${Object.keys(all).join(", ")}.`);
  return all[id];
}

const weapon = asked.get("weapon") as WeaponId | null;
if (weapon && !(weapon in WEAPONS)) throw new Error(`There is no weapon "${weapon}" in content/weapons.`);

let game: Game | null = null, calm = true;
export const tools: Tools = {
  loadout: weapon ? { [WEAPONS[weapon].slot]: weapon } : {},
  watch(next) {
    game = next;
    game.peace = !!chosenMap().test && calm;
  },
};

if (chosenMap().test) {
  const box = document.createElement("div"), button = (words: string, act: () => void) => {
    const b = document.createElement("button");
    b.textContent = words;
    b.style.cssText = "padding:4px 10px;border:1px solid rgb(255 255 255 / .35);background:none;font-size:13px";
    b.addEventListener("click", act);
    box.append(b);
    return b;
  };
  /** Puts an enemy this far ahead of the player, and to the side. */
  const call = (kind: EnemyKind, ahead = 10, aside = 0) => {
    if (!game?.area) return;
    const { x0, x1, z0, z1, top } = game.area.bounds, { x, z } = game.player.pos, yaw = game.facing, inside = (v: number, a: number, b: number) => Math.max(a + 5, Math.min(b - 5, v));
    game.place(kind, {
      x: inside(x - Math.sin(yaw) * ahead + Math.cos(yaw) * aside, x0, x1), y: top + (ENEMIES[kind].fly ? 3.2 : 0),
      z: inside(z - Math.cos(yaw) * ahead - Math.sin(yaw) * aside, z0, z1),
    });
  };
  const everyone = () => KINDS.forEach((kind, i) => call(kind, 12, (i - (KINDS.length - 1) / 2) * 3.6));
  const clear = () => {
    if (!game) return;
    game.enemies = [];
    game.boss = null;
    game.wrecks.clear();
  };
  const fights = button("", () => toggle());
  const toggle = (to = !calm) => {
    calm = to;
    if (game) game.peace = calm;
    fights.textContent = calm ? "H: enemies stand still" : "H: enemies fight";
  };
  toggle(true);
  button("J: one of each", everyone);
  button("K: clear", clear);
  KINDS.forEach((kind, i) => button(`Alt+${i + 1}: ${ENEMIES[kind].name}`, () => call(kind)));
  box.style.cssText = "position:fixed;left:12px;bottom:12px;display:flex;flex-wrap:wrap;gap:6px;max-width:44vw;padding:8px;background:rgb(12 20 19 / .7);color:#fff";
  document.body.append(box);
  // It is shown with the rest of the display.
  const hud = document.getElementById("hud")!, follow = () => { box.hidden = hud.hidden; };
  new MutationObserver(follow).observe(hud, { attributeFilter: ["hidden"] });
  follow();
  addEventListener("keydown", (e) => {
    if (e.repeat || hud.hidden) return;
    const n = /^(?:Numpad|Digit)([1-9])$/.exec(e.code);
    if (e.code === "KeyH") toggle();
    else if (e.code === "KeyJ") everyone();
    else if (e.code === "KeyK") clear();
    else if (n && (e.altKey || e.code.startsWith("Numpad"))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const kind = KINDS[Number(n[1]) - 1];
      if (kind) call(kind);
    }
  }, true);
}
