// Mission-based story progression across the shipped campaign maps.
// Kept free of DOM code so it can be unit-tested directly.

/** The missions this player has had open. They stay open when the order changes or a mission comes in between. */
export function parseOpened(raw: string | null, missionIds: readonly string[], completed: readonly string[]): string[] {
  const before = parseCompleted(raw, missionIds);
  return missionIds.filter((id) => isUnlocked(id, missionIds, completed, false, before));
}

/** What the test version saves apart from the base game. Both share the rest. */
const OWN = /^(completed|open|map|unlockAll|best|intro)/;
/** The name that something is saved under in the browser. */
export const saveName = (key: string, testing: boolean) => `simulant.${testing && OWN.test(key) ? "test." : ""}${key}`;
/** Which of the names in the browser a full reset deletes: all that this version reads, but not the progress of the other one. */
export const namesToReset = (names: readonly string[], testing: boolean): string[] => names.filter((name) => {
  const key = /^simulant\.(.+)$/.exec(name)?.[1];
  return key !== undefined && (key.startsWith("test.") ? testing : !testing || !OWN.test(key));
});

/** Reads the list of completed mission ids from storage, keeping only known missions in order. */
export function parseCompleted(raw: string | null, missionIds: readonly string[]): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set(parsed.filter((v): v is string => typeof v === "string"));
    return missionIds.filter((id) => seen.has(id));
  } catch {
    return [];
  }
}

/** Whether someone has never played, and has not seen the intro either. `read` gives what was saved under a name. */
export const isNew = (read: (key: string) => string | null) => ["intro", "completed", "map", "loadout"].every((key) => read(key) === null);

/** Whether a mission can be launched: Mission 1 is always open, each next mission opens when the one before it is completed, and what was open stays open. */
export function isUnlocked(id: string, missionIds: readonly string[], completed: readonly string[], unlockAll = false, opened: readonly string[] = []): boolean {
  const index = missionIds.indexOf(id);
  if (index <= 0) return index === 0;
  return unlockAll || opened.includes(id) || completed.includes(missionIds[index - 1]) || completed.includes(id);
}

/** Records a mission as completed, preserving campaign order and avoiding duplicates. */
export function markCompleted(id: string, missionIds: readonly string[], completed: readonly string[]): string[] {
  if (!missionIds.includes(id)) return [...completed];
  const seen = new Set([...completed, id]);
  return missionIds.filter((m) => seen.has(m));
}

/** What to play after `currentId`: the next mission that isn't completed, or else an earlier one. Null when nothing is left. */
export function nextMissionId(currentId: string, missionIds: readonly string[], completed: readonly string[]): string | null {
  const index = missionIds.indexOf(currentId);
  return [...missionIds.slice(index + 1), ...missionIds.slice(0, Math.max(0, index))].find((id) => !completed.includes(id)) ?? null;
}

/** The mission that should be highlighted as the player's current story objective. */
export function currentObjectiveId(missionIds: readonly string[], completed: readonly string[]): string {
  return missionIds.find((id) => !completed.includes(id)) ?? missionIds[0];
}

/** Picks which mission to open on launch: the saved one if still unlocked, otherwise the current story mission. */
export function pickMissionId(saved: string | null, missionIds: readonly string[], completed: readonly string[], unlockAll = false, opened: readonly string[] = []): string {
  if (saved && isUnlocked(saved, missionIds, completed, unlockAll, opened)) return saved;
  return currentObjectiveId(missionIds, completed);
}
