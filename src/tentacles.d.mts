import type { Mesh, MeshStandardMaterial, Object3D } from "three";
import type { Tentacle } from "./models.ts";

export function tentacleMaterial(): MeshStandardMaterial;
export class Tentacles {
  constructor(specs: Tentacle[], frame?: string, glow?: string, material?: MeshStandardMaterial);
  readonly mesh: Mesh;
  update(dt: number, root: Object3D, state?: { floor?: number; broken?: boolean; phase?: number; agitation?: number; limp?: number }): void;
  dispose(): void;
}
