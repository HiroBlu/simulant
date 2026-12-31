// Every number worth tuning lives here. Distances are metres, times are seconds.

export const PLAYER = {
  halfWidth: 0.4,
  height: 1.8,
  eyeHeight: 1.65,
  walkSpeed: 7.5,
  sprintSpeed: 12.5,
  /** How quickly velocity approaches the wanted speed (higher is snappier). */
  groundAccel: 14,
  airAccel: 4,
  gravity: 22,
  jumpHeight: 1.7,
  /** Ledges up to this height are walked over without jumping. */
  stepHeight: 0.4,
  /** You can still jump this long after leaving a ledge. */
  coyoteTime: 0.1,
  /** A jump pressed this long before landing still counts. */
  jumpBuffer: 0.12,

  /** Extra jumps before you land, and how high each one goes. */
  airJumps: 1,
  airJumpHeight: 1.5,
  /** How much of your speed an air jump turns toward the keys you hold. */
  airJumpTurn: 0.6,
  /** Holding jump in the air makes you float: less gravity, a slow fall, and better steering, for this long before you land. */
  glideTime: 1.3,
  glideGravity: 0.22,
  glideFall: 2.2,
  glideAccel: 7,
  /** Floating starts once you rise no faster than this. */
  glideFrom: 2,

  /** Speeds of the dash and slide come from the combat spec. */
  dashSpeed: 26,
  dashTime: 0.2,
  /** How many you can store, and the seconds until each comes back. */
  dashes: 2,
  dashCooldown: 1.1,
  /** From the start of one dash to the next. */
  dashGap: 0.26,
  /** Dashes before you land. */
  airDashes: 2,

  /** In the air, you pull yourself onto an edge this far above your feet, within this distance, unless you still rise faster than `climbBelow`. */
  climbFrom: 0.4,
  climbReach: 1.7,
  climbNear: 0.35,
  climbBelow: 3,
  climbTime: 0.4,

  slideSpeed: 15,
  slideTime: 0.8,
  /** What a slide slows down to by its end, and the speed for crawling when there is no room to stand. */
  slideEndSpeed: 8,
  crawlSpeed: 4,
  slideCooldown: 0.25,
  /** How fast a slide can be steered, in degrees a second. */
  slideTurn: 70,
  slideHeight: 1,
  slideEyeHeight: 0.8,
  /** A slide pressed this long before landing still counts. */
  slideBuffer: 0.25,
};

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

export const HEALTH = {
  max: 100,
  /** The HUD shows health on this scale, as in the style guide. */
  shown: 5000,
  /** Health returns slowly, after this many seconds without a hit during a fight, or outside one. */
  regenDelay: 8,
  regenDelayCalm: 5,
  regenRate: 5,
};

/** The player's shield. It takes damage before health does. Any hit starts the wait again, so you have to hide. */
export const SHIELD = { max: 60, regenDelay: 4, regenRate: 15 };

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
