import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { VIEW } from "./config.ts";
import { Grass } from "./foliage.ts";
import type { LaserTower } from "./laserTower.ts";
import type { Game } from "./game.ts";
import { terrainFaces, terrainHeight } from "./terrain.ts";
import type { Block, Deck, GameMap, Light, Role, Shape, Terrain } from "./map.ts";
import { FLAT, MapLook, panelled } from "./mapLook.ts";
import { ObjectsView } from "./objectView.ts";
import { themeOf, type Palette } from "./palettes.ts";
import { hexRoom } from "./hexRoom.ts";
import { ShelfBots } from "./shelfBots.ts";
import type { ShelfCrew } from "./shelfCrew.ts";
import { SnowView } from "./snowView.ts";
import { signs } from "./signs.ts";
import { Sky, SUN } from "./sky.ts";

/** Box whose texture repeats by world size, so panels line up on every surface. */
function worldBox(w: number, h: number, d: number, x: number, y: number, z: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return panelled(g);
}

// Everything below the map sinks into the clouds, so no tower shows its foot.
const chunk = THREE.ShaderChunk;
chunk.fog_pars_vertex = chunk.fog_pars_vertex.replace("#ifdef USE_FOG", "#ifdef USE_FOG\n\tvarying float vFogHeight;");
chunk.fog_vertex = chunk.fog_vertex.replace("#ifdef USE_FOG", "#ifdef USE_FOG\n\tvFogHeight = (modelMatrix * vec4(position, 1.0)).y;");
chunk.fog_pars_fragment = chunk.fog_pars_fragment.replace("#ifdef USE_FOG", "#ifdef USE_FOG\n\tvarying float vFogHeight;");
chunk.fog_fragment = chunk.fog_fragment.replace("gl_FragColor.rgb = mix(", "fogFactor = max(fogFactor, 1.0 - smoothstep(-95.0, -22.0, vFogHeight));\n\tgl_FragColor.rgb = mix(");

/** Flat-shaded geometry for a decoration, in place. */
function shapeGeometry(s: Shape): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  if (s.kind === "frustum") {
    g = new THREE.BoxGeometry(1, s.h, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [w, d] = p.getY(i) > 0 ? s.top : s.bottom;
      p.setXYZ(i, p.getX(i) * w, p.getY(i), p.getZ(i) * d);
    }
  } else if (s.kind === "prism") g = new THREE.CylinderGeometry(s.rTop, s.rBottom, s.h, s.sides);
  else if (s.kind === "ring") g = new THREE.TorusGeometry(s.R, s.tube, 4, s.segments).rotateX(Math.PI / 2);
  else g = new THREE.OctahedronGeometry(1).scale(s.size[0] / 2, s.size[1] / 2, s.size[2] / 2);
  if (g.index) g = g.toNonIndexed();
  const [x, y, z] = (s.rot ?? [0, 0, 0]).map((a) => (a * Math.PI) / 180);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z)).setPosition(s.x, s.y, s.z));
  g.computeVertexNormals();
  return g;
}

/** The ground in two pieces: level ground/crests and steeper slopes. */
function terrainGeometry(terrain: Terrain, platforms: Deck[]): Record<"leafA" | "deep", THREE.BufferGeometry> {
  const points = { leafA: [] as number[], deep: [] as number[] };
  const normal = new THREE.Vector3(), side = new THREE.Vector3();
  const flat = terrain.solid ? 0.94 : 0.8;
  const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    normal.subVectors(b, a).cross(side.subVectors(c, a)).normalize();
    const level = normal.y > flat && (terrain.solid || (a.y + b.y + c.y) / 3 > -3);
    points[level ? "leafA" : "deep"].push(...a, ...b, ...c);
  };
  for (const f of terrainFaces(terrain, platforms)) face(...(f.map((p) => new THREE.Vector3(...p)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]));
  const build = (list: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(list, 3));
    g.computeVertexNormals();
    g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((list.length / 3) * 2), 2));
    return g;
  };
  return { leafA: build(points.leafA), deep: build(points.deep) };
}

/** Half the width of the area around you that has shadows, and the size of the shadow picture. */
const SHADE = 50, SHADE_PIXELS = 3072;

