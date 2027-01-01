import * as THREE from "three";
import { OBJECTS } from "../../src/map.ts";
import type { Joint, ObjectFile, Patch, Solid } from "../../src/objects.ts";
import { app, keyOf, Tab, type Group } from "../app.ts";
import { ask, button, h, tell } from "../dom.ts";
import { PALETTE } from "../hands.ts";
import { boundsOf, grassOf, ObjectModel } from "../objectModel.ts";
import { addTo, arrange, mirrorPiece, pieceGroups, pieces, point, vec } from "../parts.ts";
import type { Item } from "../stage.ts";
import { get, idOf, store, type Op } from "../store.ts";
import { Timeline, type MomentInfo } from "../timeline.ts";

const round = (v: number) => Math.round(v * 1000) / 1000 + 0;
const cube = new THREE.BoxGeometry(1, 1, 1), shield = new THREE.MeshBasicMaterial({ color: "#d9480f", transparent: true, opacity: 0.18, depthWrite: false }), clear = new THREE.MeshBasicMaterial({ visible: false });

/** A box in the picture for something in the file with a middle and a size. */
function boxItem(key: string, pos: number[], size: number[], material: THREE.Material, write: (pos: number[], size: number[]) => Op[]): Item {
  const object = new THREE.Mesh(cube, material);
  object.position.set(pos[0], pos[1], pos[2]);
  object.scale.set(size[0], size[1], size[2]);
  object.renderOrder = 5;
  return { key, object, can: { translate: true, scale: true }, write: ({ pos: p, scale }) => write(vec(p).map(round), scale.toArray().map(round)) };
}

/** Things that maps are built from. One file is one class of object, with parts, solid boxes, joints and movement. */
export class Objects extends Tab {
  readonly kind = "objects";
  readonly label = "Objects";
  override modes: [string, string][] = [["parts", "Parts"], ["alive", "Moving"]];
  override mode = "parts";
  override skip = ["parts", "solids", "joints", "grass", "clips"];
  private points = true;
  private solids = false;
  private time = new Timeline();
  private model: ObjectModel | null = null;
  private get id() { return idOf(app.path); }
  private get file() { return store.files[app.path] as ObjectFile; }

  private moments(): MomentInfo[] {
    const { file } = this, joints = Object.values(file.joints ?? {}), spin = Math.max(0, ...joints.map((j) => Math.abs(j.spin ?? 0)));
    const idle = { id: "idle", label: "Always", length: joints.some((j) => j.sway) ? 20 : spin ? round(360 / spin) : 3, repeats: true };
    return file.solids.some((s) => s.gate) ? [{ id: "open", label: "Opens", length: file.clips?.open?.length ?? 0.35 }, idle] : [idle];
  }

