import * as THREE from "three";
import { ABILITIES, type AbilityId } from "../../src/abilities/files.ts";
import { ArmDisplay } from "../../src/armDisplay.ts";
import { TARGETS_OF } from "../../tools/check.ts";
import { DEFAULT_LOADOUT } from "../../src/weapons.ts";
import { app, keyOf, Tab, type Group } from "../app.ts";
import { button, drag, h } from "../dom.ts";
import { handMoments, Hands, momentsOf, PALETTE } from "../hands.ts";
import { arrange, mirrorPiece, pieceGroups, pieces, point } from "../parts.ts";
import { store } from "../store.ts";
import { Timeline } from "../timeline.ts";
import { eyes } from "./weapons.ts";

const GUN = DEFAULT_LOADOUT.primary, FLAT = ["health", "shield", "ultimate", "dash", "grenade", "melee"];

/** The hands and the display on the arm, and how the player moves. */
export class Player extends Tab {
  readonly kind = "player";
  readonly label = "Player";
  override modes: [string, string][] = [["parts", "Hand"], ["display", "Display"], ["hands", "In the game"]];
  override mode = "parts";
  override skip = ["parts", "clips"];
  private time = new Timeline();
  private hands: Hands | null = null;

  open(stay: boolean) {
    const old = this.hands, root = new THREE.Group();
    this.hands = null;
    if (this.mode === "hands") {
      this.hands = new Hands(GUN, this.time, old ?? undefined);
      this.time.show([...momentsOf(GUN).filter((m) => m.repeats), ...handMoments()], TARGETS_OF.hands);
      app.stage.show(this.hands, stay);
    } else if (this.mode === "display") {
      const arm = new ArmDisplay();
      arm.applyPalette(PALETTE);
      arm.holo.root.removeFromParent();
      arm.holo.root.rotation.set(0, 0, 0);
      arm.holo.root.position.set(0, 0, 0);
      root.add(arm.holo.root);
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1), scene = new THREE.Scene();
      scene.add(root);
      app.stage.show({ root: new THREE.Group(), items: [], look: { from: [0, 0, 1], at: [0, 0, 0], step: 0.01 }, background: "#22302d",
        tick: (dt) => arm.update({ health: 0.8, shield: 0.6, dashes: [1, 0.4], ready: { grenade: 1, melee: 0.5 }, ultimate: { charge: 0.7, left: 0 } }, dt),
        render: (renderer, wide, high) => {
          // The strip is 0.066 wide and twice as high, and the frame over it is laid out in the same way.
          const tall = 0.132 / 0.9;
          Object.assign(camera, { top: tall / 2, bottom: -tall / 2, left: (-tall * wide) / high / 2, right: (tall * wide) / high / 2 });
          camera.updateProjectionMatrix();
          renderer.setClearColor("#22302d");
          renderer.clear();
          renderer.render(scene, camera);
        } }, stay);
    } else {
      const items = pieces(root), { arm } = store.files[app.path];
      for (const [at, p] of [[["arm", "wrist"], arm.wrist], [["arm", "mount", "pos"], arm.mount.pos]] as const) { const item = point(keyOf(at), p, 0.005, (v) => [[at, v]]); root.add(item.object); items.push(item); }
      app.stage.show({ root, items, look: { from: [-0.4, 0.35, -0.35], at: [0, 0, 0.12], step: 0.005 }, background: "#eef3f1", floor: -0.15 }, stay);
    }
    old?.dispose();
  }

  /** Frames over the display that can be dragged. */
  private frames() {
    const box = h("div", { class: "strip" }), { display } = store.files[app.path], pct = (v: number, of: number) => `${(v / of) * 100}%`;
    for (const id of FLAT) {
      const d = display[id], bar = "w" in d, [x, y, w, tall] = bar ? [d.x, d.y, d.w, d.h] : [d.x - d.size, d.y - d.size, d.size * 2, d.size * 2], key = keyOf(["display", id]);
      const frame = h("button", { type: "button", "aria-label": id, title: id, "aria-pressed": app.selected.includes(key), style: `left:${pct(x, 300)};top:${pct(y, 600)};width:${pct(w, 300)};height:${pct(tall, 600)}` });
      const grab = (resize: boolean) => (e: PointerEvent) => {
        e.stopPropagation();
        const k = 300 / box.getBoundingClientRect().width, limit = (v: number, most: number) => Math.round(Math.max(0, Math.min(most, v)));
        app.select([key]);
        drag(e, (dx, dy) => {
          const to = resize ? (bar ? { w: limit(d.w + dx * k, 300), h: limit(d.h + dy * k, 600) } : { size: limit(d.size + (dx * k) / 2, 300) }) : { x: limit(d.x + dx * k, 300), y: limit(d.y + dy * k, 600) };
          store.apply(app.path, Object.entries(to).map(([n, v]) => [["display", id, n], v]), "Display", `${key}${resize}`);
        }, () => { store.settle(); app.redraw(); });
      };
      frame.addEventListener("pointerdown", grab(false));
      const corner = h("i", {});
      corner.addEventListener("pointerdown", grab(true));
      frame.append(corner);
      box.append(frame);
    }
    return h("div", { class: "strips" }, box);
  }

  groups(): Group[] {
    if (this.mode === "display") return [{ name: "Display", rows: FLAT.map((id) => ({ key: keyOf(["display", id]), label: ABILITIES[id as AbilityId]?.name ?? id.charAt(0).toUpperCase() + id.slice(1), color: store.files[app.path].display[id].color })) }];
    return [...pieceGroups({ body: "Hand", arm: "Forearm" }), { name: "Points", rows: [{ key: "arm/wrist", label: "Wrist", color: "#d9480f" }, { key: "arm/mount/pos", label: "Display", color: "#d9480f" }] }];
  }
  override tools() {
    const n = this.hands;
    return n ? [button("Aim", () => { n.aiming = !n.aiming; app.redraw(); }, { "aria-pressed": n.aiming }), button("Sound", () => { n.sound = !n.sound; app.redraw(); }, { "aria-pressed": n.sound })] : [];
  }
  override extras() { return arrange("pos", "scale", mirrorPiece); }
  override get timeline() { return this.mode === "hands" ? this.time : null; }
  override below() { return this.timeline?.el ?? null; }
  override over() { return this.mode === "hands" ? eyes(() => this.hands, () => GUN) : this.mode === "display" ? this.frames() : null; }
  override picked() { this.timeline?.draw(); }
  play() { return "/test/?map=arena"; }
}
