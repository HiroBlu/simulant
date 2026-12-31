// The map as plain data, with no rendering code, so the rules can be tested without a browser.
// Metres, Three.js coordinates: x right, y up, -z away from the start.

import type { SoundId } from "./sound/bank.ts";
import type { Mood } from "./sound/music.ts";
import type { Scene, Soundscape } from "./audio.ts";
import type { EnemyKind } from "./config.ts";
import { MAP_FILES } from "../content/index.ts";
import { FORMATIONS } from "./formations.ts";

export type Role = "base" | "mid" | "deep" | "mullion" | "glass" | "green" | "leafA" | "leafB" | "leafC"
  /** Around doors only. */
  | "door";

/** A box by its centre and size. */
export interface Block {
  id?: string;
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  role: Role;
  /** Thin trim has no collision. */
  solid: boolean;
  /** Only collides. A shape is drawn in its place. */
  hidden?: boolean;
}

/** Ground around the map, only drawn: heights on a grid, row by row along x, then z. */
export interface Terrain { x0: number; z0: number; step: number; cols: number; rows: number; heights: number[] }

/** Decoration without collision. Rotations are XYZ Euler angles in degrees. */
export type Shape = { x: number; y: number; z: number; rot?: Spot; role: Role } & (
  /** A box with its own width and depth at each end. */
  | { kind: "frustum"; h: number; bottom: [number, number]; top: [number, number] }
  | { kind: "prism"; h: number; rBottom: number; rTop: number; sides: number }
  /** Lies flat before it is turned. */
  | { kind: "ring"; R: number; tube: number; segments: number }
  | { kind: "octa"; size: Spot }
);

export interface Box {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
}

type Spot = [number, number, number];

/** A floor by its extents and the height of its surface. */
export interface Deck { id: string; x0: number; x1: number; z0: number; z1: number; top: number }
/** A solid panel that opens and closes: a door, or an energy shield. */
export interface Gate { id: string; kind: "door" | "energyShield"; x: number; y: number; z: number; w: number; h: number; d: number; /** Drawn around the opening. */ frame?: Shape[] }
export interface Checkpoint { id: string; x: number; y: number; z: number; yaw: number }
/** Its trunk is solid when the file says how high that is. */
export interface Tree { x: number; y: number; z: number; height: number; trunk?: number; crownWidth?: number; crown?: "discs" }
/** Grass on a rectangle around x, z. Wind is how far it sways, clear is a bare circle, and height is the shortest and tallest tuft in metres. */
export interface Bed { x: number; y: number; z: number; w: number; d: number; wind?: number; height?: [number, number]; clear?: { x: number; z: number; r: number } }
/** The names enemies have in the design files. */
export type Squad = Record<EnemyKind, number>;

/** Machinery that never stops turning about its own upright axis. Nothing in the game collides with it. */
export interface Machine {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Tilt in degrees. */
  rot: [number, number, number];
  /** Degrees per second. */
  speed: number;
  hum: "small" | "large" | "none";
  /** How far it stretches from its middle, in metres. */
  reach: number;
  /** Placed relative to the machine. */
  parts: Shape[];
}

/** What happens when a fight takes too long. Seconds from its start. */
export interface Pressure {
  /** When the first backup comes, and then the seconds between them. */
  after: number;
  every: number;
  /** How much each backup adds to the aggression, which goes from 0 to 1. */
  urge: number;
  /** Backup waits while this many enemies are left. */
  most: number;
  backups: Squad[];
}

/** A floor where a fight takes place. */
export interface Area {
  id: string;
  name: string;
  /** Gates that shut while the fight lasts, and gates that open once it is won. */
  shuts: string[];
  opens: string[];
  bounds: Deck;
  waves?: Squad[];
  boss?: { base: EnemyKind; at: Spot };
  pressure?: Pressure;
  /** What it sounds like in here, if not like the map around it, what is heard under that, and its own music for the fight. */
  scene?: Scene;
  under?: SoundId;
  music?: Mood;
  /** Where enemies appear: x and z on the floor, or x, y, z. */
  ground: [number, number][];
  air: Spot[];
  perches: Spot[];
  /** Behind blocks on the floor, where a lurker waits. */
  hides?: Spot[];
  /** Flat upright faces a lurker can climb. */
  climbs?: Climb[];
}

