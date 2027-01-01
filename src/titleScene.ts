// The valley behind the name of the game: a waterfall, woods, wind turbines, solar panels and an outpost of the robots.
// It is built from the objects of the maps, but it is not a map to play, so it isn't in content/maps.
import rock from "../content/objects/rock.json" with { type: "json" };
import solarPanel from "../content/objects/solarPanel.json" with { type: "json" };
import { OBJECTS, readMap, readObjects, type GameMap, type Terrain } from "./map.ts";
import { MapObject, type ObjectFile, type Placement } from "./objects.ts";
import { dice, type Piece } from "./shapes.ts";
import { terrainHeight } from "./terrain.ts";

type V3 = [number, number, number];

/** Where the outpost stands, and the middle of its eye above that. */
export const OUTPOST = { x: 13, z: -14, size: 0.86, eye: [0, 22.3, 2.05] as V3 };
/** Where the soldier stands guard, and what the drones float around: x, height above the outpost's foot, z. */
export const GUARD = { x: 9.5, z: 5.5, yaw: -0.15 };
export const DRONES: V3[] = [[6, 8.4, 2], [20, 12.5, -5], [6.5, 15.5, -7], [15.2, 6.2, -1]];

const smooth = (a: number, b: number, v: number) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
/** The cliff bends around the valley. This is where its foot is. */
const cliffAt = (x: number) => -32 + 0.0065 * x * x;
/** The middle of the river that leaves the pool. */
const riverAt = (z: number) => -11 - 3 * Math.sin((z + 24) * 0.07);

function ground(x: number, z: number): number {
  const behind = cliffAt(x) - 3 - z;
  const hills = 17 + 7 * smooth(10, 90, behind) * (1 + Math.sin(x * 0.045 + 1) * 0.8 + Math.sin(z * 0.06 + x * 0.02) * 0.6);
  const meadow = 0.35 + 0.3 * Math.sin(x * 0.19 + 1) * Math.sin(z * 0.16);
  const pool = Math.hypot((x + 9) / 13, (z + 25) / 9), river = Math.abs(x - riverAt(z)) / 5;
  const wet = Math.max(1 - smooth(0.7, 1.15, pool), z > -26 ? 1 - smooth(0.55, 1.2, river) : 0);
  const flat = meadow * (1 - wet) - 1.6 * wet;
  return flat + (hills - flat) * smooth(0, 4, behind);
}

function terrain(): Terrain {
  const t = { x0: -150, z0: -190, step: 3, cols: 101, rows: 80, solid: true, heights: [] as number[] };
  for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) t.heights.push(Math.round(ground(t.x0 + i * t.step, t.z0 + j * t.step) * 100) / 100);
  return t;
}

