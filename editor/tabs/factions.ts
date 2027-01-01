import * as THREE from "three";
import { ENEMIES } from "../../src/models.ts";
import { app, Tab, type Group } from "../app.ts";
import { PALETTE } from "../hands.ts";
import { idOf, store } from "../store.ts";
import { Alive } from "./enemies.ts";

/** Everyone in a faction side by side, in its colours. */
export class Factions extends Tab {
  readonly kind = "factions";
  readonly label = "Factions";
  private all: Alive[] = [];

  private get members() { return Object.values(ENEMIES).filter((e) => e.faction === idOf(app.path)).sort((a, b) => a.height - b.height); }
  open(stay: boolean) {
    this.leave();
    const root = new THREE.Group();
    let x = 0, before = 0;
    const places: number[] = [];
    for (const e of this.members) {
      const half = Math.max(e.halfWidth * 1.5, e.height * 0.38);
      x += before + half + 0.3;
      before = half;
      places.push(x);
    }
    this.all = this.members.map((e, i) => new Alive(e.id, root, places[i] - x / 2));
    app.stage.show({ root, items: [], look: { from: [0, 3.5, Math.max(8, x * 1.6)], at: [0, 2.4, 0], step: 0.1 }, background: PALETTE.fog, tick: (dt, camera) => { for (const a of this.all) a.pose("idle", a.enemy.age, dt, camera.position); } }, stay);
  }
  override leave() { for (const a of this.all) a.dispose(); this.all = []; }
  groups(): Group[] { return [{ name: "Members", rows: this.members.map((e) => ({ key: `@enemies/${e.id}.json`, label: store.files[`enemies/${e.id}.json`]?.name ?? e.name })) }]; }
  play() { return "/test/?map=arena"; }
}
