// Reads, checks and writes the asset files in content/. The build, the tests and the editor all go through here.

import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, type Content } from "./check.ts";
import { format } from "./format.ts";

export const CONTENT = join(dirname(fileURLToPath(import.meta.url)), "..", "content");
const FOLDERS = ["weapons", "enemies", "factions", "objects", "maps", "sounds"] as const;
/** Files there is one of, and what the code calls them. */
const SINGLES = { player: "PLAYER_FILE", abilities: "ABILITY_FILE" } as const;
/** The only paths the editor may write in content/. */
export const ASSET_PATH = /^(?:(?:weapons|enemies|factions|objects|maps|sounds)\/[a-z][A-Za-z0-9_]*|player|abilities)\.json$/;

/** Every asset file as text, by its path inside content/. */
export function readTexts(root = CONTENT): Map<string, string> {
  const paths = FOLDERS.flatMap((f) => readdirSync(join(root, f)).filter((n) => n.endsWith(".json")).map((n) => `${f}/${n}`));
  return new Map([...paths, ...Object.keys(SINGLES).map((s) => `${s}.json`)].map((p) => [p, readFileSync(join(root, p), "utf8").replaceAll("\r\n", "\n")]));
}

export function parseAll(texts: Map<string, string>): { content: Content; problems: string[] } {
  const content: Content = { weapons: {}, enemies: {}, factions: {}, objects: {}, maps: {}, sounds: {}, player: {}, abilities: {} }, problems: string[] = [];
  for (const [path, text] of texts) {
    let asset;
    try { asset = JSON.parse(text); } catch (e) { problems.push(`content/${path}: this is not valid JSON (${(e as Error).message})`); continue; }
    const [folder, file] = path.split("/");
    if (!file) content[folder.slice(0, -5) as keyof typeof SINGLES] = asset;
    else content[folder as (typeof FOLDERS)[number]][file.slice(0, -5)] = asset;
  }
  return { content, problems };
}

/** Everything that is wrong, each with its file and part. Empty when all is well. */
export function problemsIn(texts: Map<string, string>): string[] {
  const { content, problems } = parseAll(texts);
  return problems.length ? problems : check(content);
}

const byOrder = (assets: Record<string, any>) => Object.values(assets).sort((a, b) => a.order - b.order).map((a) => a.id as string);

/** Objects that these maps place, and the ones those are based on. */
function used(maps: any[], objects: Record<string, any>): string[] {
  const found = new Set<string>(), add = (id?: string) => { if (id && objects[id] && !found.has(id)) { found.add(id); add(objects[id].basedOn); } };
  for (const m of maps) for (const o of m.objects ?? []) add(o.object);
  // The last boss brings its covers, which the map only gives places for.
  if (maps.some((m) => m.areas?.some((a: any) => a.ports))) add("powerCover");
  return byOrder(objects).filter((id) => found.has(id));
}

/** The list of files that the game loads. Test maps and objects that only those have are left out, so they are never published. */
export function indexFor({ weapons, enemies, factions, objects, maps, sounds }: Content): string {
  const shipped = byOrder(maps).filter((id) => !maps[id].test), things = used(shipped.map((id) => maps[id]), objects);
  const lines = (folder: string, ids: string[]) => ids.map((id) => `import ${folder}_${id} from "./${folder}/${id}.json" with { type: "json" };`);
  const list = (folder: string, ids: string[]) => ids.map((id) => `${id}: ${folder}_${id}`).join(", ");
  return [
    "// Written by tools/content.ts from the files in this folder. Run `npm run content` after adding or removing one by hand.", "",
    ...lines("weapons", byOrder(weapons)), ...lines("enemies", byOrder(enemies)), ...lines("factions", byOrder(factions)), ...lines("objects", things), ...lines("maps", shipped), ...lines("sounds", byOrder(sounds)),
    ...Object.keys(SINGLES).map((s) => `import ${s} from "./${s}.json" with { type: "json" };`), "",
    `export const WEAPON_FILES = { ${list("weapons", byOrder(weapons))} };`,
    `export const ENEMY_FILES = { ${list("enemies", byOrder(enemies))} };`,
    `export const FACTION_FILES = { ${list("factions", byOrder(factions))} };`,
    `export const SOUND_FILES = { ${list("sounds", byOrder(sounds))} };`,
    `export const OBJECT_FILES = { ${list("objects", things)} };`,
    `export const MAP_FILES = { ${list("maps", shipped)} };`,
    `export { ${Object.entries(SINGLES).map(([s, name]) => `${s} as ${name}`).join(", ")} };`, "",
  ].join("\n");
}

const put = (path: string, text: string) => { if (!existsSync(path) || readFileSync(path, "utf8") !== text) writeFileSync(path, text); };

/** What the editor asks for: the new files, the ones to delete, and what each looked like when the editor read it. */
export interface Changes { files: Record<string, object>; removed?: string[]; before?: Record<string, string> }

/** Writes assets, if everything still fits together with them. Returns what is wrong, or nothing once they are saved. */
export function save({ files, removed = [], before = {} }: Changes, root = CONTENT): string[] {
  const bad = [...Object.keys(files), ...removed].filter((p) => !ASSET_PATH.test(p));
  if (bad.length) return bad.map((p) => `${p}: an id must start with a small letter and have only letters, numbers and _`);
  const texts = readTexts(root);
  const stale = [...Object.keys(files), ...removed].filter((p) => (texts.get(p) ?? "") !== (before[p] ?? ""));
  if (stale.length) return stale.map((p) => `content/${p}: the file has changed since the editor read it. Reload the editor to get the new one`);
  for (const path of removed) texts.delete(path);
  for (const [path, asset] of Object.entries(files)) texts.set(path, format(asset));
  const problems = problemsIn(texts);
  if (problems.length) return problems;
  for (const path of removed) if (existsSync(join(root, path))) unlinkSync(join(root, path));
  for (const path of Object.keys(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    put(join(root, path), texts.get(path)!);
  }
  put(join(root, "index.ts"), indexFor(parseAll(texts).content));
  return [];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const texts = readTexts(), problems = problemsIn(texts);
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exitCode = 1;
  } else {
    put(join(CONTENT, "index.ts"), indexFor(parseAll(texts).content));
    console.log(`${texts.size} asset files are fine.`);
  }
}
