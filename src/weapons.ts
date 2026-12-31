// Every weapon, its numbers and its reload timing. Distances are metres, times are seconds, angles are degrees.
// Decided by Blu: the weapon types, the three slots, and 30 / 120 with reloads. Every other number is a guess to tune.

export type Slot = "primary" | "secondary" | "heavy";
export const SLOTS: Slot[] = ["primary", "secondary", "heavy"];

/** Moments in a reload that can be seen and heard. */
export type ReloadStep = "open" | "magOut" | "magIn" | "shell" | "close" | "rack";

export interface Weapon {
  name: string;
  type: string;
  slot: Slot;
  blurb: string;
  damage: number;
  pellets: number;
  /** Shots per trigger pull, and the gap between them. */
  burst: number;
  burstGap: number;
  /** Time from one trigger pull to the next. */
  interval: number;
  magazine: number;
  reserve: number;
  /** Full reload, or for `perShell` guns the time before the first shell. */
  reload: number;
  steps: [ReloadStep, number][];
  /** Loads one round at a time, and firing stops it. */
  perShell?: { each: number; end: number };
  /** Moment after a shot when the pump or bolt is worked. */
  cycle?: number;
  /** Full damage up to the first distance, falling to `far` (a share of full) at the second. */
  range: [number, number];
  far: number;
  /** Full width of the cone from the hip, what each shot adds, and the share left when aiming. */
  spread: number;
  bloom: number;
  aimSpread: number;
  /** How far a shot lifts the view, and how hard it shoves the gun. */
  kick: number;
  shove: number;
  zoom: number;
  aimTime: number;
  draw: number;
  scope?: boolean;
  /** Seconds from the trigger to the shot, while it charges. */
  charge?: number;
  /** Goes through every enemy in line. Only walls and shields stop it. */
  pierce?: boolean;
  /** One gun in each hand. They fire in turn and share the magazine. */
  pair?: boolean;
  /** Fires something that flies and explodes. */
  shell?: { speed: number; gravity: number; radius: number; fuse: number; bounces: boolean };
}

