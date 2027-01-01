// What a weapon is. Each one is a file in content/weapons, with its numbers, its reload timing and its shape.
// Distances are metres, times are seconds, angles are degrees.
// Decided by Blu: the weapon types, the three slots, and 30 / 120 with reloads. Every other number is a guess to tune.

import { WEAPON_FILES } from "../content/index.ts";

export type Slot = "primary" | "secondary" | "heavy";
export const SLOTS: Slot[] = ["primary", "secondary", "heavy"];

/** Moments in a reload that can be seen and heard. */
export type ReloadStep = "open" | "magOut" | "magIn" | "shell" | "close" | "rack";

/** Guns that belong together: those that fire energy, and those that fire bullets. The menu shows a column of each. */
export const SETS = { energy: "Energy", ballistic: "Ballistic" } as const;
export type GunSet = keyof typeof SETS;

export interface Weapon {
  /** Left out of a file, it is energy. */
  set: GunSet;
  name: string;
  type: string;
  slot: Slot;
  blurb: string;
  /** When it fires and what comes out: names from FIRE_MODES and SHOTS in fire/index.ts. */
  fire: { mode: string; shot: string };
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
  /** The view through a scope hides the gun. A circle fills the screen's height, and a rectangle is a share of the screen in percent. `opacity` is how dark it is around it. */
  scope?: { shape: "circle" | "rect"; width?: number; height?: number; opacity: number };
  /** The sounds in sound/bank.ts it uses. `reload` is the weapon whose reload it borrows, and `handling` how much higher or lower that sounds. */
  sounds: { fire: string; reload: string; handling?: number; swap?: string; blast?: string };
  look: {
    /** A shot leaves a trail of light instead of a short streak. */
    trail?: "rail";
    /** What flies is a long rocket with smoke or a small warm slug, not a grenade. */
    round?: "rocket" | "slug";
    /** Aimed with the lower arm out of view, so the display on it moves up to the wrist. */
    armForward?: boolean;
    /** The empty case that each shot throws out at the vent. */
    casing?: "pistol" | "rifle" | "shell" | "large";
  };
  /** Seconds from the trigger to the shot, while it charges. */
  charge?: number;
  /** Goes through every enemy in line. Only walls and shields stop it. */
  pierce?: boolean;
  /** How many bullets do as much to a shield as one full shot of an energy (secondary) weapon. Left out, each does. */
  shieldShots?: number;
  /** Fires a bullet that needs time to arrive and falls on the way. */
  bullet?: { speed: number; gravity: number };
  /** Barrels that need `time` seconds to get up to speed. At first the gaps between shots are `slow` times as long. */
  spin?: { time: number; slow: number };
  /** Fires something that flies and explodes. With `proximity` it goes off this close to an enemy, without having to touch one. */
  shell?: { speed: number; gravity: number; radius: number; fuse: number; bounces: boolean; proximity?: number };
}

type File = (typeof WEAPON_FILES)[keyof typeof WEAPON_FILES];
/** A weapon from its file. */
export const readWeapon = ({ name, type, slot, blurb, fire, stats, ...file }: File) => {
  const { set = "energy", scope, sounds, look } = file as Pick<Weapon, "scope" | "sounds" | "look"> & { set?: GunSet };
  return { set, name, type, slot, blurb, fire, ...stats, scope, sounds, look: look ?? {} } as Weapon;
};
export const WEAPONS = Object.fromEntries(Object.entries(WEAPON_FILES).map(([id, file]) => [id, readWeapon(file)])) as Record<keyof typeof WEAPON_FILES, Weapon>;

export type WeaponId = keyof typeof WEAPONS;
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const weapon = (id: WeaponId): Weapon => WEAPONS[id];
export const inSlot = (slot: Slot, set?: GunSet) => WEAPON_IDS.filter((id) => weapon(id).slot === slot && (!set || weapon(id).set === set));

export type Loadout = Record<Slot, WeaponId>;
/** Decided by Blu: a new player starts with guns that fire bullets. */
export const DEFAULT_LOADOUT: Loadout = { primary: "ascalon", secondary: "gungnir", heavy: "tonbokiri" };

/** What took the place of a weapon that is gone. Decided by Blu: a scout rifle instead of the twin hand cannons. */
const REPLACED: Record<string, WeaponId> = { tizona: "tilida" };

/** A saved loadout may be damaged or name a weapon that no longer exists. */
export function readLoadout(saved: string | null): Loadout {
  const out = { ...DEFAULT_LOADOUT };
  try {
    const from = JSON.parse(saved ?? "{}") ?? {};
    for (const slot of SLOTS) {
      const id = REPLACED[from[slot]] ?? from[slot];
      if (inSlot(slot).includes(id)) out[slot] = id;
    }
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
 * (secondary) weapon, whatever its strength. A light, fast one needs `shieldShots` bullets for each of those. `shield` is the shield it hits, if any.
 */
export function damageOn(w: Weapon, shield: { hp: number; shots: number } | null, boss: boolean) {
  if (w.slot === "secondary" && shield) return ((shield.hp / shield.shots) * 1.001) / ((w.shieldShots ?? 1) * (w.pellets > 1 ? w.pellets * FULL_BLAST : 1));
  return w.damage * (w.slot === "heavy" && boss ? BONUS.heavyOnBoss : 1);
}
