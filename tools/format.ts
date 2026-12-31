// How asset files are written: one line for each part, block or stat group, so a change shows up as a few lines in git.

const round = (_: string, v: unknown) => (typeof v === "number" ? Math.round(v * 1e5) / 1e5 + 0 : v);
const inline = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(inline).join(", ")}]`;
  if (v && typeof v === "object") return `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(", ")} }`;
  return JSON.stringify(v);
};
const plain = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);

function write(v: unknown, indent: string): string {
  const deeper = `${indent}  `, one = inline(v);
  if (Array.isArray(v) && v.length && v.every(plain)) return `[\n${v.map((x) => deeper + inline(x)).join(",\n")}\n${indent}]`;
  if (plain(v) && (indent === "" || one.length > 150)) {
    return `{\n${Object.entries(v as object).map(([k, x]) => `${deeper}${JSON.stringify(k)}: ${write(x, deeper)}`).join(",\n")}\n${indent}}`;
  }
  return one;
}

/** Drops what is left at its normal value, and digits below a hundredth of a millimetre. */
export function format(asset: object): string {
  const clean = JSON.parse(JSON.stringify(asset, round));
  for (const p of Array.isArray(clean.parts) ? clean.parts : []) {
    if (p.rot && !p.rot.some(Boolean)) delete p.rot;
    if (p.scale?.every((n: number) => n === 1)) delete p.scale;
    if (p.opacity === 1) delete p.opacity;
  }
  return `${write(clean, "")}\n`;
}
