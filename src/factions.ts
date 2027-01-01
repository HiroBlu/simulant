// A faction is one file in content/factions: a name, the colours its members are painted in, and the sounds they make unless their own file says otherwise.
import { FACTION_FILES } from "../content/index.ts";

export type Tone = "shell" | "frame" | "plate" | "glow" | "lens" | "moltCore" | "shield" | "shieldEdge";

/** A sound of an enemy: its name in the bank, how loud, and how fast. */
export interface Cue {
  sound: string; gain?: number; rate?: number;
  /** Stretched to last exactly as long as what it warns of. */
  fill?: boolean;
  /** For steps: metres between two. */
  every?: number;
  /** Only heard from this close, in metres. */
  near?: number;
}
export type Moment = "loop" | "step" | "awake" | "aim" | "shot" | "spray" | "lobAim" | "lob" | "blowAim" | "blow" | "blowHit" | "smash" | "leap" | "land" | "charge" | "dodge" | "molt" | "writhe" | "hexUp" | "stunned" | "fuse" | "death" | "breaks";
/** What is heard at each moment. Null keeps a member quiet where its faction has a sound. */
export type Voice = { [M in Moment]?: Cue | null } & {
  /** Makes no sound until it attacks, so you notice it too late. */
  silent?: boolean;
};

export interface Faction { id: string; name: string; colors: Record<Tone, string> & { tentacle?: string }; voice: Voice }
export const FACTIONS = FACTION_FILES as unknown as Record<string, Faction>;
