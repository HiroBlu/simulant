import * as THREE from "three";
import { HAND_ABILITIES } from "../../src/abilities/index.ts";
import { SuperDome } from "../../src/superDome.ts";
import { DEFAULT_LOADOUT } from "../../src/weapons.ts";
import { app, Tab, type Group } from "../app.ts";
import { button } from "../dom.ts";
import { handMoments, Hands, PALETTE } from "../hands.ts";
import { store } from "../store.ts";
import { Timeline } from "../timeline.ts";
import { eyes } from "./weapons.ts";

const GUN = DEFAULT_LOADOUT.primary;

/** Each ability as it looks in the game. */
export class Abilities extends Tab {
  readonly kind = "abilities";
  readonly label = "Abilities";
  private time = new Timeline();
  private hands: Hands | null = null;
  private shown = "";
  private get ids() { return Object.keys(store.files[app.path]).filter((k) => k !== "id" && k !== "name"); }
  private get id() { return app.selected[0]?.split("/")[0] || this.ids[0]; }

  open(stay: boolean) {
    const old = this.hands;
    this.hands = null;
    if (!app.selected.length) app.selected = [this.ids[0]];
    if (this.id in HAND_ABILITIES) {
      this.hands = new Hands(GUN, this.time, old ?? undefined);
      if (this.shown !== this.id) { this.time.moment = this.id; this.time.time = 0; this.time.playing = true; }
      this.time.show(handMoments().filter((m) => m.id === this.id), []);
      app.stage.show(this.hands, stay);
    } else {
      // The dome, which only its own numbers shape.
      const root = new THREE.Group(), scene = root as unknown as THREE.Scene, dome = new SuperDome(scene), { radius, time } = store.files[app.path][this.id].numbers;
      dome.applyPalette(PALETTE);
      dome.open({ x: 0, y: 0, z: 0 }, radius);
      let left = time;
      app.stage.show({ root, items: [], look: { from: [radius * 1.6, radius, radius * 2.2], at: [0, radius * 0.35, 0], step: 0.1 }, background: PALETTE.fog, tick: (dt, camera) => {
        left -= dt;
        if (left <= 0) { left = time; dome.open({ x: 0, y: 0, z: 0 }, radius); }
        dome.update(dt, left, camera.position);
      } }, stay && this.shown === this.id);
    }
    this.shown = this.id;
    old?.dispose();
  }
  groups(): Group[] { return [{ name: "Abilities", rows: this.ids.map((id) => ({ key: id, label: store.files[app.path][id].name })) }]; }
  override tools() { const n = this.hands; return n ? [button("Sound", () => { n.sound = !n.sound; app.redraw(); }, { "aria-pressed": n.sound })] : []; }
  override get moved() { return this.shown !== this.id; }
  override get timeline() { return this.hands ? this.time : null; }
  override below() { return this.timeline?.el ?? null; }
  override over() { return this.hands ? eyes(() => this.hands, () => GUN) : null; }
  play() { return "/test/?map=arena"; }
}
