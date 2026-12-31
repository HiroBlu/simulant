import { PLAYER_FILE } from "../content/index.ts";

// Rules of the game that are not in an asset file. Distances are metres, times are seconds.

/** How the player moves. The numbers are in content/player.json, and tools/fields.ts says what each one means. */
export const PLAYER = PLAYER_FILE.movement;

export const VIEW = {
  /** Vertical field of view in degrees. 62 is about 94 across at 16:9. */
  fov: 62,
  maxPitchDeg: 85,
  /** Radians per pixel of mouse movement when the slider is at 1.0. */
  radiansPerPixel: 0.0022,
};

export const LOOP = {
  step: 1 / 120,
  /** Longest frame simulated, so returning to a hidden tab can't launch you. */
  maxFrame: 0.1,
};

/** The HUD shows health on the scale of `shown`, as in the style guide. */
export const HEALTH = PLAYER_FILE.health;

/** The player's shield. It takes damage before health does. Any hit starts the wait again, so you have to hide. */
export const SHIELD = PLAYER_FILE.shield;

/**
 * GUESS: a spider's sting or a stalker's blade stuns the player: slower for `time` seconds, down to the share `speed` of the normal pace,
 * which comes back over the last `ease` seconds. All enemies share the wait of `every` seconds from one stun to the next.
 */
export const STUN = { time: 2, speed: 0.5, ease: 0.6, every: 7 };

/** GUESS: bosses are shocked for a share of the time, and then not again for a while. */
export const SHOCK = { bossShare: 0.35, bossRest: 6 };

/** The giant is the mid boss, a larger heavy. Torus is the final boss. */
export type EnemyKind = "trooper" | "rusher" | "lurker" | "sniper" | "brute" | "drone" | "giant" | "torus";

// GUESS: how much time you get between things. Who appears where is in the map file.
/**
 * Decided by Blu: hard is the game as it was tuned, so all other numbers in the project are the hard ones.
 * GUESS: how much gentler the others are. `hurt` is the damage you take, `power` the damage you do,
 * `wait` how long enemies wait between attacks, and `rush` how fast backup comes when you take your time.
 */
export const DIFFICULTY = {
  easy: { name: "Easy", hurt: 0.6, power: 1.3, wait: 1.3, rush: 0.5 },
  medium: { name: "Medium", hurt: 0.75, power: 1.15, wait: 1.15, rush: 0.75 },
  hard: { name: "Hard", hurt: 1, power: 1, wait: 1, rush: 1 },
} as const;
export type Difficulty = keyof typeof DIFFICULTY;
export const DEFAULT_DIFFICULTY: Difficulty = "medium";

export const FIGHT = {
  /** From the doors closing to the first enemy, and between waves. */
  firstWave: 1.2,
  waveBreak: 2.5,
  /** Anyone who gets out of a locked area is put back after this long, so a fight can always end. */
  outside: 1.5,
  /** GUESS: seconds without primary ammo, and without small enemies to get it from, before two drones come. */
  supply: 4,
  /** Seconds from dying to being back at the start of the area, while the view follows the orb there. */
  respawn: 3.8,
  /** How long after dying the orb is there. */
  orbAfter: 0.1,
  /** Seconds for the view to move back in. You can look around, but not act or be hurt. */
  rise: 0.9,
};
