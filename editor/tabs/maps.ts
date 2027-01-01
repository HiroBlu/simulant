import * as THREE from "three";
import { OBJECTS, readMap, type Block, type Shape } from "../../src/map.ts";
import type { Placement } from "../../src/objects.ts";
import { MapModel } from "../../src/scene.ts";
import { app, keyOf, Tab, type Group } from "../app.ts";
import { toObject } from "../convert.ts";
import { ask, button, tell } from "../dom.ts";
import { PALETTE } from "../hands.ts";
import { ObjectModel, outlineOf } from "../objectModel.ts";
import { addTo, freeId, point, vec } from "../parts.ts";
import { newShape } from "../shapes.ts";
import type { Item } from "../stage.ts";
import { get, idOf, store, type Op } from "../store.ts";
import { CLASS_NAMES, objectsByClass, Tray } from "../tray.ts";

const DEG = 180 / Math.PI, round = (v: number, k = 1000) => Math.round(v * k) / k + 0;
const clear = new THREE.MeshBasicMaterial({ visible: false }), cube = new THREE.BoxGeometry(1, 1, 1);
type Grown = THREE.Vector3;

/** How big a shape is before it is turned, for picking it. */
const sizeOf = (p: Shape): [number, number, number] => p.kind === "frustum" ? [Math.max(p.bottom[0], p.top[0]), p.h, Math.max(p.bottom[1], p.top[1])] : p.kind === "prism" ? [2 * Math.max(p.rBottom, p.rTop), p.h, 2 * Math.max(p.rBottom, p.rTop)] : p.kind === "ring" ? [2 * (p.R + p.tube), 2 * p.tube, 2 * (p.R + p.tube)] : p.size;

const nextOrder = () => Math.max(0, ...store.list("objects").map((p) => store.files[p].order)) + 1;
export const named = (id: string) => id.charAt(0).toUpperCase() + id.slice(1).replace(/([a-z])([A-Z0-9])/g, "$1 $2").toLowerCase();
/** A new object that has everything of another, and follows it. */
export const variantOf = (from: string, id: string) => { const { basedOn: _, ...file } = structuredClone(store.files[`objects/${from}.json`]); return { ...file, id, order: nextOrder(), name: named(id), basedOn: from }; };

/** The map as the game builds it. What can be moved lies over it as invisible boxes, and the map is built again after each change. */
export class Maps extends Tab {
  readonly kind = "maps";
  readonly label = "Maps";
  override skip = ["objects", "blocks", "shapes", "grass", "platforms", "checkpoints", "areas", "climbDrones"];
  private model: MapModel | null = null;
  private places = false;
  private tray = new Tray();
  private trayOn = true;
  /** The object that follows the mouse, and how it is turned. */
  private holding: { id: string; model: ObjectModel; turn: number } | null = null;

  open(stay: boolean) {
    this.model?.dispose();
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
    for (const list of ["blocks"] as const) (file[list] as Block[]).forEach((b, i) => box([list, i], [b.x, b.y, b.z], [b.w, b.h, b.d], (p, k) => [...xyz([list, i], p), ...(k.x !== 1 || k.y !== 1 || k.z !== 1 ? [[[list, i, "w"], round(b.w * k.x)], [[list, i, "h"], round(b.h * k.y)], [[list, i, "d"], round(b.d * k.z)]] as Op[] : [])]));
    (file.shapes ?? []).forEach((p: Shape, i: number) => { const at = ["shapes", i]; box(at, [p.x, p.y, p.z], sizeOf(p), (pos, k, rot) => {
      const ops = [...xyz(at, pos), ...turned(at, rot, p.rot)], both = (k.x + k.z) / 2;
      if (k.x === 1 && k.y === 1 && k.z === 1) return ops;
      if (p.kind === "frustum") ops.push([[...at, "h"], round(p.h * k.y)], [[...at, "bottom"], [round(p.bottom[0] * k.x), round(p.bottom[1] * k.z)]], [[...at, "top"], [round(p.top[0] * k.x), round(p.top[1] * k.z)]]);
      else if (p.kind === "prism") ops.push([[...at, "h"], round(p.h * k.y)], [[...at, "rBottom"], round(p.rBottom * both)], [[...at, "rTop"], round(p.rTop * both)]);
      else if (p.kind === "ring") ops.push([[...at, "R"], round(p.R * both)], [[...at, "tube"], round(p.tube * k.y)]);
      else ops.push([[...at, "size"], [round(p.size[0] * k.x), round(p.size[1] * k.y), round(p.size[2] * k.z)]]);
      return ops;
    }, { translate: true, rotate: true, scale: true }, p.rot ?? [0, 0, 0]); });
    file.objects.forEach((o: Placement, i: number) => {
      const at = ["objects", i], key = keyOf(at), object = new THREE.Mesh(outlineOf(o.object), clear);
      if (app.hidden.has(key)) return;
      object.position.set(o.x, o.y, o.z);
      object.scale.set(...(o.scale ?? [1, 1, 1]));
      const [a, b, c] = o.rot ?? [0, 0, 0];
      object.rotation.set(a / DEG, b / DEG, c / DEG);
      root.add(object);
      items.push({ key, object, can: { translate: true, rotate: true, scale: true }, write: ({ pos, rot, scale }, k) => {
        const big = scale.toArray().map((v) => round(v, 1e4)), [x, z] = this.fit(o.object, pos.x, pos.z, big, this.turnOf(rot)), ops = xyz(at, [x, round(pos.y), z]);
        ops.push(...turned(at, this.upright(rot, o.object), o.rot));
        if (k.x !== 1 || k.y !== 1 || k.z !== 1) ops.push([[...at, "scale"], big]);
        return ops;
      } });
    });
    file.grass.forEach((g: any, i: number) => box(["grass", i], [g.x, g.y + 0.1, g.z], [g.w, 0.2, g.d], ([x, y, z], k) => [...xyz(["grass", i], [x, round(y - 0.1), z]), ...(k.x !== 1 || k.z !== 1 ? [[["grass", i, "w"], round(g.w * k.x)], [["grass", i, "d"], round(g.d * k.z)]] as Op[] : [])]));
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
    app.stage.show({ root, items, look: { from: [start.x + near * 0.6, start.y + near * 0.7, start.z + near * 0.9], at: [start.x, start.y, start.z - near * 0.3], step: 0.25 }, background: file.light?.haze ?? PALETTE.fog, fog: true, ground: model.root, level: start.y, tick: (_, camera) => model.animate(performance.now() / 1000, camera.position) }, stay);
  }
  override leave() {
    this.model?.dispose();
    this.model = null;
    this.holding?.model.dispose();
    this.holding = null;
    app.stage.place(null);
  }