  open(stay: boolean) {
    this.leave();
    const { file } = this, box = boundsOf(this.id), size = box.getSize(new THREE.Vector3()).length(), root = new THREE.Group();
    const look = { from: [size * 0.62, size * 0.5 + box.max.y * 0.3, -size * 1.1] as [number, number, number], at: [0, box.max.y * 0.45, 0] as [number, number, number], step: size > 40 ? 0.5 : size > 2.5 ? 0.1 : 0.05 };
    if (this.mode === "alive") {
      const model = this.model = new ObjectModel(this.id);
      root.add(model.root);
      this.time.show(this.moments(), ["all", ...Object.keys(file.joints ?? {})]);
      let clock = 0;
      app.stage.show({ root, items: [], look, background: PALETTE.fog, tick: (dt, camera) => {
        this.time.tick(dt);
        const t = Math.min(this.time.time, this.time.length), opens = this.time.moment === "open";
        clock = opens ? 0 : t;
        model.update(clock, camera.position, opens ? t / this.time.length : 0);
      } }, stay);
      return;
    }
    const items = pieces(root), patches = file.grass ?? [], grass = patches.length ? grassOf(new ObjectModel(this.id).placed) : null;
    if (grass) root.add(grass.group);
    patches.forEach((g: Patch, i) => {
      const key = keyOf(["grass", i]);
      if (app.hidden.has(key)) return;
      const item = boxItem(key, [g.pos[0], g.pos[1] + 0.1, g.pos[2]], [g.size[0], 0.2, g.size[1]], clear, ([x, y, z], [w, , d]) => [[["grass", i, "pos"], [x, round(y - 0.1), z]], [["grass", i, "size"], [w, d]]]);
      root.add(item.object);
      items.push(item);
    });
    if (this.solids) file.solids.forEach((s: Solid, i) => {
      const key = keyOf(["solids", i]);
      if (app.hidden.has(key)) return;
      const item = boxItem(key, s.pos, s.size, shield, (pos, now) => [[["solids", i, "pos"], pos], [["solids", i, "size"], now]]);
      root.add(item.object);
      items.push(item);
    });
    if (this.points) for (const [name, j] of Object.entries(file.joints ?? {})) {
      const item = point(keyOf(["joints", name]), j.at, Math.max(0.03, size * 0.009), (v) => [[["joints", name, "at"], v.map(round)]]);
      root.add(item.object);
      items.push(item);
    }
    app.stage.show({ root, items, look, background: "#eef3f1", tick: (_, camera) => grass?.update(performance.now() / 1000, camera.position) }, stay);
  }
  override leave() { this.model?.dispose(); this.model = null; }

