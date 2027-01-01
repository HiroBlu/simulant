import * as THREE from "three";
import type { Enemy } from "./enemy.ts";
import { tonesOf } from "./models.ts";

// One line over each regular enemy, in the color a robot flashes when you hit it. The part you just
// took off stays white for a moment.

/** The line stays this long after a hit, and is always there on damaged enemies this close. */
const LINGER = 4, NEAR = 30;
/** Pointing within this angle of an enemy shows its line, up to this distance. */
const POINT = Math.cos((3.2 * Math.PI) / 180), FAR = 90;
/** The smallest width on screen, as a share of the view height. */
const MIN_SIZE = 0.085;

/** Half the height of the line, where half its width is 1. */
const THIN = 0.05, PAD = 0.035;
const shape = new THREE.PlaneGeometry(2 + PAD * 4, (THIN + PAD) * 4);
const material = (red: THREE.Color, ink: string) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { share: { value: 1 }, trace: { value: 1 }, shown: { value: 0 }, lit: { value: red }, ink: { value: new THREE.Color(ink) } },
  vertexShader: `varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform float share, trace, shown; uniform vec3 lit, ink; varying vec2 at;
    const float THIN = ${THIN}, PAD = ${PAD};
    void main() {
      float px = fwidth(at.y) + 1e-5, side = 1.0 - abs(at.x);
      float back = smoothstep(-px, px, min(THIN + PAD - abs(at.y), side + PAD));
      float line = smoothstep(-px, px, min(THIN - abs(at.y), side));
      float along = (at.x + 1.0) * 0.5;
      vec3 empty = mix(ink, vec3(0.45), 0.16);
      vec3 color = mix(along < trace ? vec3(1.0) : empty, lit, smoothstep(px, -px, along - share));
      gl_FragColor = vec4(mix(ink, color, line), back * shown * mix(0.8, 1.0, line));
      if (gl_FragColor.a < 0.01) discard;
      #include <colorspace_fragment>
    }`,
});

class Line {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private hp: number;
  private trace = 1;
  private since = Infinity;
  private shown = 0;

  constructor(e: Enemy, red: THREE.Color) {
    this.mesh = new THREE.Mesh(shape, material(red, tonesOf(e.kind, e.faction).frame));
    this.hp = e.hp;
    this.mesh.renderOrder = 5; // over energy shields, which are see-through
    this.mesh.visible = false;
  }

  update(e: Enemy, camera: THREE.PerspectiveCamera, forward: THREE.Vector3, dt: number) {
    const u = this.mesh.material.uniforms, share = Math.max(0, e.hp / e.def.hp);
    this.since = e.hp < this.hp ? 0 : this.since + dt;
    this.hp = e.hp;
    if (this.since > 0.3) this.trace = Math.max(share, this.trace - 1.2 * dt);

    const at = this.mesh.position.set(e.pos.x, e.pos.y + e.lift + e.tall * 0.6, e.pos.z);
    const away = at.distanceTo(camera.position), toward = at.clone().sub(camera.position).divideScalar(away || 1);
    // A big robot up close fills more than a few degrees, so widen the cone with its size.
    const pointed = away < FAR && toward.dot(forward) > Math.min(POINT, Math.cos(Math.atan((e.tall * 0.4) / away)));
    // The cloak would be useless if its line stayed.
    const wanted = e.presence === 1 && e.state !== "dying" && e.cloaked < 0.5 && (this.since < LINGER || pointed || (share < 1 && away < NEAR));
    this.shown += ((wanted ? 1 : 0) - this.shown) * (1 - Math.exp(-(wanted ? 25 : 8) * dt));
    this.mesh.visible = this.shown > 0.02;
    if (!this.mesh.visible) return;

    const tall = 2 * Math.tan((camera.fov * Math.PI) / 360) * away;
    const half = Math.max(0.35 + e.halfWidth * 0.35, (MIN_SIZE * tall) / 2);
    at.y = e.pos.y + e.lift + e.tall + 0.14 + half * 0.1;
    this.mesh.scale.setScalar(half);
    this.mesh.quaternion.copy(camera.quaternion);
    u.share.value = share;
    u.trace.value = this.trace;
    u.shown.value = this.shown;
  }
}

export class EnemyHealth {
  private lines = new Map<Enemy, Line>();
  private scene: THREE.Scene;

  /** Shared by all lines. */
  readonly red = new THREE.Color();

  constructor(scene: THREE.Scene) { this.scene = scene; }

  /** `boss` has its own bar on the screen. */
  update(enemies: Enemy[], boss: Enemy | null, camera: THREE.PerspectiveCamera, dt: number) {
    const forward = camera.getWorldDirection(new THREE.Vector3());
    for (const e of enemies) {
      if (e === boss) continue;
      let line = this.lines.get(e);
      if (!line) {
        this.lines.set(e, (line = new Line(e, this.red)));
        this.scene.add(line.mesh);
      }
      line.update(e, camera, forward, dt);
    }
    for (const [e, line] of this.lines) if (e === boss || !enemies.includes(e)) this.drop(e, line);
  }

  reset() { for (const [e, line] of this.lines) this.drop(e, line); }

  private drop(e: Enemy, line: Line) {
    this.scene.remove(line.mesh);
    line.mesh.material.dispose();
    this.lines.delete(e);
  }
}
