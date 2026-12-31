import * as THREE from "three";
import { bar, Hologram, trace, type Points } from "./hologram.ts";
import type { Palette } from "./palettes.ts";
import { PLAYER_FILE } from "../content/index.ts";

// Health, shield and what is ready to use, just above the player's left forearm.
// On the arm: x runs across it, y out of it and z back to the elbow.
// content/player.json says where everything is on it, in a picture of 300 by 600 with the wrist at the bottom.

export interface ArmReading {
  /** Shares from 0 to 1. */
  health: number;
  shield: number;
  /** One entry per pip at the wrist, from 0 (just used) to 1 (ready): two dashes, grenade, melee. */
  ready: number[];
  /** `charge` is 1 when the ultimate is ready. `left` runs from 1 to 0 while its dome is up. Without this there is no bar for it. */
  ultimate?: { charge: number; left: number };
  /** How badly you are stunned, from 0 to 1. The display breaks up with it. */
  daze?: number;
}

/** Health turns crimson at or below this share. */
export const LOW_HEALTH = 0.3;
/** How fast the white trace of lost health catches up, in shares a second, and how long it waits. */
const TRACE_SPEED = 0.7, TRACE_WAIT = 0.35;

/** With the shield broken, the arm blinks on this beat, in seconds. The warning beep keeps the same one. */
export const ALARM_BEAT = 0.5;

/** A curved band around (x, 0) that opens to the right. */
const wave = (x: number, r: number): Points => [...[r, r - 0.2].entries()].flatMap(([side, at]) =>
  Array.from({ length: 9 }, (_, i): [number, number] => {
    const turn = (i / 4 - 1) * (side ? -0.75 : 0.75);
    return [x + Math.cos(turn) * at, Math.sin(turn) * at];
  }));

/** Icons, drawn around their centre, one unit to each side: two arrowheads, a round grenade with its pin, and a blast with three waves. */
const ICONS: Record<"dash" | "grenade" | "melee", Points[]> = {
  dash: [-0.95, -0.05].map((x): Points => [[x, -0.8], [x + 0.42, -0.8], [x + 1, 0], [x + 0.42, 0.8], [x, 0.8], [x + 0.56, 0]]),
  grenade: [Array.from({ length: 20 }, (_, i) => [Math.sin(i * Math.PI / 10) * 0.66 - 0.1, 0.3 - Math.cos(i * Math.PI / 10) * 0.66]),
    [[-0.34, -0.52], [-0.34, -0.86], [0.5, -0.86], [0.86, -0.3], [0.62, -0.18], [0.36, -0.6], [0.14, -0.6], [0.14, -0.52]]],
  melee: [[[-1, -0.42], [-0.42, 0], [-1, 0.42]], ...[0.55, 0.95, 1.35].map((r) => wave(-0.55, r))],
};
const HEXAGON: Points = Array.from({ length: 6 }, (_, i) => [Math.sin(i * Math.PI / 3), Math.cos(i * Math.PI / 3)]);
const LAYOUT = PLAYER_FILE.display;
const W = 300, H = 600;
/** How far the display sits from its mount toward the elbow, clear of the gun, in metres. */
const BACK = 0.034;

/** Whether the warning is lit, this long after the shield broke. */
export const alarmLit = (shield: number, since: number) => shield <= 0 && since % ALARM_BEAT < ALARM_BEAT * 0.55;

export class ArmDisplay {
  /** The strip on the arm. */
  readonly root = new THREE.Group();
  readonly holo = new Hologram(W, H, 0.066);
  /** What the panel shows: shares from 0 to 1, with the white trace of what was just lost. */
  readonly shown = { health: 1, shield: 1, lostHealth: 1, lostShield: 1, ready: [1, 1, 1, 1], charge: null as number | null, left: 0 };
  private panel = new THREE.MeshBasicMaterial();
  private night = new THREE.Color();
  private threat = new THREE.Color();
  private threatTone = "#fff";
  private last = { health: 1, shield: 1 };
  private wait = { health: 0, shield: 0 };
  private struck = 0;
  /** Seconds since the shield broke. */
  private broken = 0;
  private time = 0;

  constructor() {
    this.root.name = "armDisplay";
    // A dark plate that narrows to the wrist, so the light above it stands out.
    const w = 0.034, l = 0.07, plate = new THREE.Shape([[-w, -l], [w, -l], [w, l * 0.84], [w * 0.7, l], [-w * 0.7, l], [-w, l * 0.84]].map(([x, y]) => new THREE.Vector2(x, y)));
    if (LAYOUT.plate) this.root.add(new THREE.Mesh(new THREE.ExtrudeGeometry(plate, { depth: 0.003, bevelEnabled: false }).rotateX(-Math.PI / 2), this.panel));
    // Flat over the arm.
    this.holo.root.rotation.x = -Math.PI / 2;
    this.holo.root.position.y = 0.01;
    this.root.add(this.holo.root);
  }

  applyPalette(p: Palette) {
    this.threatTone = p.threatPeak;
    this.night.set(p.ink).multiplyScalar(0.55);
    this.threat.set(p.threatPeak);
    this.holo.redraw();
  }

  /** The warning light, so that a scope can blink along. */
  warning = false;

  /** Forget what came before, so a new life doesn't start with a trace of the last one. */
  reset() {
    this.last = { health: 1, shield: 1 };
    Object.assign(this.shown, { health: 1, shield: 1, lostHealth: 1, lostShield: 1 });
    this.struck = this.broken = 0;
    this.warning = false;
    this.holo.restart();
  }

