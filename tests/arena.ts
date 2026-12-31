// The first arena of the game, kept as a test map because it has walls, wings, steps and a roof.
//
// Coordinates here match the 2D lab: x is right, y is up and +z is forward from the
// start. Three.js looks down -z, so `flip` negates z once when the lists are built.

import { toBox, type Block, type Box, type GameMap, type Role } from "../src/map.ts";

/** Inner faces of the four boundary walls, in lab coordinates. */
export const ROOM = { minX: -22, maxX: 22, minZ: -26, maxZ: 42, height: 20, floorY: -0.15 };

export const SPAWN = { x: 0, y: 0, z: 20, yaw: 0 };

// The spots below use Three.js coordinates, like SPAWN. Heights are found by dropping onto the floor.
export const GROUND_SPAWNS: [number, number][] = [
  [0, -20], [5, -21.5], [-4.5, -21.5], [0, -13], [-20.5, -4], [20.5, -4], [-20.5, -33], [20.5, -33], [-8.5, 14], [8.5, 14], [3, -9.5], [-1, 1],
];
/** High ground for snipers: x, height, z. */
export const PERCHES: [number, number, number][] = [
  [-14, 3.8, -19.5], [14, 4.6, -20.5], [0, 1.4, -28], [4, 11.8, -18.8],
];

const lab: Block[] = [];

/** Box from its centre and size, the way the 2D lab describes them. */
const block = (x: number, y: number, z: number, w: number, h: number, d: number, role: Role, solid = true) =>
  lab.push({ x, y, z, w, h, d, role, solid });

/** Box standing on `bottom`, by its x and z extents and the height of its top. */
const stand = (x0: number, x1: number, z0: number, z1: number, bottom: number, top: number, role: Role) =>
  block((x0 + x1) / 2, (bottom + top) / 2, (z0 + z1) / 2, x1 - x0, top - bottom, z1 - z0, role);

// ---------- Taken from the 2D lab ----------
// Runner deck, terraced wings and rear dais
block(0, -1, 0, 24, 2, 48, "base");
block(-14, 1.4, 12, 10, 4.8, 18, "base");
block(14, 1.8, 14, 10, 5.6, 18, "base");
block(0, 0.2, 32, 34, 2.4, 14, "mid");
// Skybridge and its columns
block(0, 11.2, 18, 38, 1.2, 4.2, "base");
block(-16, 5.6, 18, 1.2, 12.2, 1.2, "mullion");
block(16, 5.6, 18, 1.2, 12.2, 1.2, "mullion");
// Skylight beams
block(0, 20, 8, 44, 0.7, 1.1, "mullion");
block(0, 20, 24, 44, 0.7, 1.1, "mullion");
// Monolith
block(0, 17, 46, 12, 36, 10, "base");
block(-6.15, 17, 41, 0.35, 36, 0.35, "mullion");
block(6.15, 17, 41, 0.35, 36, 0.35, "mullion");
block(0, 17, 40.85, 0.55, 34, 0.25, "green");
// Hydroponic planters
block(-11.5, 4.0, 9, 4.5, 0.9, 10, "base");
block(-11.5, 4.65, 9, 3.6, 0.5, 8.8, "leafA");
block(11.5, 4.8, 11, 4.5, 0.9, 10, "base");
block(11.5, 5.45, 11, 3.6, 0.5, 8.8, "leafA");
// Navigation rails and vertical pipes
block(-10.8, 0.15, 2, 0.45, 0.3, 40, "green");
block(10.8, 0.15, 2, 0.45, 0.3, 40, "green");
block(-18.5, 6.2, 18, 0.5, 12.5, 0.5, "green");
block(18.5, 6.2, 18, 0.5, 12.5, 0.5, "green");
// Sea-glass panels
block(-11.5, 1.6, -2, 0.25, 3.2, 12, "glass");
block(11.5, 1.6, -2, 0.25, 3.2, 12, "glass");
block(0, 12.6, 16, 28, 1.8, 0.2, "glass");

// ---------- Added for Phase 1 ----------
// Cover on the deck
stand(-7, -3, -11, -9.8, 0, 1.3, "mid");
stand(3.4, 5.8, -6.4, -4, 0, 2.6, "mid");
stand(5.8, 7.6, -6.4, -4, 0, 1.3, "deep");
stand(-6, -4.2, 0, 1.8, 0, 3.4, "mid");
stand(1.2, 4.2, 5, 6.2, 0, 1.3, "deep");
// Steps up to the left wing (top 3.8)
stand(-9, -6.2, 12, 14.6, 0, 1.3, "mid");
stand(-9, -6.2, 15.4, 18, 0, 2.6, "mid");
// Steps up to the right wing (top 4.6)
stand(6.2, 9, 8.4, 11, 0, 1.4, "mid");
stand(6.2, 9, 11.8, 14.4, 0, 2.8, "mid");
stand(6.2, 9, 15.2, 18.4, 0, 4.0, "mid");
// Floating slabs from the right wing to the skybridge (top 11.8)
stand(15.4, 18.2, 5.6, 8, 5.6, 6.0, "mid");
stand(15.4, 18.2, 8.6, 11, 7.0, 7.4, "mid");
stand(15.4, 18.2, 11.4, 13.4, 8.4, 8.8, "mid");
stand(15.4, 18.2, 13.6, 15.6, 9.9, 10.3, "mid");
// Dais cover
stand(-9, -6, 30, 33, 1.4, 4.4, "base");
stand(6, 9, 30, 33, 1.4, 4.4, "base");
stand(-2, 2, 34, 35.4, 1.4, 2.7, "deep");
// Ground planters in the front corners
for (const s of [-1, 1]) {
  block(s * 17.5, 0.3, -17, 5, 0.9, 8, "base");
  block(s * 17.5, 0.85, -17, 4.2, 0.5, 7.2, "leafA");
}

