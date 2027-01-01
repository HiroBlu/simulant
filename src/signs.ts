import * as THREE from "three";
import type { GameMap } from "./map.ts";
import { partGeometry } from "./mapLook.ts";

// Dark boards with white words: names of places in a map, and a small plate in front of each object that is marked with `plate`.
// All of them share one picture, so together they cost a single draw call.

const ROW = 96, COLUMN = 1024, COLUMNS = 4, FONT = `600 56px "Inter", "Segoe UI", system-ui, sans-serif`;
/** How high a name plate is, how far in front of its object it stands, and how far it leans back. */
const PLATE = { size: 0.42, ahead: 0.7, up: 0.32, lean: -0.7 };

interface Board { text: string; at: THREE.Matrix4; size: number }

/** The name plate of each object that should have one. It stands on the floor, also when the object floats. */
function plates(map: GameMap): Board[] {
  return map.objects.filter((o) => o.at.plate).map((o) => {
    const box = new THREE.Box3();
    for (const p of o.object.file.parts) {
      const g = partGeometry(p, o.matrix);
      g.computeBoundingBox();
      box.union(g.boundingBox!);
      g.dispose();
    }
    const x = (box.min.x + box.max.x) / 2, z = box.max.z + PLATE.ahead;
    const floors = map.platforms.filter((d) => x >= d.x0 && x <= d.x1 && z >= d.z0 && z <= d.z1 && d.top <= box.max.y).map((d) => d.top);
    const y = (floors.length ? Math.max(...floors) : box.min.y) + PLATE.up;
    return { text: o.object.file.name, size: PLATE.size, at: new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationX(PLATE.lean)) };
  });
}

/** Every sign of a map as one mesh, or null when it has none. */
export function signs(map: GameMap): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null {
  const boards = [...plates(map), ...(map.signs ?? []).flatMap((s) => [0, Math.PI].map((back): Board => ({ text: s.text, size: s.size, at: new THREE.Matrix4().makeTranslation(s.x, s.y, s.z).multiply(new THREE.Matrix4().makeRotationY((s.turn ?? 0) + back)) })))];
  if (!boards.length) return null;
  const canvas = document.createElement("canvas"), texture = new THREE.CanvasTexture(canvas), rows = Math.ceil(boards.length / COLUMNS);
  canvas.width = COLUMN * COLUMNS;
  canvas.height = ROW * rows;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const c = canvas.getContext("2d")!, at: number[] = [], uv: number[] = [], p = new THREE.Vector3();
  const draw = () => {
    c.fillStyle = "#16211F";
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.font = FONT;
    c.fillStyle = "#fff";
    c.textBaseline = "middle";
    c.textAlign = "center";
    boards.forEach(({ text }, i) => c.fillText(text, (i % COLUMNS + 0.5) * COLUMN, (Math.floor(i / COLUMNS) + 0.53) * ROW, COLUMN - 60));
    texture.needsUpdate = true;
  };
  draw();
  // The page may still be loading its font.
  void document.fonts?.load(FONT).then(draw);
  boards.forEach(({ text, size, at: where }, i) => {
    const wide = Math.min(COLUMN, c.measureText(text).width + 64), w = (wide / ROW) * size / 2, h = size / 2;
    const u = (i % COLUMNS + 0.5) / COLUMNS, du = wide / 2 / canvas.width, v1 = 1 - Math.floor(i / COLUMNS) / rows, v0 = v1 - 1 / rows;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      at.push(...p.set(sx * w, sy * h, 0).applyMatrix4(where));
      uv.push(u + sx * du, sy < 0 ? v0 : v1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: texture }));
  return mesh;
}