/** A watchtower in the look of the robots: white armor over a black skeleton, and one sapphire eye. Its front is +z. */
function outpost(): ObjectFile {
  const parts: Piece[] = [], RAD = Math.PI / 180;
  const add = (p: Omit<Piece, "id">) => parts.push({ id: `part-${parts.length}`, ...p });
  /** The same piece on each of these sides, in degrees. 0 is the front. */
  const around = (sides: number[], r: number, y: number, p: Omit<Piece, "id" | "pos">, tip = 0) => {
    for (const a of sides) add({ ...p, pos: [Math.sin(a * RAD) * r, y, Math.cos(a * RAD) * r], rot: turned(a, tip) });
  };
  // Leans by `tip` toward the middle first, then turns about the upright axis, as XYZ angles.
  const turned = (a: number, tip: number): V3 => {
    const t = tip * RAD, y = a * RAD, m13 = Math.sin(y) * Math.cos(t), m23 = -Math.sin(t), m33 = Math.cos(y) * Math.cos(t);
    return [Math.atan2(-m23, m33), Math.asin(m13), Math.atan2(-Math.sin(y) * Math.sin(t), Math.cos(y))];
  };
  const four = [45, 135, 225, 315], sides = [0, 90, 180, 270];
  add({ type: "tube", tone: "mullion", pos: [0, 0.1, 0], radiusBottom: 7.4, radiusTop: 7, height: 1.4, segments: 8 });
  add({ type: "tube", tone: "base", pos: [0, 0.95, 0], radiusBottom: 6.5, radiusTop: 6.2, height: 0.5, segments: 8 });
  add({ type: "hoop", tone: "door", pos: [0, 0.78, 0], around: 6.75, thick: 0.1, segments: 8, rot: [0, Math.PI / 8, 0] });
  // Legs.
  around(four, 4.3, 3.6, { type: "taper", tone: "base", foot: [1.9, 2.2], head: [1.3, 1.2], height: 5.6 }, -16);
  around(four, 3.7, 3.7, { type: "taper", tone: "mullion", foot: [1, 2.6], head: [0.8, 1.6], height: 6.4 }, -16);
  // The door.
  add({ type: "taper", tone: "base", pos: [0, 3, 2.9], foot: [3.6, 2.2], head: [2.9, 1.3], height: 4 });
  add({ type: "taper", tone: "mullion", pos: [0, 2.65, 3.45], foot: [2.3, 1.7], head: [1.9, 1], height: 3.1 });
  add({ type: "box", tone: "door", pos: [0, 4.45, 3.72], scale: [1.7, 0.14, 0.2] });
  // The black core, with armor in three tiers that leaves gaps.
  add({ type: "tube", tone: "mullion", pos: [0, 10.5, 0], radiusBottom: 2.5, radiusTop: 1.5, height: 19, segments: 8 });
  for (const [y, r, w, h] of [[8.2, 2.35, 3, 4.4], [13, 2, 2.5, 4.2], [17.3, 1.68, 2.05, 3.5]] as const) {
    around(sides, r, y, { type: "taper", tone: "base", foot: [w, 0.5], head: [w * 0.74, 0.34], height: h }, -3);
    around(four, r * 0.98, y - 0.25, { type: "taper", tone: "mid", foot: [w * 0.42, 0.4], head: [w * 0.3, 0.3], height: h * 0.72 }, -3);
    around(sides, r + 0.25, y - h * 0.2, { type: "box", tone: "door", scale: [0.12, h * 0.42, 0.12] }, -3);
  }
  // A deck for the drones.
  add({ type: "tube", tone: "mullion", pos: [0, 10.6, 0], radiusBottom: 3, radiusTop: 3.6, height: 0.4, segments: 8 });
  for (const a of four) {
    const s = Math.sin(a * RAD), c = Math.cos(a * RAD);
    add({ type: "bar", tone: "mullion", pos: [s * 4.2, 10.5, c * 4.2], from: [s * 2, 10, c * 2], to: [s * 6.4, 11, c * 6.4], thick: 0.34 });
    add({ type: "tube", tone: "base", pos: [s * 6.6, 11.2, c * 6.6], radiusBottom: 0.9, radiusTop: 1.25, height: 0.4, segments: 6 });
    add({ type: "hoop", tone: "door", pos: [s * 6.6, 11.42, c * 6.6], around: 1, thick: 0.06, segments: 6 });
  }
  // The head.
  add({ type: "tube", tone: "mullion", pos: [0, 20.1, 0], radiusBottom: 1.4, radiusTop: 2, height: 1, segments: 8 });
  add({ type: "taper", tone: "mullion", pos: [0, 22.2, -0.2], foot: [3.6, 3.4], head: [3.9, 3.8], height: 3.3 });
  add({ type: "taper", tone: "base", pos: [0, 24.35, 0.15], foot: [5, 5.2], head: [3, 2.6], height: 1.3 });
  add({ type: "taper", tone: "base", pos: [0, 20.9, 0.35], foot: [2.6, 3], head: [3.7, 4.1], height: 0.75 });
  for (const x of [-1, 1]) {
    add({ type: "taper", tone: "base", pos: [x * 2.2, 22.3, -0.5], foot: [0.6, 3], head: [0.75, 4.2], height: 3.3, rot: [0, 0, x * -0.08] });
    add({ type: "box", tone: "door", pos: [x * 2.55, 22.6, 0.6], scale: [0.14, 0.2, 1.3] });
  }
  add({ type: "tube", tone: "mid", pos: [0, 22.3, 1.75], radiusBottom: 1.55, radiusTop: 1.4, height: 0.5, segments: 8, rot: [Math.PI / 2, 0, 0] });
  // Antennas and the lidar.
  for (const [x, z, h] of [[-1.1, -1, 5.5], [-0.6, -1.3, 3.6], [1.2, -0.9, 4.4]]) add({ type: "taper", tone: "mullion", pos: [x, 25 + h / 2, z], foot: [0.16, 0.16], head: [0.05, 0.05], height: h });
  add({ type: "tube", tone: "mullion", pos: [0.2, 25.4, 0.3], radiusBottom: 0.5, radiusTop: 0.4, height: 0.9, segments: 8 });
  add({ type: "box", tone: "base", pos: [0.2, 26.1, 0.3], scale: [2.3, 0.55, 0.45], group: "lidar" });
  add({ type: "box", tone: "door", pos: [0.2, 26.1, 0.56], scale: [1.9, 0.12, 0.08], group: "lidar" });
  // A ring that turns around its neck.
  add({ type: "hoop", tone: "mullion", pos: [0, 19, 0], around: 3.5, thick: 0.17, segments: 12, group: "ring" });
  for (const a of [0, 120, 240]) add({ type: "box", tone: "base", pos: [Math.sin(a * RAD) * 3.5, 19, Math.cos(a * RAD) * 3.5], scale: [1.3, 0.7, 0.75], rot: [0, a * RAD, 0], group: "ring" });
  return { id: "titleOutpost", order: 0, name: "Outpost", class: "machine", parts, solids: [], joints: { lidar: { at: [0.2, 26.1, 0.3], spin: 70 }, ring: { at: [0, 19, 0], spin: -14 } } };
}