// Planters in the rear corners of the dais
for (const s of [-1, 1]) {
  block(s * 14.6, 1.75, 36.4, 4, 0.9, 4.4, "base");
  block(s * 14.6, 2.25, 36.4, 3.3, 0.5, 3.7, "leafA");
  // Turf in the lower side gardens. You walk through the grass.
  block(s * 17, -0.13, -4.5, 8.6, 0.04, 14, "leafA", false);
}

// ---------- Trees ----------
interface Tree { x: number; y: number; z: number; height: number }
/** Only the trunks are solid. */
export const TREES: Tree[] = ([
  [-11.9, 4.9, 6.2, 4.8], [-11.2, 4.9, 11.6, 5.4], [11.9, 5.7, 8.4, 4.6], [11.2, 5.7, 13.4, 4.2],
  [-17.9, 1.1, -18.6, 6.2], [-16.8, 1.1, -14.9, 5], [17.9, 1.1, -18.6, 6], [16.8, 1.1, -14.9, 5.2],
  [-14.6, 2.5, 36.6, 7], [14.6, 2.5, 36.6, 7.4], [-19.6, -0.11, -3, 6.4], [19.6, -0.11, -6, 6.8],
] as const).map(([x, y, z, height]) => ({ x, y, z: -z, height }));

// ---------- Room shell ----------
const T = 1; // wall thickness
const midX = (ROOM.minX + ROOM.maxX) / 2, midZ = (ROOM.minZ + ROOM.maxZ) / 2;
const spanX = ROOM.maxX - ROOM.minX, spanZ = ROOM.maxZ - ROOM.minZ;
const PLINTH = 5, CAP = 18.5;

block(midX, ROOM.floorY - 0.5, midZ, spanX + 2 * T, 1, spanZ + 2 * T, "mid");

const wall = (x: number, z: number, w: number, d: number) => {
  block(x, (PLINTH + ROOM.floorY) / 2, z, w, PLINTH - ROOM.floorY, d, "base");
  block(x, (PLINTH + CAP) / 2, z, Math.min(w, spanX), CAP - PLINTH, d, "glass");
  block(x, (CAP + ROOM.height) / 2, z, w, ROOM.height - CAP, d, "base");
};
wall(ROOM.minX - T / 2, midZ, T, spanZ);
wall(ROOM.maxX + T / 2, midZ, T, spanZ);
wall(midX, ROOM.minZ - T / 2, spanX + 2 * T, T);
wall(midX, ROOM.maxZ + T / 2, spanX + 2 * T, T);

// Glazing bars, flush trim only
const bar = (PLINTH + CAP) / 2, barH = CAP - PLINTH;
for (let i = 1; i < 10; i++) {
  const z = ROOM.minZ + (spanZ * i) / 10;
  block(ROOM.minX, bar, z, 0.3, barH, 0.3, "mullion", false);
  block(ROOM.maxX, bar, z, 0.3, barH, 0.3, "mullion", false);
}
for (let i = 1; i < 7; i++) {
  const x = ROOM.minX + (spanX * i) / 7;
  block(x, bar, ROOM.minZ, 0.3, barH, 0.3, "mullion", false);
  if (Math.abs(x) > 6.5) block(x, bar, ROOM.maxZ, 0.3, barH, 0.3, "mullion", false);
}

// Towers beyond the glass that fade into the fog
for (const [x, z, w, h, d] of [
  [-52, 10, 14, 44, 16], [-70, 48, 18, 62, 18], [-46, 72, 12, 36, 12], [54, 24, 14, 52, 14],
  [74, 66, 20, 70, 20], [44, 84, 12, 40, 14], [-24, 104, 16, 58, 14], [26, 112, 14, 74, 14],
  [-58, -34, 16, 40, 14], [60, -28, 14, 48, 18], [-14, -78, 16, 50, 14], [28, -84, 14, 36, 14],
]) block(x, h / 2 - 12, z, w, h, d, "mid", false);

export const BLOCKS: Block[] = lab.map((b) => ({ ...b, z: -b.z }));

const trunk = ({ x, y, z, height }: Tree): Block => {
  const r = height * 0.045, h = height * 0.5 + 0.1;
  return { x, y: y - 0.1 + h / 2, z, w: 2 * r, h, d: 2 * r, role: "deep", solid: true };
};

const solid = [...BLOCKS, ...TREES.map(trunk)];
export const COLLIDERS: Box[] = solid.filter((b) => b.solid).map(toBox);

const floor = { id: "arena", x0: ROOM.minX, x1: ROOM.maxX, z0: -ROOM.maxZ, z1: -ROOM.minZ, top: 0 };
export const ARENA: GameMap = {
  spawn: SPAWN, fall: { below: 10, damagePct: 20 }, checkpoints: [{ id: "arena", ...SPAWN }], platforms: [floor], gates: [], machines: [], objects: [], blocks: solid,
  grass: [], climbDrones: [],
  areas: [{
    id: "arena", name: "arena", bounds: floor, shuts: [], opens: [], ground: GROUND_SPAWNS, air: [], perches: PERCHES,
    waves: [{ trooper: 3 }, { sniper: 1, trooper: 2, drone: 2 }, { brute: 1, trooper: 2 }],
  }],
};
