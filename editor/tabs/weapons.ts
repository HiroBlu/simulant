import * as THREE from "three";
import { TARGETS_OF } from "../../tools/check.ts";
import { fieldOf } from "../../tools/fields.ts";
import type { WeaponId } from "../../src/weapons.ts";
import { weapon } from "../../src/weapons.ts";
import { app, keyOf, Tab, type Group } from "../app.ts";
import { button, h } from "../dom.ts";
import { Hands, momentsOf } from "../hands.ts";
import { arrange, mirrorPiece, pieceGroups, pieces, point } from "../parts.ts";
import { get, idOf, store } from "../store.ts";
import { Timeline } from "../timeline.ts";

/** Places on a gun that something in the game happens at. */
const POINTS = [["muzzle"], ["vent"], ["right"], ["left"], ["counter", "at"], ["reserve", "at"], ["mag", "hold"], ["slide", "hold"], ["lid", "pivot"], ["pivots", "slide"], ["pivots", "lid"], ["pivots", "mag"], ["pivots", "rotor"]];
const pointName = (at: string[]) => (at.length === 1 ? fieldOf("weapons", at).label : `${fieldOf("weapons", at.slice(0, 1)).label}: ${fieldOf("weapons", at).label.toLowerCase()}`);

/** The view through the eyes of the player, with the crosshair and the scope over it. */
export function eyes(hands: () => Hands | null, id: () => WeaponId) {
  const cross = document.createElementNS("http://www.w3.org/2000/svg", "svg"), scope = h("div", { class: "scope" }), box = h("div", { class: "eyes" }, scope);
  cross.setAttribute("viewBox", "-15 -10 30 20");
  cross.innerHTML = '<path class="outer" d="M-12 0H-4M4 0H12"/><path class="inner" d="M-12 0H-4M4 0H12"/>';
  box.append(cross);
  const tick = () => {
    const now = hands();
    if (!box.isConnected || !now) return;
    const { scope: s } = weapon(id()), { color, scale } = store.files["player.json"].crosshair, scoped = !!s && now.aim > 0.9;
    cross.style.cssText = `--crosshair:${color};transform:translate(-50%,-50%) scale(${scale});opacity:${scoped ? 0 : 1}`;
    scope.hidden = !scoped;
    if (s) scope.style.cssText = `width:${s.shape === "rect" ? `${s.width}%` : "auto"};height:${s.shape === "rect" ? `${s.height}%` : "86%"};aspect-ratio:${s.shape === "rect" ? "auto" : "1"};border-radius:${s.shape === "rect" ? "4px" : "50%"};box-shadow:0 0 0 200vmax rgb(10 17 16 / ${s.opacity})`;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return box;
}

export class Weapons extends Tab {
  readonly kind = "weapons";
  readonly label = "Weapons";
  override modes: [string, string][] = [["parts", "Parts"], ["hands", "In your hands"]];
  override mode = "parts";
  override skip = ["parts", "clips"];
  private points = true;
  private time = new Timeline();
  private hands: Hands | null = null;
  private get id() { return idOf(app.path) as WeaponId; }

  open(stay: boolean) {
    const old = this.hands;
    if (this.mode === "hands") {
      this.hands = new Hands(this.id, this.time, old ?? undefined);
      this.time.show(momentsOf(this.id), TARGETS_OF.gun);
      app.stage.show(this.hands, stay);
    } else {
      this.hands = null;
      const root = new THREE.Group(), items = pieces(root), file = store.files[app.path];
      if (this.points) for (const at of POINTS) {
        const p = get(file, at) as number[] | undefined;
        if (!p) continue;
        const item = point(keyOf(at), p, 0.006, (v) => [[at, v]]);
        root.add(item.object);
        items.push(item);
      }
      app.stage.show({ root, items, look: { from: [0.75, 0.28, 0.35], at: [0, 0, -0.12], step: 0.005 }, background: "#eef3f1", floor: -0.3 }, stay);
    }
    old?.dispose();
  }
  groups(): Group[] {
    const file = store.files[app.path];
    return [...pieceGroups({ body: "Body", slide: "Slide or pump", lid: "Lid", mag: "Magazine", rotor: "Barrels" }), { name: "Points", rows: POINTS.filter((at) => get(file, at)).map((at) => ({ key: keyOf(at), label: pointName(at), color: "#d9480f" })) }];
  }
  override tools() {
    if (this.mode === "parts") return [button("Points", () => { this.points = !this.points; this.open(true); app.redraw(); }, { "aria-pressed": this.points, title: "Where hands, the muzzle and the numbers are" })];
    const h = this.hands!;
    return [button("Aim", () => { h.aiming = !h.aiming; app.redraw(); }, { "aria-pressed": h.aiming }), button("Sound", () => { h.sound = !h.sound; app.redraw(); }, { "aria-pressed": h.sound })];
  }
  override extras() { return arrange("pos", "scale", mirrorPiece); }
  override below() { return this.mode === "hands" ? this.time.el : null; }
  override get timeline() { return this.mode === "hands" ? this.time : null; }
  override over() { return this.mode === "hands" ? eyes(() => this.hands, () => this.id) : null; }
  override picked() { this.timeline?.draw(); }
  play() { return `/test/?map=arena&weapon=${this.id}`; }
}