export const WEAPONS = {
  joyeuse: {
    name: "JOYEUSE", type: "Auto rifle", slot: "primary", blurb: "Steady at any range you can see.",
    damage: 20, pellets: 1, burst: 1, burstGap: 0, interval: 0.1, magazine: 30, reserve: 120,
    reload: 1.7, steps: [["magOut", 0.32], ["magIn", 0.98], ["rack", 1.32]],
    range: [32, 60], far: 0.5, spread: 1, bloom: 0.22, aimSpread: 0.3, kick: 0.32, shove: 0.5, zoom: 1.35, aimTime: 0.18, draw: 0.3,
  },
  tizona: {
    name: "TIZONA", type: "Twin hand cannons", slot: "primary", blurb: "One in each hand. Each round counts.",
    damage: 62, pellets: 1, burst: 1, burstGap: 0, interval: 0.34, magazine: 12, reserve: 60,
    reload: 1.75, steps: [["open", 0.25], ["magOut", 0.45], ["magIn", 1.12], ["close", 1.42]],
    range: [24, 45], far: 0.45, spread: 0.6, bloom: 1.2, aimSpread: 0.2, kick: 2.1, shove: 1.7, zoom: 1.3, aimTime: 0.16, draw: 0.25, pair: true,
  },
  colada: {
    name: "COLADA", type: "Pulse rifle", slot: "primary", blurb: "Three-round bursts for long lanes.",
    damage: 26, pellets: 1, burst: 3, burstGap: 0.065, interval: 0.46, magazine: 27, reserve: 108,
    reload: 1.6, steps: [["magOut", 0.3], ["magIn", 0.92], ["rack", 1.24]],
    range: [42, 75], far: 0.6, spread: 0.7, bloom: 0.2, aimSpread: 0.15, kick: 0.5, shove: 0.6, zoom: 1.6, aimTime: 0.22, draw: 0.32,
  },
  curtana: {
    name: "CURTANA", type: "SMG", slot: "primary", blurb: "Fastest gun here. Get close.",
    damage: 15, pellets: 1, burst: 1, burstGap: 0, interval: 0.067, magazine: 36, reserve: 180,
    reload: 1.35, steps: [["magOut", 0.24], ["magIn", 0.76], ["rack", 1.04]],
    range: [13, 30], far: 0.3, spread: 2.2, bloom: 0.16, aimSpread: 0.45, kick: 0.22, shove: 0.35, zoom: 1.2, aimTime: 0.13, draw: 0.2,
  },
  durendal: {
    name: "DURENDAL", type: "Shotgun", slot: "secondary", blurb: "Loads shell by shell. Fire to stop loading.",
    damage: 16, pellets: 9, burst: 1, burstGap: 0, interval: 0.85, magazine: 6, reserve: 24,
    reload: 0.4, steps: [["open", 0.2]], perShell: { each: 0.46, end: 0.42 }, cycle: 0.34,
    range: [8, 20], far: 0, spread: 6, bloom: 0, aimSpread: 0.8, kick: 3, shove: 2.4, zoom: 1.15, aimTime: 0.2, draw: 0.38,
  },
  hauteclere: {
    name: "HAUTECLERE", type: "Railgun", slot: "secondary", blurb: "Charges, then shoots through everyone in line. Aim first.",
    damage: 170, pellets: 1, burst: 1, burstGap: 0, interval: 1.05, magazine: 4, reserve: 16,
    reload: 2.4, steps: [["magOut", 0.42], ["magIn", 1.25], ["rack", 1.82]], cycle: 0.4,
    range: [200, 201], far: 1, spread: 5, bloom: 0, aimSpread: 0, kick: 3.4, shove: 2.2, zoom: 4, aimTime: 0.28, draw: 0.45, scope: true, charge: 0.3, pierce: true,
  },
  almace: {
    name: "ALMACE", type: "Grenade launcher", slot: "heavy", blurb: "Grenades bounce off walls and burst on enemies.",
    damage: 150, pellets: 1, burst: 1, burstGap: 0, interval: 0.65, magazine: 5, reserve: 10,
    reload: 2.6, steps: [["open", 0.35], ["magOut", 0.7], ["magIn", 1.6], ["close", 2.1]],
    range: [200, 201], far: 1, spread: 0.6, bloom: 0, aimSpread: 0.3, kick: 2, shove: 1.8, zoom: 1.2, aimTime: 0.25, draw: 0.5,
    shell: { speed: 30, gravity: 16, radius: 4.5, fuse: 1.6, bounces: true },
  },
  balmung: {
    name: "BALMUNG", type: "Rocket launcher", slot: "heavy", blurb: "One rocket at a time. Stand well back.",
    damage: 340, pellets: 1, burst: 1, burstGap: 0, interval: 0.6, magazine: 1, reserve: 5,
    reload: 2.3, steps: [["open", 0.3], ["magIn", 1.4], ["close", 1.85]],
    range: [200, 201], far: 1, spread: 0, bloom: 0, aimSpread: 1, kick: 4, shove: 3, zoom: 1.3, aimTime: 0.3, draw: 0.6,
    shell: { speed: 42, gravity: 0, radius: 6, fuse: 5, bounces: false },
  },
  hrunting: {
    name: "HRUNTING", type: "Heavy machine gun", slot: "heavy", blurb: "A long belt and a long reload.",
    damage: 34, pellets: 1, burst: 1, burstGap: 0, interval: 0.09, magazine: 75, reserve: 150,
    reload: 3.4, steps: [["open", 0.4], ["magOut", 0.85], ["magIn", 1.95], ["close", 2.45], ["rack", 2.95]],
    range: [36, 70], far: 0.6, spread: 1.8, bloom: 0.12, aimSpread: 0.4, kick: 0.42, shove: 0.75, zoom: 1.25, aimTime: 0.3, draw: 0.6,
  },
} satisfies Record<string, Weapon>;

export type WeaponId = keyof typeof WEAPONS;
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const weapon = (id: WeaponId): Weapon => WEAPONS[id];
export const inSlot = (slot: Slot) => WEAPON_IDS.filter((id) => WEAPONS[id].slot === slot);

export type Loadout = Record<Slot, WeaponId>;
export const DEFAULT_LOADOUT: Loadout = { primary: "joyeuse", secondary: "durendal", heavy: "almace" };

/** A saved loadout may be damaged or name a weapon that no longer exists. */
export function readLoadout(saved: string | null): Loadout {
  const out = { ...DEFAULT_LOADOUT };
  try {
    const from = JSON.parse(saved ?? "{}") ?? {};
    for (const slot of SLOTS) if (inSlot(slot).includes(from[slot])) out[slot] = from[slot];
  } catch { /* keep the default */ }
  return out;
}

/** GUESS: your own explosions hurt you for this share of their damage. */
export const SELF_DAMAGE = 0.25;
/** Decided by Blu: heavy weapons hurt bosses more. GUESS: how much. */
export const BONUS = { heavyOnBoss: 1.6 };
/** GUESS: a shotgun blast counts as a full shot on a shield when this share of its pellets hits. */
const FULL_BLAST = 7 / 9;
/**
 * The damage of one bullet or pellet. Decided by Blu: a shield breaks after a set number of shots from an energy
 * (secondary) weapon, whatever its strength. `shield` is the shield it hits, if any.
 */
export function damageOn(w: Weapon, shield: { hp: number; shots: number } | null, boss: boolean) {
  if (w.slot === "secondary" && shield) return ((shield.hp / shield.shots) * 1.001) / (w.pellets > 1 ? w.pellets * FULL_BLAST : 1);
  return w.damage * (w.slot === "heavy" && boss ? BONUS.heavyOnBoss : 1);
}
