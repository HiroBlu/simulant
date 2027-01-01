import "./loadout.css";
import * as THREE from "three";
import { GUNS } from "./gunModels.ts";
import type { Palette } from "./palettes.ts";
import { addGunLights, buildGun, makeTones, paintTones, type BuiltGun } from "./weaponView.ts";
import { SETS, SLOTS, inSlot, weapon, type GunSet, type Loadout, type Slot, type Weapon, type WeaponId } from "./weapons.ts";

const LABEL: Record<Slot, string> = { primary: "1 Primary", secondary: "2 Secondary", heavy: "3 Heavy" };

/** Damage a second while the magazine lasts. */
const rate = (w: Weapon) => (w.damage * w.pellets * w.burst) / w.interval;
/** Bars from 0 to 1. The scales only need to compare these weapons fairly. */
const BARS: [string, (w: Weapon) => number][] = [
  ["Per shot", (w) => Math.sqrt((w.damage * w.pellets) / 340)],
  ["Per second", (w) => Math.sqrt(rate(w) / 570)],
  ["Range", (w) => Math.min(1, Math.sqrt((w.shell ? 40 : w.range[0]) / 80))],
  ["Magazine", (w) => Math.sqrt(w.magazine / 75)],
  ["Reload", (w) => 1.1 / (w.perShell ? w.reload + w.perShell.each * w.magazine + w.perShell.end : w.reload)],
];

const COLUMNS = Object.keys(SETS) as GunSet[];

/** Pick one weapon for each slot, before the map starts. */
export class LoadoutScreen {
  loadout: Loadout;
  isOpen = false;
  onDeploy: (loadout: Loadout) => void = () => {};
  onBack: () => void = () => {};
  onSound: (id: "uiHover" | "uiEquip" | "uiBack" | "start") => void = () => {};
  private root = document.createElement("main");
  private shown: WeaponId;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(26, 1, 0.05, 10);
  private stand = new THREE.Group();
  private look = makeTones();
  private guns = new Map<WeaponId, BuiltGun>();
  private outlines = new Map<WeaponId, string>();
  private turn = 0;
  private last = 0;

  constructor(loadout: Loadout) {
    this.loadout = { ...loadout };
    this.shown = loadout.primary;
    this.root.id = "loadout";
    this.root.hidden = true;
    // A column for each set, so both can be seen at once and mixed. The button above a column takes all three weapons from it.
    const card = (slot: Slot, id: WeaponId) => `<label><input type="radio" name="${slot}" value="${id}"${loadout[slot] === id ? " checked" : ""}><b>${weapon(id).name}</b><span>${weapon(id).type}</span></label>`;
    const slots = SLOTS.map((slot) => `<fieldset><legend>${LABEL[slot]}</legend>${COLUMNS.map((set) => `<div>${inSlot(slot, set).map((id) => card(slot, id)).join("")}</div>`).join("")}</fieldset>`).join("");
    const heads = COLUMNS.map((set) => `<button class="set" data-set="${set}" title="Take all three from this set">${SETS[set]}</button>`).join("");
    this.root.innerHTML = `<header><h1>Loadout</h1></header><div class="slots"><div class="sets">${heads}</div>${slots}</div>
      <section class="show"><canvas aria-hidden="true"></canvas><div class="about" aria-live="polite"><div><h2></h2><p class="type"></p><p class="blurb"></p></div>
      <div class="bars">${BARS.map(([name]) => `${name}<span><i></i></span>`).join("")}</div></div></section>
      <footer><button class="go">Deploy</button><button class="link">Back</button></footer>`;
    document.body.append(this.root);
    this.root.addEventListener("change", (e) => {
      const { name, value } = e.target as HTMLInputElement;
      this.loadout = { ...this.loadout, [name]: value };
      this.markSet();
      this.show(value as WeaponId);
      this.onSound("uiEquip");
    });
    for (const b of this.root.querySelectorAll<HTMLButtonElement>(".set")) b.addEventListener("click", () => this.take(b.dataset.set as GunSet));
    this.markSet();
    // Look at a weapon without choosing it by pointing at it.
    this.root.querySelectorAll<HTMLLabelElement>(".slots label").forEach((l) =>
      l.addEventListener("pointerenter", () => {
        this.show(l.querySelector("input")!.value as WeaponId);
        this.onSound("uiHover");
      }));
    this.root.querySelector(".go")!.addEventListener("click", () => {
      this.onSound("start");
      this.onDeploy(this.loadout);
    });
    this.root.querySelector(".link")!.addEventListener("click", () => {
      this.close();
      this.onSound("uiBack");
      this.onBack();
    });
    addGunLights(this.scene);
    this.scene.add(this.stand);
  }

