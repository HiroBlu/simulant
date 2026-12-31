// The map as plain data, with no rendering code, so the rules can be tested without a browser.
// Metres, Three.js coordinates: x right, y up, -z away from the start.

import type { SoundId } from "./sound/bank.ts";
import type { Mood } from "./sound/music.ts";
import type { Scene, Soundscape } from "./audio.ts";
import type { EnemyKind } from "./config.ts";
import { MAP_FILES, OBJECT_FILES } from "../content/index.ts";
import { MapObject, placeObjects, type Machine, type ObjectFile, type Placed, type Placement } from "./objects.ts";
import { expand } from "./variants.ts";

export type Role = "base" | "mid" | "deep" | "mullion" | "glass" | "green" | "leafA" | "leafB" | "leafC" | "water"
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
  /** Only collides. A shape or an object is drawn in its place. */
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
export interface Deck { id: string; x0: number; x1: number; z0: number; z1: number; top: number;
  /** Without an arrow on it, such as the bed of a river. */
  quiet?: boolean }
/** The part of an object that opens and closes, such as a door or an energy shield. */
export interface Gate { id: string; x: number; y: number; z: number; w: number; h: number; d: number }
export interface Checkpoint { id: string; x: number; y: number; z: number; yaw: number }
/** Grass on a rectangle around x, z. Wind is how far it sways, clear is a bare circle, height is the shortest and tallest tuft in metres, and turn is in radians. */
export interface Bed { x: number; y: number; z: number; w: number; d: number; wind?: number; height?: [number, number]; clear?: { x: number; z: number; r: number }; turn?: number }
/** The names enemies have in the design files. */
export type Squad = Record<EnemyKind, number>;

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

/** Where a bomb goes, and what happens until it goes off. The waves of the area come by the clock. Seconds and metres. */
export interface BombSite {
  /** Where the bomb stands, and how close you have to be to plant it. */
  at: Spot;
  reach: number;
  /** How long you hold the key, how long the fuse burns, and the time from one wave to the next. */
  plant: number;
  fuse: number;
  every: number;
  /** A wave waits while this many enemies are left. */
  most: number;
  /** How far the explosion reaches, and the percentage of your health it costs in there. It never kills. */
  blast: number;
  hurts: number;
}

/** The light of a map, on top of the colour theme. The night theme leaves it alone. */
export interface Light {
  /** Colour and strength of the sun, and the strength of the light from everywhere else. */
  sun?: string;
  power?: number;
  ambient?: number;
  /** Colour of the sky overhead, of the horizon and the haze, and how far you see before the haze begins. */
  sky?: string;
  haze?: string;
  clear?: number;
  /** A place under a roof, and the strength of the light from everywhere else in there. */
  cave?: { x0: number; x1: number; z0: number; z1: number; ambient: number };
}

/** A floor where a fight takes place. */
export interface Area {
  id: string;
  name: string;
  /** Gates that shut while the fight lasts, and gates that open once it is won. */
  shuts: string[];
  opens: string[];
  /** Gates that stay shut until the fight starts. The enemies come through them. */
  lets?: string[];
  bounds: Deck;
  waves?: Squad[];
  /** A bomb to plant here. The fight starts with it, and ends when it goes off. */
  bomb?: BombSite;
  boss?: { base: EnemyKind; at: Spot };
  pressure?: Pressure;
  /** What it sounds like in here, if not like the map around it, what is heard under that, and its own music for the fight. */
  scene?: Scene;
  under?: SoundId;
  music?: Mood;
  /** Where enemies appear: x and z on the floor, or x, y, z. */
  ground: [number, number][];
  /** All of them appear here instead, on the floor or above it, such as in a room behind a door. */
  from?: [number, number][];
  air: Spot[];
  perches: Spot[];
  /** Behind blocks on the floor, where a lurker waits. */
  hides?: Spot[];
  /** Flat upright faces a lurker can climb. */
  climbs?: Climb[];
}

/** Whether a point is over a bed of grass, however that is turned. */
export function overBed(b: { x: number; z: number; w: number; d: number; turn?: number; clear?: { x: number; z: number; r: number } }, x: number, z: number): boolean {
  const dx = x - b.x, dz = z - b.z, c = Math.cos(b.turn ?? 0), s = Math.sin(b.turn ?? 0);
  return Math.abs(dx * c - dz * s) <= b.w / 2 && Math.abs(dx * s + dz * c) <= b.d / 2 && !(b.clear && Math.hypot(x - b.clear.x, z - b.clear.z) < b.clear.r);
}

/** An upright flat side of a solid block. x, z is the middle of the face at its foot, nx, nz points out of it, w is how wide it can be used and y0 to y1 how high. */
export interface Climb { x: number; z: number; nx: number; nz: number; w: number; y0: number; y1: number }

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
  light?: Light;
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
  /** Everything that stands in the map as an object of its own. */
  objects: Placed[];
  grass: Bed[];
  shapes?: Shape[];
  /** Machinery of its objects, for the sound. */
  machines: Machine[];
  terrain?: Terrain;
  /** The way out of a deck: x, z, then the direction. */
  exits?: Record<string, [number, number, number, number]>;
  areas: Area[];
  /** Enemies that wait at a platform. Drones unless it says so. With walls there is one lurker on each, and it stays there. */
  climbDrones: { on: string; at: Spot[]; kind?: EnemyKind; walls?: Climb[] }[];
}

/** Every object by its id. The editor and test maps add to it. */
export const OBJECTS: Record<string, MapObject> = {};
/** Reads object files, those that are based on others too. */
export function readObjects(files: Record<string, object>) {
  for (const [id, file] of Object.entries(files)) OBJECTS[id] = new MapObject(expand(file, files) as ObjectFile);
}
readObjects(OBJECT_FILES);

/** Makes a map file ready to play: its objects bring their solid boxes, doors, grass and machinery. */
export function readMap(file: object): GameMap {
  const { objects: list = [], ...map } = file as Omit<GameMap, "objects"> & { objects?: Placement[] }, objects = placeObjects(list, OBJECTS);
  return {
    ...map, objects, blocks: [...map.blocks, ...objects.flatMap((o) => o.blocks)], grass: [...map.grass, ...objects.flatMap((o) => o.beds)],
    gates: objects.flatMap((o) => o.gate ?? []), machines: objects.flatMap((o) => o.machines),
  };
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
