import * as THREE from "three";
import { FORMATIONS } from "../../src/formations.ts";
import { readMap, type Block, type Formation, type Shape } from "../../src/map.ts";
import { MapModel } from "../../src/scene.ts";
import { app, keyOf, Tab, type Group } from "../app.ts";
import { button } from "../dom.ts";
import { PALETTE } from "../hands.ts";
import { addTo, point, vec } from "../parts.ts";
import { newShape } from "../shapes.ts";
import type { Item } from "../stage.ts";
import { get, idOf, store, type Op } from "../store.ts";

const DEG = 180 / Math.PI, round = (v: number, k = 1000) => Math.round(v * k) / k + 0;
const clear = new THREE.MeshBasicMaterial({ visible: false }), cube = new THREE.BoxGeometry(1, 1, 1);
type Grown = THREE.Vector3;

/** How big a shape is before it is turned, for picking it. */
const sizeOf = (p: Shape): [number, number, number] => p.kind === "frustum" ? [Math.max(p.bottom[0], p.top[0]), p.h, Math.max(p.bottom[1], p.top[1])] : p.kind === "prism" ? [2 * Math.max(p.rBottom, p.rTop), p.h, 2 * Math.max(p.rBottom, p.rTop)] : p.kind === "ring" ? [2 * (p.R + p.tube), 2 * p.tube, 2 * (p.R + p.tube)] : p.size;

/** The map as the game builds it. What can be moved lies over it as invisible boxes, and the map is built again after each change. */
export class Maps extends Tab {
  readonly kind = "maps";
  readonly label = "Maps";
  override skip = ["blocks", "shapes", "trees", "grass", "formations", "machines", "gates", "platforms", "checkpoints", "areas", "climbDrones"];
  private model: MapModel | null = null;
  private places = false;

