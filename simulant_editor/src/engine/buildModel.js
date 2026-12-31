import * as THREE from 'three';
import { FORMATIONS } from '../../../src/formations.ts';
import { DEFAULT_PALETTE, PALETTES } from '../../../src/palettes.ts';
import { crease, PIECE_TYPES, pieceShape } from '../../../src/shapes.ts';
import { partShape } from '../../../src/slab.ts';
import { toneColors } from '../../../src/tones.ts';

// Draws assets with the same shapes and colours as the game, which builds them from the same code.

const theme = PALETTES[DEFAULT_PALETTE];
export const PRIMITIVE_TYPES = PIECE_TYPES;
/** The theme colours that parts of guns and arms can have. */
export const TONES = Object.fromEntries(Object.entries(toneColors(theme)).map(([tone, c]) => [tone, `#${c.getHexString()}`]));
/** The colours of enemies, from content/enemies/colors.json. */
export const ENEMY_TONES = {};
export const ROLES = theme.roles;

const GEOMETRY_CACHE = new Map();
function getUnitGeometry(type) {
  if (!GEOMETRY_CACHE.has(type)) GEOMETRY_CACHE.set(type, pieceShape({ type }));
  return GEOMETRY_CACHE.get(type);
}

/** Enemy parts come with the `file` they were read from. */
const isEnemyPart = (part) => !!part.file;
export const partColor = (part) => (isEnemyPart(part) ? ENEMY_TONES[part.tone] : TONES[part.tone] ?? part.color) ?? '#ff00ff';
const partGroup = (part) => (isEnemyPart(part) ? part.bone : part.group) || 'body';

/** The parts of an asset as a THREE.Group. */
export function buildModel(parts = []) {
  const group = new THREE.Group();
  group.name = 'asset_root';
  // The left sides of parts that are mirrored. They follow the right sides by themselves.
  const mirrored = new THREE.Group();
  mirrored.scale.x = -1;

  parts.forEach((part, index) => {
    const geom = isEnemyPart(part) ? partShape({ ...part.file, side: 1 }) : pieceShape(part);
    const opacity = part.opacity ?? 1;
    const glows = part.tone === 'glow' || part.tone === 'moltCore';
    const color = partColor(part);
    const mat = glows
      ? new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false })
      : new THREE.MeshStandardMaterial({ color, metalness: 0.15, roughness: 0.55, transparent: opacity < 1, opacity, flatShading: true });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = part.id;
    const { pos, rot, scale } = part;
    const size = scale.map((s) => Math.max(0.002, s));
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    mesh.scale.set(...size);
    mesh.visible = part.visible !== false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
      selectable: true,
      kind: 'part',
      partIndex: index,
      partGroup: partGroup(part),
      basePos: [...pos],
      baseRot: [...rot],
      baseScale: size,
      disposableGeom: true,
    };

    // The game's dark outlines, on everything that doesn't glow.
    if (!glows) {
      const edges = new THREE.EdgesGeometry(geom, isEnemyPart(part) ? 25 : crease(part));
      const outline = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: '#141e1c', transparent: true, opacity: 0.72 }));
      outline.userData = { isOutline: true, disposableGeom: true };
      mesh.add(outline);
    }
    group.add(mesh);

    if (part.mirror) {
      const twin = mesh.clone();
      twin.matrixAutoUpdate = false;
      twin.matrix = mesh.matrix;
      twin.userData = { selectable: true, kind: 'part', partIndex: index, twin: true };
      mirrored.add(twin);
    }
  });
  group.add(mirrored);
  return group;
}

/**
 * Shared map/spire scene builder (mapData -> THREE.Group).
 */