/** Light from everywhere. */
const FILL = { above: "#f4ffff", below: "#cfe0dd" };

/** Everything that stands in a map, without the sky, the sun or a camera. */
export class MapModel {
  readonly root = new THREE.Group();
  private look = new MapLook();
  private light: Light;
  private terrainMat: Partial<Record<"ground" | "rock", THREE.MeshStandardMaterial>> = {};
  private chevrons = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, ...FLAT });
  private sign: THREE.CanvasTexture;
  private signs: ReturnType<typeof signs>;
  /** How far each door, shield, or destructible object is open, from 0 to 1. */
  private opened = new Map<string, { seconds: number; much: number; target?: boolean }>();
  private objects: ObjectsView;
  private grass: Grass;
  private bots: ShelfBots | null = null;

  constructor(map: GameMap) {
    this.light = map.light ?? {};
    const ground = map.terrain?.solid ? (x: number, z: number) => terrainHeight(map.terrain!, x, z) : undefined;
    this.grass = new Grass(map.grass, ground);
    this.buildBlocks(map);
    this.objects = new ObjectsView(map.objects, this.look);
    for (const o of map.objects) if (o.object.gate || o.object.file.clips?.open) this.opened.set(o.name, { seconds: o.object.opening || 0.5, much: 0, target: !o.object.gate });
    this.buildArrows(map);
    this.sign = this.buildSign(map);
    this.signs = signs(map);
    if (this.signs) this.root.add(this.signs);
    this.root.add(this.objects.root, this.grass.group);
    if (map.hexRoom) this.root.add(hexRoom(map.hexRoom));
    if (map.shelves) this.root.add((this.bots = new ShelfBots(map.shelves)).root);
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.look.dispose();
    this.sign.dispose();
    this.signs?.material.map?.dispose();
  }

  private buildBlocks(map: GameMap) {
    const { look } = this;
    // Blocks of one colour are drawn together.
    const groups = new Map<string, Block[]>();
    for (const b of map.blocks) {
      if (b.hidden) continue;
      // The glass you look through is clearer than the glass you hide behind.
      const clear = b.role === "glass" && (b.id === "crown" || b.id === "roof"), hide = b.role === "glass" && (b.id === "cover" || b.id === "glassPillar");
      const key = `${b.role} ${clear} ${hide} ${!!b.open} ${b.color}`;
      groups.set(key, [...(groups.get(key) ?? []), b]);
    }
    const seams: THREE.BufferGeometry[] = [], outlines: THREE.BufferGeometry[] = [];
    for (const list of groups.values()) {
      const { role, id, color } = list[0], shapes = list.map((b) => worldBox(b.w, b.h, b.d, b.x, b.y, b.z));
      const mesh = new THREE.Mesh(mergeGeometries(shapes), id === "crown" || id === "roof" ? look.clearGlass : role === "glass" && (id === "cover" || id === "glassPillar") ? look.thickGlass : color ? look.painting(color) : look.material(role));
      mesh.castShadow = role !== "glass" && !list[0].open;
      mesh.receiveShadow = role !== "glass";
      this.root.add(mesh);
      (role === "green" || (role === "glass" && (id === "cover" || id === "glassPillar")) ? outlines : seams).push(...shapes.map((g) => new THREE.EdgesGeometry(g)));
    }
    const shapes = new Map<string, { of: Shape; list: THREE.BufferGeometry[] }>();
    for (const s of map.shapes ?? []) {
      const g = shapeGeometry(s);
      const key = `${s.role} ${s.color} ${!!s.glow} ${!!s.open}`, kin = shapes.get(key);
      if (kin) kin.list.push(g); else shapes.set(key, { of: s, list: [g] });
      if (!s.glow) seams.push(new THREE.EdgesGeometry(g, 20));
    }
    for (const { of: { role, color, glow, open }, list } of shapes.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(list), glow ? new THREE.MeshBasicMaterial({ color, fog: false }) : color ? new THREE.MeshStandardMaterial({ color, roughness: 1 }) : look.smooth(role));
      mesh.castShadow = !glow && !open;
      mesh.receiveShadow = !glow;
      this.root.add(mesh);
    }
    if (map.terrain) for (const [role, g] of Object.entries(terrainGeometry(map.terrain, map.platforms))) {
      const kind = role === "leafA" ? "ground" : "rock";
      const custom = this.light[kind];
      const mat = custom ? (this.terrainMat[kind] = new THREE.MeshStandardMaterial({ color: custom, roughness: 1 })) : look.smooth(role as Role);
      const mesh = new THREE.Mesh(g, mat);
      mesh.receiveShadow = true;
      this.root.add(mesh);
    }
    // Soil under flat grass beds, so the gaps between tufts are green too (sloped solid terrain already provides soil).
    const soil = map.terrain?.solid ? [] : map.grass.map((b) => new THREE.PlaneGeometry(b.w, b.d).rotateX(-Math.PI / 2).rotateY(b.turn ?? 0).translate(b.x, b.y + 0.012, b.z));
    if (soil.length) {
      const ground = new THREE.Mesh(mergeGeometries(soil), look.soil);
      ground.receiveShadow = true;
      this.root.add(ground);
    }
    for (const [lines, material] of [[seams, look.seams], [outlines, look.outlines]] as const) if (lines.length) this.root.add(new THREE.LineSegments(mergeGeometries(lines), material));
  }

  /** An arrow on every platform that points to the next one, and arrows at the way out of each deck. */
  private buildArrows(map: GameMap) {
    const s = new THREE.Shape();
    s.moveTo(-0.8, 0); s.lineTo(0, 0.8); s.lineTo(0.8, 0);
    s.lineTo(0.8, -0.3); s.lineTo(0, 0.5); s.lineTo(-0.8, -0.3);
    const shapes: THREE.BufferGeometry[] = [];
    const arrow = (x: number, y: number, z: number, dx: number, dz: number) => {
      const g = new THREE.ShapeGeometry(s);
      g.rotateX(-Math.PI / 2);
      g.rotateY(Math.atan2(-dx, -dz));
      shapes.push(g.translate(x, y + 0.02, z));
    };
    const middle = (d: Deck) => [(d.x0 + d.x1) / 2, (d.z0 + d.z1) / 2];
    const decks = map.platforms.filter((d) => !d.quiet);
    decks.forEach((d, i) => {
      const next = decks[i + 1], exit = map.exits?.[d.id];
      if (exit) {
        const [x, z, dx, dz] = exit;
        for (let n = 0; n < 3; n++) arrow(x - dx * n * 1.1, d.top, z - dz * n * 1.1, dx, dz);
      } else if (next) {
        const [x, z] = middle(d);
        const [nx, nz] = map.areas.some((a) => a.id === next.id) ? [map.checkpoints.find((c) => c.id === next.id)!].map((c) => [c.x, c.z])[0] : middle(next);
        arrow(x, d.top, z, nx - x, nz - z);
      }
    });
    if (shapes.length) this.root.add(new THREE.Mesh(mergeGeometries(shapes), this.chevrons));
  }

  private buildSign({ sign }: GameMap) {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 256;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    if (!sign) return t;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 3.5),
      new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }),
    );
    m.position.set(sign.x, sign.y, sign.z);
    m.scale.setScalar(sign.scale);
    m.rotation.y = sign.turn;
    this.root.add(m);
    return t;
  }

  /** The small robots on the shelves are those of the game, and no longer only for show. */
  carriers(crew: ShelfCrew) { if (this.bots) this.bots.crew = crew; }

  applyPalette(theme: Palette) {
    const p = themeOf(theme, this.light.accent);
    this.look.paint(p);
    this.grass.applyPalette(p);
    this.chevrons.color.set(p.accent);
    for (const kind of ["ground", "rock"] as const) {
      const m = this.terrainMat[kind], hex = this.light[kind];
      if (!m || !hex) continue;
      m.color.set(hex);
      if (p.sky.stars) m.color.lerp(new THREE.Color(p.ink), 0.72);
    }

    const s = (this.sign.image as HTMLCanvasElement).getContext("2d")!;
    s.clearRect(0, 0, 1024, 256);
    s.font = `300 190px "Inter", "Segoe UI", system-ui, sans-serif`;
    s.letterSpacing = "18px";
    s.textAlign = "center";
    s.textBaseline = "middle";
    s.fillStyle = p.signage;
    s.fillText("elysium", 512, 120);
    this.sign.needsUpdate = true;
  }

  /** Doors open and close over a moment after the rules say so, and destroyed targets play their open animation. */
  update(isClosed: (gate: string) => boolean, dt: number, isBroken?: (name: string) => boolean | number) {
    for (const [name, g] of this.opened) {
      // Some targets come apart in steps.
      const goal = g.target ? Number(isBroken?.(name) ?? 0) : isClosed(name) ? 0 : 1, pace = dt / g.seconds;
      g.much += Math.max(-pace, Math.min(pace, goal - g.much));
    }
  }
  /** Opens one this far, from 0 to 1. For the editor. */
  open(name: string, much: number) { this.opened.get(name)!.much = much; }

  /** From the gun of the solar tower its own light and turret are not drawn, since you look out from the middle of them. */
  inTower(on: boolean) { this.objects.show("solarTower", ["blaze", "turret", "turretGun", "turretBarrels"], !on); }
  /** Turns the gun of the tower. Its eye is red while it hunts you, flares when it has you, and is calm once it is yours. */
  tower({ turret, hostile, controlling }: LaserTower) {
    this.objects.aims.solarTower = turret.aims;
    this.objects.show("solarTower", ["eyeHostile"], hostile);
    this.objects.show("solarTower", ["eyeFlare"], hostile && (turret.state === "lock" || turret.state === "burst"));
    this.objects.show("solarTower", ["eyeCalm"], !hostile && !controlling);
  }

  animate(time: number, eye: THREE.Vector3, played = time) {
    this.objects.update(time, eye, (name) => this.opened.get(name)?.much ?? 0, played);
    this.grass.update(time, eye);
    this.bots?.update(played, eye);
    this.look.water.animate(time);
    this.look.energy.opacity = 0.4 + 0.1 * Math.sin(time * 3);
  }
}

