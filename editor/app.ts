import type { Key, Kind } from "../tools/fields.ts";
import type { Stage } from "./stage.ts";
import type { Path } from "./store.ts";
import type { Timeline } from "./timeline.ts";

/** A place in a file as text, for the parts that are selected. Names can have dots in them, so it is written with slashes. */
export const keyOf = (at: readonly Key[]) => at.join("/");
export const placeOf = (key: string): Key[] => key.split("/").map((k) => (/^\d+$/.test(k) ? Number(k) : k));

export interface Row { key: string; label: string; note?: string; color?: string; /** Can be hidden in the picture. */ part?: boolean }
export interface Group { name: string; rows: Row[]; /** Adds one. */ add?: { options: [string, string][]; make: (option: string) => void } }

/** What the parts of the editor share. main.ts fills it in. */
export const app = {
  stage: null! as Stage,
  path: "" as Path,
  selected: [] as string[],
  /** Parts that are left out of the picture for now. This is never saved. */
  hidden: new Set<string>(),
  select: (_keys: string[]): void => {},
  openSound: (_id: string): void => {},
  /** Draws the panels again, after something changed that isn't in a file. */
  redraw: (): void => {},
};

/** One tab: what is in the picture, in the list of parts and in the bars. The rest is the same for all of them. */
export abstract class Tab {
  abstract readonly kind: Kind;
  abstract readonly label: string;
  /** Ways to look at it. */
  modes: [string, string][] = [];
  mode = "";
  /** Keys of the file that the list of parts already shows. */
  skip: string[] = [];
  /** Shows it. With `stay` it is the same thing after a change, so the camera stays. */
  abstract open(stay: boolean): void;
  leave() {}
  /** Something else has been selected. */
  picked() {}
  /** Whether the picture is of something else than what is selected. */
  get moved() { return false; }
  /** Takes the place of the 3D picture. */
  page(): HTMLElement | null { return null; }
  abstract groups(): Group[];
  /** Buttons over the picture. */
  tools(): Node[] { return []; }
  /** Above the values of what is selected. */
  extras(): Node[] { return []; }
  /** Under the picture. */
  below(): HTMLElement | null { return null; }
  get timeline(): Timeline | null { return null; }
  /** Over the picture, such as a crosshair. */
  over(): HTMLElement | null { return null; }
  /** A key was pressed. True when that was for this tab. */
  key(_e: KeyboardEvent): boolean { return false; }
  /** Where the game starts to try it out. */
  abstract play(): string;
}
