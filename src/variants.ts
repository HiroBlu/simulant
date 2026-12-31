// An object that is based on another one only has what is different in its file. Everything else follows the original, also when that
// is changed later. Things in a list are matched by their id, and null stands for something the variant leaves out.

const plain = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const named = (v: unknown): v is { id: string }[] => Array.isArray(v) && v.every((x) => plain(x) && typeof x.id === "string");
/** What a file always says itself. */
const OWN = ["id", "order", "name", "basedOn"];

function inherit(base: any, change: any): any {
  if (change === undefined) return base;
  if (!plain(change)) return change;
  if (named(base)) {
    const kept = base.flatMap((o) => (!(o.id in change) ? [o] : change[o.id] === null ? [] : [{ ...inherit(o, change[o.id]), id: o.id }]));
    return [...kept, ...Object.entries(change).flatMap(([id, v]) => (v === null || base.some((o) => o.id === id) ? [] : [{ id, ...v }]))];
  }
  if (!plain(base)) return change;
  const out: Record<string, any> = { ...base };
  for (const [k, v] of Object.entries(change)) if (v === null) delete out[k]; else out[k] = inherit(base[k], v);
  return out;
}

/** What `inherit` needs to get from one to the other, or nothing when they are the same. */
function differ(base: any, full: any): any {
  if (JSON.stringify(base) === JSON.stringify(full)) return undefined;
  const out: Record<string, any> = {};
  if (named(base) && named(full)) {
    for (const { id, ...own } of full) {
      const was = base.find((o) => o.id === id), now = was ? differ(was, { id, ...own }) : own;
      if (now !== undefined) out[id] = now;
    }
    for (const { id } of base) if (!full.some((o) => o.id === id)) out[id] = null;
  } else if (plain(base) && plain(full)) {
    for (const [k, v] of Object.entries(full)) { const now = differ(base[k], v); if (now !== undefined) out[k] = now; }
    for (const k of Object.keys(base)) if (!(k in full)) out[k] = null;
  } else return full;
  return Object.keys(out).length ? out : undefined;
}

const part = (file: Record<string, any>, own: boolean) => Object.fromEntries(Object.entries(file).filter(([k]) => OWN.includes(k) === own));

/** A file with everything it takes from the ones it is based on. Throws when one of those is missing or leads back to itself. */
export function expand(file: any, all: Record<string, any>, seen: string[] = []): any {
  if (!file.basedOn || Array.isArray(file.parts)) return file;
  const base = all[file.basedOn];
  if (!base) throw new Error(`is based on "${file.basedOn}", which does not exist`);
  if (seen.includes(file.basedOn) || file.basedOn === file.id) throw new Error(`is based on "${file.basedOn}", which leads back to itself`);
  return { ...part(file, true), ...inherit(part(expand(base, all, [...seen, file.id]), false), part(file, false)) };
}
/** Only what differs from the complete file it is based on. */
export const reduce = (full: any, base: any): any => ({ ...part(full, true), ...differ(part(base, false), part(full, false)) });