/** The world as the player sees it. */
export class MapView {
  private snow: SnowView | null = null;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(VIEW.fov, 1, 0.1, 900);
  readonly scene = new THREE.Scene();
  /** Vertical angle in degrees, before any effect. */
  fov = VIEW.fov;
  private model: MapModel;
  private palette: Palette | null = null;
  private sun = new THREE.DirectionalLight("#ecfffb", 1.9);
  private fog = new THREE.Fog("#fff", 80, 640);
  private sky = new Sky();
  private ambient = new THREE.HemisphereLight(FILL.above, FILL.below, 1.75);
  private light: Light;

  constructor(canvas: HTMLCanvasElement, map: GameMap) {
    this.light = map.light ?? {};
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.scene.fog = this.fog;
    this.camera.rotation.order = "YXZ";

    this.model = new MapModel(map);
    this.scene.add(this.model.root);
    this.setSnow(map);
    this.buildLights();

    this.resize();
    addEventListener("resize", this.resized);
  }
  private resized = () => this.resize();

  /** Gives the graphics card back what this took, for a view that isn't the only one. */
  dispose() {
    removeEventListener("resize", this.resized);
    this.model.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private setSnow(map: GameMap) {
    this.snow?.dispose();
    this.snow = map.snow ? new SnowView(this.scene, map.snow) : null;
  }

  private buildLights() {
    // Balanced so a surface facing the sun shows its palette colour almost unchanged.
    this.scene.add(this.ambient);
    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADE_PIXELS, SHADE_PIXELS);
    Object.assign(sun.shadow.camera, { left: -SHADE, right: SHADE, top: SHADE, bottom: -SHADE, near: 1, far: 220 });
    sun.shadow.normalBias = 0.06;
    this.scene.add(sun, sun.target);
  }

