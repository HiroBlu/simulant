// The glass plates that hold the backups. They stand in rows, one at the front and one at the back of every shelf, and a row breaks as a whole.
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { Vec } from "./body.ts";
import type { Placed } from "./objects.ts";
import type { Shard } from "./shards.ts";

export interface GlassRow {
  /** Its middle, and every plate in it. */
  at: Vector3;
  plates: { pos: Vector3; quat: Quaternion; size: Vector3; color: string }[];
  hp: number;
}

/** The rows of a shelf, from the parts `pane<shelf>-<number>f` and `b` of its object. Empty for anything else. */
export function rowsOf(p: Placed, hp: number): GlassRow[] {
  const rows = new Map<string, GlassRow>(), turned = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(p.matrix));
  for (const part of p.object.file.parts) {
    const [, shelf, side] = /^pane(\d+)-\d+([fb])$/.exec(part.id) ?? [];
    if (!shelf) continue;
    const { pos, rot = [0, 0, 0], scale, color } = part as unknown as { pos: [number, number, number]; rot?: [number, number, number]; scale: [number, number, number]; color?: string };
    let row = rows.get(shelf + side);
    if (!row) rows.set(shelf + side, (row = { at: new Vector3(), plates: [], hp }));
    row.plates.push({ pos: new Vector3(...pos).applyMatrix4(p.matrix), quat: turned.clone().multiply(new Quaternion().setFromEuler(new Euler(...rot))), size: new Vector3(...scale), color: color ?? "#8D9398" });
  }
  for (const r of rows.values()) {
    for (const { pos } of r.plates) r.at.addScaledVector(pos, 1 / r.plates.length);
    r.hp = hp / rows.size;
  }
  return [...rows.values()];
}

const V = new Vector3(), V2 = new Vector3(), V3 = new Vector3();

/** Breaks the row that was hit, and with what is left of the damage the ones next to it. Returns their pieces, which fall toward whoever shot. */
export function smash(rows: GlassRow[], at: Vec, dir: Vec, damage: number, dice: () => number): { broken: number; shards: Shard[] } {
  const shards: Shard[] = [], spread = () => dice() * 2 - 1;
  let broken = 0;
  // Nearest first. Those on the other side of the shelf come last.
  const far = (r: GlassRow) => Math.abs(r.at.y - at.y) + 3 * V.copy(r.at).sub(V2.set(at.x, r.at.y, at.z)).dot(V3.set(dir.x, 0, dir.z));
  for (const r of rows.filter((o) => o.hp > 0).sort((a, b) => far(a) - far(b))) {
    if (damage <= 0) break;
    const used = Math.min(damage, r.hp);
    damage -= used;
    r.hp -= used;
    if (r.hp > 1e-6) break;
    r.hp = 0;
    broken++;
    // One big piece of each plate is plenty, since there are so many.
    for (const { pos, quat, size } of r.plates) {
      const half = dice() < 0.5, turn = quat.clone();
      if (half) turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI));
      shards.push({
        glass: true, size, pos: pos.clone(), quat: turn, resting: false, down: null,
        vel: new Vector3(-dir.x * (0.5 + dice() * 1.6) + spread() * 0.9, 0.2 + dice() * 1.5, -dir.z * (0.5 + dice() * 1.6) + spread() * 0.9),
        spin: new Vector3(spread(), spread(), spread()).multiplyScalar(6),
      });
    }
  }
  return { broken, shards };
}