/** An upright flat side of a solid block. x, z is the middle of the face at its foot, nx, nz points out of it, w is how wide it can be used and y0 to y1 how high. */
export interface Climb { x: number; z: number; nx: number; nz: number; w: number; y0: number; y1: number }

/** Rocks, pillars and cover that are placed as one object. `scale` stretches them. */
export interface Formation { id: string; preset: keyof typeof FORMATIONS; x: number; y: number; z: number; scale: Spot }

export interface GameMap {
  /** For trying things out: no fights, and never part of the published game. */
  test?: boolean;
  /** A lit name on a wall: its middle, its size and which way it faces, in radians. */
  sign?: { x: number; y: number; z: number; scale: number; turn: number };
  id?: string;
  name?: string;
  /** What the player reads at the start and at the end, and what this map is about, for the menu. */
  goal?: string;
  won?: string;
  about?: string;
  sound?: Soundscape;
  /** Who is sent when the player runs out of ammo, because they always leave some. A drone unless it says so. */
  helper?: EnemyKind;
  spawn: { x: number; y: number; z: number; yaw: number };
  fall: { below: number; damagePct: number };
  /** In the order you reach them. A checkpoint named after an area belongs to its fight. */
  checkpoints: Checkpoint[];
  /** In the order you climb them. */
  platforms: Deck[];
  gates: Gate[];
  blocks: Block[];
  trees: Tree[];
  grass: Bed[];
  shapes?: Shape[];
  machines?: Machine[];
  terrain?: Terrain;
  /** The way out of a deck: x, z, then the direction. */
  exits?: Record<string, [number, number, number, number]>;
  areas: Area[];
  /** Enemies that wait at a platform. Drones unless it says so. */
  climbDrones: { on: string; at: Spot[]; kind?: EnemyKind }[];
}

const TRUNK = 0.4;
/** Makes a map file ready to play: trees get their solid trunks, and formations turn into blocks. */
export function readMap(file: object): GameMap {
  const { trees, formations = [], blocks, ...map } = file as GameMap & { formations?: Formation[] };
  const trunks = trees.filter((t) => t.trunk).map(({ x, y, z, trunk: h = 0 }): Block =>
    ({ id: "trunk", x, y: Math.round((y + h / 2) * 1000) / 1000, z, w: TRUNK, h, d: TRUNK, role: "deep", solid: true }));
  const placed = formations.flatMap(({ id, preset, x, y, z, scale: [a, b, c] }) => FORMATIONS[preset].map(([dx, dy, dz, w, h, d, role]): Block =>
    ({ id, x: x + dx * a, y: y + dy * b, z: z + dz * c, w: w * a, h: h * b, d: d * c, role, solid: true })));
  return { ...map, trees, blocks: [...blocks, ...trunks, ...placed] };
}

/** The maps that can be played, by the name of their file. */
export const MAPS = Object.fromEntries(Object.entries(MAP_FILES).map(([id, file]) => [id, readMap(file)])) as Record<keyof typeof MAP_FILES, GameMap>;
export const SPIRE = MAPS.spire;

export const toBox = (b: { x: number; y: number; z: number; w: number; h: number; d: number }): Box => ({
  minX: b.x - b.w / 2, maxX: b.x + b.w / 2,
  minY: b.y - b.h / 2, maxY: b.y + b.h / 2,
  minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2,
});

/** Whether a point is over a deck, at least `inset` metres from its edges. */
export const over = (d: Deck, x: number, z: number, inset = 0) =>
  x > d.x0 + inset && x < d.x1 - inset && z > d.z0 + inset && z < d.z1 - inset;