  /** Takes a weapon of this set for every slot that doesn't have one yet. */
  private take(set: GunSet) {
    for (const slot of SLOTS) if (weapon(this.loadout[slot]).set !== set) this.loadout = { ...this.loadout, [slot]: inSlot(slot, set)[0] };
    for (const input of this.root.querySelectorAll<HTMLInputElement>(".slots input")) input.checked = this.loadout[input.name as Slot] === input.value;
    this.markSet();
    this.show(this.loadout.primary);
    this.onSound("uiEquip");
  }

  /** The button of a set is lit while all three weapons are from it. */
  private markSet() {
    for (const b of this.root.querySelectorAll<HTMLButtonElement>(".set")) b.setAttribute("aria-pressed", String(SLOTS.every((s) => weapon(this.loadout[s]).set === b.dataset.set)));
  }

  applyPalette(p: Palette) {
    paintTones(this.look, p);
  }

  open() {
    this.isOpen = true;
    this.root.hidden = false;
    this.show(this.shown);
    this.root.querySelector<HTMLButtonElement>(".go")!.focus();
    this.renderer ??= this.makeRenderer();
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  /** Made on first use, and kept, because browsers limit how many a page may create. */
  private makeRenderer() { return new THREE.WebGLRenderer({ canvas: this.root.querySelector("canvas")!, antialias: true, alpha: true }); }

  /** The white outline of a gun from the side, as an image. */
  picture(id: WeaponId): string {
    const kept = this.outlines.get(id);
    if (kept) return kept;
    const r = (this.renderer ??= this.makeRenderer()), flat = new THREE.MeshBasicMaterial({ color: "#fff", side: THREE.DoubleSide });
    this.stage(id);
    this.stand.rotation.set(0, Math.PI / 2, 0);
    const camera = new THREE.OrthographicCamera(-0.52, 0.52, 0.26, -0.26, 0.1, 10);
    camera.position.z = 3;
    r.setPixelRatio(1);
    r.setSize(520, 260, false);
    this.scene.overrideMaterial = flat;
    r.render(this.scene, camera);
    this.scene.overrideMaterial = null;
    flat.dispose();
    const url = r.domElement.toDataURL();
    this.outlines.set(id, url);
    return url;
  }

  close() {
    this.isOpen = false;
    this.root.hidden = true;
  }

  private show(id: WeaponId) {
    const w = weapon(id), $ = (s: string) => this.root.querySelector<HTMLElement>(s)!;
    this.shown = id;
    $("h2").textContent = w.name;
    $(".type").textContent = `${w.type}, ${w.magazine} / ${w.reserve}`;
    $(".blurb").textContent = w.blurb;
    this.root.querySelectorAll<HTMLElement>(".bars i").forEach((el, i) => { el.style.transform = `scaleX(${Math.min(1, BARS[i][1](w))})`; });
    this.stage(id);
  }

  /** Puts this gun on the stand, and no other. */
  private stage(id: WeaponId) {
    if (!this.guns.has(id)) {
      const g = buildGun(id, this.look);
      // Centre each gun on the stand, whatever its length.
      const box = new THREE.Box3().setFromObject(g.root), size = box.getSize(new THREE.Vector3());
      g.root.position.copy(box.getCenter(new THREE.Vector3()).negate());
      const holder = new THREE.Group();
      holder.add(g.root);
      holder.scale.setScalar(1 / Math.max(size.z, size.y * 1.9));
      if (GUNS[id].mag?.drops === false) g.parts.mag.position.z -= 0.02;
      g.root.userData.holder = holder;
      this.guns.set(id, g);
      this.stand.add(holder);
    }
    for (const [other, g] of this.guns) (g.root.userData.holder as THREE.Group).visible = other === id;
  }

  private frame = (now: number) => {
    if (!this.isOpen || !this.renderer) return;
    requestAnimationFrame(this.frame);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.turn += still ? 0 : Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    // Swings around the side view, so the gun is never seen end on.
    this.stand.rotation.set(0.12, 1.35 + Math.sin(this.turn * 0.6) * 0.55, 0);
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) {
      this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
      this.renderer.setSize(w, h, false);
    }
    this.camera.aspect = w / Math.max(1, h);
    this.camera.position.set(0, 0.1, Math.max(2.6, 3.4 / this.camera.aspect));
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  };
}
