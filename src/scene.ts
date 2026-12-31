import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { VIEW } from "./config.ts";
import { buildTrees, Grass } from "./foliage.ts";
import type { Game } from "./game.ts";
import { terrainFaces } from "./terrain.ts";
import type { Block, Deck, GameMap, Gate, Role, Shape, Terrain } from "./map.ts";
import type { Palette } from "./palettes.ts";
import { Sky, SUN } from "./sky.ts";

const TILE = 4; // metres covered by one panel texture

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

/** Box whose texture repeats by world size, so panels line up on every surface. */
function worldBox(w: number, h: number, d: number, x: number, y: number, z: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    uv.setXY(i, (nx > 0.5 ? p.getZ(i) : p.getX(i)) / TILE, (ny > 0.5 ? p.getZ(i) : p.getY(i)) / TILE);
  }
  return g;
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

/** The ground in two pieces: moss where it is nearly level, and bare rock. */
function terrainGeometry(terrain: Terrain, platforms: Deck[]): Record<"leafA" | "deep", THREE.BufferGeometry> {
  const points = { leafA: [] as number[], deep: [] as number[] };
  const normal = new THREE.Vector3(), side = new THREE.Vector3();
  const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    normal.subVectors(b, a).cross(side.subVectors(c, a)).normalize();
    const level = normal.y > 0.8 && (a.y + b.y + c.y) / 3 > -3;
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

const FLAT = { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 };

interface GateView { mesh: THREE.Mesh; gate: Gate; shown: number }

/** Everything that stands in a map, without the sky, the sun or a camera. */
export class MapModel {
  readonly root = new THREE.Group();
  private materials = {} as Record<Role, THREE.MeshStandardMaterial>;
  private seams = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.2 });
  /** Dark edges that keep bright green pipes and rails readable on pale walls. */
  private outlines = new THREE.LineBasicMaterial();
  private chevrons = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, ...FLAT });
  private sign: THREE.CanvasTexture;
  private energy = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
  /** Lies flat on a floor. The offset keeps it in front of that floor from far away, where the two would flicker. */
  private soil = new THREE.MeshStandardMaterial({ roughness: 1, ...FLAT });
  private door = new THREE.MeshBasicMaterial();
  private gates: GateView[] = [];
  private machines: { wheel: THREE.Group; speed: number }[] = [];
  private grass: Grass;

  constructor(map: GameMap) {
    this.grass = new Grass(map.grass);
    this.buildBlocks(map);
    this.buildMachines(map);
    this.buildGates(map);
    this.buildArrows(map);
    this.sign = this.buildSign(map);
    this.root.add(this.grass.group);
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.panel.dispose();
    this.sign.dispose();
  }

  private panel = panelTexture();
  private material = (role: Role) => (this.materials[role] ??= new THREE.MeshStandardMaterial(
    role === "glass"
      ? { emissiveIntensity: 0.25, transparent: true, opacity: 0.22, depthWrite: false, roughness: 1, side: THREE.DoubleSide }
      : { map: role === "base" || role === "mid" || role === "deep" ? this.panel : null, roughness: 1 },
  ));

  /** Stone without panel lines. It shares its colour with the blocks. */
  private smooth = {} as Partial<Record<Role, THREE.MeshStandardMaterial>>;
  private shapeMaterial = (role: Role) => (role === "base" || role === "mid" || role === "deep"
    ? (this.smooth[role] ??= new THREE.MeshStandardMaterial({ roughness: 1 })) : this.material(role));
  private clearGlass = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.14, depthWrite: false });
  private solidGlass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, depthWrite: false, roughness: 1 });
  /** Cover is made of glass only in the crown. */
  private coverGlass = (role: Role) => (role === "glass" ? this.solidGlass : this.material(role));

  private buildBlocks(map: GameMap) {
    for (const mesh of buildTrees(map.trees, this.material)) this.root.add(mesh);
    // Blocks of one colour are drawn together. Tree trunks are drawn by the trees.
    const groups = new Map<string, Block[]>();
    for (const b of map.blocks) {
      if (b.id === "trunk" || b.hidden) continue;
      // The glass you look through is clearer than the glass you hide behind.
      const clear = b.role === "glass" && (b.id === "crown" || b.id === "roof"), hide = b.role === "glass" && (b.id === "cover" || b.id === "glassPillar");
      const key = `${b.role} ${clear} ${hide}`;
      groups.set(key, [...(groups.get(key) ?? []), b]);
    }
    const seams: THREE.BufferGeometry[] = [], outlines: THREE.BufferGeometry[] = [];
    for (const list of groups.values()) {
      const { role, id } = list[0], shapes = list.map((b) => worldBox(b.w, b.h, b.d, b.x, b.y, b.z));
      const mesh = new THREE.Mesh(mergeGeometries(shapes), id === "crown" || id === "roof" ? this.clearGlass : id === "cover" || id === "glassPillar" ? this.coverGlass(role) : this.material(role));
      mesh.castShadow = role !== "glass";
      mesh.receiveShadow = role !== "glass";
      this.root.add(mesh);
      (role === "green" || (role === "glass" && (id === "cover" || id === "glassPillar")) ? outlines : seams).push(...shapes.map((g) => new THREE.EdgesGeometry(g)));
    }
    const shapes = new Map<Role, THREE.BufferGeometry[]>();
    for (const s of map.shapes ?? []) {
      const g = shapeGeometry(s);
      shapes.set(s.role, [...(shapes.get(s.role) ?? []), g]);
      seams.push(new THREE.EdgesGeometry(g, 20));
    }
    for (const [role, list] of shapes) {
      const mesh = new THREE.Mesh(mergeGeometries(list), this.shapeMaterial(role));
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
    }
    if (map.terrain) for (const [role, g] of Object.entries(terrainGeometry(map.terrain, map.platforms))) {
      const mesh = new THREE.Mesh(g, this.shapeMaterial(role as Role));
      mesh.receiveShadow = true;
      this.root.add(mesh);
    }
    // Soil under the grass, so the gaps between tufts are green too.
    const soil = map.grass.map((b) => new THREE.PlaneGeometry(b.w, b.d).rotateX(-Math.PI / 2).translate(b.x, b.y + 0.012, b.z));
    if (soil.length) {
      const ground = new THREE.Mesh(mergeGeometries(soil), this.soil);
      ground.receiveShadow = true;
      this.root.add(ground);
    }
    for (const [lines, material] of [[seams, this.seams], [outlines, this.outlines]] as const) if (lines.length) this.root.add(new THREE.LineSegments(mergeGeometries(lines), material));
  }

  private buildMachines(map: GameMap) {
    for (const m of map.machines ?? []) {
      const frame = new THREE.Group(), wheel = new THREE.Group(), byRole = new Map<Role, THREE.BufferGeometry[]>(), edges: THREE.BufferGeometry[] = [];
      for (const part of m.parts) {
        const g = shapeGeometry(part);
        byRole.set(part.role, [...(byRole.get(part.role) ?? []), g]);
        edges.push(new THREE.EdgesGeometry(g, 20));
      }
      for (const [role, list] of byRole) {
        const mesh = new THREE.Mesh(mergeGeometries(list), this.shapeMaterial(role));
        mesh.castShadow = mesh.receiveShadow = true;
        wheel.add(mesh);
      }
      wheel.add(new THREE.LineSegments(mergeGeometries(edges), this.seams));
      frame.position.set(m.x, m.y, m.z);
      frame.rotation.set(...(m.rot.map((d) => (d * Math.PI) / 180) as [number, number, number]));
      frame.add(wheel);
      this.root.add(frame);
      this.machines.push({ wheel, speed: (m.speed * Math.PI) / 180 });
    }
  }

  /** A door is one solid green panel. An energy shield is see-through. */
  private buildGates(map: GameMap) {
    for (const gate of map.gates) {
      const energy = gate.kind === "energyShield";
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(gate.w, gate.h, gate.d), energy ? this.energy : this.door);
      mesh.position.set(gate.x, gate.y, gate.z);
      mesh.castShadow = !energy;
      this.root.add(mesh);
      this.gates.push({ mesh, gate, shown: 1 });
    }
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
    map.platforms.forEach((d, i) => {
      const next = map.platforms[i + 1], exit = map.exits?.[d.id];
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

  applyPalette(p: Palette) {
    for (const [role, m] of Object.entries(this.materials)) m.color.set(p.roles[role as Role]);
    for (const [role, m] of Object.entries(this.smooth)) m.color.set(p.roles[role as Role]);
    this.materials.glass?.emissive.set(p.roles.glass);
    this.clearGlass.color.set(p.roles.glass);
    this.solidGlass.color.set(p.roles.glass);
    this.grass.applyPalette(p);
    this.seams.color.set(p.ink);
    this.outlines.color.set(p.ink);
    this.chevrons.color.set(p.accent);
    this.door.color.set(p.roles.door);
    this.soil.color.set(p.roles.leafA);
    this.energy.color.set(p.mint);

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

  /** Doors slide and shields fade over a moment after the rules open or close them. */
  update(game: Game, dt: number) {
    for (const g of this.gates) {
      const to = game.isClosed(g.gate.id) ? 1 : 0;
      g.shown += Math.max(-dt / 0.35, Math.min(dt / 0.35, to - g.shown));
      g.mesh.visible = g.shown > 0.01;
      g.mesh.scale.y = Math.max(0.01, g.shown);
      g.mesh.position.y = g.gate.y - (g.gate.h / 2) * (1 - g.shown);
    }
  }

  animate(time: number, eye: THREE.Vector3) {
    for (const m of this.machines) m.wheel.rotation.y = time * m.speed;
    this.grass.update(time, eye);
    this.energy.opacity = 0.4 + 0.1 * Math.sin(time * 3);
  }
}

/** The world as the player sees it. */
export class MapView {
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

  constructor(canvas: HTMLCanvasElement, map: GameMap) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.scene.fog = this.fog;
    this.camera.rotation.order = "YXZ";

    this.model = new MapModel(map);
    this.scene.add(this.model.root);
    this.buildLights();

    this.resize();
    addEventListener("resize", () => this.resize());
  }

  private buildLights() {
    // Balanced so a surface facing the sun shows its palette colour almost unchanged.
    this.scene.add(new THREE.HemisphereLight("#f4ffff", "#cfe0dd", 1.75));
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

  applyPalette(p: Palette) {
    this.fog.color.set(p.fog);
    this.scene.background = this.sky.paint(this.renderer, p);
    this.model.applyPalette(p);
    this.palette = p;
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

  update(game: Game, dt: number) { this.model.update(game, dt); }

  /** Shows another map, or this one after a change in the editor. */
  show(map: GameMap) {
    this.model.dispose();
    this.model = new MapModel(map);
    this.scene.add(this.model.root);
    if (this.palette) this.model.applyPalette(this.palette);
  }

  render(time: number) {
    this.model.animate(time, this.camera.position);
    this.moveSun();
    this.renderer.render(this.scene, this.camera);
  }
}