export function buildMapGroup(mapData) {
  const group = new THREE.Group();
  group.name = `map_${mapData.id || 'spire'}`;

  const paint = (role) => {
    const glass = role === 'glass';
    return new THREE.MeshStandardMaterial({ color: ROLES[role] ?? '#ff00ff', metalness: 0.15, roughness: 0.6, transparent: glass, opacity: glass ? 0.38 : 1 });
  };

  if (mapData.spawn) {
    const spawnGeo = new THREE.ConeGeometry(0.9, 2.4, 12);
    const spawnMat = new THREE.MeshStandardMaterial({
      color: '#00e07a',
      emissive: '#008c4a',
      emissiveIntensity: 1.0,
      metalness: 0.3,
      roughness: 0.4,
    });
    const spawnMesh = new THREE.Mesh(spawnGeo, spawnMat);
    spawnMesh.name = 'Player Spawn';
    const p = mapData.spawn.pos || [0, 0, 0];
    spawnMesh.position.set(p[0], p[1] + 1.2, p[2]);
    spawnMesh.rotation.y = mapData.spawn.yaw || 0;
    spawnMesh.userData = { selectable: true, kind: 'spawn', collection: 'spawn', index: 0, disposableGeom: true };
    group.add(spawnMesh);
  }

  const plats = mapData.platforms || [];
  const drawOutlines = plats.length <= 80;

  plats.forEach((plat, index) => {
    const mat = paint(plat.role);
    const mesh = new THREE.Mesh(getUnitGeometry('box'), mat);
    mesh.name = plat.name || `platform_${index}`;
    const pos = plat.pos || [0, 0, 0];
    const scale = plat.scale || [6, 1, 6];
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(...scale);
    mesh.visible = plat.visible !== false;
    mesh.receiveShadow = true;
    mesh.castShadow = plats.length <= 120;
    mesh.userData = { selectable: true, kind: 'platform', collection: 'platforms', index };

    if (drawOutlines) {
      const edges = new THREE.EdgesGeometry(getUnitGeometry('box'), 25);
      const outline = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: '#182422', transparent: true, opacity: 0.45 }));
      outline.userData = { isOutline: true, disposableGeom: true };
      mesh.add(outline);
    }

    group.add(mesh);
  });

  // Grouped Trees (trunk + layered canopy as ONE selectable/movable unit)
  (mapData.trees || []).forEach((tr, index) => {
    const h = tr.height || 6;
    const trunkH = tr.trunk ?? h * 0.55;
    const cw = tr.crownWidth || 4.2;
    const pos = tr.pos || [0, 0, 0];
    const scale = tr.scale || [1, 1, 1];
    const crownStyle = tr.crown || 'discs';

    const treeGroup = new THREE.Group();
    treeGroup.name = tr.name || `tree_${index + 1}`;
    treeGroup.position.set(pos[0], pos[1], pos[2]);
    treeGroup.scale.set(Math.max(0.1, scale[0] ?? 1), Math.max(0.1, scale[1] ?? 1), Math.max(0.1, scale[2] ?? 1));
    treeGroup.visible = tr.visible !== false;
    const uData = { selectable: true, selectGroup: treeGroup, kind: 'tree', collection: 'trees', index };
    treeGroup.userData = uData;

    // Some trees grow through other things and have no trunk of their own.
    if (trunkH > 0) {
      const trunkMesh = new THREE.Mesh(getUnitGeometry('cylinder'), paint('mullion'));
      trunkMesh.position.set(0, trunkH * 0.5, 0);
      trunkMesh.scale.set(Math.max(0.28, cw * 0.1), trunkH, Math.max(0.28, cw * 0.1));
      trunkMesh.userData = uData;
      treeGroup.add(trunkMesh);
    }

    // Layered Canopy (matches Simulant alpha's tiered green discs)
    const leafColors = [ROLES.leafA, ROLES.leafB, ROLES.leafC];
    if (crownStyle !== 'discs') {
      [0, 1, 2].forEach((tier) => {
        const cone = new THREE.Mesh(
          getUnitGeometry('cone'),
          new THREE.MeshStandardMaterial({ color: leafColors[tier], roughness: 0.65, metalness: 0.08 })
        );
        const w = cw * (1 - tier * 0.24);
        const ch = (h - trunkH * 0.45) * 0.52;
        cone.position.set(0, trunkH * 0.65 + tier * ch * 0.55, 0);
        cone.scale.set(w, ch, w);
        cone.userData = uData;
        treeGroup.add(cone);
      });
    } else {
      // 'discs' (default Simulant alpha look)
      const tiers = [
        { y: trunkH * 0.78, w: cw, t: 0.55, c: leafColors[0] },
        { y: trunkH + (h - trunkH) * 0.42, w: cw * 0.76, t: 0.5, c: leafColors[1] },
        { y: h - 0.35, w: cw * 0.48, t: 0.42, c: leafColors[2] },
      ];
      tiers.forEach((tier) => {
        const disc = new THREE.Mesh(
          getUnitGeometry('cylinder'),
          new THREE.MeshStandardMaterial({ color: tier.c, roughness: 0.62, metalness: 0.08 })
        );
        disc.position.set(0, tier.y, 0);
        disc.scale.set(tier.w, tier.t, tier.w);
        disc.userData = uData;
        treeGroup.add(disc);
      });
    }

    group.add(treeGroup);
  });

  // Grouped Formations (Rocks, Pillars, Tactical Cover as ONE selectable/movable/resizable unit)
  (mapData.formations || []).forEach((fm, index) => {
    const fGroup = new THREE.Group();
    fGroup.name = fm.name || `${fm.preset || 'rock'}_${index + 1}`;
    const pos = fm.pos || [0, 0, 0];
    const scale = fm.scale || [1, 1, 1];
    fGroup.position.set(pos[0], pos[1], pos[2]);
    fGroup.scale.set(Math.max(0.1, scale[0] ?? 1), Math.max(0.1, scale[1] ?? 1), Math.max(0.1, scale[2] ?? 1));
    fGroup.visible = fm.visible !== false;
    const uData = { selectable: true, selectGroup: fGroup, kind: 'formation', collection: 'formations', index };
    fGroup.userData = uData;

    for (const [x, y, z, w, h, d, role] of FORMATIONS[fm.preset] ?? []) {
      const m = new THREE.Mesh(getUnitGeometry('box'), paint(role));
      m.position.set(x, y, z);
      m.scale.set(w, h, d);
      m.userData = uData;
      fGroup.add(m);
    }

    group.add(fGroup);
  });

  (mapData.gates || []).forEach((gate, index) => {
    const mat = new THREE.MeshStandardMaterial({
      color: gate.color || '#00e07a',
      emissive: gate.emissive || '#00b56a',
      emissiveIntensity: 1.2,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(getUnitGeometry('box'), mat);
    mesh.name = gate.id || `gate_${index}`;
    const pos = gate.pos || [0, 2, 0];
    const scale = gate.scale || [5, 4, 0.4];
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.visible = gate.visible !== false;
    mesh.userData = { selectable: true, kind: 'gate', collection: 'gates', index };
    group.add(mesh);
  });

  (mapData.checkpoints || []).forEach((cp, index) => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#6bebff',
      emissive: '#38bdf8',
      emissiveIntensity: 1.2,
      transparent: true,
      opacity: 0.65,
    });
    const mesh = new THREE.Mesh(getUnitGeometry('cylinder'), mat);
    mesh.name = cp.id || `checkpoint_${index}`;
    const pos = cp.pos || [0, 0, 0];
    mesh.position.set(pos[0], pos[1] + 0.25, pos[2]);
    mesh.scale.set(2.4, 0.4, 2.4);
    mesh.visible = cp.visible !== false;
    mesh.userData = { selectable: true, kind: 'checkpoint', collection: 'checkpoints', index };
    group.add(mesh);
  });

  return group;
}
