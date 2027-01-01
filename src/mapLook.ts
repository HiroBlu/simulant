import * as THREE from "three";
import type { Role } from "./map.ts";
import type { ObjectTone } from "./objects.ts";
import type { Palette } from "./palettes.ts";
import { WaterLook } from "./water.ts";
import { pieceShape, placement, type Piece } from "./shapes.ts";

// How the surfaces of maps and their objects look. The game and the editor share it.

const TILE = 4; // metres covered by one panel texture
/** Lies flat on something. The offset keeps it in front from far away, where the two would flicker. */
export const FLAT = { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 };

/** A small canvas texture with hard pixel edges. */
function pixelTexture(size: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter; // stops distant seams from shimmering
  t.anisotropy = 8;
  return t;
}

const panelTexture = () => pixelTexture(64, (c) => {
  c.fillStyle = "#fff";
  c.fillRect(0, 0, 64, 64);
  c.fillStyle = "#cfd8d6";
  c.fillRect(0, 0, 64, 1);
  c.fillRect(0, 0, 1, 64);
  c.fillStyle = "#b4c1be";
  for (const [x, y] of [[3, 3], [61, 3], [3, 61], [61, 61]]) c.fillRect(x, y, 1, 1);
});

/** Repeats the texture by world size, so panels line up on every surface. */
export function panelled(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    uv.setXY(i, (nx > 0.5 ? p.getZ(i) : p.getX(i)) / TILE, (ny > 0.5 ? p.getZ(i) : p.getY(i)) / TILE);
  }
  return g;
}

/** A part of an object where it stands, with flat faces. */
export function partGeometry(p: Piece, matrix?: THREE.Matrix4): THREE.BufferGeometry {
  const from = pieceShape(p), g = from.index ? from.toNonIndexed() : from, m = placement(p);
  g.applyMatrix4(matrix ? m.premultiply(matrix) : m);
  g.computeVertexNormals();
  // Only what every shape has, so that they can be merged.
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return p.type === "box" ? panelled(g) : g;
}

const STONE = ["base", "mid", "deep"];

/** GUESS: parts less opaque than this are light, and not a thing. */
const FAINT = 0.2;

export class MapLook {
  private panel = panelTexture();
  private materials = {} as Record<Role, THREE.MeshStandardMaterial>;
  /** Stone without panel lines. It shares its colour with the blocks. */
  private smooths = {} as Partial<Record<Role, THREE.MeshStandardMaterial>>;
  /** Parts with a colour of their own, which every theme leaves alone. */
  private own = new Map<string, THREE.Material>();
  readonly seams = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.2 });
  /** Dark edges that keep bright green pipes and rails readable on pale walls. */
  readonly outlines = new THREE.LineBasicMaterial();
  /** The glass you look through is clearer than the glass you hide behind. */
  readonly clearGlass = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.14, depthWrite: false });
  readonly thickGlass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, depthWrite: false, roughness: 1 });
  readonly energy = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
  readonly soil = new THREE.MeshStandardMaterial({ roughness: 1, ...FLAT });
  private door = new THREE.MeshBasicMaterial();
  readonly water = new WaterLook();

  dispose() { this.panel.dispose(); }

  material = (role: Role): THREE.Material => (role === "door" ? this.door : role === "water" ? this.water.river : (this.materials[role] ??= this.fresh(role, new THREE.MeshStandardMaterial(
    role === "glass"
      ? { emissiveIntensity: 0.25, transparent: true, opacity: 0.22, depthWrite: false, roughness: 1, side: THREE.DoubleSide }
      : { map: STONE.includes(role) ? this.panel : null, roughness: 1 },
  ))));
  /** Panels in a colour of their own. */
  painting(color: string) {
    const key = `panel ${color}`;
    if (!this.own.has(key)) this.own.set(key, new THREE.MeshStandardMaterial({ color, map: this.panel, roughness: 1 }));
    return this.own.get(key)!;
  }
  smooth = (role: Role): THREE.Material => (STONE.includes(role) ? (this.smooths[role] ??= this.fresh(role, new THREE.MeshStandardMaterial({ roughness: 1 }))) : this.material(role));

  /** What a part of an object is made of. Only plain boxes have panel lines. */
  part(p: Piece): THREE.Material {
    if (p.color || (p.opacity ?? 1) < 1) {
      const key = `${p.color ?? p.tone} ${p.opacity ?? 1} ${!!p.lit}`;
      let m = this.own.get(key);
      if (!m) {
        const see = (p.opacity ?? 1) < 1;
        // As faint as this it is a beam of light, which nothing shades.
        const light = (p.opacity ?? 1) < FAINT || p.lit;
        this.own.set(key, (m = light ? new THREE.MeshBasicMaterial({ color: p.color, ...(see && { transparent: true, opacity: p.opacity, depthWrite: false }) }) : new THREE.MeshStandardMaterial({ roughness: 1, ...(p.color && { color: p.color }), ...(see && { transparent: true, opacity: p.opacity, depthWrite: false }) })));
        if (!p.color) m.userData.tone = p.tone;
        if (!p.color && this.painted) this.paintOwn(m, this.painted);
      }
      return m;
    }
    const tone = p.tone as ObjectTone;
    if (tone === "falls" || tone === "mist") return this.water[tone];
    return tone === "energy" ? this.energy : tone === "thickGlass" ? this.thickGlass : p.type === "box" ? this.material(tone) : this.smooth(tone);
  }
  /** The lines along its edges. Plants have none. */
  lines(p: Piece): THREE.LineBasicMaterial | null {
    if ((p.opacity ?? 1) < FAINT) return null;
    if (p.color) return this.seams;
    if (p.tone === "mullion" || p.tone === "energy" || p.tone === "door" || p.tone === "water" || p.tone === "falls" || p.tone === "mist" || p.tone?.startsWith("leaf")) return null;
    return p.type === "box" && (p.tone === "green" || p.tone === "thickGlass") ? this.outlines : this.seams;
  }
  /** Glass and light let the sun through. */
  shades(m: THREE.Material) { return !m.transparent; }

  private painted: Palette | null = null;
  /** A surface that is first used after the theme was set. */
  private fresh(role: Role, m: THREE.MeshStandardMaterial) {
    if (this.painted) { m.color.set(this.painted.roles[role]); if (role === "glass") m.emissive.set(this.painted.roles.glass); }
    return m;
  }
  private paintOwn(m: THREE.Material, p: Palette) {
    const tone = m.userData.tone as ObjectTone | undefined;
    if (tone) (m as THREE.MeshStandardMaterial).color.set(tone === "energy" ? p.mint : p.roles[tone === "thickGlass" ? "glass" : tone === "falls" || tone === "mist" ? "water" : tone]);
  }
  paint(p: Palette) {
    this.painted = p;
    this.water.paint(p);
    for (const [role, m] of [...Object.entries(this.materials), ...Object.entries(this.smooths)]) m.color.set(p.roles[role as Role]);
    this.materials.glass?.emissive.set(p.roles.glass);
    this.clearGlass.color.set(p.roles.glass);
    this.thickGlass.color.set(p.roles.glass);
    this.seams.color.set(p.ink);
    this.outlines.color.set(p.ink);
    this.door.color.set(p.roles.door);
    this.soil.color.set(p.roles.leafA);
    this.energy.color.set(p.mint);
    for (const m of this.own.values()) this.paintOwn(m, p);
  }
}
