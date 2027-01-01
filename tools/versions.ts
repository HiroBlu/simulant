import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { CONTENT, parseAll, readTexts } from "./content.ts";

// How current each version of the game is, for the dev menu at /dev/. Only the dev server asks for it.

const ROOT = join(CONTENT, "..");

export interface Versions {
  /** The owner and name of the repository on GitHub, and the last version whose tag is here. */
  repo: string | null;
  tag: string | null;
  /** When the base game was built, in milliseconds, and the files it is made of that changed since. */
  base: { at: number; changed: string[] } | null;
  /** When the source last changed. */
  source: number;
  testMaps: { id: string; name: string }[];
}

const git = (...args: string[]) => { try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null; } catch { return null; } };

/** The address of the repository without the rest of its link. */
export const repoOf = (remote: string | null) => /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/.exec(remote ?? "")?.[1] ?? null;

/** Whether a file is part of the base game. The tools for testing are not, and test maps and objects that only those have are missing in `index`, the list of what the game loads. */
export function inBase(path: string, index: string): boolean {
  if (path.startsWith("src/previews/test/") || path === "src/dev.ts") return false;
  const asset = /^content\/(.+\.json)$/.exec(path)?.[1];
  return !asset || index.includes(`"./${asset}"`);
}

export function versions(game: string): Versions {
  const index = readFileSync(join(CONTENT, "index.ts"), "utf8"), files = ["index.html", ...["src", "content"].flatMap((folder) => readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => relative(ROOT, join(f.parentPath, f.name)).replaceAll("\\", "/")))];
  const times = files.map((path) => ({ path, at: statSync(join(ROOT, path)).mtimeMs })), at = existsSync(game) ? statSync(game).mtimeMs : null;
  const { maps } = parseAll(readTexts()).content;
  return {
    repo: repoOf(git("remote", "get-url", "origin")),
    tag: git("describe", "--tags", "--abbrev=0", "--match", "v*"),
    base: at === null ? null : { at, changed: times.filter((f) => f.at > at && inBase(f.path, index)).map((f) => f.path) },
    source: Math.max(...times.map((f) => f.at)),
    testMaps: Object.values(maps).filter((m) => m.test).sort((a, b) => a.order - b.order).map(({ id, name }) => ({ id, name })),
  };
}