export function titleMap(): GameMap {
  const land = terrain(), random = dice(77), objects: Placement[] = [], at = (x: number, z: number) => terrainHeight(land, x, z);
  const put = (object: string, x: number, z: number, size = 1, turn = random() * 360, sink = 0.1) => objects.push({ object, x, y: at(x, z) - sink, z, rot: [0, turn, 0], scale: [size, size, size] });
  const clear = (x: number, z: number) => Math.hypot(x - OUTPOST.x, z - OUTPOST.z) > 10 && Math.abs(x - riverAt(z)) > 7.5 && Math.hypot((x + 9) / 15, (z + 25) / 11) > 1;

  // The cliff, lower where the water comes over it.
  for (let x = -88; x <= 88; x += 7.6) {
    const falls = Math.abs(x + 9) < 6, tall = falls ? 1.08 : 1.34 + random() * 0.22;
    objects.push({ object: random() < 0.5 ? "cliff" : "cliffB", x, y: -1.8, z: cliffAt(x), rot: [0, (-Math.atan(0.013 * x) * 180) / Math.PI, 0], scale: [1.04, tall, 1] });
  }
  const fall = (x: number, wide: number, tall: number) => objects.push({ object: "waterfall", x, y: -0.35, z: cliffAt(x) + 0.2, scale: [wide, tall, 1.3] });
  fall(-9, 1.6, 1.5);
  fall(-22, 0.42, 1.36);
  objects.push({ object: "waterTile", x: -12, y: -0.2, z: -6, scale: [13, 1, 18] });

  objects.push({ object: "titleOutpost", x: OUTPOST.x, y: at(OUTPOST.x, OUTPOST.z) - 0.1, z: OUTPOST.z, rot: [0, -14, 0], scale: [OUTPOST.size, OUTPOST.size, OUTPOST.size] });
  // Solar panels in rows on both sides of it, and turbines on the hills.
  for (const [x0, z0, n] of [[-1.5, -14, 2], [3.2, -18.8, 1], [23.5, -9, 3], [24.5, -15, 3]]) for (let i = 0; i < n; i++) put("solarPanel", x0 + i * 5.4, z0, 1.25, 192);
  for (const [x, z, s, turn] of [[-47, -42, 1.5, 200], [-27, -66, 1.55, 190], [1, -58, 1.35, 185], [36, -58, 1.6, 170], [58, -30, 1.5, 165], [-80, -60, 1.7, 205], [20, -105, 1.7, 180], [-12, -115, 1.7, 185]]) objects.push({ object: "windTurbine", x, y: at(x, z) - 0.5, z, rot: [0, turn, 0], scale: [s, s, s], ahead: random() * 9 });

  // Woods on top of the cliff, and looser ones in the valley.
  for (let n = 0; n < 75; n++) {
    const x = -90 + random() * 180, z = cliffAt(x) - 8 - random() ** 1.5 * 60, kind = random();
    if (Math.abs(x + 9) > 6) put(kind < 0.45 ? "roundTree" : kind < 0.75 ? "tree" : "tallTree", x, z, 1.2 + random() * 0.7);
  }
  for (const [kind, x, z, s] of [
    ["roundTree", -25, -14, 1.7], ["roundTree", -21.5, -3, 1.35], ["tallTree", -28, -20, 1.5], ["tree", -23.5, -19, 1.4], ["tree", 3.5, -25.5, 1.4], ["tallTree", 6.5, -27, 1.5],
    ["roundTree", 27, -20, 1.7], ["tree", 23, -24, 1.5], ["roundTree", 20.5, 3.5, 1.3], ["tallTree", 32, -12, 1.6], ["tree", -30, -6, 1.5],
  ] as const) put(kind, x, z, s);
  for (let n = 0; n < 90; n++) {
    const x = -34 + random() * 68, z = -27 + random() * 42;
    if (clear(x, z) && Math.hypot(x - GUARD.x, z - GUARD.z) > 3 && Math.abs(x - 11.5) + Math.abs(z + 3) > 7) put(random() < 0.55 ? "bush" : "lowBush", x, z, 0.8 + random() * 0.9, random() * 360, 0.05);
  }
  for (const [x, z, s] of [[-17.5, -17, 0.8], [0.8, -23, 0.9], [-4.2, -2, 0.45], [-15.5, 4, 0.5]]) put("rock", x, z, s);

  // A build only has the objects that stand in its maps.
  readObjects({ solarPanel, rock });
  OBJECTS.titleOutpost = new MapObject(outpost());
  return readMap({
    light: { sun: "#FFEFC2", power: 2.7, ambient: 1.05, sky: "#57ABE8", haze: "#DDF1F7", clear: 90 },
    spawn: { x: 0, y: 0, z: 24, yaw: 0 }, fall: { below: 50, damagePct: 0 }, checkpoints: [], platforms: [], areas: [], climbDrones: [], blocks: [],
    terrain: land, objects,
    // Left and right of the river.
    grass: [{ x: 16, y: 0, z: -2, w: 44, d: 48, wind: 0.8, height: [0.3, 0.7], clear: { x: OUTPOST.x, z: OUTPOST.z, r: 7 } }, { x: -27, y: 0, z: -2, w: 21, d: 48, wind: 0.8, height: [0.3, 0.7] }],
  });
}