  /** Shadows follow the camera, in whole pixels so that still edges don't crawl. */
  private moveSun() {
    const { sun, camera } = this, pixel = (2 * SHADE) / SHADE_PIXELS;
    const across = new THREE.Vector3(0, 1, 0).cross(SUN).normalize(), up = SUN.clone().cross(across);
    const snap = (axis: THREE.Vector3) => Math.round(camera.position.dot(axis) / pixel) * pixel;
    sun.target.position.copy(across.multiplyScalar(snap(across))).addScaledVector(up, snap(up)).addScaledVector(SUN, camera.position.dot(SUN));
    sun.position.copy(sun.target.position).addScaledVector(SUN, 120);
  }

  /** Darker inside a cave, over the last few metres to it. */
  private dim() {
    const { ambient = 1.75, cave } = this.light, { x, z } = this.camera.position;
    if (!cave || this.palette?.sky.stars) return;
    const out = Math.hypot(Math.max(cave.x0 - x, 0, x - cave.x1), Math.max(cave.z0 - z, 0, z - cave.z1)), k = Math.min(1, out / 8);
    this.ambient.intensity = cave.ambient + (ambient - cave.ambient) * k;
  }

  /** Light and haze of the room you are in, over the last few metres to it. */
  private enterRooms() {
    const { rooms, sun = "#ecfffb", power = 1.9, ambient = 1.75, haze = this.palette?.fog ?? "#fff", clear = 80, far = 640 } = this.light, { x, z } = this.camera.position;
    if (!rooms || this.palette?.sky.stars) return;
    this.sun.color.set(sun);
    this.fog.color.set(haze);
    Object.assign(this.fog, { near: clear, far });
    this.sun.intensity = power;
    this.ambient.intensity = ambient;
    this.ambient.color.set(FILL.above);
    this.ambient.groundColor.set(FILL.below);
    for (const r of rooms) {
      const k = 1 - Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1)) / 8;
      if (k <= 0) continue;
      const mix = (from: number, to: number) => from + (to - from) * k;
      if (r.sun) this.sun.color.lerp(new THREE.Color(r.sun), k);
      if (r.fill) { this.ambient.color.lerp(new THREE.Color(r.fill), k); this.ambient.groundColor.lerp(new THREE.Color(r.fill), k); }
      if (r.haze) this.fog.color.lerp(new THREE.Color(r.haze), k);
      this.sun.intensity = mix(this.sun.intensity, r.power ?? power);
      this.ambient.intensity = mix(this.ambient.intensity, r.ambient ?? ambient);
      this.fog.near = mix(this.fog.near, r.clear ?? clear);
      this.fog.far = mix(this.fog.far, r.far ?? far);
    }
  }

  applyPalette(p: Palette) {
    this.palette = p;
    // A sunny map is still dark at night.
    const { sun = "#ecfffb", power = 1.9, ambient = 1.75, sky = p.skyTop, haze = p.fog, clear = 80, far = 640, mountain = p.sky.mountain, overcast }: Light = p.sky.stars ? {} : this.light;
    this.sun.color.set(sun);
    this.sun.intensity = power;
    this.ambient.intensity = ambient;
    this.fog.color.set(haze);
    this.fog.near = clear;
    this.fog.far = far;
    this.scene.background = this.sky.paint(this.renderer, { ...p, skyTop: sky, fog: haze, sky: { ...p.sky, mountain, ...(overcast && { cloud: haze, shade: sky, sun: haze, moon: sky }) } });
    this.model.applyPalette(p);
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** 0 at rest, 1 in a dash. */
  setRush(k: number, zoom = 1) {
    const wide = this.fov + 9 * k, fov = (2 * Math.atan(Math.tan((wide * Math.PI) / 360) / zoom) * 180) / Math.PI;
    if (Math.abs(fov - this.camera.fov) < 0.01) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  update(game: Game, dt: number) {
    this.model.update((id) => game.isClosed(id), dt, (id) => game.laser.isBroken(id) || game.racks.gone(id));
    this.model.carriers(game.racks.crew);
    this.model.inTower(game.laser.controlling);
    this.model.tower(game.laser);
  }

  /** Shows another map, or this one after a change in the editor. */
  show(map: GameMap) {
    this.model.dispose();
    this.model = new MapModel(map);
    this.scene.add(this.model.root);
    this.light = map.light ?? {};
    this.setSnow(map);
    if (this.palette) this.applyPalette(this.palette);
  }

  /** `played` is the time of the game, which stands still in a menu. */
  render(time: number, played = time) {
    this.model.animate(time, this.camera.position, played);
    this.dim();
    this.enterRooms();
    this.snow?.update(time, this.camera);
    this.moveSun();
    this.renderer.render(this.scene, this.camera);
  }
}
