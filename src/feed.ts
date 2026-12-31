import * as THREE from "three";

// While a stun slows the player, the view looks like a broken camera feed: gray, with torn rows, stretched blocks and stray colour.
// The tears move the picture and tint it, but every row keeps about its own brightness, and only a few small blocks go dark. So the screen as a whole never flashes.

const GRAY = 0.92; // how much of the colour goes
const EVERY = 0.2; // seconds between two tears, slow enough that nothing flickers
const CALM = 0.05; // how much is torn in between

const VERTEX = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// The picture is the finished frame, so its colours go straight back to the screen.
const FRAGMENT = `
uniform sampler2D map;
uniform float gray, torn, seed, wide;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec2 at = vUv;
  // Rows of two sizes: broad ones that slip a little, and thin ones that tear.
  float broad = floor(vUv.y * 13.0 + hash(vec2(seed, 1.0)) * 5.0), thin = floor(vUv.y * 74.0);
  float slip = hash(vec2(broad, seed)), tear = hash(vec2(thin, seed + 3.0));
  // The middle, where you aim, moves least.
  float edge = 0.3 + 0.7 * smoothstep(0.06, 0.34, abs(vUv.y - 0.5));
  float slips = step(1.0 - 0.5 * torn, slip) * edge, tears = step(1.0 - 0.42 * torn, tear) * edge;
  at.x += slips * (hash(vec2(broad, seed + 7.0)) - 0.5) * 0.09 * torn + tears * (hash(vec2(thin, seed + 9.0)) - 0.5) * 0.16 * torn;
  // Torn rows are smeared into long blocks.
  float block = floor(at.x * mix(26.0, 9.0, hash(vec2(thin, 5.0)))), smear = step(0.45, hash(vec2(thin, seed + 2.0))) * tears;
  at.x = mix(at.x, (block + 0.5) / mix(26.0, 9.0, hash(vec2(thin, 5.0))), smear * 0.85);
  at = clamp(at, 0.0, 1.0);
  float apart = (0.0012 + 0.004 * torn + 0.012 * slips + 0.016 * tears) * min(1.0, gray * 1.2);
  vec3 c = vec3(texture2D(map, at + vec2(apart, 0.0)).r, texture2D(map, at).g, texture2D(map, at - vec2(apart, 0.0)).b);
  float light = dot(c, vec3(0.299, 0.587, 0.114));
  // What is left of the colour channels shows at every edge, even in the gray.
  vec3 ghost = clamp((c - light) * 0.55, -0.35, 0.35);
  vec3 shown = mix(c, vec3(light) * vec3(0.94, 0.99, 1.04), gray) + ghost * gray * (0.15 + 0.85 * max(slips, tears));
  // Stray colour in some of the blocks: cyan, blue, magenta, and now and then green or red.
  float pick = hash(vec2(block + 17.0 * thin, seed + 11.0)), hue = hash(vec2(broad * 3.0 + floor(vUv.x * 5.0), seed + 13.0));
  vec3 tint = hue < 0.36 ? vec3(0.25, 1.15, 1.25) : hue < 0.62 ? vec3(0.45, 0.75, 1.9) : hue < 0.88 ? vec3(1.45, 0.45, 1.5) : hue < 0.95 ? vec3(0.6, 1.3, 0.55) : vec3(1.9, 0.5, 0.45);
  shown = mix(shown, tint * (light * 0.85 + 0.12), max(tears * step(0.35, pick), slips * step(0.72, pick) * 0.7) * 0.8 * torn);
  shown *= 1.0 - 0.85 * tears * step(0.86, pick) * min(1.0, torn);
  // Faint scan lines hold it together.
  shown *= 1.0 - 0.07 * gray * step(0.5, fract(vUv.y * wide));
  gl_FragColor = vec4(shown, 1.0);
}`;

export class Feed {
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private frame: THREE.FramebufferTexture | null = null;
  private shared = { map: { value: null as THREE.Texture | null }, gray: { value: 0 }, torn: { value: 0 }, seed: { value: 0 }, wide: { value: 270 } };
  private daze = 0;
  /** Seconds until it tears somewhere else, and since the stun began. */
  private wait = 0;
  private age = 0;
  private size = new THREE.Vector2();
  private still = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(renderer: THREE.WebGLRenderer) {
    const picture = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.shared, vertexShader: VERTEX, fragmentShader: FRAGMENT, depthTest: false, depthWrite: false }));
    picture.frustumCulled = false;
    this.scene.add(picture);
    // Ready before the first stun, so that one doesn't stutter.
    renderer.compile(this.scene, this.camera);
  }

  /** `daze` is how badly the player is stunned, from 0 to 1. */
  update(daze: number, dt: number) {
    if (daze > this.daze + 0.3) this.age = this.wait = 0;
    this.daze = daze;
    if (daze <= 0) return;
    const u = this.shared;
    this.age += dt;
    u.gray.value = GRAY * daze;
    if (this.still.matches) return void (u.torn.value = 0);
    // Worst at the first moment, then it comes and goes.
    const now = this.age < 0.45 ? 0.8 : 0.42 + 0.3 * Math.sin(this.age * 5.3) * Math.sin(this.age * 2.1 + 1);
    u.torn.value = Math.max(CALM, now) * daze;
    if ((this.wait -= dt) > 0) return;
    this.wait = EVERY * (0.7 + 0.6 * Math.random());
    u.seed.value = Math.floor(Math.random() * 512);
  }

  /** Call this after everything else is drawn. It costs nothing without a stun, and with one a copy of the frame and one pass over it. */
  render(renderer: THREE.WebGLRenderer) {
    if (this.daze <= 0) return;
    const { x: w, y: h } = renderer.getDrawingBufferSize(this.size);
    if (this.frame?.image.width !== w || this.frame.image.height !== h) {
      this.frame?.dispose();
      this.frame = this.shared.map.value = new THREE.FramebufferTexture(w, h);
      this.frame.minFilter = this.frame.magFilter = THREE.LinearFilter;
      this.shared.wide.value = h / 4;
    }
    renderer.copyFramebufferToTexture(this.frame);
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }
}
