// A snowstorm: small flakes and large faint drifts that the wind drives past you. They live in a box around the eye, and whatever
// leaves it on one side comes back in on the other, so it never ends and costs the same everywhere. The graphics card does it all.
import * as THREE from "three";
import type { Snow } from "./map.ts";

/** GUESS: how many, the box around the eye in metres, and how large they are. */
const FLAKES = { count: 9000, drifts: 200, box: [56, 26, 56], size: 0.05, drift: 9 };

const vertex = /* glsl */ `
  attribute float kind;
  uniform float time, pixels, until;
  uniform vec3 eye, wind, box;
  varying float shown;
  varying float soft;
  varying vec2 along;
  void main() {
    float pace = 0.75 + 0.5 * fract(kind * 7.31);
    vec3 at = position * box + wind * time * pace;
    at.x += sin(time * 1.3 + kind * 40.0) * 0.6;
    at.y += sin(time * 1.7 + kind * 60.0) * 0.4;
    at = eye + mod(at - eye, box) - box * 0.5;
    soft = step(1.0, kind);
    vec4 view = viewMatrix * vec4(at, 1.0);
    float far = -view.z;
    // Nothing appears or goes at the edge of the box, or in front of the eye.
    vec3 edge = abs(at - eye) / (box * 0.5);
    shown = (1.0 - smoothstep(0.75, 1.0, max(edge.x, max(edge.y, edge.z)))) * smoothstep(mix(2.0, 5.0, soft), mix(4.5, 14.0, soft), far) * step(until, at.z);
    gl_Position = projectionMatrix * view;
    // Which way it flies across the screen, and how far that stretches it.
    vec4 next = projectionMatrix * viewMatrix * vec4(at + wind * 0.02, 1.0);
    vec2 path = (next.xy / next.w - gl_Position.xy / gl_Position.w) * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0);
    along = length(path) > 1e-5 ? normalize(path) : vec2(1.0, 0.0);
    float size = mix(${FLAKES.size.toFixed(3)} * (0.6 + fract(kind * 13.7)), ${FLAKES.drift.toFixed(1)}, soft);
    gl_PointSize = shown > 0.0 ? max(2.5, size * mix(5.0, 1.0, soft) * pixels / max(far, 0.1)) : 0.0;
  }`;
const fragment = /* glsl */ `
  varying float shown;
  varying float soft;
  varying vec2 along;
  void main() {
    vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
    // Small flakes are short streaks.
    float r = mix(length(vec2(dot(p, along), dot(p, vec2(-along.y, along.x)) * 5.0)), length(p), soft);
    if (r > 1.0 || shown <= 0.0) discard;
    gl_FragColor = vec4(1.0, 1.0, 1.0, shown * mix(0.8, 0.22 * (1.0 - r) * (1.0 - r), soft));
    #include <colorspace_fragment>
  }`;

export class SnowView {
  private points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private until: number;
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene, { wind, until }: Snow) {
    const count = FLAKES.count + FLAKES.drifts, at = new Float32Array(count * 3), kind = new Float32Array(count);
    for (let i = 0; i < count * 3; i++) at[i] = Math.random();
    for (let i = 0; i < count; i++) kind[i] = Math.random() * 0.99 + (i < FLAKES.count ? 0 : 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(at, 3));
    g.setAttribute("kind", new THREE.BufferAttribute(kind, 1));
    this.scene = scene;
    this.until = until;
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, pixels: { value: 1 }, until: { value: until }, eye: { value: new THREE.Vector3() }, wind: { value: new THREE.Vector3(...wind) }, box: { value: new THREE.Vector3(...FLAKES.box) } },
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    scene.add(this.points);
  }

  update(time: number, camera: THREE.PerspectiveCamera) {
    const { uniforms: u } = this.points.material;
    // Deep under the roof there is none in view.
    this.points.visible = camera.position.z > this.until - FLAKES.box[2] / 2;
    u.time.value = time;
    u.eye.value.copy(camera.position);
    u.pixels.value = (innerHeight * Math.min(devicePixelRatio, 2)) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }

  dispose() {
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
