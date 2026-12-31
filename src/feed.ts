import * as THREE from "three";

// While a stun slows the player, the view looks like a camera feed that breaks up: a little gray, with small sparks, and now and then
// a few shifted lines. The glitches move the picture but never change its brightness, so nothing flashes.

const GRAY = 0.6; // how much of the colour goes
const BANDS = 3; // shifted strips in one glitch
const SPARKS = 48;

const VERTEX = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// The picture is the finished frame, so its colours go straight back to the screen.
const FRAGMENT = `
uniform sampler2D map;
uniform float gray, split, jump;
uniform vec3 bands[${BANDS}]; // bottom, height and shift of each strip, as parts of the view
varying vec2 vUv;
void main() {
  vec2 at = vec2(vUv.x, vUv.y + jump);
  float apart = split;
  for (int i = 0; i < ${BANDS}; i++) {
    float inside = step(bands[i].x, vUv.y) * step(vUv.y, bands[i].x + bands[i].y);
    at.x += bands[i].z * inside;
    apart += abs(bands[i].z) * 0.25 * inside;
  }
  vec3 c = texture2D(map, at).rgb;
  if (apart > 0.0) {
    c.r = texture2D(map, at + vec2(apart, 0.0)).r;
    c.b = texture2D(map, at - vec2(apart, 0.0)).b;
  }
  gl_FragColor = vec4(mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), gray), 1.0);
}`;

interface Spark { x: number; y: number; vx: number; vy: number; left: number; life: number }

/** The strips of one glitch: thin, and only a little to the side. The middle, where you aim, moves least. */
export function strips(much: number, random = Math.random): [number, number, number][] {
  return Array.from({ length: BANDS }, () => {
    const y = random(), far = Math.min(1, 0.25 + Math.abs(y - 0.5) * 2);
    return [y, 0.006 + 0.035 * random() ** 2, (random() < 0.5 ? -1 : 1) * (0.008 + 0.022 * random()) * far * much];
  });
}

export class Feed {
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private frame: THREE.FramebufferTexture | null = null;
  private shared = {
    map: { value: null as THREE.Texture | null }, gray: { value: 0 }, split: { value: 0 }, jump: { value: 0 },
    bands: { value: Array.from({ length: BANDS }, () => new THREE.Vector3()) },
  };
  private sparks: Spark[] = [];
  private lines = new THREE.BufferGeometry();
  private daze = 0;
  /** Seconds until the next glitch, and what is left of this one. */
  private wait = 0;
  private glitch = 0;
  private size = new THREE.Vector2();
  private still = matchMedia("(prefers-reduced-motion: reduce)");

  constructor(renderer: THREE.WebGLRenderer) {
    const plain = { depthTest: false, depthWrite: false };
    const picture = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.shared, vertexShader: VERTEX, fragmentShader: FRAGMENT, ...plain }));
    // Every spark is a thin triangle with a pointed tail: a blue one, and a white one inside, so that it stands out against the sky too.
    this.lines.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SPARKS * 18), 3).setUsage(THREE.DynamicDrawUsage));
    this.lines.setAttribute("white", new THREE.BufferAttribute(Float32Array.from({ length: SPARKS * 6 }, (_, i) => Math.floor(i / 3) % 2), 1));
    const lit = new THREE.Mesh(this.lines, new THREE.ShaderMaterial({
      vertexShader: "attribute float white; varying float core; void main() { core = white; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: "varying float core; void main() { gl_FragColor = vec4(mix(vec3(0.1, 0.55, 1.0), vec3(1.0), core), 1.0); }",
      side: THREE.DoubleSide, ...plain,
    }));
    lit.renderOrder = 1;
    for (const mesh of [picture, lit]) {
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    }
    // Ready before the first stun, so that one doesn't stutter.
    renderer.compile(this.scene, this.camera);
  }

  /** `daze` is how badly the player is stunned, from 0 to 1. */
  update(daze: number, dt: number) {
    const fresh = daze > this.daze + 0.3, u = this.shared;
    this.daze = daze;
    if (daze <= 0) {
      this.sparks = [];
      this.wait = this.glitch = 0;
      return;
    }
    u.gray.value = GRAY * daze;
    if (this.still.matches) return;
    this.glitch -= dt;
    this.wait -= dt;
    if (fresh || this.wait <= 0) {
      const much = fresh ? 1.6 : daze;
      this.glitch = 0.07 + 0.07 * Math.random();
      this.wait = this.glitch + 0.18 + 0.3 * Math.random();
      strips(much).forEach((band, i) => u.bands.value[i].fromArray(band));
      u.split.value = 0.0016 * much;
      // Only some glitches make the whole picture hop.
      u.jump.value = fresh || Math.random() < 0.3 ? 0.006 * much * (Math.random() < 0.5 ? -1 : 1) : 0;
      for (let i = fresh ? 4 : 2; i > 0; i--) this.burst();
    }
    if (this.glitch <= 0) {
      u.split.value = u.jump.value = 0;
      for (const band of u.bands.value) band.set(0, 0, 0);
    }
    this.sparks = this.sparks.filter((s) => (s.left -= dt) > 0);
    for (const s of this.sparks) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy -= 3.2 * dt;
    }
  }

  /** A few sparks jump from one place near the edge. */
  private burst() {
    const turn = Math.random() * Math.PI * 2, x = Math.cos(turn) * (0.7 + 0.25 * Math.random()), y = Math.sin(turn) * (0.65 + 0.25 * Math.random());
    for (let i = 0; i < 9 && this.sparks.length < SPARKS; i++) {
      const way = Math.random() * Math.PI * 2, speed = 0.3 + 0.9 * Math.random(), life = 0.18 + 0.3 * Math.random();
      this.sparks.push({ x, y, vx: Math.cos(way) * speed * 0.6, vy: Math.sin(way) * speed + 0.4, left: life, life });
    }
  }

  /** Call this after everything else is drawn. It costs nothing without a stun, and with one a copy of the frame and one pass over it. */
  render(renderer: THREE.WebGLRenderer) {
    if (this.daze <= 0) return;
    const { x: w, y: h } = renderer.getDrawingBufferSize(this.size);
    if (this.frame?.image.width !== w || this.frame.image.height !== h) {
      this.frame?.dispose();
      this.frame = this.shared.map.value = new THREE.FramebufferTexture(w, h);
      this.frame.minFilter = this.frame.magFilter = THREE.LinearFilter;
    }
    renderer.copyFramebufferToTexture(this.frame);
    const at = this.lines.getAttribute("position") as THREE.BufferAttribute, wide = h / w;
    this.sparks.forEach((s, i) => {
      // The streak is as long as the way it flew in the last moment, and gets thinner as it dies.
      const speed = Math.hypot(s.vx / wide, s.vy) || 1, fade = Math.min(1, 0.25 + s.left / s.life);
      [0.011, 0.005].forEach((thick, inner) => {
        const nx = (-s.vy / speed) * thick * fade * wide, ny = (s.vx / wide / speed) * thick * fade, long = inner ? 0.05 : 0.065, n = i * 6 + inner * 3;
        at.setXYZ(n, s.x + nx, s.y + ny, 0);
        at.setXYZ(n + 1, s.x - nx, s.y - ny, 0);
        at.setXYZ(n + 2, s.x - s.vx * long, s.y - s.vy * long, 0);
      });
    });
    at.needsUpdate = true;
    this.lines.setDrawRange(0, this.sparks.length * 6);
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }
}
