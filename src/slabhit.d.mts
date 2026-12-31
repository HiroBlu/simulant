import type { Vec } from "./body.ts";
import type { Part } from "./models.ts";

export function raySlab(o: Vec, d: Vec, part: Part, pad?: number, mirrored?: boolean): number;