  // ---- Objects

  /** Which way a turned object faces, in degrees about the upright axis. */
  private turnOf(rot: THREE.Euler) { return round(new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(rot), "YXZ").y * DEG, 100); }
  /** Doors only fit a quarter turn. */
  private upright(rot: THREE.Euler, id: string) { return OBJECTS[id].gate || OBJECTS[id].file.solids.some((s) => s.run) ? new THREE.Euler(0, (Math.round(this.turnOf(rot) / 90) * 90) / DEG, 0) : rot; }
  /** Tiles land on their grid with their edges on it, however big they are. */
  private fit(id: string, x: number, z: number, scale: number[], turn: number): [number, number] {
    const { grid } = OBJECTS[id].file;
    if (!grid) return [round(x), round(z)];
    const odd = Math.round(turn / 90) % 2 !== 0, on = (v: number, big: number) => { const half = Math.max(1, Math.round(big)) % 2 ? grid / 2 : 0; return round(Math.round((v - half) / grid) * grid + half); };
    return [on(x, scale[odd ? 2 : 0]), on(z, scale[odd ? 0 : 2])];
  }
  /** Lets an object follow the mouse until Esc, or until it is picked again. */
  private hold(id: string | null) {
    this.holding?.model.dispose();
    this.holding = null;
    if (!id) { app.stage.place(null); return app.redraw(); }
    app.select([]);
    const ghost = new THREE.Group(), model = new ObjectModel(id), { grid } = OBJECTS[id].file, holding = this.holding = { id, model, turn: 0 };
    ghost.add(model.root);
    app.stage.place({ ghost,
      move: ({ x, y, z }) => {
        const step = app.stage.snap ? 0.5 : 0.1, near = (v: number, s = step) => round(Math.round(v / s) * s), [a, b] = grid ? this.fit(id, x, z, [1, 1, 1], holding.turn) : [near(x), near(z)];
        ghost.position.set(a, grid ? near(y, 0.5) : round(y), b);
        ghost.rotation.y = holding.turn / DEG;
      },
      drop: () => {
        if (!ghost.visible) return;
        const { x, y, z } = ghost.position, all = store.files[app.path].objects as Placement[], turn = ((holding.turn % 360) + 360) % 360;
        // Two of the same in one place would only flicker.
        if (all.some((o) => o.object === id && o.x === x && o.y === y && o.z === z)) return tell("There is one here already");
        store.apply(app.path, [[["objects", all.length], { ...(OBJECTS[id].gate && { id: freeId(all, "door") }), object: id, x, y, z, ...(turn && { rot: [0, turn, 0] }) }]], `Place ${id}`);
      } });
    app.redraw();
  }
  override key(e: KeyboardEvent) {
    if (!this.holding) return false;
    if (e.key === "Escape") this.hold(null);
    else if (e.key.toLowerCase() === "q") { this.holding.turn += e.shiftKey ? 15 : 90; this.holding.model.root.parent!.rotation.y = this.holding.turn / DEG; } else return false;
    return true;
  }
  override below() {
    if (!this.trayOn) return null;
    this.tray.draw(this.holding?.id ?? null, (id) => this.hold(id));
    return this.tray.el;
  }

  override extras(): Node[] {
    const file = store.files[app.path], at = app.selected.map((k) => k.split("/")), of = (list: string) => at.filter(([l]) => l === list).map(([, i]) => Number(i));
    if (!at.length) return [];
    const placed = of("objects"), one = placed.length === at.length ? file.objects[placed[0]]?.object as string : null;
    if (one && placed.every((i) => file.objects[i]?.object === one)) return [button(`Edit ${store.files[`objects/${one}.json`]?.name ?? one}`, () => app.select([`@objects/${one}.json`]), { title: "Changes it everywhere it is placed" }), button("Make a variant", () => void this.vary(placed, one), { title: "A new object that starts like this one, only for what is selected" })];
    const blocks = of("blocks"), shapes = of("shapes");
    return blocks.length + shapes.length === at.length ? [button("Make an object", () => void this.make(blocks, shapes), { title: "One object that can be placed again and again" })] : [];
  }
  private async name(title: string, words: string, wish: string) {
    const id = await ask(title, { words: `${words} This is its name in the files: small first letter, no spaces.`, value: wish, yes: "Create" });
    if (id && (!/^[a-z][A-Za-z0-9_]*$/.test(id) || store.files[`objects/${id}.json`])) { tell("That name is taken, or has something else in it than letters, numbers and _", true); return null; }
    return id;
  }
  private async vary(places: number[], from: string) {
    const { path } = app, id = await this.name(`Variant of ${store.files[`objects/${from}.json`].name}`, "What you don't change in it keeps following the original.", `${from}2`);
    if (!id) return;
    const map = store.files[path], objects = [...map.objects];
    for (const i of places) objects[i] = { ...objects[i], object: id };
    store.step({ [`objects/${id}.json`]: variantOf(from, id), [path]: { ...map, objects } }, `New ${id}`);
    requestAnimationFrame(() => app.select([`@objects/${id}.json`]));
  }
  private async make(blocks: number[], shapes: number[]) {
    const { path } = app, id = await this.name("New object", "It takes the place of what is selected.", "thing");
    if (!id) return;
    const map = store.files[path], { file, x, y, z } = toObject(blocks.map((i) => map.blocks[i]), shapes.map((i) => map.shapes[i])), rest = (list: any[] | undefined, gone: number[]) => list?.filter((_, i) => !gone.includes(i));
    const next = { ...map, objects: [...map.objects, { object: id, x, y, z }], blocks: rest(map.blocks, blocks), ...(map.shapes && { shapes: rest(map.shapes, shapes) }) };
    store.step({ [`objects/${id}.json`]: { id, order: nextOrder(), name: named(id), class: "decoration", ...file }, [path]: next }, `New ${id}`);
    requestAnimationFrame(() => app.select([keyOf(["objects", map.objects.length])]));
  }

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
    const placed = (file.objects as Placement[]).map((o, i) => ({ o, key: keyOf(["objects", i]), kind: store.files[`objects/${o.object}.json`] })), kinds = objectsByClass();
    return [
      ...kinds.map(([c, paths]): Group => ({
        name: CLASS_NAMES[c], rows: placed.filter((p) => p.kind?.class === c).map(({ o, key, kind }) => ({ key, label: kind.name, note: o.id, part: true })),
        add: { options: paths.map((p) => [idOf(p), store.files[p].name]), make: (id) => this.hold(id) },
      })),
      group("Blocks", "blocks", (b, i) => b.id ?? `Block ${i + 1}`, [["block", "Solid block"], ["trim", "Trim you can walk through"]], (o) => [{ ...solid, ...(o === "trim" && { w: 3, h: 0.15, d: 0.15, role: "green", solid: false }) }]),
      group("Grass", "grass", (_, i) => `Grass ${i + 1}`, [["grass", "Bed of grass"]], () => [{ w: 6, d: 6 }]),
      group("Shapes", "shapes", (s, i) => `${s.kind} ${i + 1}`, [["frustum", "Tapered box"], ["prism", "Column"], ["ring", "Ring"], ["octa", "Crystal"]], (kind) => [newShape(kind)]),
      { name: "Floors", rows: rows("platforms", (p) => p.id, false) },
      { name: "Fights", rows: rows("areas", (a) => a.name ?? a.id, false) },
      { name: "Start and checkpoints", rows: [{ key: "spawn", label: "Start" }, ...rows("checkpoints", (c) => c.id, false)] },
      { name: "Guards on the way", rows: rows("climbDrones", (c) => `on ${c.on}`, false) },
    ].filter((g) => g.rows.length || ("add" in g && g.add));
  }
  override tools() { return [button("Objects", () => { this.trayOn = !this.trayOn; if (!this.trayOn) this.hold(null); app.redraw(); }, { "aria-pressed": this.trayOn, title: "Pictures of everything you can place" }), button("Places", () => { this.places = !this.places; this.open(true); app.redraw(); }, { "aria-pressed": this.places, title: "Start, checkpoints and where enemies appear" })]; }
  play() { return `/test/?map=${idOf(app.path)}`; }
}
