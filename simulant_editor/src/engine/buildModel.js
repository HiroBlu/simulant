import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const GEOMETRY_CACHE = new Map();

function getUnitGeometry(type) {
  if (GEOMETRY_CACHE.has(type)) return GEOMETRY_CACHE.get(type);
  let geom;
  switch (type) {
    case 'sphere':
      geom = new THREE.SphereGeometry(0.5, 24, 16);
      break;
    case 'cylinder':
      geom = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
      break;
    case 'cone':
      geom = new THREE.ConeGeometry(0.5, 1, 20);
      break;
    case 'torus':
      geom = new THREE.TorusGeometry(0.4, 0.14, 16, 32);
      break;
    case 'capsule':
      geom = new THREE.CapsuleGeometry(0.32, 0.5, 8, 16);
      break;
    case 'octahedron':
      geom = new THREE.OctahedronGeometry(0.5, 0);
      break;
    case 'box':
    default:
      geom = new THREE.BoxGeometry(1, 1, 1);
      break;
  }
  GEOMETRY_CACHE.set(type, geom);
  return geom;
}

function buildPlateGeometry(part) {
  const pts = (part.points && part.points.length >= 3)
    ? part.points
    : [[-0.08, -0.04], [0.08, -0.04], [0.06, 0.04], [-0.06, 0.04]];
  const depth = Math.max(0.002, part.depth ?? 0.03);
  const bevel = Math.min(part.bevel ?? 0.004, depth * 0.3);
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, depth - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
  });
  geom.translate(0, 0, -(depth - 2 * bevel) / 2);
  geom.rotateY(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function buildBlockGeometry(part) {
  const bottom = part.bottom || [[-0.04, -0.02, 0.08], [0.04, -0.02, 0.08], [0.02, -0.02, -0.08], [-0.02, -0.02, -0.08]];
  const top = part.top || [[-0.03, 0.02, 0.07], [0.03, 0.02, 0.07], [0.015, 0.02, -0.07], [-0.015, 0.02, -0.07]];
  const r = Math.min(bottom.length, top.length);
  const all = [...bottom, ...top];
  const center = [0, 1, 2].map((k) => all.reduce((s, p) => s + p[k], 0) / all.length);
  const positions = [];

  const pushTri = (a, b, c) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const dot =
      (ab[1] * ac[2] - ab[2] * ac[1]) * (a[0] - center[0]) +
      (ab[2] * ac[0] - ab[0] * ac[2]) * (a[1] - center[1]) +
      (ab[0] * ac[1] - ab[1] * ac[0]) * (a[2] - center[2]);
    const tri = dot > 0 ? [a, c, b] : [a, b, c];
    for (const [x, y, z] of tri) {
      positions.push(x, y, -z);
    }
  };

  for (let i = 0; i < r; i++) {
    const next = (i + 1) % r;
    pushTri(bottom[i], bottom[next], top[next]);
    pushTri(bottom[i], top[next], top[i]);
    if (i > 0 && next > 0) {
      pushTri(top[0], top[i], top[next]);
      pushTri(bottom[0], bottom[i], bottom[next]);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  return geom;
}

function buildBarGeometry(part) {
  const from = part.from || [0, 0, 0.08];
  const to = part.to || [0, 0, -0.08];
  const a = new THREE.Vector3(from[0], from[1], from[2]);
  const b = new THREE.Vector3(to[0], to[1], to[2]);
  const diff = b.clone().sub(a);
  const len = Math.max(0.002, diff.length());
  const thick = part.thick ?? 0.012;
  const width = part.width ?? thick;
  const geom = new THREE.BoxGeometry(width, thick, len);
  const dir = diff.normalize();
  const upRef = Math.abs(dir.z) > 0.2 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const right = upRef.cross(dir).normalize();
  const up = dir.clone().cross(right);
  geom.applyMatrix4(new THREE.Matrix4().makeBasis(right, up, dir));
  return geom;
}

function buildTubeGeometry(part) {
  const rBot = part.radiusBottom ?? 0.03;
  const rTop = part.radiusTop ?? rBot;
  const h = part.height ?? 0.14;
  const segs = Math.max(3, Math.round(part.segments ?? 8));
  const geom = new THREE.CylinderGeometry(rTop, rBot, h, segs);
  geom.rotateY(Math.PI / segs);
  return geom;
}

function buildDartGeometry(part) {
  const len = part.length ?? 0.28;
  const w = part.width ?? 0.08;
  const h = part.height ?? 0.035;
  const halfL = len / 2;
  const halfW = w / 2;
  const bottom = [
    [-0.004, 0, halfL],
    [-halfW, 0, -halfL * 0.2],
    [-halfW * 0.45, 0, -halfL],
    [halfW * 0.45, 0, -halfL],
    [halfW, 0, -halfL * 0.2],
    [0.004, 0, halfL],
  ];
  const top = [
    [-0.002, h * 0.35, halfL - 0.015],
    [-halfW * 0.4, h, -halfL * 0.2],
    [-halfW * 0.28, h, -halfL + 0.01],
    [halfW * 0.28, h, -halfL + 0.01],
    [halfW * 0.4, h, -halfL * 0.2],
    [0.002, h * 0.35, halfL - 0.015],
  ];
  return buildBlockGeometry({ bottom, top });
}

function buildRoundedBoxGeometry(part) {
  const segs = Math.max(1, Math.min(8, Math.round(part.segments ?? 4)));
  const radius = Math.max(0.01, Math.min(0.49, Number(part.radius ?? 0.14)));
  return new RoundedBoxGeometry(1, 1, 1, segs, radius);
}

function createPartGeometry(part) {
  switch (part.type) {
    case 'roundedBox':
      return { geom: buildRoundedBoxGeometry(part), disposable: true, edgeAngle: 35 };
    case 'plate':
      return { geom: buildPlateGeometry(part), disposable: true, edgeAngle: 26 };
    case 'block':
      return { geom: buildBlockGeometry(part), disposable: true, edgeAngle: 12 };
    case 'bar':
      return { geom: buildBarGeometry(part), disposable: true, edgeAngle: 28 };
    case 'tube':
      return { geom: buildTubeGeometry(part), disposable: true, edgeAngle: 24 };
    case 'dart':
      return { geom: buildDartGeometry(part), disposable: true, edgeAngle: 12 };
    default:
      return { geom: getUnitGeometry(part.type || 'box'), disposable: false, edgeAngle: 28 };
  }
}

export const PRIMITIVE_TYPES = [
  'box',
  'roundedBox',
  'tube',
  'cylinder',
  'sphere',
  'cone',
  'torus',
  'plate',
  'dart',
  'bar',
  'block',
  'capsule',
  'octahedron',
];

/**
 * Shared procedural mesh builder (parts[] -> THREE.Group).
 * Matches Simulant alpha's faceted CAD/cel aesthetic with crisp edge outlines.
 */
export function buildModel(parts = [], options = {}) {
  const showOutlines = options.outlines !== false;
  const group = new THREE.Group();
  group.name = 'asset_root';

  parts.forEach((part, index) => {
    const { geom, disposable, edgeAngle } = createPartGeometry(part);
    const opacity = part.opacity ?? 1;
    const isEmissive = Boolean(part.emissive && part.emissive !== '#000000');

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(part.color || '#f5f9f7'),
      emissive: new THREE.Color(part.emissive || '#000000'),
      emissiveIntensity: isEmissive ? (part.emissiveIntensity ?? 1.4) : 0,
      metalness: part.metalness ?? 0.35,
      roughness: part.roughness ?? 0.42,
      transparent: opacity < 1,
      opacity,
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = part.name || `${part.type || 'box'}_${index}`;
    const pos = part.pos || [0, 0, 0];
    const rot = part.rot || [0, 0, 0];
    const scale = part.scale || [1, 1, 1];
    mesh.position.set(pos[0] || 0, pos[1] || 0, pos[2] || 0);
    mesh.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
    mesh.scale.set(
      Math.max(0.002, scale[0] ?? 1),
      Math.max(0.002, scale[1] ?? 1),
      Math.max(0.002, scale[2] ?? 1)
    );
    mesh.visible = part.visible !== false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
      selectable: true,
      kind: 'part',
      partIndex: index,
      partId: part.id || `part_${index}`,
      partGroup: part.group || 'body',
      basePos: [pos[0] || 0, pos[1] || 0, pos[2] || 0],
      baseRot: [rot[0] || 0, rot[1] || 0, rot[2] || 0],
      baseScale: [
        Math.max(0.002, scale[0] ?? 1),
        Math.max(0.002, scale[1] ?? 1),
        Math.max(0.002, scale[2] ?? 1),
      ],
      disposableGeom: disposable,
    };

    // Add Simulant alpha crisp dark edge outlines to non-glow parts
    if (showOutlines && !isEmissive) {
      const edges = new THREE.EdgesGeometry(geom, edgeAngle);
      const lineMat = new THREE.LineBasicMaterial({
        color: '#141e1c',
        transparent: true,
        opacity: 0.72,
      });
      const outline = new THREE.LineSegments(edges, lineMat);
      outline.userData = { isOutline: true, disposableGeom: true };
      mesh.add(outline);
    }

    group.add(mesh);
  });

  return group;
}

/**
 * Shared map/spire scene builder (mapData -> THREE.Group).
 */
export function buildMapGroup(mapData) {
  const group = new THREE.Group();
  group.name = `map_${mapData.id || 'spire'}`;

  const ROLE_COLORS = {
    base:    { color: '#eff6f7', emissive: '#000000', metalness: 0.15, roughness: 0.65, opacity: 1 },
    mid:     { color: '#cee0e3', emissive: '#000000', metalness: 0.25, roughness: 0.5,  opacity: 1 },
    deep:    { color: '#9eb9be', emissive: '#000000', metalness: 0.3,  roughness: 0.55, opacity: 1 },
    mullion: { color: '#182422', emissive: '#000000', metalness: 0.5,  roughness: 0.45, opacity: 1 },
    green:   { color: '#00c885', emissive: '#004730', metalness: 0.3,  roughness: 0.35, opacity: 1 },
    glass:   { color: '#7ac7b8', emissive: '#12403a', metalness: 0.1,  roughness: 0.1,  opacity: 0.38 },
  };
  const PLATFORM_COLORS = {
    static: ROLE_COLORS.base,
    floating: ROLE_COLORS.mid,
    moving: ROLE_COLORS.green,
    glass: ROLE_COLORS.glass,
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
    const preset = ROLE_COLORS[plat.role] || PLATFORM_COLORS[plat.type] || ROLE_COLORS.base;
    const mat = new THREE.MeshStandardMaterial({
      color: plat.color || preset.color,
      emissive: plat.emissive || preset.emissive,
      emissiveIntensity: 0.45,
      metalness: preset.metalness,
      roughness: preset.roughness,
      transparent: (plat.opacity ?? preset.opacity) < 1,
      opacity: plat.opacity ?? preset.opacity,
    });
    const mesh = new THREE.Mesh(getUnitGeometry('box'), mat);
    mesh.name = plat.name || `platform_${index}`;
    const pos = plat.pos || [0, 0, 0];
    const rot = plat.rot || [0, 0, 0];
    const scale = plat.scale || [6, 1, 6];
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(
      Math.max(0.2, scale[0]),
      Math.max(0.1, scale[1]),
      Math.max(0.2, scale[2])
    );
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
    const trunkH = tr.trunk || h * 0.55;
    const cw = tr.crownWidth || 4.2;
    const pos = tr.pos || [0, 0, 0];
    const scale = tr.scale || [1, 1, 1];
    const crownStyle = tr.crown || 'discs';

    const treeGroup = new THREE.Group();
    treeGroup.name = tr.name || `tree_${index + 1}`;
    treeGroup.position.set(pos[0], pos[1], pos[2]);
    treeGroup.rotation.set(0, tr.yaw || 0, 0);
    treeGroup.scale.set(Math.max(0.1, scale[0] ?? 1), Math.max(0.1, scale[1] ?? 1), Math.max(0.1, scale[2] ?? 1));
    treeGroup.visible = tr.visible !== false;
    const uData = { selectable: true, selectGroup: treeGroup, kind: 'tree', collection: 'trees', index };
    treeGroup.userData = uData;

    // Trunk
    const trunkMesh = new THREE.Mesh(
      getUnitGeometry('cylinder'),
      new THREE.MeshStandardMaterial({ color: '#1b2b27', roughness: 0.75, metalness: 0.1 })
    );
    trunkMesh.position.set(0, trunkH * 0.5, 0);
    trunkMesh.scale.set(Math.max(0.28, cw * 0.1), trunkH, Math.max(0.28, cw * 0.1));
    trunkMesh.userData = uData;
    treeGroup.add(trunkMesh);

    // Layered Canopy (matches Simulant alpha's tiered green discs)
    const leafColors = ['#156e55', '#239172', '#47ba97'];
    if (crownStyle === 'pine') {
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
    const rot = fm.rot || [0, 0, 0];
    const scale = fm.scale || [1, 1, 1];
    fGroup.position.set(pos[0], pos[1], pos[2]);
    fGroup.rotation.set(rot[0], rot[1], rot[2]);
    fGroup.scale.set(Math.max(0.1, scale[0] ?? 1), Math.max(0.1, scale[1] ?? 1), Math.max(0.1, scale[2] ?? 1));
    fGroup.visible = fm.visible !== false;
    const uData = { selectable: true, selectGroup: fGroup, kind: 'formation', collection: 'formations', index };
    fGroup.userData = uData;

    const addPiece = (geomType, p, r, s, color, emissive = '#000000') => {
      const m = new THREE.Mesh(
        getUnitGeometry(geomType),
        new THREE.MeshStandardMaterial({
          color,
          emissive,
          emissiveIntensity: emissive !== '#000000' ? 1.1 : 0,
          roughness: 0.6,
          metalness: 0.2,
        })
      );
      m.position.set(p[0], p[1], p[2]);
      m.rotation.set(r[0], r[1], r[2]);
      m.scale.set(s[0], s[1], s[2]);
      m.userData = uData;
      fGroup.add(m);
    };

    if (fm.preset === 'pillar') {
      addPiece('box', [0, 0.4, 0], [0, 0, 0], [2.4, 0.8, 2.4], '#9eb9be');
      addPiece('box', [0, 4.4, 0], [0, 0, 0], [1.5, 7.2, 1.5], '#eff6f7');
      addPiece('box', [0, 8.2, 0], [0, 0, 0], [2.1, 0.45, 2.1], '#00c885', '#008c55');
      addPiece('box', [0, 8.8, 0], [0, 0, 0], [2.5, 0.75, 2.5], '#cee0e3');
    } else if (fm.preset === 'cover') {
      addPiece('box', [0, 0.9, 0], [0, 0, 0], [4.6, 1.8, 0.7], '#cee0e3');
      addPiece('box', [2.0, 0.7, 1.2], [0, 0, 0], [0.7, 1.4, 2.2], '#9eb9be');
      addPiece('box', [0, 1.85, 0], [0, 0, 0], [4.7, 0.14, 0.76], '#00c885', '#005c38');
    } else {
      // 'rock' formation (clustered angular boulders)
      addPiece('octahedron', [0, 1.1, 0], [0.2, 0.4, 0.1], [3.2, 2.4, 2.8], '#9eb9be');
      addPiece('octahedron', [1.6, 0.75, 0.7], [0.4, 1.1, -0.2], [2.1, 1.6, 1.9], '#cee0e3');
      addPiece('octahedron', [-1.4, 0.65, -0.5], [-0.3, 0.8, 0.3], [1.9, 1.4, 1.7], '#74837f');
      addPiece('octahedron', [0.3, 0.45, -1.5], [0.1, 0.2, -0.3], [1.5, 1.0, 1.4], '#9eb9be');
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
    const rot = gate.rot || [0, 0, 0];
    const scale = gate.scale || [5, 4, 0.4];
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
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

  (mapData.encounters || []).forEach((enc, index) => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ff4778',
      emissive: '#e11d48',
      emissiveIntensity: 1.3,
    });
    const mesh = new THREE.Mesh(getUnitGeometry('octahedron'), mat);
    mesh.name = enc.name || `${enc.enemyId || 'enemy'}_spawn_${index}`;
    const pos = enc.pos || [0, 1.5, 0];
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(1.2, 1.6, 1.2);
    mesh.visible = enc.visible !== false;
    mesh.userData = { selectable: true, kind: 'encounter', collection: 'encounters', index };
    group.add(mesh);
  });

  return group;
}
