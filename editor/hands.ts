import * as THREE from "three";
import { HAND_ABILITIES } from "../src/abilities/index.ts";
import { ArmDisplay } from "../src/armDisplay.ts";
import { Arsenal, type Host } from "../src/arsenal.ts";
import { DEFAULT_PALETTE, PALETTES } from "../src/palettes.ts";
import { BANK } from "../src/sound/bank.ts";
import { DEFAULT_LOADOUT, SLOTS, weapon, type WeaponId } from "../src/weapons.ts";
import { WeaponView } from "../src/weaponView.ts";
import { play } from "./live.ts";
import type { View } from "./stage.ts";
import type { MomentInfo, Timeline } from "./timeline.ts";

export const PALETTE = PALETTES[DEFAULT_PALETTE];
const nothing: Host = { enemies: [], random: () => 0.5, walls: [], noise: null, emit() {}, damageEnemy() {}, hurtPlayer() {}, playerChest: () => ({ x: 0, y: 0, z: 0 }) };

/** How long each moment takes in the game, and what is heard in it. */
export function momentsOf(id: WeaponId): MomentInfo[] {
  const w = weapon(id), shells = w.perShell ? w.perShell.each + w.perShell.end : 0;
  return [
    { id: "idle", label: "Idle", length: 2, repeats: true }, { id: "run", label: "Run", length: 1, repeats: true },
    { id: "shot", label: "Shot", length: Math.max(w.interval, (w.burst - 1) * w.burstGap + 0.2) },
    { id: "reload", label: "Reload", length: w.reload + shells, steps: w.steps.map(([label, time], i) => ({ at: ["stats", "steps", i, 1], label, time })) },
    { id: "draw", label: "Draw", length: w.draw },
  ];
}
export const handMoments = (): MomentInfo[] => Object.keys(HAND_ABILITIES).map((id) => ({ id, label: id === "melee" ? "Energy blast" : "Grenade", length: ability(id).numbers.time }));
const ability = (id: string) => new HAND_ABILITIES[id as "melee"]!(nothing);

/** What you see of yourself in the game, at any instant of a shot, a reload or a throw. It is the game's own picture. */
export class Hands implements View {
  readonly root = new THREE.Group();
  readonly items = [];
  readonly look = { from: [0, 0, 1] as [number, number, number], at: [0, 0, 0] as [number, number, number], step: 0.01 };
  readonly background = PALETTE.fog;
  aiming = false;
  sound = true;
  private view: WeaponView;
  private arm = new ArmDisplay();
  private arms: Arsenal;
  private id: WeaponId;
  private time: Timeline;

  constructor(id: WeaponId, time: Timeline, before?: Hands) {
    this.id = id;
    this.time = time;
    this.arms = new Arsenal(nothing, { ...DEFAULT_LOADOUT, [weapon(id).slot]: id });
    this.arms.slot = SLOTS.indexOf(weapon(id).slot);
    this.view = new WeaponView([id]);
    this.view.applyPalette(PALETTE);
    this.arm.applyPalette(PALETTE);
    this.view.armMount.add(this.arm.root);
    if (before) { this.aiming = before.aiming; this.arms.aim = before.arms.aim; this.sound = before.sound; }
  }

  /** How far it is aimed, for the scope. */
  get aim() { return this.arms.aim; }

  tick(dt: number) {
    const { arms, view, time, id } = this, w = weapon(id), went = time.tick(dt), t = Math.min(time.time, time.length), step = went ? dt * time.speed : 0;
    const passed = (at: number) => !!went && went[0] < at && went[1] >= at && time.time <= time.length + 0.4, say = (sound: string, options = {}) => { if (this.sound && sound in BANK) void play(sound, options); };
    arms.reload = arms.closing = null;
    arms.sinceShot = 9;
    arms.gear.busy = null;
    arms.ammo[arms.slot].magazine = w.magazine;
    view.drawn = 9;
    if (time.moment === "shot") {
      let shots = 0;
      for (let i = 0; i < w.burst; i++) {
        const at = i * w.burstGap;
        if (passed(at)) {
          arms.hand = arms.hand === "left" ? "right" : "left";
          view.fired(id);
          say(w.sounds.fire);
        }
        if (t >= at) { shots++; arms.sinceShot = t - at; }
      }
      arms.ammo[arms.slot].magazine = w.magazine - shots;
      if (w.cycle && passed(w.cycle)) { view.cycled(id); say(`${w.sounds.reload}_cool` in BANK ? `${w.sounds.reload}_cool` : `${w.sounds.reload}_rack`); }
    } else if (time.moment === "reload") {
      const p = w.perShell, full = w.reload + (p?.each ?? 0);
      if (passed(0)) say("reload");
      for (const [name, at] of w.steps) if (passed(at)) say(`${w.sounds.reload}_${name}`);
      if (p) { if (passed(full)) say(`${w.sounds.reload}_shell`); if (passed(full + p.end * 0.4)) say(`${w.sounds.reload}_rack`); }
      if (t < w.reload + (p ? p.each + p.end : 0)) {
        arms.reload = Math.min(t, full);
        if (p && t > full) arms.closing = t - full;
        arms.ammo[arms.slot].magazine = 0;
      }
    } else if (time.moment === "draw") {
      view.drawn = t;
      if (passed(0)) say(w.sounds.swap ?? "swap");
    } else if (time.moment in HAND_ABILITIES) {
      const a = arms.gear.get(time.moment as "melee")!;
      if (passed(0)) say(time.moment === "melee" ? "armOpen" : "throwGrenade");
      if (time.moment === "melee" && passed(0.1)) say("armCharge", { last: a.numbers.release - 0.1 });
      if (time.moment === "melee" && passed(a.numbers.release)) say("armBlast");
      if (t < a.numbers.time) arms.gear.busy = { with: a, time: t };
    }
    const want = this.aiming && arms.reload === null ? 1 : 0;
    arms.aim += Math.max(-dt / w.aimTime, Math.min(dt / w.aimTime, want - arms.aim));
    view.update(arms, step, 0, 0, { speed: time.moment === "run" ? 10 : 0, grounded: true, climb: 0, daze: 0 });
    this.arm.slide(w.look.armForward ? arms.aim : 0);
    this.arm.update({ health: 0.8, shield: 0.6, dashes: [1, 0.4], ready: { grenade: 1, melee: 0.5 }, ultimate: { charge: 0.7, left: 0 } }, dt);
  }

  render(renderer: THREE.WebGLRenderer) {
    renderer.setClearColor(this.background);
    renderer.clear();
    if (!weapon(this.id).scope || this.aim < 0.9) this.view.render(renderer);
  }

  dispose() {
    this.view.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); });
  }
}