  open(stay: boolean) {
    this.leave();
    const file = store.files[app.path], map = readMap(structuredClone(file)), root = new THREE.Group(), items: Item[] = [];
    const model = this.model = new MapModel(map);
    model.applyPalette(PALETTE);
    root.add(model.root);
    const box = (at: (string | number)[], pos: [number, number, number], size: [number, number, number], write: (pos: number[], grown: Grown, rot: THREE.Euler) => Op[], can: Item["can"] = { translate: true, scale: true }, rot?: number[]) => {
      const key = keyOf(at), object = new THREE.Mesh(cube, clear);
      if (app.hidden.has(key)) return;
      object.position.set(...pos);
      object.scale.set(...(size.map((v) => Math.max(0.02, v)) as [number, number, number]));
      if (rot) object.rotation.set(rot[0] / DEG, rot[1] / DEG, rot[2] / DEG);
      root.add(object);
      items.push({ key, object, can, write: (now, grown) => write(vec(now.pos).map((v) => round(v)), grown, now.rot) });
    };
    const xyz = (at: (string | number)[], [x, y, z]: number[]): Op[] => [[[...at, "x"], x], [[...at, "y"], y], [[...at, "z"], z]];
    const turned = (at: (string | number)[], rot: THREE.Euler, was?: number[]): Op[] => { const now = [rot.x, rot.y, rot.z].map((v) => round(v * DEG, 100)), old = was ?? [0, 0, 0]; return new THREE.Quaternion().setFromEuler(rot).angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(old[0] / DEG, old[1] / DEG, old[2] / DEG))) > 1e-4 ? [[[...at, "rot"], now]] : []; };
    for (const list of ["blocks", "gates"] as const) (file[list] as Block[]).forEach((b, i) => box([list, i], [b.x, b.y, b.z], [b.w, b.h, b.d], (p, k) => [...xyz([list, i], p), ...(k.x !== 1 || k.y !== 1 || k.z !== 1 ? [[[list, i, "w"], round(b.w * k.x)], [[list, i, "h"], round(b.h * k.y)], [[list, i, "d"], round(b.d * k.z)]] as Op[] : [])]));
    (file.shapes ?? []).forEach((p: Shape, i: number) => { const at = ["shapes", i]; box(at, [p.x, p.y, p.z], sizeOf(p), (pos, k, rot) => {
      const ops = [...xyz(at, pos), ...turned(at, rot, p.rot)], both = (k.x + k.z) / 2;
      if (k.x === 1 && k.y === 1 && k.z === 1) return ops;
      if (p.kind === "frustum") ops.push([[...at, "h"], round(p.h * k.y)], [[...at, "bottom"], [round(p.bottom[0] * k.x), round(p.bottom[1] * k.z)]], [[...at, "top"], [round(p.top[0] * k.x), round(p.top[1] * k.z)]]);
      else if (p.kind === "prism") ops.push([[...at, "h"], round(p.h * k.y)], [[...at, "rBottom"], round(p.rBottom * both)], [[...at, "rTop"], round(p.rTop * both)]);
      else if (p.kind === "ring") ops.push([[...at, "R"], round(p.R * both)], [[...at, "tube"], round(p.tube * k.y)]);
      else ops.push([[...at, "size"], [round(p.size[0] * k.x), round(p.size[1] * k.y), round(p.size[2] * k.z)]]);
      return ops;
    }, { translate: true, rotate: true, scale: true }, p.rot ?? [0, 0, 0]); });
    file.trees.forEach((t: any, i: number) => { const wide = t.crownWidth ?? t.height * 0.6; box(["trees", i], [t.x, t.y + t.height / 2, t.z], [wide, t.height, wide], ([x, y, z], k) => {
      const height = round(t.height * k.y), ops = xyz(["trees", i], [x, round(y - (t.height * k.y) / 2), z]);
      if (k.y !== 1) { ops.push([["trees", i, "height"], height]); if (t.trunk) ops.push([["trees", i, "trunk"], round(t.trunk * k.y)]); }
      if (k.x !== 1 || k.z !== 1) ops.push([["trees", i, "crownWidth"], round((wide * (k.x + k.z)) / 2)]);
      return ops;
    }); });
    (file.formations ?? []).forEach((f: Formation, i: number) => {
      const b = new THREE.Box3(), s = f.scale;
      for (const [x, y, z, w, h, d] of FORMATIONS[f.preset]) b.union(new THREE.Box3(new THREE.Vector3((x - w / 2) * s[0], (y - h / 2) * s[1], (z - d / 2) * s[2]), new THREE.Vector3((x + w / 2) * s[0], (y + h / 2) * s[1], (z + d / 2) * s[2])));
      const mid = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3());
      box(["formations", i], [f.x + mid.x, f.y + mid.y, f.z + mid.z], [size.x, size.y, size.z], ([x, y, z], k) => [...xyz(["formations", i], [round(x - mid.x * k.x), round(y - mid.y * k.y), round(z - mid.z * k.z)]), [["formations", i, "scale"], [round(s[0] * k.x), round(s[1] * k.y), round(s[2] * k.z)]]]);
    });
    file.grass.forEach((g: any, i: number) => box(["grass", i], [g.x, g.y + 0.1, g.z], [g.w, 0.2, g.d], ([x, y, z], k) => [...xyz(["grass", i], [x, round(y - 0.1), z]), ...(k.x !== 1 || k.z !== 1 ? [[["grass", i, "w"], round(g.w * k.x)], [["grass", i, "d"], round(g.d * k.z)]] as Op[] : [])]));
    (file.machines ?? []).forEach((m: any, i: number) => box(["machines", i], [m.x, m.y, m.z], [m.reach, m.reach, m.reach], (p, _, rot) => [...xyz(["machines", i], p), ...turned(["machines", i], rot, m.rot)], { translate: true, rotate: true }, m.rot));
    if (this.places) {
      const add = (at: (string | number)[], p: number[], write: (v: number[]) => Op[]) => { const item = point(keyOf(at), p, 0.35, write); root.add(item.object); items.push(item); };
      const { spawn } = file;
      add(["spawn"], [spawn.x, spawn.y + 0.4, spawn.z], ([x, y, z]) => xyz(["spawn"], [x, round(y - 0.4), z]));
      file.checkpoints.forEach((c: any, i: number) => add(["checkpoints", i], [c.x, c.y + 0.4, c.z], ([x, y, z]) => xyz(["checkpoints", i], [x, round(y - 0.4), z])));
      file.areas.forEach((a: any, i: number) => {
        a.ground.forEach(([x, z]: number[], j: number) => add(["areas", i, "ground", j], [x, a.bounds.top + 0.4, z], ([nx, , nz]) => [[["areas", i, "ground", j], [nx, nz]]]));
        for (const list of ["air", "perches", "hides"]) (a[list] ?? []).forEach((p: number[], j: number) => add(["areas", i, list, j], p, (v) => [[["areas", i, list, j], v]]));
      });
    }
    const start = file.spawn, near = Object.keys(file.areas).length > 1 ? 60 : 32;
    app.stage.show({ root, items, look: { from: [start.x + near * 0.6, start.y + near * 0.7, start.z + near * 0.9], at: [start.x, start.y, start.z - near * 0.3], step: 0.25 }, background: PALETTE.fog, fog: true, tick: (_, camera) => model.animate(performance.now() / 1000, camera.position) }, stay);
  }
  override leave() { this.model?.dispose(); this.model = null; }

  /** In front of where the camera looks, on the floor there. */
  private spot() {
    const { selected } = app, near = selected.length ? get(store.files[app.path], selected[0].split("/").slice(0, 2).map((k) => (/^\d+$/.test(k) ? Number(k) : k))) : null, { spawn } = store.files[app.path];
    return near && typeof near.x === "number" ? { x: round(near.x + 2), y: near.y as number, z: near.z as number } : { x: spawn.x + 3, y: spawn.y, z: spawn.z - 6 };
  }

  groups(): Group[] {
    const file = store.files[app.path], tones = PALETTE.roles as Record<string, string>;
    const rows = (list: string, label: (o: any, i: number) => string, part = true) => (file[list] ?? []).map((o: any, i: number) => ({ key: keyOf([list, i]), label: label(o, i), color: tones[o.role], part }));
    const solid = { x: 0, y: 0, z: 0, w: 3, h: 2, d: 3, role: "mid", solid: true };
    const group = (name: string, list: string, label: (o: any, i: number) => string, options: [string, string][], make: (o: string) => [object, string?], part = true): Group => ({ name, rows: rows(list, label, part), add: options.length ? { options, make: (o) => { const [value, id] = make(o); addTo(list, { ...value, ...this.spot() }, id); } } : undefined });
    return [
      group("Blocks", "blocks", (b, i) => b.id ?? `Block ${i + 1}`, [["block", "Solid block"], ["trim", "Trim you can walk through"]], (o) => [{ ...solid, ...(o === "trim" && { w: 3, h: 0.15, d: 0.15, role: "green", solid: false }) }]),
      group("Formations", "formations", (f) => `${f.preset} ${f.id}`, Object.keys(FORMATIONS).map((k) => [k, k]), (preset) => [{ preset, scale: [1, 1, 1] }, preset]),
      group("Trees", "trees", (_, i) => `Tree ${i + 1}`, [["solid", "Tree with a solid trunk"], ["plain", "Tree"]], (o) => [{ height: 6, ...(o === "solid" && { trunk: 3 }) }]),
      group("Grass", "grass", (_, i) => `Grass ${i + 1}`, [["grass", "Bed of grass"]], () => [{ w: 6, d: 6 }]),
      group("Shapes", "shapes", (s, i) => `${s.kind} ${i + 1}`, [["frustum", "Tapered box"], ["prism", "Column"], ["ring", "Ring"], ["octa", "Crystal"]], (kind) => [newShape(kind)]),
      group("Machines", "machines", (m) => m.id, [], () => [{}]),
      group("Gates", "gates", (g) => g.id, [["door", "Door"], ["energyShield", "Energy shield"]], (kind) => [{ kind, w: 4, h: 4, d: 0.4 }, "gate"]),
      { name: "Floors", rows: rows("platforms", (p) => p.id, false) },
      { name: "Fights", rows: rows("areas", (a) => a.name ?? a.id, false) },
      { name: "Start and checkpoints", rows: [{ key: "spawn", label: "Start" }, ...rows("checkpoints", (c) => c.id, false)] },
      { name: "Guards on the way", rows: rows("climbDrones", (c) => `on ${c.on}`, false) },
    ].filter((g) => g.rows.length || ("add" in g && g.add));
  }
  override tools() { return [button("Places", () => { this.places = !this.places; this.open(true); app.redraw(); }, { "aria-pressed": this.places, title: "Start, checkpoints and where enemies appear" })]; }
  play() { return `/?map=${idOf(app.path)}`; }
}
