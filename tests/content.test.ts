import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONTENT, indexFor, parseAll, problemsIn, readTexts, save } from "../tools/content.ts";
import { format } from "../tools/format.ts";
import { described, fieldOf, type Key, type Kind } from "../tools/fields.ts";

const texts = readTexts();
/** The problems after one change to one file. */
const broken = (path: string, change: (asset: any) => void) => {
  const asset = JSON.parse(texts.get(path)!);
  change(asset);
  return problemsIn(new Map(texts).set(path, format(asset))).join("\n");
};

test("every asset file is fine, and the game loads all of them", () => {
  assert.deepEqual(problemsIn(texts), []);
  assert.equal(readFileSync(join(CONTENT, "index.ts"), "utf8").replaceAll("\r\n", "\n"), indexFor(parseAll(texts).content), "run `npm run content`");
});

test("test maps are never published", () => {
  assert.ok(!indexFor(parseAll(texts).content).includes("arena"));
});

test("opening a file in the editor and saving it changes nothing", () => {
  for (const [path, text] of texts) assert.equal(format(JSON.parse(text)), text, path);
});

test("the editor offers every name that is in use, and has words for nearly everything", () => {
  const { content } = parseAll(texts), missing = new Set<string>();
  let known = 0;
  for (const [path, text] of texts) {
    const kind = path.split(/[/.]/)[0] as Kind, asset = JSON.parse(text);
    const walk = (v: any, at: Key[]) => {
      if (typeof at.at(-1) === "string") { if (described(kind, at)) known++; else missing.add([kind, ...at.filter((k) => typeof k === "string")].join(".")); }
      if (typeof v === "string") {
        const { options } = fieldOf(kind, at), last = at.findLast((k) => typeof k === "string");
        // Filters and joints are lists with something else in each place, which the editor has controls of its own for.
        if (options && !["filter", "am"].includes(String(last)) && !at.includes("joints")) assert.ok(options(content, asset).includes(v), `${path} ${at.join(".")}: "${v}" can't be picked`);
      } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, [...at, Array.isArray(v) ? Number(k) : k]);
    };
    walk(asset, []);
  }
  assert.ok(known > missing.size * 10, `no words for ${[...missing].join(", ")}`);
});

test("mistakes are named with their file and place", () => {
  assert.match(broken("weapons/tilida.json", (w) => { w.sounds.fire = "nope"; }), /weapons\/tilida\.json: sounds\.fire names the sound "nope", which does not exist/);
  assert.match(broken("weapons/joyeuse.json", (w) => { w.stats.interval = 10; }), /stats\.interval is 10, and should be from 0\.02 to 5 seconds/);
  assert.match(broken("weapons/joyeuse.json", (w) => { w.parts[1].id = w.parts[0].id; }), /is there twice/);
  assert.match(broken("weapons/joyeuse.json", (w) => { w.parts[0].rot = [90, 0, 0]; }), /radians/);
  assert.match(broken("weapons/joyeuse.json", (w) => { delete w.stats; }), /joyeuse\.json/);
  assert.match(broken("enemies/rusher.json", (e) => { e.parts[3].bone = "wing"; }), /enemies\/rusher\.json: part ".+": bone is "wing", which is not a bone/);
  assert.match(broken("enemies/trooper.json", (e) => { e.hp = null; }), /hp is empty/);
  assert.match(broken("maps/spire.json", (m) => { m.areas[0].opens = ["nowhere"]; }), /"nowhere", which is not a gate/);
  assert.match(broken("player.json", (p) => { p.display.health.color = "green"; }), /health color/);
});

test("saving refuses mistakes, other places and files that changed meanwhile", () => {
  const root = mkdtempSync(join(tmpdir(), "content-"));
  try {
    cpSync(CONTENT, root, { recursive: true });
    const path = "weapons/joyeuse.json", now = texts.get(path)!, gun = JSON.parse(now), read = () => readTexts(root).get(path);
    gun.stats.damage = 21;
    assert.equal(save({ files: { "../src/game.json": gun } }, root).length, 1);
    assert.match(save({ files: { [path]: gun }, before: { [path]: "older" } }, root)[0], /has changed/);
    assert.equal(save({ files: { [path]: { ...gun, sounds: {} } }, before: { [path]: now } }, root).length > 0, true);
    assert.equal(read(), now);
    assert.deepEqual(save({ files: { [path]: gun }, before: { [path]: now } }, root), []);
    assert.equal(JSON.parse(read()!).stats.damage, 21);
    assert.deepEqual(save({ files: { "weapons/fresh.json": { ...gun, id: "fresh", order: 20 } } }, root), []);
    assert.match(readFileSync(join(root, "index.ts"), "utf8"), /fresh: weapons_fresh/);
  } finally {
    rmSync(root, { recursive: true });
  }
});
