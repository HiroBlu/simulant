// The armor of the robots: a few basic plates that every robot wears. Four come from the outline of the head and four from the
// darts, the receiver and the stock of the player's guns. Each is a pale plate with cut edges over a dark underside, so a body
// covered in them still shows the black skeleton in the gaps. Change an outline here and every robot changes with it.
//
// A plate lies flat: its tip points to +z, its outer face to +y. Outlines run from the tip around the right side, as shares of its
// width and length. The left side is the same unless the plate is `odd`.
import type { Part } from "./models.ts";

type Corner = [number, number];
interface Design {
  outline: Corner[];
  /** The whole way around, for plates whose sides differ. */
  odd?: boolean;
  /** How far the outer face is drawn in from the edge, as a share. A `ridge` rises to a narrow spine, as on the guns. */
  cut?: number;
  ridge?: boolean;
  /** Where a dark slot is let into the outer face: from and to along its length, and how wide. */
  slot?: [number, number, number];
}

export const PLATES = {
  /** The head itself. */
  crest: { outline: [[0, 0.5], [0.49, 0.364], [0.5, 0.192], [0.109, -0.5]], cut: 0.09 },
  /** The head stretched along a limb, with its tip cut off. */
  greave: { outline: [[0.2, 0.5], [0.36, 0.3], [0.5, -0.26], [0.3, -0.5]], cut: 0.16, slot: [-0.2, 0.12, 0.13] },
  /** The front of the head, for shoulders, knees and the belly. */
  scute: { outline: [[0, 0.5], [0.47, 0.22], [0.5, -0.12], [0.3, -0.5]], cut: 0.14 },
  /** One half of the head, for a chest or a cheek made of two. */
  cowl: { odd: true, outline: [[-0.42, 0.5], [0.12, 0.42], [0.5, 0.12], [0.36, -0.4], [0.16, -0.5], [-0.5, -0.5], [-0.5, 0.4]], cut: 0.13, slot: [-0.3, -0.05, 0.16] },
  /** The long dart on top of every gun. */
  shard: { outline: [[0.03, 0.5], [0.5, -0.13], [0.15, -0.5]], ridge: true },
  /** The receiver of a gun, for boxes and packs. */
  breech: { outline: [[0.34, 0.5], [0.5, 0.36], [0.5, -0.3], [0.4, -0.5]], cut: 0.1, slot: [-0.28, 0.24, 0.12] },
  /** The rail along a barrel, for narrow strips. */
  rail: { outline: [[0.22, 0.5], [0.5, 0.4], [0.5, -0.46], [0.3, -0.5]], cut: 0.2 },
  /** The fin behind the stock. */
  fin: { odd: true, outline: [[0.38, 0.5], [0.5, -0.2], [-0.38, -0.5], [-0.5, -0.38]], cut: 0.12 },
} satisfies Record<string, Design>;
export type PlateName = keyof typeof PLATES;
export const PLATE_NAMES = Object.keys(PLATES) as PlateName[];

/** A built plate is up to three slabs. `up` is how far one lies above the middle of the plate. */
export interface Sheet { id: string; part: Part; up: number }

/** The slabs that make up a plate. Its size is width, thickness and length. */
export function sheets(p: Part): Sheet[] {
  const d: Design = PLATES[p.plate!], [w, t, l] = p.size, rest = { ...p, shape: "slab" as const };
  const around = d.odd ? d.outline : [...d.outline, ...d.outline.map(([x, z]): Corner => [-x, z]).reverse()];
  // The same distance on every side, whatever the shape of the plate.
  const cut = (share: number) => { const by = share * Math.min(w, l); return around.map(([x, z]): Corner => [x * Math.max(0.1, w - 2 * by), z * Math.max(0.1 * l, l - 2 * by)]); };
  const full = around.map(([x, z]): Corner => [x * w, z * l]);
  const slab = (size: number[], bottom: Corner[], top: Corner[], more: Partial<Part> = {}): Part => ({ ...rest, size, bottom, top, ...more });
  const under = t * 0.45, upper = t - under;
  const out: Sheet[] = [
    { id: p.id, up: under / 2, part: slab([w, upper, l], full, d.ridge ? full.map(([x, z]): Corner => [x * 0.28, z * 0.93]) : cut(d.cut!)) },
    { id: `${p.id}Under`, up: -upper / 2, part: slab([w * 0.92, under, l * 0.96], cut(0.2), full.map(([x, z]): Corner => [x * 0.92, z * 0.96]), { color: "frame" }) },
  ];
  if (d.slot && p.color !== "frame") {
    const [from, to, wide] = d.slot, x = (wide * w) / 2, a = from * l, b = to * l, cap = Math.min(x, (b - a) / 3);
    const slot: Corner[] = [[x, b - cap], [x, a], [-x, a + cap], [-x, b]];
    out.push({ id: `${p.id}Slot`, up: t / 2, part: slab([2 * x, t * 0.12, b - a], slot, slot, { color: "frame", ghost: true }) });
  }
  return out;
}
