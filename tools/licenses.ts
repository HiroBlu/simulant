import { readFileSync } from "node:fs";
import { join } from "node:path";

// The work of others that is in the built game. Their licenses ask that the text goes along with it, so each build ends with all of them in a comment.
// The recordings in src/sound/samples/ are CC0 and need none.

const ROOT = join(import.meta.dirname, "..");

const PARTS: [what: string, file: string][] = [
  ["three.js, https://threejs.org (the 3D engine)", "node_modules/three/LICENSE"],
  ["earcut, https://github.com/mapbox/earcut (comes with three.js)", "licenses/earcut.txt"],
  ["Inter, https://github.com/rsms/inter (the font)", "src/fonts/OFL-Inter.txt"],
  ["Hash without Sine, https://www.shadertoy.com/view/4djSRW (one function in the sky)", "licenses/hash-without-sine.txt"],
];

/** An HTML comment with every license. */
export function licenses(): string {
  const texts = PARTS.map(([what, file]) => `${what}\n\n${readFileSync(join(ROOT, file), "utf8").replaceAll("\r\n", "\n").trim()}`);
  const text = `This game contains work by others, under these licenses:\n\n${texts.join("\n\n==========\n\n")}`;
  if (/--!?>|<!--/.test(text)) throw new Error("A license text would end the comment that it is in");
  return `<!--\n${text}\n-->`;
}
