// The black lines along the edges of armor and guns. They are off unless the player turns them on in the settings.
import type { Material } from "three";

const KEY = "simulant.edges", inks = new Set<Material>();
const saved = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
let on = saved();

/** Call it once for every material that draws such lines. */
export function edgeInk<M extends Material>(m: M): M {
  m.visible = on;
  inks.add(m);
  return m;
}

export const edgesOn = () => on;
export function setEdges(show: boolean) {
  on = show;
  for (const m of inks) m.visible = on;
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* blocked */ }
}
