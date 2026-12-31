import { ABILITY_FILE, ENEMY_FILES, PLAYER_FILE } from "../content/index.ts";
import { prepare } from "../src/combatView.ts";
import { FACTIONS } from "../src/factions.ts";
import { GUNS, readGun } from "../src/gunModels.ts";
import { OBJECTS } from "../src/map.ts";
import { ENEMIES, rereadEnemies } from "../src/models.ts";
import { MapObject } from "../src/objects.ts";
import { BANK, type Sound, type SoundFile, type SoundId } from "../src/sound/bank.ts";
import { Mixer } from "../src/sound/mixer.ts";
import recordings from "../src/sound/samples/reloads.mp3?inline";
import { readWeapon, WEAPONS } from "../src/weapons.ts";
import { idOf, kindOf, store, type Path } from "./store.ts";

// Puts edited files into the game's own tables. All pictures and sounds in the editor come from the game's code reading those
// tables, so they can't differ from what is played.

export const mixer = new Mixer(false);
const taped = mixer.addRecordings(recordings);
/** Once the recordings are read. */
export const ready = () => taped;

/** Gives an object the content of another, without becoming another object, because the game's modules hold on to it. */
function into(target: any, source: any) {
  for (const k of Object.keys(target)) if (!(k in source)) delete target[k];
  for (const [k, v] of Object.entries(source)) {
    if (v && typeof v === "object" && !Array.isArray(v) && target[k] && typeof target[k] === "object" && !Array.isArray(target[k])) into(target[k], v);
    else target[k] = structuredClone(v);
  }
}

const lastSounds = new Map<Path, SoundFile>();
function sounds(path: Path) {
  const before = lastSounds.get(path), now = store.files[path] as SoundFile | undefined, bank = BANK as Record<string, Sound & { channel: string; group: string }>;
  for (const id of Object.keys(before?.sounds ?? {})) if (!now?.sounds[id]) { delete bank[id]; mixer.changed(id as SoundId); }
  for (const [id, s] of Object.entries(now?.sounds ?? {})) {
    if (before?.sounds[id] === s && before.channel === now!.channel) continue;
    bank[id] = { ...s, channel: s.channel ?? now!.channel, group: now!.id };
    if (before) mixer.changed(id as SoundId);
  }
  if (now) lastSounds.set(path, now); else lastSounds.delete(path);
}

/** Brings the game's tables up to date with these files. Throws when one of them can't be read by the game at the moment. */
export function refresh(paths: Path[]) {
  const redo = new Set<string>();
  for (const path of paths) {
    const kind = kindOf(path), id = idOf(path) as never, file = store.files[path];
    if (kind === "sounds") sounds(path);
    else if (kind === "player") into(PLAYER_FILE, file);
    else if (kind === "abilities") into(ABILITY_FILE, file);
    else if (kind === "weapons") {
      if (!file) { delete WEAPONS[id]; delete GUNS[id]; continue; }
      (WEAPONS as Record<string, unknown>)[id] = readWeapon(structuredClone(file));
      (GUNS as Record<string, unknown>)[id] = readGun(structuredClone(file));
    } else if (kind === "objects") {
      if (file) OBJECTS[id] = new MapObject(structuredClone(file)); else delete OBJECTS[id];
    } else if (kind === "factions") {
      if (file) FACTIONS[id] = structuredClone(file) as never; else delete FACTIONS[id];
      redo.add("*");
    } else if (kind === "enemies") {
      if (file) (ENEMY_FILES as Record<string, unknown>)[id] = structuredClone(file); else { delete (ENEMY_FILES as Record<string, unknown>)[id]; delete ENEMIES[id]; }
      redo.add(id);
    }
  }
  if (!redo.size) return;
  rereadEnemies(ENEMY_FILES);
  for (const kind of Object.keys(ENEMIES)) {
    const based = (ENEMY_FILES as Record<string, { basedOn?: string }>)[kind]?.basedOn;
    if (redo.has("*") || redo.has(kind) || (based && redo.has(based))) prepare(kind);
  }
}

/** Plays a sound of the game, from a click. */
export async function play(id: string, options = {}) {
  await taped;
  if (!mixer.running) mixer.start();
  void (mixer.context as AudioContext)?.resume?.();
  if (id in BANK) mixer.play(id as SoundId, options);
}