  update(now: ArmReading, dt: number) {
    this.time += dt;
    const { shown } = this;
    for (const [key, lost] of [["health", "lostHealth"], ["shield", "lostShield"]] as const) {
      if (now[key] < this.last[key] - 0.001) {
        this.wait[key] = TRACE_WAIT;
        this.holo.shake(0.6);
        if (key === "shield") this.struck = 0.12;
      }
      shown[key] = this.last[key] = now[key];
      this.wait[key] -= dt;
      if (this.wait[key] <= 0) shown[lost] -= TRACE_SPEED * dt;
      shown[lost] = Math.max(now[key], shown[lost]);
    }
    if (now.shield <= 0) shown.lostShield = 0; // the warning takes over at once
    this.struck -= dt;
    // A broken shield: its bar and the plate blink until it starts to come back.
    this.warning = alarmLit(now.shield, this.broken);
    this.broken = now.shield > 0 ? 0 : this.broken + dt;
    shown.ready = [0, 1, 2, 3].map((i) => Math.min(1, Math.max(0, now.ready[i] ?? 1)));
    shown.charge = now.ultimate?.charge ?? null;
    shown.left = now.ultimate?.left ?? 0;
    this.paint();
    this.holo.glitch(now.daze ?? 0, dt);
    this.holo.tick(dt);
  }

  /** Slides the display up to the wrist, for guns that are aimed with the lower arm out of view. `much` is from 0 to 1. */
  slide(much: number) { this.root.position.z = BACK - much * 0.05; }

  private paint() {
    const { shown, threatTone, warning } = this, low = shown.health <= LOW_HEALTH, struck = this.struck > 0;
    this.panel.color.copy(this.night);
    if (warning) this.panel.color.lerp(this.threat, 0.4);
    // Low health pulses, in a few steps.
    const pulse = low ? Math.round((0.5 + 0.5 * Math.sin(this.time * 9)) * 4) / 4 : 1;
    const { health, shield, lostHealth, lostShield, ready, charge, left } = shown;
    // The ultimate is white while it is ready or in use, and beats slowly until you use it.
    const ultimate = charge !== null, active = ultimate && left > 0, primed = ultimate && !active && charge >= 1, beat = primed && this.time % 1.2 < 0.6;
    const key = [...[health, shield, lostHealth, lostShield].map((v) => Math.round(v * 200)), ...ready.map((v) => v < 1 ? Math.floor(v * 40) : 99), warning, struck, pulse, ultimate ? Math.floor((active ? left : charge) * 200) : "", active, beat].join();
    this.holo.draw(key, (c) => {
      const { health: healthBar, shield: shieldBar, ultimate: ultimateBar } = LAYOUT, box = ({ x, y, w, h }: typeof healthBar): [number, number, number, number] => [x, y, w, h];
      // The bars run along the arm and empty toward the elbow.
      bar(c, box(healthBar), health, low ? mixed(threatTone, 0.6 + 0.4 * pulse) : healthBar.color, lostHealth);
      bar(c, box(shieldBar), warning ? 1 : shield, warning ? threatTone : struck ? "#ffffff" : shieldBar.color, lostShield);
      // The bar of the ultimate has a hexagon for its dome at the elbow end. It fills up, and runs out while the dome is up.
      if (ultimate) {
        const paint = active || beat ? "#ffffff" : ultimateBar.color;
        bar(c, box(ultimateBar), active ? left : charge, paint);
        c.fillStyle = c.strokeStyle = paint;
        c.globalAlpha = active || primed ? 1 : 0.4;
        trace(c, HEXAGON, ultimateBar.x + ultimateBar.w / 2, ultimateBar.y + ultimateBar.h + 34, 24);
        c.lineWidth = 6;
        if (active || primed) c.fill();
        else c.stroke();
        c.globalAlpha = 1;
      }
      // One icon for each ability. It fills up from below while it recharges, and is dim until it is ready.
      const icon = (what: keyof typeof ICONS, share: number) => {
        const { x, y, size, color } = LAYOUT[what], full = share >= 1;
        const draw = () => {
          for (const part of ICONS[what]) {
            trace(c, part, x, y, size);
            c.fill();
          }
        };
        c.fillStyle = color;
        c.globalAlpha = full ? 1 : 0.28;
        draw();
        if (!full && share > 0) {
          c.save();
          c.beginPath();
          c.rect(x - size * 1.2, y + size - 2 * size * share, size * 2.4, 2 * size * share);
          c.clip();
          c.globalAlpha = 0.6;
          draw();
          c.restore();
        }
        c.globalAlpha = 1;
      };
      const [first, second, grenade, melee] = ready, { dash } = LAYOUT;
      // The dash is ready while one of the two is left. The marks under it count them.
      icon("dash", Math.max(first, second));
      [first, second].forEach((share, i) => bar(c, [dash.x - 60 + i * 60, dash.y + Math.round(dash.size * 1.18), 52, 14], Math.min(1, share), dash.color));
      icon("grenade", grenade);
      icon("melee", melee);
    });
  }
}

const mixed = (color: string, bright: number) => `#${new THREE.Color(color).lerp(new THREE.Color("#ffffff"), (1 - bright) * 0.6).getHexString()}`;
