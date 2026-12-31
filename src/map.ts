// The map as plain data, with no rendering code, so the rules can be tested without a browser.
// Metres, Three.js coordinates: x right, y up, -z away from the start.

import spire from "./data/spire_v14.json" with { type: "json" };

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
export interface Tree { x: number; y: number; z: number; height: number; crownWidth?: number; crown?: "discs" }
/** Grass on a rectangle around x, z. Wind is how far it sways, clear is a bare circle, and height is the shortest and tallest tuft in metres. */
export interface Bed { x: number; y: number; z: number; w: number; d: number; wind?: number; height?: [number, number]; clear?: { x: number; z: number; r: number } }
/** The names enemies have in the design files. */
export type DesignName = "vector" | "rusher" | "locus" | "secant" | "axiom" | "tangent";
export type Squad = Partial<Record<DesignName, number>>;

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
  boss?: { base: "axiom" | "torusBoss"; at: Spot };
  pressure?: Pressure;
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

export interface GameMap {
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
  climbDrones: { on: string; at: Spot[] }[];
}

export const SPIRE = spire as unknown as GameMap;

/** Boss numbers that the layout sets. */
export const WARDEN = spire.areas.find((a) => a.id === "shieldHall")!.boss as {
  scale: number; hp: number; adds: ({ atHpPct: number } & Squad)[];
};
/** The helpers Torus calls in each phase after the first. */
export const TORUS_ADDS = spire.areas.find((a) => a.id === "crown")!.boss!.adds.map(({ atHpPct: _, ...squad }) => squad as Squad);

export const toBox = (b: { x: number; y: number; z: number; w: number; h: number; d: number }): Box => ({
  minX: b.x - b.w / 2, maxX: b.x + b.w / 2,
  minY: b.y - b.h / 2, maxY: b.y + b.h / 2,
  minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2,
});

/** Whether a point is over a deck, at least `inset` metres from its edges. */
export const over = (d: Deck, x: number, z: number, inset = 0) =>
  x > d.x0 + inset && x < d.x1 - inset && z > d.z0 + inset && z < d.z1 - inset;
