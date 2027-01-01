import * as THREE from "three";
import type { Palette } from "./palettes.ts";

/** Where the sun, or the moon at night, stands. The light in the arena comes from here too. */
export const SUN = new THREE.Vector3(0.55, 0.78, 0.35).normalize();

/** Paints the sky once per theme onto a cube, so it costs almost nothing while playing. */
export class Sky {
  private material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
      mountain: { value: new THREE.Color() }, moon: { value: new THREE.Color() },
      cloud: { value: new THREE.Color() }, shade: { value: new THREE.Color() }, sun: { value: new THREE.Color() },
      sunDir: { value: SUN }, stars: { value: 0 },
    },
    vertexShader: "varying vec3 dir; void main(){ dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      uniform vec3 top, horizon, cloud, shade, sun, sunDir, mountain, moon;
      uniform float stars;
      varying vec3 dir;
      // From "Hash without Sine" by David Hoskins, MIT License (licenses/hash-without-sine.txt).
      float hash(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(vec3(i, 1.)), hash(vec3(i + vec2(1, 0), 1.)), f.x), mix(hash(vec3(i + vec2(0, 1), 1.)), hash(vec3(i + 1., 1.)), f.x), f.y);
      }
      float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return v; }
      // Edges are crisp but a pixel or two wide, to match the flat shading of the arena.
      float cut(float edge, float v){ return smoothstep(edge, edge + .012, v); }
      // A moon behind the haze. Its dark side fades into the sky.
      vec3 addMoon(vec3 c, vec3 d, vec3 m, float r, float seed){
        m = normalize(m);
        float a = dot(d, m);
        if (a < cos(r)) return c;
        vec3 p = (d - m * a) / sin(r);
        vec3 n = normalize(p - m * sqrt(max(0., 1. - dot(p, p))));
        float lit = dot(n, normalize(sunDir + vec3(.9, .1, -.5)));
        vec3 side = normalize(cross(m, vec3(0, 1, 0)));
        vec2 q = vec2(dot(p, side), p.y) * 2.2 + seed;
        float mark = step(.56, fbm(q)) * .5 + step(.66, fbm(q * 2.1 + 9.)) * .5;
        vec3 face = mix(moon, mix(top, moon, .55), mark * .6);
        return mix(c, face, .12 + .8 * smoothstep(.0, .05, lit) - .2 * (1. - smoothstep(.45, .47, lit)) * smoothstep(.0, .05, lit));
      }
      float dice(float i, float seed){ return hash(vec3(i, seed, seed * 1.7 + 3.)); }
      // Jagged peaks: straight lines between random heights all the way around. y is which way the face leans.
      vec2 ridge(float turn, float cells, float seed){
        float t = turn * cells, i = floor(t), f = fract(t);
        float a = dice(mod(i, cells), seed), b = dice(mod(i + 1., cells), seed);
        // Every second corner is a peak and the ones between are valleys.
        a = mod(i, 2.) < .5 ? .45 + .55 * a : .3 * a;
        b = mod(i + 1., 2.) < .5 ? .45 + .55 * b : .3 * b;
        return vec2(mix(a, b, f), b - a);
      }
      vec3 addMountains(vec3 c, float turn, float up, float base, float tall, float cells, float seed, float haze){
        vec2 big = ridge(turn, cells, seed), small = ridge(turn, cells * 3., seed + 7.);
        float line = base + tall * (big.x * .82 + small.x * .18);
        if (up > line) return c;
        // The lit side leans further over the dark one towards the foot.
        vec2 lower = ridge(turn + (line - up) * .09 * sign(small.y), cells, seed);
        float face = step(0., lower.y), cap = step(line - up, tall * .16 * small.x) * step(.5, big.x);
        vec3 rock = mix(mountain, moon, face * .4);
        rock = mix(rock, moon, cap * .55);
        // The feet of the mountains stand in mist.
        return mix(c, mix(rock, horizon, haze), smoothstep(-.03, .06, up) * .85 + .15 * smoothstep(-.06, 0., up));
      }
      void main(){
        vec3 d = normalize(dir);
        vec3 c = mix(horizon, top, smoothstep(0., .55, d.y));
        // Stars, one at most in each cell of a grid.
        vec3 g = d * 90., cell = floor(g);
        float s = hash(cell), away = length(fract(g) - .5);
        c = mix(c, sun, stars * step(.985, s) * (1. - smoothstep(.06, .16, away)) * smoothstep(.02, .3, d.y));
        // Sun or moon, with two flat rings of glow.
        float a = dot(d, sunDir);
        c = mix(c, sun, .10 * cut(.955, a) + .16 * cut(.982, a));
        c = mix(c, sun, smoothstep(.9962, .9966, a));
        c = addMoon(c, d, vec3(-.5, .42, -1.), .15, 3.);
        c = addMoon(c, d, vec3(.36, .5, -1.), .05, 21.);
        // Flat two-tone clouds overhead, and a sea of cloud below the horizon.
        float up = step(0., d.y);
        vec2 p = d.xz / (abs(d.y) + .14) * mix(2.4, 1.5, up) + mix(40., 0., up);
        float n = fbm(p) + mix(.1, 0., up);
        float show = up > .5 ? smoothstep(.1, .4, d.y) * .55 : smoothstep(0., .2, -d.y);
        // Clouds thin out in front of the moons.
        show *= smoothstep(.1, .3, distance(d, normalize(vec3(-.5, .42, -1.)))) * .85 + .15;
        show *= smoothstep(.04, .14, distance(d, normalize(vec3(.36, .5, -1.)))) * .85 + .15;
        c = mix(c, shade, cut(.53, n) * show);
        c = mix(c, cloud, cut(.58, n + .05 * (fbm(p * 1.6 + 5.) - .5)) * show);
        float turn = atan(d.x, -d.z) / 6.2831853 + .5, height = asin(d.y);
        c = addMountains(c, turn, height, .02, .15, 34., 1., .45);
        c = addMountains(c, turn, height, .0, .09, 46., 5., .15);
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  private stage = new THREE.Scene();
  private target = new THREE.WebGLCubeRenderTarget(2048, { type: THREE.HalfFloatType });
  private camera = new THREE.CubeCamera(0.1, 10, this.target);

  constructor() {
    this.stage.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 24), this.material));
  }

  paint(renderer: THREE.WebGLRenderer, p: Palette): THREE.CubeTexture {
    const u = this.material.uniforms;
    u.top.value.set(p.skyTop);
    u.horizon.value.set(p.fog);
    u.cloud.value.set(p.sky.cloud);
    u.shade.value.set(p.sky.shade);
    u.mountain.value.set(p.sky.mountain);
    u.moon.value.set(p.sky.moon);
    u.sun.value.set(p.sky.sun);
    u.stars.value = p.sky.stars;
    this.camera.update(renderer, this.stage);
    return this.target.texture;
  }
}
