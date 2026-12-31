import * as THREE from "three";

// Displays of light just above the surface of an object, sharp and without a frame. Add `root` to the object: x runs to the right of
// the picture, y up and z out of the surface, toward the reader.

type Paint = (c: CanvasRenderingContext2D, w: number, h: number) => void;

const VERTEX = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// The picture has its alpha multiplied in, and its colours go straight to the screen.
const FRAGMENT = `
uniform sampler2D map;
uniform float jolt, open;
varying vec2 vUv;
void main() {
  // A hit makes a few lines slip aside for a moment. Otherwise the picture is still and sharp.
  float slip = step(0.5, fract(vUv.y * 7.0 + jolt * 3.0)) * 0.03 * jolt;
  gl_FragColor = texture2D(map, vec2(vUv.x + slip, vUv.y)) * step(abs(vUv.y - 0.5), open * 0.5);
}`;

export class Hologram {
  readonly root = new THREE.Group();
  private canvas = typeof document === "undefined" ? null : document.createElement("canvas");
  private texture: THREE.CanvasTexture | null = null;
  private shared = { map: { value: null as THREE.Texture | null }, jolt: { value: 0 }, open: { value: 0 } };
  private wide: number;
  private high: number;
  private drawn = "";
  private untilGlitch = 0;

  /** The size of the picture, in pixels, and its width on the object, in metres. */
  constructor(wide: number, high: number, width: number) {
    this.wide = wide;
    this.high = high;
    if (this.canvas) {
      this.canvas.width = wide;
      this.canvas.height = high;
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.premultiplyAlpha = true;
      this.texture.anisotropy = 8;
      this.shared.map.value = this.texture;
      // Canvas text falls back to another font until this one is ready.
      void document.fonts.load('700 10px "Inter"').then(() => this.redraw());
    }
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(width, width * high / wide), new THREE.ShaderMaterial({
      uniforms: this.shared, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    sheet.renderOrder = 20;
    this.root.add(sheet);
  }

  /** Draw again, even if nothing changed. */
  redraw() { this.drawn = ""; }

  /** Let the picture open up again. */
  restart() { this.shared.open.value = 0; }

  /** Shake the picture, from 0 to 2. */
  shake(much: number) { this.shared.jolt.value = Math.max(this.shared.jolt.value, much); }

  /** Paints the picture if `key` says it is a new one. */
  draw(key: string, paint: Paint) {
    if (key === this.drawn || !this.canvas || !this.texture) return;
    this.drawn = key;
    const c = this.canvas.getContext("2d")!;
    c.reset();
    c.lineJoin = "round";
    paint(c, this.wide, this.high);
    this.texture.needsUpdate = true;
  }

  /** Breaks the picture up again and again, for as long as you call it. `much` is from 0 to 1. */
  glitch(much: number, dt: number) {
    if (much <= 0) this.untilGlitch = 0;
    else if ((this.untilGlitch -= dt) <= 0) {
      this.untilGlitch = 0.12 + Math.random() * 0.25;
      this.shake(much * (1 + Math.random()));
    }
  }

  tick(dt: number) {
    const u = this.shared;
    u.jolt.value *= Math.exp(-14 * dt);
    u.open.value = Math.min(1, u.open.value + dt * 5);
  }
}

// ---------- Drawing ----------

/** The light purple of every hologram, from top left to bottom right. Health stays green and the shield blue. */
export const LILAC = ["#FBEFFF", "#D9B8FF", "#A98BFF"] as const;

export function lilac(c: CanvasRenderingContext2D, w: number, h: number) {
  const g = c.createLinearGradient(0, 0, w * 0.6, h);
  LILAC.forEach((color, i) => g.addColorStop(i / 2, color));
  return g;
}

export type Points = readonly (readonly [number, number])[];

export function trace(c: CanvasRenderingContext2D, points: Points, x = 0, y = 0, size = 1) {
  c.beginPath();
  for (const [px, py] of points) c.lineTo(x + px * size, y + py * size);
  c.closePath();
}

/** A bar that fills along its longer side, from the left or from the bottom. `lost` is drawn in white behind the value. */
export function bar(c: CanvasRenderingContext2D, [x, y, w, h]: [number, number, number, number], value: number, paint: string | CanvasGradient, lost = 0) {
  const part = (share: number) => w > h ? c.fillRect(x, y, w * share, h) : c.fillRect(x, y + h * (1 - share), w, h * share);
  c.fillStyle = paint;
  c.globalAlpha = 0.25;
  part(1);
  c.globalAlpha = 1;
  if (lost > value) {
    c.fillStyle = "#fff";
    part(lost);
  }
  c.fillStyle = paint;
  part(value);
}
