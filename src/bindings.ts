// Which key or mouse button does what. The player can change every one of them in the menu.
import { ABILITIES, ABILITY_IDS, type AbilityId } from "./abilities/files.ts";

const ability = <T>(of: (id: AbilityId) => T) => Object.fromEntries(ABILITY_IDS.map((id) => [id, of(id)])) as Record<AbilityId, T>;

export const ACTIONS = {
  forward: "Forward", back: "Back", left: "Left", right: "Right",
  jump: "Jump, hold to float", sprint: "Sprint", dash: "Dash", slide: "Slide",
  fire: "Fire", aim: "Aim", reload: "Reload", use: "Plant the bomb", ...ability((id) => ABILITIES[id].action),
  primary: "Primary weapon", secondary: "Secondary weapon", heavy: "Heavy weapon", last: "Last weapon",
};
export type Action = keyof typeof ACTIONS;
/** Two places for each action. A code is a KeyboardEvent code, or "Mouse" and the button number. */
export type Bindings = Record<Action, [string, string]>;

/** Blu's own keys. GUESS: X and Z for the dash and the slide, which Blu has only on the side buttons of the mouse. Not every mouse has those. */
export const DEFAULTS: Bindings = {
  forward: ["KeyW", "ArrowUp"], back: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"],
  jump: ["Space", ""], sprint: ["ShiftLeft", ""], dash: ["KeyX", "Mouse4"], slide: ["KeyZ", "Mouse3"],
  fire: ["Mouse0", ""], aim: ["Mouse2", ""], reload: ["KeyR", ""], use: ["KeyV", ""], ...ability((id) => [...ABILITIES[id].keys] as [string, string]),
  primary: ["Digit1", ""], secondary: ["Digit2", ""], heavy: ["Digit3", ""], last: ["KeyC", ""],
};

/** Browsers keep these for themselves, or the game needs them. */
export const RESERVED = new Set(["Escape", "Backquote", "MetaLeft", "MetaRight", "ContextMenu", "F5", "F11", "F12"]);

export const fresh = (): Bindings => structuredClone(DEFAULTS);

/** Gives a code to one place and takes it away from any other. Returns the action that lost it. */
export function assign(b: Bindings, action: Action, place: 0 | 1, code: string): Action | null {
  let lost: Action | null = null;
  for (const [other, codes] of Object.entries(b) as [Action, [string, string]][]) codes.forEach((c, i) => {
    if (!code || c !== code || (other === action && i === place)) return;
    codes[i] = "";
    if (other !== action) lost = other;
  });
  b[action][place] = code;
  return lost;
}

export function actionFor(b: Bindings, code: string): Action | null {
  for (const [action, codes] of Object.entries(b) as [Action, [string, string]][]) if (codes.includes(code)) return action;
  return null;
}

/** Reads saved bindings, ignoring anything that isn't valid. */
export function parse(saved: string | null): Bindings {
  const b = fresh();
  const kept = new Set<Action>();
  try {
    const data = JSON.parse(saved ?? "null") as Partial<Record<Action, unknown>> | null;
    for (const action of Object.keys(ACTIONS) as Action[]) {
      const codes = data?.[action];
      if (Array.isArray(codes) && codes.length === 2 && codes.every((c) => typeof c === "string")) {
        b[action] = [codes[0], codes[1]];
        kept.add(action);
      }
    }
    // An action that is newer than what was saved must not take over a key that is in use.
    const used = new Set([...kept].flatMap((a) => b[a]));
    for (const action of Object.keys(ACTIONS) as Action[]) if (kept.size && !kept.has(action)) b[action] = b[action].map((c) => (used.has(c) ? "" : c)) as [string, string];
  } catch { /* not ours: keep the defaults */ }
  return b;
}

const MOUSE = ["Left mouse", "Middle mouse", "Right mouse", "Mouse 4", "Mouse 5"];
const NAMED: Record<string, string> = {
  Space: "Space", ShiftLeft: "Left Shift", ShiftRight: "Right Shift", ControlLeft: "Left Ctrl", ControlRight: "Right Ctrl",
  CapsLock: "Caps Lock", AltLeft: "Left Alt", AltRight: "Right Alt", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
};

export function label(code: string): string {
  if (!code) return "Not set";
  if (code.startsWith("Mouse")) return MOUSE[Number(code.slice(5))] ?? `Mouse ${Number(code.slice(5)) + 1}`;
  return NAMED[code] ?? code.replace(/^Key|^Digit/, "").replace(/^Numpad/, "Num ");
}
