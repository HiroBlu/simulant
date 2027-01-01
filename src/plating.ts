// What a robot loses in a fight. Its pale plates take the shots first and fall off one by one. The black skeleton under them is
// easier to hurt. Arms, legs and rotors come off once they have taken enough, and the robot goes on without them.
import type { EnemyKind } from "./config.ts";
import { BUILT, ENEMIES, extent, type BuiltPart } from "./models.ts";

/** GUESS: shares of the health or of the damage. */
export const PLATING = {
  /** How much of a shot a plate swallows until it is used up, and how much more counts on the bare skeleton. */
  damp: 0.35, bare: 1.25,
  /** What a plate can take, from the smallest to the largest one. */
  plate: [0.022, 0.08],
  /** What it takes to shoot a limb off. Robots with many arms have weaker ones. */
  limb: { arm: 0.25, manyArms: 0.18, leg: 0.3, legOfFour: 0.25, rotor: 0.4 },
  /** A blast wears the nearest plates and the nearest limb this much. */
  blast: { plates: 3, plate: 0.6, limb: 0.5 },
  /** How fast it crawls without a leg, as a share of its walk, and of its rush. */
  crawl: { two: 0.42, four: 0.5, rush: 0.35 },
};

export type Limb = "arm" | "leg" | "rotor";
export interface Plate { parts: BuiltPart[]; hp: number; limb: string; head: boolean }
export interface Makeup {
  plates: Map<string, Plate>;
  plateOf: Map<BuiltPart, string>;
  limbOf: Map<BuiltPart, string>;
  limbs: Map<string, { what: Limb; hp: number; parts: BuiltPart[] }>;
  /** The black parts of the skeleton. Guns and blades are neither armor nor skeleton. */
  bare: Set<BuiltPart>;
}

/** Joints of the trunk. Everything that hangs from one of them is a limb. */
const TRUNK = ["hips", "torso", "hull"];
const WEAPON = /^(gun|cannon|blade|petal|rail|shroud|arc[A-Z]|prong|coil|launcher|rib|needle|smash)/;

/** The joint next to the trunk that a part hangs from, such as "arm.R" or "thigh.L". */
export function limbOf(kind: EnemyKind, p: BuiltPart): string {
  return p.piece ? (p.side > 0 ? p.piece : p.piece.replace(/\.R$/, ".L")) : limbAt(kind, p.bone);
}
/** The same for a joint. */
export function limbAt(kind: EnemyKind, bone: string | undefined): string {
  const { joints, hinges = {} } = ENEMIES[kind].rig;
  let name = bone ?? "torso";
  while (!TRUNK.includes(name)) {
    const up = joints[name]?.[0] ?? hinges[name]?.parent;
    if (!up || TRUNK.includes(up)) return name;
    name = up;
  }
  return "torso";
}

const known = new WeakMap<BuiltPart[], Makeup>();
export function makeup(kind: EnemyKind): Makeup {
  const built = BUILT[kind], def = ENEMIES[kind];
  let m = known.get(built);
  if (m) return m;
  known.set(built, (m = { plates: new Map(), plateOf: new Map(), limbOf: new Map(), limbs: new Map(), bare: new Set() }));
  const area = new Map<string, number>();
  for (const p of built) {
    const limb = limbOf(kind, p), head = p.zone === "head";
    m.limbOf.set(p, limb);
    if (p.plate && p.color === "shell" && !p.ghost && (head || !WEAPON.test(p.from) || p.from === "gunMount")) {
      const key = head ? "head" : p.from.replace(/^toe\d$/, "instep") + (p.side < 0 ? "-" : ""), [w, , d] = extent(p);
      let plate = m.plates.get(key);
      if (!plate) m.plates.set(key, (plate = { parts: [], hp: 0, limb, head }));
      plate.parts.push(p);
      m.plateOf.set(p, key);
      area.set(key, Math.max(area.get(key) ?? 0, w * d));
    } else if (!p.ghost && !head && p.color !== "shell" && !WEAPON.test(p.from)) m.bare.add(p);
  }
  // The dark underside of a plate goes with it.
  for (const p of built) for (const key of [p.from.replace(/^toe\d$/, "instep") + (p.side < 0 ? "-" : ""), p.zone === "head" && p.plate ? "head" : ""]) {
    const plate = m.plates.get(key);
    if (!plate || plate.parts.includes(p)) continue;
    plate.parts.push(p);
    m.plateOf.set(p, key);
    m.bare.delete(p);
  }
  // Antennas and scanners stand on the plate next to them.
  m.plates.get("head")?.parts.push(...built.filter((p) => p.from === "headAntenna"));
  for (const p of built) if (/^(whip|lidar)/.test(p.from)) {
    const near = [...m.plates].filter(([, o]) => o.limb === m!.limbOf.get(p) && !o.head).map(([key, o]) => [key, Math.hypot(...o.parts[0].pos.map((v, i) => v - p.pos[i]))] as const).sort((a, b) => a[1] - b[1])[0];
    if (near) m.plates.get(near[0])!.parts.push(p);
  }
  const most = Math.max(...area.values()), [least, all] = PLATING.plate;
  for (const [key, plate] of m.plates) plate.hp = def.hp * (least + (all - least) * Math.sqrt(area.get(key)! / most));
  // The plate on the head goes halfway to losing it.
  const crown = m.plates.get("head");
  if (crown && def.headHp < Infinity) crown.hp = def.headHp * 0.35;
  // The big sentry keeps its guns: it has nothing to rush with.
  if (def.stand) return m;
  const names = new Set(m.limbOf.values()), arms = [...names].filter((n) => /^(arms?|up|low|back|gun|tail1)(\.|$)/.test(n)), four = [...names].some((n) => n.startsWith("femur"));
  for (const name of names) {
    const what: Limb | null = arms.includes(name) ? "arm" : /^(thigh|femur)/.test(name) ? "leg" : name.startsWith("rotor") ? "rotor" : null, { limb } = PLATING;
    if (!what) continue;
    const share = what === "arm" ? (arms.length > 3 ? limb.manyArms : limb.arm) : what === "leg" ? (four ? limb.legOfFour : limb.leg) : limb.rotor;
    m.limbs.set(name, { what, hp: def.hp * share, parts: built.filter((p) => m!.limbOf.get(p) === name) });
  }
  return m;
}