  groups(): Group[] {
    const { file } = this, joints = Object.entries<Joint>(file.joints ?? {});
    const says = (j: Joint) => [j.spin && "turns", j.sway && "wind", j.parent && `on ${j.parent}`].filter(Boolean).join(", ");
    return [
      ...pieceGroups({ body: "Stands still", ...Object.fromEntries(joints.map(([n]) => [n, `Moves with ${n}`])) }),
      { name: "Joints", rows: joints.map(([n, j]) => ({ key: keyOf(["joints", n]), label: n, note: says(j), color: "#d9480f" })), add: { options: [["turn", "Turns by itself"], ["wind", "Leans in the wind"], ["plain", "For keyframes"]], make: (o) => void this.addJoint(o) } },
      { name: "Solid boxes", rows: file.solids.map((s, i) => ({ key: keyOf(["solids", i]), label: s.id, note: s.gate ? "opens" : s.step ? "stair" : undefined, part: this.solids })), add: { options: [["box", "Box"], ["fit", "Box around everything"], ["part", "Box around the selected parts"]], make: (o) => this.addSolid(o) } },
      { name: "Grass", rows: (file.grass ?? []).map((g, i) => ({ key: keyOf(["grass", i]), label: g.id, color: PALETTE.roles.leafA, part: true })), add: { options: [["bed", "Bed of grass"]], make: () => addTo("grass", { pos: [0, 0, 0], size: [2, 2], wind: 0.7, height: [0.3, 0.6] }, "grass") } },
    ];
  }
  private addSolid(how: string) {
    const all = boundsOf(this.id), box = new THREE.Box3();
    if (how === "part") for (const i of app.stage.view?.items ?? []) if (app.selected.includes(i.key)) box.expandByObject(i.object);
    const b = how === "box" || (how === "part" && box.isEmpty()) ? new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5)) : how === "fit" ? all : box;
    this.solids = true;
    addTo("solids", { pos: vec(b.getCenter(new THREE.Vector3())).map(round), size: vec(b.getSize(new THREE.Vector3())).map((v) => Math.max(0.05, round(v))), surface: "mid" }, "box");
  }
  private async addJoint(how: string) {
    // The parts that are selected hang from the new joint.
    const parts = app.selected.filter((k) => k.startsWith("parts/")), joints = this.file.joints ?? {}, name = await ask("Name of the new joint", { value: "wheel", yes: "Add", words: parts.length ? "The selected parts will move with it." : "Then choose it under “Moves with” of each part that it carries." });
    if (!name) return;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || name in joints || name === "all" || name === "body") return tell("That name is taken, or has something else in it than letters and numbers", true);
    const box = new THREE.Box3();
    for (const i of app.stage.view?.items ?? []) if (parts.includes(i.key)) box.expandByObject(i.object);
    const at = box.isEmpty() ? [0, 0, 0] : how === "turn" ? vec(box.getCenter(new THREE.Vector3())).map(round) : [0, round(box.min.y), 0];
    store.apply(app.path, [[["joints"], { ...joints, [name]: { at, ...(how === "turn" && { spin: 45, axis: "y" }), ...(how === "wind" && { sway: 2 }) } }], ...parts.map((k): Op => [["parts", Number(k.split("/")[1]), "group"], name])], "Add joint");
    app.select([keyOf(["joints", name])]);
  }
  /** Takes a joint out of everything that uses it. */
  private dropJoint(name: string) {
    const { parts, joints, clips } = this.file, up = joints![name].parent, ops: Op[] = [];
    parts.forEach((p, i) => { if (p.group === name) ops.push([["parts", i, "group"], up]); });
    for (const [n, j] of Object.entries(joints!)) if (j.parent === name) ops.push([["joints", n, "parent"], up]);
    for (const [m, c] of Object.entries(clips ?? {})) if (c.tracks[name]) ops.push([["clips", m, "tracks", name]]);
    store.apply(app.path, [...ops, [["joints", name]]], "Remove joint");
    app.select([]);
  }

  override tools() {
    if (this.mode !== "parts") return [];
    const again = () => { this.open(true); app.stage.select(app.selected); app.redraw(); };
    return [button("Joints", () => { this.points = !this.points; again(); }, { "aria-pressed": this.points, title: "What parts turn about" }),
      button("Solid boxes", () => { this.solids = !this.solids; again(); }, { "aria-pressed": this.solids, title: "What stops you and shots" })];
  }
  override extras(): Node[] {
    const { selected } = app, [first] = selected, base = store.original(app.path), out: Node[] = [];
    if (!first) {
      const like = store.list("objects").filter((p) => store.original(p) === app.path), used = store.list("maps").reduce((n, p) => n + store.files[p].objects.filter((o: { object: string }) => o.object === this.id).length, 0);
      const link = (p: string) => button(store.files[p].name, () => app.select([`@${p}`]), { class: "link" });
      out.push(h("p", { class: "hint" }, used ? `On maps ${used === 1 ? "once" : `${used} times`}. ` : "Not on any map yet. ", ...(base ? ["A variant of ", link(base), ": what you don't change here follows it."] : []), ...(like.length ? [" Variants: ", ...like.map(link)] : [])));
      return out;
    }
    if (first.startsWith("joints/") && selected.length === 1) out.push(button("Remove joint", () => this.dropJoint(first.split("/")[1])));
    out.push(...arrange("pos", "scale", mirrorPiece));
    // Gives a part of a variant back what it has in the original.
    if (base && store.files[base]) {
      const was = selected.map((k): Op | null => {
        const at = k.split("/"), mine = get(this.file, at), list = store.files[base][at[0]], from = Array.isArray(list) ? list.find((o: { id: string }) => o.id === mine?.id) : list?.[at[1]];
        return from && at.length === 2 && JSON.stringify(from) !== JSON.stringify(mine) ? [at.map((x) => (/^\d+$/.test(x) ? Number(x) : x)), from] : null;
      }).filter((o) => o !== null);
      if (was.length) out.push(button(`As in ${store.files[base].name}`, () => store.apply(app.path, was, "As in the original"), { title: "Drops what this variant has changed here" }));
    }
    return out;
  }
  override get timeline() { return this.mode === "alive" && OBJECTS[this.id] ? this.time : null; }
  override below() { return this.timeline?.el ?? null; }
  override picked() { this.timeline?.draw(); }
  play() { return `/test/?map=arena&object=${this.id}`; }
}
