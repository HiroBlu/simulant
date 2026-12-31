import { PRIMITIVE_TYPES } from '../engine/buildModel.js';
import { EASING_NAMES, ANIM_PRESETS } from '../engine/animateModel.js';

export function renderInspector({
  tab,
  activeAsset,
  selection,
  checkedParts,
  enemyIds,
  weaponIds,
  audioList,
  animList,
  gizmoMode,
  callbacks,
}) {
  const body = document.getElementById('inspector-body');
  const targetLabel = document.getElementById('inspector-target-label');
  body.innerHTML = '';

  if (!activeAsset) {
    targetLabel.textContent = 'None';
    body.innerHTML = '<div class="muted-tag">Select or create an asset to edit.</div>';
    return;
  }

  // 1. Multi-Part Batch Card OR Selected Object / Part Transform & Material Card
  const multiIndices = checkedParts?.size > 1 && activeAsset.parts
    ? Array.from(checkedParts).filter((i) => activeAsset.parts[i])
    : [];

  if (multiIndices.length > 1) {
    const parts = multiIndices.map((i) => activeAsset.parts[i]);
    targetLabel.textContent = `${parts.length} Parts Selected`;
    const card = makeCard(`Multi-Selection — ${parts.length} Parts`, [
      { label: `Copy (${parts.length})`, className: 'mini-btn', onClick: () => callbacks.onCopySelected?.() },
      { label: 'Cut', className: 'mini-btn', onClick: () => callbacks.onCutSelected?.() },
      { label: '✕ Delete', className: 'mini-btn danger', onClick: () => callbacks.onDeleteSelected?.() },
    ]);

    const gizmoRow = document.createElement('div');
    gizmoRow.className = 'field-row';
    const gLbl = document.createElement('label');
    gLbl.textContent = 'Mouse Tool';
    const gBtns = document.createElement('div');
    gBtns.className = 'gizmo-inline-row';
    [
      ['translate', 'Move (W)'],
      ['rotate', 'Rotate (E)'],
      ['scale', 'Resize (R)'],
    ].forEach(([mode, label]) => {
      const b = document.createElement('button');
      b.className = 'mini-btn' + (gizmoMode === mode ? ' accent' : '');
      b.textContent = label;
      b.addEventListener('click', () => callbacks.onSetGizmoMode?.(mode));
      gBtns.appendChild(b);
    });
    gizmoRow.append(gLbl, gBtns);
    card.appendChild(gizmoRow);

    // Group scale around selection center
    const r3 = (n) => Math.round(n * 1000) / 1000;
    const baseSnaps = parts.map((p) => ({
      pos: [...(p.pos || [0, 0, 0])],
      scale: [...(p.scale || [1, 1, 1])],
    }));
    const center = [0, 1, 2].map((k) => baseSnaps.reduce((s, b) => s + b.pos[k], 0) / baseSnaps.length);
    const applyGroupScale = (sx, sy, sz) => {
      const factors = [sx, sy, sz];
      parts.forEach((p, idx) => {
        const b = baseSnaps[idx];
        p.pos = [0, 1, 2].map((k) => r3(center[k] + (b.pos[k] - center[k]) * factors[k]));
        p.scale = [0, 1, 2].map((k) => r3(Math.max(0.002, b.scale[k] * factors[k])));
      });
      callbacks.onMutate('inspector', false);
    };

    const gScale = [1, 1, 1];
    card.appendChild(makeRangeField('Group Scale', 1, 0.2, 3.0, 0.02, (v) => {
      gScale[0] = gScale[1] = gScale[2] = v;
      applyGroupScale(v, v, v);
    }, callbacks.onCommit));
    card.appendChild(makeRangeField('Scale X', 1, 0.2, 3.0, 0.02, (v) => {
      gScale[0] = v;
      applyGroupScale(gScale[0], gScale[1], gScale[2]);
    }, callbacks.onCommit));
    card.appendChild(makeRangeField('Scale Y', 1, 0.2, 3.0, 0.02, (v) => {
      gScale[1] = v;
      applyGroupScale(gScale[0], gScale[1], gScale[2]);
    }, callbacks.onCommit));
    card.appendChild(makeRangeField('Scale Z', 1, 0.2, 3.0, 0.02, (v) => {
      gScale[2] = v;
      applyGroupScale(gScale[0], gScale[1], gScale[2]);
    }, callbacks.onCommit));

    card.appendChild(makeColorField('Batch Color', parts[0].color || '#f5f9f7', (v) => {
      parts.forEach((p) => { p.color = v; });
      callbacks.onMutate('inspector', false);
    }, callbacks.onCommit));
    card.appendChild(makeColorField('Batch Emissive', parts[0].emissive || '#000000', (v) => {
      parts.forEach((p) => { p.emissive = v; });
      callbacks.onMutate('inspector', false);
    }, callbacks.onCommit));
    card.appendChild(makeRangeField('Batch Opacity', parts[0].opacity ?? 1, 0.05, 1, 0.05, (v) => {
      parts.forEach((p) => { p.opacity = v; });
      callbacks.onMutate('inspector', false);
    }, callbacks.onCommit));

    body.appendChild(card);
  } else if (selection?.kind === 'part' && activeAsset.parts?.[selection.partIndex]) {
    const part = activeAsset.parts[selection.partIndex];
    targetLabel.textContent = `Part: ${part.name || selection.partIndex}`;
    const card = makeCard(`Selected Part — ${part.name || `#${selection.partIndex}`}`, [
      { label: 'Copy', className: 'mini-btn', onClick: () => callbacks.onCopySelected?.() },
      { label: 'Cut', className: 'mini-btn', onClick: () => callbacks.onCutSelected?.() },
      { label: '✕ Delete', className: 'mini-btn danger', onClick: () => callbacks.onDeleteSelected?.() },
    ]);

    card.appendChild(
      makeTextField('Name', part.name || '', (v) => {
        part.name = v;
        callbacks.onMutate('inspector', true);
      })
    );

    card.appendChild(
      makeSelectField('Primitive', part.type || 'box', PRIMITIVE_TYPES, (v) => {
        part.type = v;
        if (v === 'roundedBox') {
          part.radius = part.radius ?? 0.14;
          part.segments = part.segments ?? 4;
        }
        callbacks.onMutate('inspector', true);
      })
    );

    if (part.type === 'roundedBox') {
      card.appendChild(
        makeRangeField('Corner Radius', part.radius ?? 0.14, 0.01, 0.48, 0.01, (v) => {
          part.radius = Math.round(v * 100) / 100;
          callbacks.onMutate('inspector', false);
        }, callbacks.onCommit)
      );
      card.appendChild(
        makeRangeField('Smoothness', part.segments ?? 4, 1, 8, 1, (v) => {
          part.segments = Math.round(v);
          callbacks.onMutate('inspector', false);
        }, callbacks.onCommit)
      );
    }

    part.pos = part.pos || [0, 0, 0];
    part.rot = part.rot || [0, 0, 0];
    part.scale = part.scale || [1, 1, 1];

    // Quick inline Mouse Gizmo mode buttons
    const gizmoRow = document.createElement('div');
    gizmoRow.className = 'field-row';
    const gLbl = document.createElement('label');
    gLbl.textContent = 'Mouse Tool';
    const gBtns = document.createElement('div');
    gBtns.className = 'gizmo-inline-row';
    [
      ['translate', 'Move (W)'],
      ['rotate', 'Rotate (E)'],
      ['scale', 'Resize (R)'],
    ].forEach(([mode, label]) => {
      const b = document.createElement('button');
      b.className = 'mini-btn' + (gizmoMode === mode ? ' accent' : '');
      b.textContent = label;
      b.addEventListener('click', () => callbacks.onSetGizmoMode?.(mode));
      gBtns.appendChild(b);
    });
    gizmoRow.append(gLbl, gBtns);
    card.appendChild(gizmoRow);

    card.appendChild(makeVec3Field('Position', part.pos, 0.01, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    card.appendChild(makeVec3Field('Rotation', part.rot, 0.05, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    card.appendChild(makeVec3Field('Size / Scale', part.scale, 0.01, () => callbacks.onMutate('inspector', false), callbacks.onCommit));

    // Easy Resize Sliders (Scale X, Y, Z & Uniform)
    const maxScale = tab === 'weapons'
      ? Math.max(2.5, Math.ceil(Math.max(...part.scale) * 2))
      : Math.max(6, Math.ceil(Math.max(...part.scale) * 2));
    const avgScale = (part.scale[0] + part.scale[1] + part.scale[2]) / 3;
    let lastUniform = avgScale || 1;
    card.appendChild(
      makeRangeField('Uniform Size', avgScale, 0.05, maxScale, 0.02, (v) => {
        const factor = v / (lastUniform || 1);
        lastUniform = v;
        part.scale[0] = Math.round(Math.max(0.005, part.scale[0] * factor) * 1000) / 1000;
        part.scale[1] = Math.round(Math.max(0.005, part.scale[1] * factor) * 1000) / 1000;
        part.scale[2] = Math.round(Math.max(0.005, part.scale[2] * factor) * 1000) / 1000;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );
    card.appendChild(
      makeRangeField('Width (X)', part.scale[0], 0.005, maxScale, 0.005, (v) => {
        part.scale[0] = Math.round(v * 1000) / 1000;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );
    card.appendChild(
      makeRangeField('Height (Y)', part.scale[1], 0.005, maxScale, 0.005, (v) => {
        part.scale[1] = Math.round(v * 1000) / 1000;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );
    card.appendChild(
      makeRangeField('Length (Z)', part.scale[2], 0.005, maxScale, 0.005, (v) => {
        part.scale[2] = Math.round(v * 1000) / 1000;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );

    card.appendChild(
      makeColorField('Color', part.color || '#8c96a5', (v) => {
        part.color = v;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );
    card.appendChild(
      makeColorField('Emissive', part.emissive || '#000000', (v) => {
        part.emissive = v;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );
    card.appendChild(
      makeRangeField('Metalness', part.metalness ?? 0.5, 0, 1, 0.02, (v) => {
        part.metalness = v;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );
    card.appendChild(
      makeRangeField('Roughness', part.roughness ?? 0.4, 0, 1, 0.02, (v) => {
        part.roughness = v;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );
    card.appendChild(
      makeRangeField('Opacity', part.opacity ?? 1, 0.05, 1, 0.05, (v) => {
        part.opacity = v;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );

    body.appendChild(card);
  } else if (selection?.kind === 'audioLayer' && tab === 'audio' && activeAsset.layers?.[selection.layerIndex]) {
    const layer = activeAsset.layers[selection.layerIndex];
    targetLabel.textContent = `Layer: ${layer.name || selection.layerIndex + 1}`;
    const card = makeCard(`Sound Layer — ${layer.name || `#${selection.layerIndex + 1}`}`, [
      { label: '▶ Play', className: 'mini-btn accent', onClick: () => callbacks.onPlayAudio?.() },
      { label: '✕ Delete', className: 'mini-btn danger', onClick: () => callbacks.onDeleteSelected?.() },
    ]);
    card.appendChild(makeTextField('Name', layer.name || '', (v) => { layer.name = v; callbacks.onMutate('inspector', true); }));
    card.appendChild(makeSelectField('Source', layer.kind || 'osc', ['osc', 'noise'], (v) => {
      layer.kind = v;
      if (v === 'noise') layer.noiseType = layer.noiseType || 'white';
      else { layer.wave = layer.wave || 'sawtooth'; layer.freqStart = layer.freqStart || 440; layer.freqEnd = layer.freqEnd || 120; }
      callbacks.onMutate('inspector', true);
    }));
    if (layer.kind === 'noise') {
      card.appendChild(makeSelectField('Noise Type', layer.noiseType || 'white', ['white', 'pink', 'brown'], (v) => { layer.noiseType = v; callbacks.onMutate('inspector', true); }));
    } else {
      card.appendChild(makeSelectField('Waveform', layer.wave || 'sawtooth', ['sine', 'square', 'sawtooth', 'triangle'], (v) => { layer.wave = v; callbacks.onMutate('inspector', true); }));
      card.appendChild(makeRangeField('Freq Start', layer.freqStart ?? 440, 20, 8000, 10, (v) => { layer.freqStart = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
      card.appendChild(makeRangeField('Freq End', layer.freqEnd ?? 120, 20, 8000, 10, (v) => { layer.freqEnd = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
      card.appendChild(makeRangeField('Detune', layer.detune ?? 0, -100, 100, 1, (v) => { layer.detune = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    }
    card.appendChild(makeRangeField('Gain', layer.gain ?? 0.5, 0.01, 1.4, 0.02, (v) => { layer.gain = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Delay (s)', layer.delay ?? 0, 0, 2.0, 0.01, (v) => { layer.delay = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Attack (s)', layer.attack ?? 0.005, 0.001, 1.0, 0.005, (v) => { layer.attack = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Decay (s)', layer.decay ?? 0.2, 0.01, 3.0, 0.01, (v) => { layer.decay = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeSelectField('Filter', layer.filterType || 'lowpass', ['lowpass', 'highpass', 'bandpass'], (v) => { layer.filterType = v; callbacks.onMutate('inspector', true); }));
    card.appendChild(makeRangeField('Filter Hz', layer.filterFreq ?? 2400, 60, 14000, 40, (v) => { layer.filterFreq = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Filter Q', layer.filterQ ?? 1.2, 0.3, 14, 0.1, (v) => { layer.filterQ = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    body.appendChild(card);
  } else if (selection?.kind === 'muzzle' && tab === 'weapons') {
    targetLabel.textContent = 'Muzzle Offset';
    activeAsset.muzzleOffset = activeAsset.muzzleOffset || [0, 0, -0.5];
    const card = makeCard('Muzzle Marker (Drag in 3D)');
    card.appendChild(
      makeVec3Field('Offset', activeAsset.muzzleOffset, 0.01, () => callbacks.onMutate('inspector', false), callbacks.onCommit)
    );
    body.appendChild(card);
  } else if (selection?.kind === 'ammoCounter' && tab === 'weapons') {
    targetLabel.textContent = 'Ammo Counter (Top)';
    const ac = (activeAsset.ammoCounter = activeAsset.ammoCounter || { visible: true, background: true, at: [0, 0.05, 0.03], width: 0.088, nose: 0.12 });
    ac.at = ac.at || [0, 0.05, 0.03];
    const card = makeCard('Ammo Counter (Drag in 3D)');
    card.appendChild(makeToggleField('Visible', ac.visible !== false, (v) => { ac.visible = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
    card.appendChild(makeToggleField('Black Background', ac.background !== false, (v) => { ac.background = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
    card.appendChild(makeVec3Field('Position', ac.at, 0.005, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    card.appendChild(makeRangeField('Width', ac.width ?? 0.088, 0.03, 0.22, 0.004, (v) => { ac.width = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Hood Nose', ac.nose ?? 0.12, 0.02, 0.25, 0.005, (v) => { ac.nose = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    body.appendChild(card);
  } else if (selection?.kind === 'sideDisplay' && tab === 'weapons') {
    targetLabel.textContent = 'Reserve Display (Side)';
    const sd = (activeAsset.sideDisplay = activeAsset.sideDisplay || { visible: true, at: [-0.02, -0.014, -0.06], width: 0.13, lean: 0, plate: false });
    sd.at = sd.at || [-0.02, -0.014, -0.06];
    const card = makeCard('Reserve / Mag Display (Drag in 3D)');
    card.appendChild(makeToggleField('Visible', sd.visible !== false, (v) => { sd.visible = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
    card.appendChild(makeToggleField('Backing Plate', !!sd.plate, (v) => { sd.plate = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
    card.appendChild(makeVec3Field('Position', sd.at, 0.005, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    card.appendChild(makeRangeField('Width', sd.width ?? 0.13, 0.04, 0.28, 0.005, (v) => { sd.width = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Lean Tilt', sd.lean ?? 0, -1.5, 1.5, 0.04, (v) => { sd.lean = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    body.appendChild(card);
  } else if (selection?.kind === 'wristHud' && tab === 'player') {
    targetLabel.textContent = 'Wrist HUD Display';
    const hud = (activeAsset.hud = activeAsset.hud || { visible: true, wristPos: [-0.04, 0.007, 0.18], wristRot: [-0.05, 0, 0], wristScale: 1 });
    hud.wristPos = hud.wristPos || [-0.04, 0.007, 0.18];
    hud.wristRot = hud.wristRot || [-0.05, 0, 0];
    const card = makeCard('Wrist HUD (Drag in 3D)');
    card.appendChild(makeToggleField('Visible', hud.visible !== false, (v) => { hud.visible = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
    card.appendChild(makeVec3Field('Position', hud.wristPos, 0.005, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    card.appendChild(makeVec3Field('Rotation', hud.wristRot, 0.04, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    card.appendChild(makeRangeField('HUD Scale', hud.wristScale ?? 1, 0.3, 2.2, 0.05, (v) => { hud.wristScale = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    body.appendChild(card);
  } else if (selection?.kind === 'critZone' && tab === 'enemies' && activeAsset.hitbox?.critZone) {
    targetLabel.textContent = 'CritZone Weakpoint';
    const cz = activeAsset.hitbox.critZone;
    cz.offset = cz.offset || [0, 1.6, 0];
    const card = makeCard('CritZone Weakpoint (Drag in 3D)');
    card.appendChild(
      makeVec3Field('Offset', cz.offset, 0.02, () => callbacks.onMutate('inspector', false), callbacks.onCommit)
    );
    card.appendChild(
      makeRangeField('Radius', cz.radius ?? 0.28, 0.05, 2.0, 0.02, (v) => {
        cz.radius = v;
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit)
    );
    body.appendChild(card);
  } else if (tab === 'maps' && selection?.collection) {
    renderMapObjectInspector(body, targetLabel, activeAsset, selection, enemyIds, gizmoMode, callbacks);
  } else if (tab === 'animations' && selection?.kind === 'keyframe') {
    const tr = activeAsset.tracks?.[selection.trackIndex];
    const kf = tr?.keyframes?.[selection.keyIndex];
    if (tr && kf) {
      targetLabel.textContent = `Keyframe: ${tr.target} @ ${(Number(kf.time) || 0).toFixed(2)}s`;
      kf.pos = kf.pos || [0, 0, 0];
      kf.rot = kf.rot || [0, 0, 0];
      kf.scale = kf.scale || [1, 1, 1];
      const kfCard = makeCard(`Keyframe — ${tr.name || tr.target}`, [
        {
          label: 'Dup',
          className: 'mini-btn',
          onClick: () => {
            const copy = structuredClone(kf);
            copy.time = Number(Math.min(activeAsset.duration || 1.5, (Number(kf.time) || 0) + 0.1).toFixed(2));
            tr.keyframes.push(copy);
            tr.keyframes.sort((a, b) => (a.time || 0) - (b.time || 0));
            callbacks.onSelectKeyframe?.(selection.trackIndex, tr.keyframes.indexOf(copy));
            callbacks.onMutate('inspector', true);
            callbacks.onCommit();
          },
        },
        {
          label: '✕ Del',
          className: 'mini-btn danger',
          onClick: () => {
            tr.keyframes.splice(selection.keyIndex, 1);
            callbacks.onSelectKeyframe?.(null, null);
            callbacks.onMutate('inspector', true);
            callbacks.onCommit();
          },
        },
      ]);
      kfCard.appendChild(
        makeSelectField('Track Target', tr.target || 'root', ['root', 'mag', 'slide', 'lid', 'body'], (v) => {
          tr.target = v;
          callbacks.onMutate('inspector', true);
          callbacks.onCommit();
        })
      );
      kfCard.appendChild(
        makeRangeField('Time (s)', Number(kf.time) || 0, 0, Math.max(0.1, Number(activeAsset.duration) || 1.5), 0.01, (v) => {
          kf.time = Number(v.toFixed(2));
          callbacks.onMutate('inspector', false);
        }, () => {
          tr.keyframes.sort((a, b) => (a.time || 0) - (b.time || 0));
          callbacks.onSelectKeyframe?.(selection.trackIndex, tr.keyframes.indexOf(kf));
          callbacks.onMutate('inspector', true);
          callbacks.onCommit();
        })
      );
      kfCard.appendChild(
        makeSelectField('Easing', kf.ease || 'easeInOut', EASING_NAMES, (v) => {
          kf.ease = v;
          callbacks.onMutate('inspector', false);
          callbacks.onCommit();
        })
      );
      kfCard.appendChild(makeVec3Field('Pos Offset', kf.pos, 0.01, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
      kfCard.appendChild(makeVec3Field('Rot Offset', kf.rot, 0.04, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
      kfCard.appendChild(makeVec3Field('Scale Mult', kf.scale, 0.05, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
      body.appendChild(kfCard);
    } else {
      targetLabel.textContent = `Clip: ${activeAsset.id}`;
    }
  } else {
    targetLabel.textContent = `Asset: ${activeAsset.id}`;
  }

  // 2. Asset-level Properties Card
  const metaCard = makeCard('Asset Identity');
  metaCard.appendChild(
    makeTextField('ID', activeAsset.id || '', (v) => {
      const clean = v.trim();
      if (!clean) return;
      callbacks.onRenameAssetId(activeAsset.id, clean);
    })
  );
  metaCard.appendChild(
    makeTextField('Name', activeAsset.name || '', (v) => {
      activeAsset.name = v;
      callbacks.onMutate('inspector', true);
    })
  );

  if (tab === 'weapons') {
    metaCard.appendChild(
      makeSelectField('Slot', String(activeAsset.slot ?? 1), ['1', '2', '3'], (v) => {
        activeAsset.slot = Number(v);
        callbacks.onMutate('inspector', true);
      })
    );
    body.appendChild(metaCard);

    // Weapon Stats
    const st = (activeAsset.stats = activeAsset.stats || {});
    const statsCard = makeCard('Weapon Stats');
    statsCard.appendChild(makeRangeField('Damage', st.damage ?? 20, 1, 500, 1, (v) => { st.damage = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(makeRangeField('Fire Rate', st.fireRate ?? 5, 0.2, 20, 0.1, (v) => { st.fireRate = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(makeRangeField('Mag Size', st.magazineSize ?? 20, 1, 120, 1, (v) => { st.magazineSize = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(makeRangeField('Reload (s)', st.reloadTime ?? 1.8, 0.3, 5, 0.05, (v) => { st.reloadTime = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(makeRangeField('Recoil', st.recoil ?? 0.5, 0, 5, 0.05, (v) => { st.recoil = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(makeRangeField('Spread', st.spread ?? 1.0, 0, 10, 0.1, (v) => { st.spread = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(
      makeSelectField('Projectile', st.projectileType || 'hitscan', ['hitscan', 'burst', 'pellets', 'rail', 'grenade', 'rocket'], (v) => {
        st.projectileType = v;
        callbacks.onMutate('inspector', true);
      })
    );
    body.appendChild(statsCard);

    // ADS Scope Overlay settings
    const sc = (activeAsset.scope = activeAsset.scope || { enabled: false, shape: 'rect', zoom: 2.5, width: 64, height: 34, bgOpacity: 0.55 });
    const scopeCard = makeCard('ADS Scope Overlay');
    scopeCard.appendChild(makeToggleField('Enable Scope', !!sc.enabled, (v) => { sc.enabled = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
    if (sc.enabled) {
      scopeCard.appendChild(makeSelectField('Shape', sc.shape || 'rect', ['rect', 'circle'], (v) => { sc.shape = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
      scopeCard.appendChild(makeRangeField('Zoom', sc.zoom ?? 2.6, 1.2, 6.0, 0.1, (v) => { sc.zoom = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
      if ((sc.shape || 'rect') === 'rect') {
        scopeCard.appendChild(makeRangeField('Visor Width', sc.width ?? 64, 24, 90, 1, (v) => { sc.width = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
        scopeCard.appendChild(makeRangeField('Visor Height', sc.height ?? 34, 16, 75, 1, (v) => { sc.height = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
      }
      scopeCard.appendChild(makeRangeField('BG Opacity', sc.bgOpacity ?? 0.55, 0, 1, 0.05, (v) => { sc.bgOpacity = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    }
    body.appendChild(scopeCard);

    // Linked Multi-Layer Audio Bank settings right under the Weapon (Single Source of Truth for Test Fire!)
    body.appendChild(buildLinkedAudioCard(
      'Weapon Audio (Multi-Track Mixer)',
      [
        { label: 'Fire Sound', match: (s) => s.category === 'weapon' && s.subcategory === 'fire' && s.weaponId === activeAsset.id, fallbackId: 'weapon_tilida_fire', createCfg: { id: `weapon_${activeAsset.id}_fire`, name: `${activeAsset.name || activeAsset.id} — Fire`, category: 'weapon', subcategory: 'fire', weaponId: activeAsset.id } },
        { label: 'Reload Sound', match: (s) => s.category === 'weapon' && s.subcategory === 'reload' && s.weaponId === activeAsset.id, fallbackId: 'weapon_reload_rack', createCfg: { id: `weapon_${activeAsset.id}_reload`, name: `${activeAsset.name || activeAsset.id} — Reload`, category: 'weapon', subcategory: 'reload', weaponId: activeAsset.id } },
      ],
      audioList,
      activeAsset.name || activeAsset.id,
      callbacks,
      { label: '▶ Test Fire', className: 'mini-btn accent', onClick: () => callbacks.onTestFire() }
    ));

    // Linked Weapon Animations (Reload, Fire/Recoil, Equip) right under the Weapon!
    body.appendChild(buildLinkedAnimCard(
      'Weapon Animations (Keyframe Editor)',
      [
        { label: 'Reload Anim', match: (a) => a.ownerType === 'weapon' && a.ownerId === activeAsset.id && a.clipType === 'reload', presetKey: 'tactical_reload', createCfg: { id: `weapon_${activeAsset.id}_reload`, name: `${activeAsset.name || activeAsset.id} — Reload`, ownerType: 'weapon', ownerId: activeAsset.id, clipType: 'reload' } },
        { label: 'Fire / Recoil', match: (a) => a.ownerType === 'weapon' && a.ownerId === activeAsset.id && a.clipType === 'fire', presetKey: 'recoil_kick', createCfg: { id: `weapon_${activeAsset.id}_fire`, name: `${activeAsset.name || activeAsset.id} — Fire`, ownerType: 'weapon', ownerId: activeAsset.id, clipType: 'fire' } },
        { label: 'Equip / Draw', match: (a) => a.ownerType === 'weapon' && a.ownerId === activeAsset.id && a.clipType === 'equip', presetKey: 'equip_draw', createCfg: { id: `weapon_${activeAsset.id}_equip`, name: `${activeAsset.name || activeAsset.id} — Equip`, ownerType: 'weapon', ownerId: activeAsset.id, clipType: 'equip' } },
      ],
      animList,
      activeAsset.name || activeAsset.id,
      callbacks
    ));
  } else if (tab === 'enemies') {
    metaCard.appendChild(
      makeSelectField('Archetype', activeAsset.archetype || 'drone', ['drone', 'turret', 'rusher', 'midBoss', 'arenaBoss'], (v) => {
        activeAsset.archetype = v;
        callbacks.onMutate('inspector', true);
      })
    );
    body.appendChild(metaCard);

    const st = (activeAsset.stats = activeAsset.stats || {});
    const statsCard = makeCard('Combat Stats');
    statsCard.appendChild(makeRangeField('HP', st.hp ?? 120, 20, 4000, 10, (v) => { st.hp = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(makeRangeField('Move Speed', st.moveSpeed ?? 5, 0, 16, 0.2, (v) => { st.moveSpeed = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(makeRangeField('Attack Rate', st.attackRate ?? 1.5, 0.2, 6, 0.1, (v) => { st.attackRate = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(makeRangeField('Damage', st.damage ?? 15, 2, 100, 1, (v) => { st.damage = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    statsCard.appendChild(makeRangeField('Score', st.scoreValue ?? 100, 10, 5000, 10, (v) => { st.scoreValue = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    body.appendChild(statsCard);

    const hb = (activeAsset.hitbox = activeAsset.hitbox || { shape: 'box', size: [1, 1.8, 1], offset: [0, 0.9, 0] });
    hb.offset = hb.offset || [0, 1, 0];
    const hbCard = makeCard('Hitbox & CritZone');
    hbCard.appendChild(
      makeSelectField('Shape', hb.shape || 'box', ['box', 'cylinder'], (v) => {
        hb.shape = v;
        if (v === 'cylinder') { hb.radius = hb.radius || 0.7; hb.height = hb.height || 1.6; }
        else { hb.size = hb.size || [1, 1.8, 1]; }
        callbacks.onMutate('inspector', true);
      })
    );
    hbCard.appendChild(makeVec3Field('Offset', hb.offset, 0.05, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    if (hb.shape === 'cylinder') {
      hbCard.appendChild(makeRangeField('Radius', hb.radius ?? 0.6, 0.1, 4, 0.05, (v) => { hb.radius = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
      hbCard.appendChild(makeRangeField('Height', hb.height ?? 1.6, 0.2, 6, 0.05, (v) => { hb.height = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    } else {
      hb.size = hb.size || [1, 1.8, 1];
      hbCard.appendChild(makeVec3Field('Size', hb.size, 0.05, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    }
    body.appendChild(hbCard);

    // Linked Enemy Audio directly under the Enemy!
    body.appendChild(buildLinkedAudioCard(
      'Enemy Audio (Spawn / Hit / Ability / Shoot)',
      [
        { label: 'Spawning', match: (s) => s.category === 'enemy' && s.subcategory === 'spawn' && s.enemyId === activeAsset.id, fallbackId: 'enemy_spawn', createCfg: { id: `enemy_${activeAsset.id}_spawn`, name: `${activeAsset.name || activeAsset.id} — Spawn`, category: 'enemy', subcategory: 'spawn', enemyId: activeAsset.id } },
        { label: 'Getting Hit', match: (s) => s.category === 'enemy' && s.subcategory === 'hit' && s.enemyId === activeAsset.id, fallbackId: 'enemy_hit', createCfg: { id: `enemy_${activeAsset.id}_hit`, name: `${activeAsset.name || activeAsset.id} — Hit`, category: 'enemy', subcategory: 'hit', enemyId: activeAsset.id } },
        { label: 'Ability Charge', match: (s) => s.category === 'enemy' && s.subcategory === 'ability' && s.enemyId === activeAsset.id, fallbackId: 'enemy_ability_charge', createCfg: { id: `enemy_${activeAsset.id}_ability`, name: `${activeAsset.name || activeAsset.id} — Ability`, category: 'enemy', subcategory: 'ability', enemyId: activeAsset.id } },
        { label: 'Shooting', match: (s) => s.category === 'enemy' && s.subcategory === 'shoot' && s.enemyId === activeAsset.id, fallbackId: 'enemy_shoot_drone', createCfg: { id: `enemy_${activeAsset.id}_shoot`, name: `${activeAsset.name || activeAsset.id} — Shoot`, category: 'enemy', subcategory: 'shoot', enemyId: activeAsset.id } },
      ],
      audioList,
      activeAsset.name || activeAsset.id,
      callbacks
    ));

    // Linked Enemy Animations directly under the Enemy!
    body.appendChild(buildLinkedAnimCard(
      'Enemy Animations (Keyframe Editor)',
      [
        { label: 'Spawning', match: (a) => a.ownerType === 'enemy' && a.ownerId === activeAsset.id && a.clipType === 'spawn', presetKey: 'enemy_spawn', createCfg: { id: `enemy_${activeAsset.id}_spawn`, name: `${activeAsset.name || activeAsset.id} — Spawn`, ownerType: 'enemy', ownerId: activeAsset.id, clipType: 'spawn' } },
        { label: 'Idle / Hover', match: (a) => a.ownerType === 'enemy' && a.ownerId === activeAsset.id && a.clipType === 'idle', presetKey: 'enemy_idle', createCfg: { id: `enemy_${activeAsset.id}_idle`, name: `${activeAsset.name || activeAsset.id} — Idle`, ownerType: 'enemy', ownerId: activeAsset.id, clipType: 'idle' } },
        { label: 'Moving / Stride', match: (a) => a.ownerType === 'enemy' && a.ownerId === activeAsset.id && a.clipType === 'move', presetKey: 'enemy_move', createCfg: { id: `enemy_${activeAsset.id}_move`, name: `${activeAsset.name || activeAsset.id} — Move`, ownerType: 'enemy', ownerId: activeAsset.id, clipType: 'move' } },
        { label: 'Dash / Lunge', match: (a) => a.ownerType === 'enemy' && a.ownerId === activeAsset.id && a.clipType === 'dash', presetKey: 'enemy_dash', createCfg: { id: `enemy_${activeAsset.id}_dash`, name: `${activeAsset.name || activeAsset.id} — Dash Lunge`, ownerType: 'enemy', ownerId: activeAsset.id, clipType: 'dash' } },
        { label: 'Shoot / Recoil', match: (a) => a.ownerType === 'enemy' && a.ownerId === activeAsset.id && a.clipType === 'attack', presetKey: 'enemy_attack', createCfg: { id: `enemy_${activeAsset.id}_attack`, name: `${activeAsset.name || activeAsset.id} — Shoot`, ownerType: 'enemy', ownerId: activeAsset.id, clipType: 'attack' } },
        { label: 'Melee Strike', match: (a) => a.ownerType === 'enemy' && a.ownerId === activeAsset.id && a.clipType === 'melee', presetKey: 'enemy_melee', createCfg: { id: `enemy_${activeAsset.id}_melee`, name: `${activeAsset.name || activeAsset.id} — Melee Strike`, ownerType: 'enemy', ownerId: activeAsset.id, clipType: 'melee' } },
        { label: 'Energy Blast', match: (a) => a.ownerType === 'enemy' && a.ownerId === activeAsset.id && a.clipType === 'blast', presetKey: 'enemy_blast', createCfg: { id: `enemy_${activeAsset.id}_blast`, name: `${activeAsset.name || activeAsset.id} — Energy Blast`, ownerType: 'enemy', ownerId: activeAsset.id, clipType: 'blast' } },
        { label: 'Death', match: (a) => a.ownerType === 'enemy' && a.ownerId === activeAsset.id && a.clipType === 'death', presetKey: 'enemy_death', createCfg: { id: `enemy_${activeAsset.id}_death`, name: `${activeAsset.name || activeAsset.id} — Death`, ownerType: 'enemy', ownerId: activeAsset.id, clipType: 'death' } },
      ],
      animList,
      activeAsset.name || activeAsset.id,
      callbacks
    ));
  } else if (tab === 'player') {
    body.appendChild(metaCard);
    const hud = (activeAsset.hud = activeAsset.hud || { visible: true, wristPos: [-0.04, 0.007, 0.18], wristRot: [-0.05, 0, 0], wristScale: 1, crosshairVisible: true, crosshairColor: '#ffffff', crosshairScale: 1 });
    hud.wristPos = hud.wristPos || [-0.04, 0.007, 0.18];
    hud.wristRot = hud.wristRot || [-0.05, 0, 0];
    hud.layout = hud.layout || {
      showPanel: true,
      bgColor: '#14201e',
      borderColor: '#00e07a',
      health:   { visible: true, x: 18,  y: 40,  w: 46, h: 538, color: '#57f2af' },
      shield:   { visible: true, x: 76,  y: 40,  w: 26, h: 538, color: '#6bebff' },
      ultimate: { visible: true, x: 114, y: 40,  w: 26, h: 478, color: '#f5c2e7' },
      dash:     { visible: true, x: 206, y: 112, size: 66, color: '#b794f4' },
      grenade:  { visible: true, x: 206, y: 312, size: 66, color: '#b794f4' },
      melee:    { visible: true, x: 206, y: 486, size: 66, color: '#b794f4' },
    };
    if (!hud.layout.ultimate) {
      hud.layout.ultimate = { visible: true, x: 114, y: 40, w: 26, h: 478, color: '#f5c2e7' };
    }

    body.appendChild(buildWristHudLayoutCard(hud.layout, callbacks));

    const hudCard = makeCard('Player Wrist HUD & Crosshair');
    hudCard.appendChild(makeToggleField('Wrist HUD', hud.visible !== false, (v) => { hud.visible = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
    hudCard.appendChild(makeRangeField('Wrist Scale', hud.wristScale ?? 1, 0.3, 2.2, 0.05, (v) => { hud.wristScale = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    hudCard.appendChild(makeToggleField('Crosshair', hud.crosshairVisible !== false, (v) => { hud.crosshairVisible = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
    hudCard.appendChild(makeColorField('Crosshair Color', hud.crosshairColor || '#ffffff', (v) => { hud.crosshairColor = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    hudCard.appendChild(makeRangeField('Crosshair Size', hud.crosshairScale ?? 1, 0.4, 2.5, 0.05, (v) => { hud.crosshairScale = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    body.appendChild(hudCard);

    // Linked Player Audio directly under Player & HUD!
    body.appendChild(buildLinkedAudioCard(
      'Player Audio (Abilities & Damage)',
      [
        { label: 'Air Dash', match: (s) => s.id === 'player_dash', fallbackId: 'player_dash', createCfg: { id: 'player_dash', name: 'Player — Air Dash', category: 'player', subcategory: 'ability' } },
        { label: 'Shield Shatter', match: (s) => s.id === 'player_shield_break', fallbackId: 'player_shield_break', createCfg: { id: 'player_shield_break', name: 'Player — Shield Shatter', category: 'player', subcategory: 'damage' } },
      ],
      audioList,
      'Player & HUD',
      callbacks
    ));

    // Linked Player Arm Animations directly under Player & HUD!
    body.appendChild(buildLinkedAnimCard(
      'Player Animations (Arm & Abilities)',
      [
        { label: 'Melee Strike', match: (a) => a.ownerType === 'player' && a.clipType === 'melee', presetKey: 'player_melee', createCfg: { id: 'player_melee', name: 'Player Arm — Melee Strike', ownerType: 'player', ownerId: activeAsset.id || 'simulant_player', clipType: 'melee' } },
        { label: 'Energy Blast', match: (a) => a.ownerType === 'player' && a.clipType === 'blast', presetKey: 'player_blast', createCfg: { id: 'player_blast', name: 'Player Arm — Energy Blast', ownerType: 'player', ownerId: activeAsset.id || 'simulant_player', clipType: 'blast' } },
      ],
      animList,
      'Player & HUD',
      callbacks
    ));
  } else if (tab === 'audio') {
    metaCard.appendChild(makeSelectField('Category', activeAsset.category || 'weapon', ['map', 'surface', 'enemy', 'weapon', 'player'], (v) => { activeAsset.category = v; callbacks.onMutate('inspector', true); }));
    metaCard.appendChild(makeSelectField('Event / Type', activeAsset.subcategory || 'fire', ['music', 'ambient', 'walk', 'spawn', 'hit', 'ability', 'shoot', 'fire', 'reload', 'damage'], (v) => { activeAsset.subcategory = v; callbacks.onMutate('inspector', true); }));
    if (activeAsset.category === 'map' || activeAsset.category === 'surface') {
      metaCard.appendChild(makeTextField('Map ID', activeAsset.mapId || 'the_spire', (v) => { activeAsset.mapId = v; callbacks.onMutate('inspector', false); }));
    }
    if (activeAsset.category === 'surface') {
      metaCard.appendChild(makeSelectField('Surface', activeAsset.surface || 'grass', ['grass', 'stone', 'glass', 'metal'], (v) => { activeAsset.surface = v; callbacks.onMutate('inspector', false); }));
    }
    if (activeAsset.category === 'enemy') {
      metaCard.appendChild(makeSelectField('Enemy ID', activeAsset.enemyId || enemyIds[0] || 'drone', enemyIds, (v) => { activeAsset.enemyId = v; callbacks.onMutate('inspector', false); }));
    }
    if (activeAsset.category === 'weapon') {
      metaCard.appendChild(makeTextField('Weapon ID', activeAsset.weaponId || 'tilida', (v) => { activeAsset.weaponId = v; callbacks.onMutate('inspector', false); }));
    }
    body.appendChild(metaCard);

    const masterCard = makeCard('Master Bus & Saturation', {
      label: '▶ Play Sound',
      className: 'mini-btn accent',
      onClick: () => callbacks.onPlayAudio?.(),
    });
    masterCard.appendChild(makeRangeField('Master Gain', activeAsset.masterGain ?? 0.8, 0.05, 1.5, 0.02, (v) => { activeAsset.masterGain = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    masterCard.appendChild(makeRangeField('Drive / Grit', activeAsset.drive ?? 0.15, 0, 1, 0.02, (v) => { activeAsset.drive = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    masterCard.appendChild(makeToggleField('Loop Sound', !!activeAsset.loop, (v) => { activeAsset.loop = v; callbacks.onMutate('inspector', false); callbacks.onCommit(); }));
    body.appendChild(masterCard);
  } else if (tab === 'animations') {
    const ownerType = activeAsset.ownerType || 'weapon';
    metaCard.appendChild(
      makeSelectField('Owner Type', ownerType, ['weapon', 'enemy', 'player'], (v) => {
        activeAsset.ownerType = v;
        if (v === 'weapon') activeAsset.ownerId = (weaponIds || [])[0] || 'tilida';
        else if (v === 'enemy') activeAsset.ownerId = (enemyIds || [])[0] || 'drone';
        else activeAsset.ownerId = 'simulant_player';
        callbacks.onMutate('inspector', true);
      })
    );
    const ownerChoices = ownerType === 'weapon'
      ? (weaponIds?.length ? weaponIds : ['tilida'])
      : ownerType === 'enemy'
        ? (enemyIds?.length ? enemyIds : ['drone'])
        : ['simulant_player'];
    metaCard.appendChild(
      makeSelectField('Target Object', activeAsset.ownerId || ownerChoices[0], ownerChoices, (v) => {
        activeAsset.ownerId = v;
        callbacks.onMutate('inspector', true);
      })
    );
    metaCard.appendChild(
      makeSelectField('Clip Type', activeAsset.clipType || 'reload', ['reload', 'fire', 'equip', 'spawn', 'idle', 'move', 'dash', 'attack', 'melee', 'blast', 'death'], (v) => {
        activeAsset.clipType = v;
        callbacks.onMutate('inspector', true);
      })
    );
    metaCard.appendChild(
      makeSelectField('Behavior VFX', activeAsset.fx || 'none', ['none', 'spawn_teleport', 'death_shatter', 'spider_dash', 'energy_blast'], (v) => {
        activeAsset.fx = v;
        callbacks.onMutate('inspector', true);
      })
    );
    body.appendChild(metaCard);

    const clipCard = makeCard('Playback & Timing');
    clipCard.appendChild(makeRangeField('Duration (s)', activeAsset.duration ?? 1.5, 0.1, 6, 0.05, (v) => { activeAsset.duration = v; callbacks.onMutate('inspector', true); }, callbacks.onCommit));
    clipCard.appendChild(makeRangeField('Speed', activeAsset.speed ?? 1, 0.25, 2.5, 0.05, (v) => { activeAsset.speed = v; callbacks.onMutate('inspector', true); }, callbacks.onCommit));
    clipCard.appendChild(makeRangeField('FPS', activeAsset.fps ?? 60, 12, 120, 6, (v) => { activeAsset.fps = Math.round(v); callbacks.onMutate('inspector', true); }, callbacks.onCommit));
    clipCard.appendChild(makeToggleField('Loop Clip', activeAsset.loop !== false, (v) => { activeAsset.loop = v; callbacks.onMutate('inspector', true); callbacks.onCommit(); }));
    body.appendChild(clipCard);
  } else {
    metaCard.appendChild(
      makeSelectField('Theme', activeAsset.theme || 'obsidian_sky', ['obsidian_sky', 'solar_spire', 'cobalt_void', 'crimson_core'], (v) => {
        activeAsset.theme = v;
        callbacks.onMutate('inspector', true);
      })
    );
    body.appendChild(metaCard);

    // Linked Map Music, Ambient Background & Surface Walk Audio directly under Map / Spire!
    body.appendChild(buildLinkedAudioCard(
      'Map Audio (Music, Ambience & Surface Walk)',
      [
        { label: 'Background Music', match: (s) => s.category === 'map' && s.subcategory === 'music' && s.mapId === activeAsset.id, fallbackId: 'map_spire_music', createCfg: { id: `map_${activeAsset.id}_music`, name: `${activeAsset.name || activeAsset.id} — Music`, category: 'map', subcategory: 'music', mapId: activeAsset.id, loop: true } },
        { label: 'Ambient Wind', match: (s) => s.category === 'map' && s.subcategory === 'ambient' && s.mapId === activeAsset.id, fallbackId: 'map_spire_wind', createCfg: { id: `map_${activeAsset.id}_wind`, name: `${activeAsset.name || activeAsset.id} — Ambience`, category: 'map', subcategory: 'ambient', mapId: activeAsset.id, loop: true } },
        { label: 'Walk: Grass', match: (s) => s.category === 'surface' && s.surface === 'grass', fallbackId: 'walk_grass', createCfg: { id: `walk_${activeAsset.id}_grass`, name: 'Walk — Grass', category: 'surface', subcategory: 'walk', mapId: activeAsset.id, surface: 'grass' } },
        { label: 'Walk: Stone', match: (s) => s.category === 'surface' && s.surface === 'stone', fallbackId: 'walk_stone', createCfg: { id: `walk_${activeAsset.id}_stone`, name: 'Walk — Stone', category: 'surface', subcategory: 'walk', mapId: activeAsset.id, surface: 'stone' } },
        { label: 'Walk: Glass', match: (s) => s.category === 'surface' && s.surface === 'glass', fallbackId: 'walk_glass', createCfg: { id: `walk_${activeAsset.id}_glass`, name: 'Walk — Glass', category: 'surface', subcategory: 'walk', mapId: activeAsset.id, surface: 'glass' } },
      ],
      audioList,
      activeAsset.name || activeAsset.id,
      callbacks
    ));
  }
}

function buildLinkedAudioCard(title, slots, audioList = [], ownerLabel = 'Asset', callbacks, headerAction = null) {
  const card = makeCard(title, headerAction);
  slots.forEach((slot) => {
    const exact = audioList.find(slot.match);
    const sound = exact || audioList.find((s) => s.id === slot.fallbackId);
    const row = document.createElement('div');
    row.className = 'audio-link-row';

    const info = document.createElement('div');
    info.className = 'audio-link-info';
    const layerCount = sound?.layers?.length || 0;
    info.innerHTML = `<strong>${slot.label}</strong><span>${sound ? `${sound.name || sound.id} • ${layerCount} layers` : 'Not created yet'}</span>`;

    const btns = document.createElement('div');
    btns.className = 'audio-link-btns';

    if (sound) {
      const playB = document.createElement('button');
      playB.className = 'mini-btn';
      playB.textContent = '▶';
      playB.title = `Preview ${slot.label}`;
      playB.addEventListener('click', () => callbacks.onPlaySoundById?.(sound.id));
      btns.appendChild(playB);
    }

    const editB = document.createElement('button');
    editB.className = 'mini-btn accent';
    editB.textContent = 'Edit & Mix';
    editB.title = `Open ${slot.label} in the Multi-Track Audio Mixer`;
    editB.addEventListener('click', () =>
      callbacks.onOpenAudioMixer?.(exact ? exact.id : null, slot.fallbackId, slot.createCfg, ownerLabel)
    );
    btns.appendChild(editB);

    row.append(info, btns);
    card.appendChild(row);
  });
  return card;
}

function buildLinkedAnimCard(title, slots, animList = [], ownerLabel = 'Asset', callbacks) {
  const card = makeCard(title);
  slots.forEach((slot) => {
    const clip = (animList || []).find(slot.match);
    const preset = ANIM_PRESETS[slot.presetKey] || ANIM_PRESETS.tactical_reload;
    const row = document.createElement('div');
    row.className = 'audio-link-row';

    const info = document.createElement('div');
    info.className = 'audio-link-info';
    if (clip) {
      const trackCount = clip.tracks?.length || 0;
      const dur = `${(Number(clip.duration) || 1.5).toFixed(2)}s`;
      info.innerHTML = `<strong>${slot.label}</strong><span>${clip.name || clip.id} • ${dur} • ${trackCount} tracks</span>`;
    } else {
      const trackCount = preset?.tracks?.length || 0;
      const dur = `${(Number(preset?.duration) || 1.5).toFixed(2)}s`;
      info.innerHTML = `<strong>${slot.label}</strong><span>Preset: ${preset?.label || 'Default'} • ${dur} • ${trackCount} tracks</span>`;
    }

    const btns = document.createElement('div');
    btns.className = 'audio-link-btns';

    const playB = document.createElement('button');
    playB.className = 'mini-btn';
    playB.textContent = '▶';
    playB.title = `Preview ${slot.label} right here in 3D`;
    playB.addEventListener('click', () =>
      callbacks.onPreviewAnimInView?.(clip ? clip.id : null, slot.presetKey)
    );
    btns.appendChild(playB);

    const editB = document.createElement('button');
    editB.className = 'mini-btn accent';
    editB.textContent = 'Edit Anim';
    editB.title = `Open ${slot.label} in the Animation Keyframe Editor`;
    editB.addEventListener('click', () =>
      callbacks.onOpenAnimEditor?.(clip ? clip.id : null, slot.presetKey, slot.createCfg, ownerLabel)
    );
    btns.appendChild(editB);

    row.append(info, btns);
    card.appendChild(row);
  });
  return card;
}

function renderMapObjectInspector(body, targetLabel, map, selection, enemyIds, gizmoMode, callbacks) {
  const { collection, index } = selection;
  if (collection === 'spawn' && map.spawn) {
    targetLabel.textContent = 'Player Spawn';
    map.spawn.pos = map.spawn.pos || [0, 0, 0];
    const card = makeCard('Player Spawn');
    card.appendChild(makeVec3Field('Position', map.spawn.pos, 0.5, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    card.appendChild(makeRangeField('Yaw', map.spawn.yaw ?? 0, -3.14, 3.14, 0.05, (v) => { map.spawn.yaw = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    body.appendChild(card);
    return;
  }

  const item = map[collection]?.[index];
  if (!item) return;

  targetLabel.textContent = `${collection.slice(0, -1)}: ${item.name || item.id || index}`;
  const card = makeCard(`Selected ${collection.slice(0, -1)}`, [
    { label: 'Copy', className: 'mini-btn', onClick: () => callbacks.onCopySelected?.() },
    { label: 'Cut', className: 'mini-btn', onClick: () => callbacks.onCutSelected?.() },
    { label: '✕ Delete', className: 'mini-btn danger', onClick: () => callbacks.onDeleteSelected?.() },
  ]);

  // Inline Mouse Tool buttons for Map objects
  const gizmoRow = document.createElement('div');
  gizmoRow.className = 'field-row';
  const gLbl = document.createElement('label');
  gLbl.textContent = 'Mouse Tool';
  const gBtns = document.createElement('div');
  gBtns.className = 'gizmo-inline-row';
  [
    ['translate', 'Move (W)'],
    ['rotate', 'Rotate (E)'],
    ['scale', 'Resize (R)'],
  ].forEach(([mode, label]) => {
    const b = document.createElement('button');
    b.className = 'mini-btn' + (gizmoMode === mode ? ' accent' : '');
    b.textContent = label;
    b.addEventListener('click', () => callbacks.onSetGizmoMode?.(mode));
    gBtns.appendChild(b);
  });
  gizmoRow.append(gLbl, gBtns);
  card.appendChild(gizmoRow);

  if ('name' in item || collection === 'platforms' || collection === 'encounters' || collection === 'trees' || collection === 'formations') {
    card.appendChild(makeTextField('Name', item.name || '', (v) => { item.name = v; callbacks.onMutate('inspector', true); }));
  } else {
    card.appendChild(makeTextField('ID', item.id || '', (v) => { item.id = v; callbacks.onMutate('inspector', true); }));
  }

  if (collection === 'platforms') {
    card.appendChild(
      makeSelectField('Type', item.type || 'static', ['static', 'floating', 'moving', 'glass'], (v) => {
        item.type = v;
        callbacks.onMutate('inspector', true);
      })
    );
  } else if (collection === 'trees') {
    card.appendChild(
      makeSelectField('Canopy Style', item.crown || 'discs', ['discs', 'pine'], (v) => {
        item.crown = v;
        callbacks.onMutate('inspector', true);
      })
    );
    card.appendChild(makeRangeField('Height', item.height ?? 6, 2, 18, 0.2, (v) => { item.height = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Trunk H', item.trunk ?? 3.3, 0.8, 12, 0.2, (v) => { item.trunk = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Crown W', item.crownWidth ?? 4.2, 1.2, 12, 0.2, (v) => { item.crownWidth = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
  } else if (collection === 'formations') {
    card.appendChild(
      makeSelectField('Formation', item.preset || 'rock', ['rock', 'pillar', 'cover'], (v) => {
        item.preset = v;
        callbacks.onMutate('inspector', true);
      })
    );
  } else if (collection === 'gates') {
    card.appendChild(makeTextField('Trigger', item.trigger || '', (v) => { item.trigger = v; callbacks.onMutate('inspector', true); }));
  } else if (collection === 'encounters') {
    card.appendChild(
      makeSelectField('Enemy ID', item.enemyId || enemyIds[0] || 'drone', enemyIds, (v) => {
        item.enemyId = v;
        callbacks.onMutate('inspector', true);
      })
    );
    card.appendChild(makeRangeField('Count', item.count ?? 1, 1, 12, 1, (v) => { item.count = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
  }

  item.pos = item.pos || [0, 0, 0];
  card.appendChild(makeVec3Field('Position', item.pos, 0.5, () => callbacks.onMutate('inspector', false), callbacks.onCommit));

  if (collection === 'platforms' || collection === 'gates' || collection === 'formations') {
    item.rot = item.rot || [0, 0, 0];
    item.scale = item.scale || (collection === 'formations' ? [1, 1, 1] : [5, 1, 5]);
    const maxS = collection === 'formations' ? 6 : 40;
    const stepS = collection === 'formations' ? 0.1 : 0.2;
    card.appendChild(makeVec3Field('Rotation', item.rot, 0.05, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    card.appendChild(makeVec3Field('Size / Scale', item.scale, stepS, () => callbacks.onMutate('inspector', false), callbacks.onCommit));
    card.appendChild(makeRangeField('Width (X)', item.scale[0], 0.2, maxS, stepS, (v) => { item.scale[0] = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Height (Y)', item.scale[1], 0.1, maxS, stepS, (v) => { item.scale[1] = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
    card.appendChild(makeRangeField('Depth (Z)', item.scale[2], 0.2, maxS, stepS, (v) => { item.scale[2] = v; callbacks.onMutate('inspector', false); }, callbacks.onCommit));
  }

  body.appendChild(card);
}

let activeHudWidgetKey = 'health';
let selectedHudWidgets = new Set(['health']);
let hudGridVisible = true;
let hudSnapEnabled = true;
let hudGridStep = 10;

function buildWristHudLayoutCard(L, callbacks) {
  const card = makeCard('Wrist HUD Layout Studio', {
    label: '⤢ Expand 1:1',
    className: 'mini-btn accent',
    onClick: () => openExpandedHudModal(L, callbacks, drawPreview, renderControls),
  });

  // Top toolbar: Panel BG, Show Grid, Snap to Grid, Grid Step
  const topBar = document.createElement('div');
  topBar.style.display = 'flex';
  topBar.style.flexWrap = 'wrap';
  topBar.style.alignItems = 'center';
  topBar.style.gap = '8px';
  topBar.style.fontSize = '11px';
  topBar.style.color = 'var(--text-muted)';

  const mkInlineCheck = (label, checked, onChange) => {
    const lbl = document.createElement('label');
    lbl.style.display = 'inline-flex';
    lbl.style.alignItems = 'center';
    lbl.style.gap = '4px';
    lbl.style.cursor = 'pointer';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    cb.style.accentColor = 'var(--accent)';
    cb.addEventListener('change', () => onChange(cb.checked));
    lbl.append(cb, document.createTextNode(label));
    return lbl;
  };

  topBar.appendChild(mkInlineCheck('Black BG', L.showPanel !== false, (v) => {
    L.showPanel = v;
    drawPreview();
    callbacks.onMutate('inspector', false);
    callbacks.onCommit?.();
  }));

  topBar.appendChild(mkInlineCheck('Grid', hudGridVisible, (v) => {
    hudGridVisible = v;
    drawPreview();
  }));

  topBar.appendChild(mkInlineCheck('Snap', hudSnapEnabled, (v) => {
    hudSnapEnabled = v;
  }));

  const stepSel = document.createElement('select');
  stepSel.style.background = 'var(--panel)';
  stepSel.style.border = '1px solid var(--border)';
  stepSel.style.borderRadius = '4px';
  stepSel.style.fontSize = '11px';
  stepSel.style.padding = '2px 4px';
  stepSel.style.color = 'var(--text)';
  [4, 8, 10, 16, 20].forEach((n) => {
    const o = document.createElement('option');
    o.value = String(n);
    o.textContent = `${n}px`;
    if (n === hudGridStep) o.selected = true;
    stepSel.appendChild(o);
  });
  stepSel.addEventListener('change', () => {
    hudGridStep = Number(stepSel.value) || 10;
    drawPreview();
  });
  topBar.appendChild(stepSel);
  card.appendChild(topBar);

  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.gap = '10px';
  wrap.style.alignItems = 'flex-start';

  // Crisp interactive 300x600 Wrist HUD canvas (scaled to 165x330 inline)
  const canvas = document.createElement('canvas');
  canvas.width = 300;
  canvas.height = 600;
  canvas.style.width = '165px';
  canvas.style.height = '330px';
  canvas.style.borderRadius = '6px';
  canvas.style.border = '1px solid var(--border-strong)';
  canvas.style.cursor = 'default';
  canvas.style.flexShrink = '0';
  canvas.style.background = 'repeating-conic-gradient(#d8e0ea 0% 25%, #f3f6fa 0% 50%) 50% / 14px 14px';

  const coordsTag = document.createElement('div');
  coordsTag.style.fontSize = '10.5px';
  coordsTag.style.fontFamily = 'var(--font-mono)';
  coordsTag.style.color = 'var(--text-muted)';

  const keys = [
    ['health', 'Health Bar', 'bar'],
    ['shield', 'Shield Bar', 'bar'],
    ['ultimate', 'Ultimate Bar', 'bar'],
    ['dash', 'Dash Icon', 'icon'],
    ['grenade', 'Grenade', 'icon'],
    ['melee', 'Melee', 'icon'],
  ];

  const snapVal = (v) => (hudSnapEnabled ? Math.round(v / hudGridStep) * hudGridStep : Math.round(v));

  const getWidgetRect = (key) => {
    const meta = keys.find(([k]) => k === key);
    const item = L[key];
    if (!meta || !item) return null;
    if (meta[2] === 'bar') {
      return { x: item.x, y: item.y, w: item.w, h: item.h, kind: 'bar' };
    }
    const s = item.size || 66;
    return { x: item.x - s / 2, y: item.y - s / 2, w: s, h: s, kind: 'icon' };
  };

  const getResizeHandles = (r) => {
    if (!r) return [];
    const handles = [
      { id: 'nw', x: r.x, y: r.y, cursor: 'nwse-resize' },
      { id: 'ne', x: r.x + r.w, y: r.y, cursor: 'nesw-resize' },
      { id: 'sw', x: r.x, y: r.y + r.h, cursor: 'nesw-resize' },
      { id: 'se', x: r.x + r.w, y: r.y + r.h, cursor: 'nwse-resize' },
    ];
    if (r.kind === 'bar') {
      handles.push(
        { id: 'n', x: r.x + r.w / 2, y: r.y, cursor: 'ns-resize' },
        { id: 's', x: r.x + r.w / 2, y: r.y + r.h, cursor: 'ns-resize' },
        { id: 'w', x: r.x, y: r.y + r.h / 2, cursor: 'ew-resize' },
        { id: 'e', x: r.x + r.w, y: r.y + r.h / 2, cursor: 'ew-resize' }
      );
    }
    return handles;
  };

  const paintCanvas = (targetCanvas) => {
    const ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, 300, 600);

    if (L.showPanel !== false) {
      ctx.fillStyle = L.bgColor || '#14201e';
      ctx.fillRect(0, 0, 300, 600);
      ctx.strokeStyle = L.borderColor || '#00e07a';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, 294, 594);
    }

    // Helper Grid & Center Crosshair Guides
    if (hudGridVisible) {
      const step = Math.max(4, hudGridStep);
      ctx.strokeStyle = L.showPanel !== false ? 'rgba(255,255,255,0.09)' : 'rgba(24,34,47,0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = step; x < 300; x += step) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, 600);
      }
      for (let y = step; y < 600; y += step) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(300, y + 0.5);
      }
      ctx.stroke();

      // Center guide lines
      ctx.strokeStyle = 'rgba(9,105,218,0.45)';
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(150.5, 0);
      ctx.lineTo(150.5, 600);
      ctx.moveTo(0, 300.5);
      ctx.lineTo(300, 300.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const drawBar = (b, fill) => {
      if (!b || b.visible === false) return;
      ctx.fillStyle = L.showPanel !== false ? 'rgba(255,255,255,0.14)' : 'rgba(24,34,47,0.18)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      const fh = b.h * fill;
      ctx.fillStyle = b.color || '#57f2af';
      ctx.fillRect(b.x, b.y + (b.h - fh), b.w, fh);
    };
    drawBar(L.health, 0.92);
    drawBar(L.shield, 0.78);
    drawBar(L.ultimate, 0.65);

    const drawIcon = (ic, sym) => {
      if (!ic || ic.visible === false) return;
      const s = ic.size || 66;
      ctx.strokeStyle = ic.color || '#b794f4';
      ctx.fillStyle = ic.color || '#b794f4';
      ctx.lineWidth = 5;
      ctx.strokeRect(ic.x - s / 2, ic.y - s / 2, s, s);
      ctx.font = `700 ${Math.max(18, Math.round(s * 0.42))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sym, ic.x, ic.y);
    };
    drawIcon(L.dash, '»');
    drawIcon(L.grenade, '●');
    drawIcon(L.melee, '⚡');

    // Draw selection box on ALL selected widgets + resize handles on active widget
    selectedHudWidgets.forEach((key) => {
      const r = getWidgetRect(key);
      if (!r || L[key]?.visible === false) return;
      ctx.strokeStyle = key === activeHudWidgetKey ? '#0969da' : 'rgba(9,105,218,0.65)';
      ctx.lineWidth = key === activeHudWidgetKey ? 3 : 2;
      ctx.strokeRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
    });

    const selRect = getWidgetRect(activeHudWidgetKey);
    if (selRect && L[activeHudWidgetKey]?.visible !== false) {
      const handles = getResizeHandles(selRect);
      handles.forEach((h) => {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0969da';
        ctx.lineWidth = 3;
        ctx.fillRect(h.x - 7, h.y - 7, 14, 14);
        ctx.strokeRect(h.x - 7, h.y - 7, 14, 14);
      });

      coordsTag.textContent = selectedHudWidgets.size > 1
        ? `${selectedHudWidgets.size} selected (Shift+Click) • ${activeHudWidgetKey}`
        : (selRect.kind === 'bar'
          ? `${activeHudWidgetKey}: X:${Math.round(selRect.x)} Y:${Math.round(selRect.y)} W:${Math.round(selRect.w)} H:${Math.round(selRect.h)}`
          : `${activeHudWidgetKey}: X:${Math.round(L[activeHudWidgetKey].x)} Y:${Math.round(L[activeHudWidgetKey].y)} Size:${Math.round(selRect.w)}`);
    }
  };

  const drawPreview = () => paintCanvas(canvas);

  const attachCanvasInteraction = (targetCanvas, onRedraw) => {
    let mode = null; // 'move' | handleId ('nw','ne','sw','se','n','s','e','w')
    let targetKey = null;
    let startPt = null;
    let startStates = null;

    const getPt = (e) => {
      const r = targetCanvas.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) / r.width) * 300,
        y: ((e.clientY - r.top) / r.height) * 600,
      };
    };

    const hitHandle = (pt) => {
      const selRect = getWidgetRect(activeHudWidgetKey);
      if (!selRect || L[activeHudWidgetKey]?.visible === false) return null;
      for (const h of getResizeHandles(selRect)) {
        if (Math.abs(pt.x - h.x) <= 14 && Math.abs(pt.y - h.y) <= 14) return h;
      }
      return null;
    };

    const hitWidget = (pt) => {
      for (const [key] of [...keys].reverse()) {
        const r = getWidgetRect(key);
        if (!r || L[key]?.visible === false) continue;
        if (pt.x >= r.x - 6 && pt.x <= r.x + r.w + 6 && pt.y >= r.y - 6 && pt.y <= r.y + r.h + 6) {
          return key;
        }
      }
      return null;
    };

    targetCanvas.addEventListener('pointerdown', (e) => {
      const pt = getPt(e);
      const handle = hitHandle(pt);
      if (handle) {
        mode = handle.id;
        targetKey = activeHudWidgetKey;
      } else {
        const hit = hitWidget(pt);
        if (!hit) return;
        if (e.shiftKey) {
          if (selectedHudWidgets.has(hit) && selectedHudWidgets.size > 1) {
            selectedHudWidgets.delete(hit);
          } else {
            selectedHudWidgets.add(hit);
          }
          activeHudWidgetKey = selectedHudWidgets.has(hit) ? hit : Array.from(selectedHudWidgets)[0];
        } else {
          if (!selectedHudWidgets.has(hit)) {
            selectedHudWidgets = new Set([hit]);
          }
          activeHudWidgetKey = hit;
        }
        mode = 'move';
        targetKey = activeHudWidgetKey;
      }
      startPt = pt;
      startStates = Object.fromEntries(Array.from(selectedHudWidgets).map((k) => [k, { ...L[k] }]));
      targetCanvas.setPointerCapture(e.pointerId);
      onRedraw();
      renderControls();
    });

    targetCanvas.addEventListener('pointermove', (e) => {
      const pt = getPt(e);
      if (!mode) {
        const handle = hitHandle(pt);
        if (handle) targetCanvas.style.cursor = handle.cursor;
        else targetCanvas.style.cursor = hitWidget(pt) ? 'grab' : 'default';
        return;
      }

      const startState = startStates[targetKey];
      const item = L[targetKey];
      const meta = keys.find(([k]) => k === targetKey);
      const dx = pt.x - startPt.x;
      const dy = pt.y - startPt.y;

      if (mode === 'move') {
        const snappedDx = snapVal(startState.x + dx) - startState.x;
        const snappedDy = snapVal(startState.y + dy) - startState.y;
        for (const k of selectedHudWidgets) {
          const st = startStates[k];
          if (!st || !L[k]) continue;
          L[k].x = Math.max(0, Math.min(296, Math.round(st.x + snappedDx)));
          L[k].y = Math.max(0, Math.min(592, Math.round(st.y + snappedDy)));
        }
      } else if (meta[2] === 'bar') {
        let x0 = startState.x;
        let y0 = startState.y;
        let x1 = startState.x + startState.w;
        let y1 = startState.y + startState.h;
        if (mode.includes('w')) x0 = Math.min(x1 - 8, Math.max(0, snapVal(startState.x + dx)));
        if (mode.includes('e')) x1 = Math.max(x0 + 8, Math.min(300, snapVal(startState.x + startState.w + dx)));
        if (mode.includes('n')) y0 = Math.min(y1 - 16, Math.max(0, snapVal(startState.y + dy)));
        if (mode.includes('s')) y1 = Math.max(y0 + 16, Math.min(600, snapVal(startState.y + startState.h + dy)));
        const dw = Math.max(8, x1 - x0) - startState.w;
        const dh = Math.max(16, y1 - y0) - startState.h;
        item.x = x0;
        item.y = y0;
        item.w = Math.max(8, x1 - x0);
        item.h = Math.max(16, y1 - y0);
        for (const k of selectedHudWidgets) {
          if (k === targetKey) continue;
          const m = keys.find(([kk]) => kk === k);
          if (m?.[2] === 'bar' && startStates[k]) {
            L[k].w = Math.max(8, Math.min(290, startStates[k].w + dw));
            L[k].h = Math.max(16, Math.min(580, startStates[k].h + dh));
          }
        }
      } else {
        const dist = Math.max(Math.abs(pt.x - startState.x), Math.abs(pt.y - startState.y));
        const newSize = Math.max(20, Math.min(180, snapVal(dist * 2)));
        for (const k of selectedHudWidgets) {
          const m = keys.find(([kk]) => kk === k);
          if (m?.[2] === 'icon' && L[k]) L[k].size = newSize;
        }
      }

      onRedraw();
      callbacks.onMutate('inspector', false);
    });

    targetCanvas.addEventListener('pointerup', () => {
      if (!mode) return;
      mode = null;
      callbacks.onCommit?.();
      renderControls();
    });
  };

  attachCanvasInteraction(canvas, drawPreview);

  const controlsCol = document.createElement('div');
  controlsCol.style.flex = '1';
  controlsCol.style.minWidth = '0';
  controlsCol.style.display = 'flex';
  controlsCol.style.flexDirection = 'column';
  controlsCol.style.gap = '6px';

  const renderControls = () => {
    controlsCol.innerHTML = '';

    // Element selector pills
    const pillRow = document.createElement('div');
    pillRow.style.display = 'flex';
    pillRow.style.flexWrap = 'wrap';
    pillRow.style.gap = '3px';
    keys.forEach(([key, label]) => {
      const b = document.createElement('button');
      b.className = 'mini-btn' + (selectedHudWidgets.has(key) ? ' accent' : '');
      b.textContent = label.split(' ')[0];
      b.title = 'Click to select, Shift+Click to multi-select';
      b.addEventListener('click', (e) => {
        if (e.shiftKey) {
          if (selectedHudWidgets.has(key) && selectedHudWidgets.size > 1) selectedHudWidgets.delete(key);
          else selectedHudWidgets.add(key);
          activeHudWidgetKey = selectedHudWidgets.has(key) ? key : Array.from(selectedHudWidgets)[0];
        } else {
          selectedHudWidgets = new Set([key]);
          activeHudWidgetKey = key;
        }
        drawPreview();
        renderControls();
      });
      pillRow.appendChild(b);
    });
    controlsCol.appendChild(pillRow);

    const meta = keys.find(([k]) => k === activeHudWidgetKey) || keys[0];
    const item = L[meta[0]];
    if (!item) return;

    const getSelectedItems = (onlySameKind = false) =>
      Array.from(selectedHudWidgets)
        .filter((k) => {
          if (!L[k]) return false;
          if (!onlySameKind) return true;
          const m = keys.find(([kk]) => kk === k);
          return m?.[2] === meta[2];
        })
        .map((k) => L[k]);

    // Quick Batch Align & Match Size buttons when 2+ HUD elements are selected
    if (selectedHudWidgets.size > 1) {
      const batchRow = document.createElement('div');
      batchRow.style.display = 'flex';
      batchRow.style.flexWrap = 'wrap';
      batchRow.style.gap = '3px';

      const matchSizeBtn = document.createElement('button');
      matchSizeBtn.className = 'mini-btn accent';
      matchSizeBtn.textContent = 'Match Size';
      matchSizeBtn.title = 'Set all selected elements to the exact same size';
      matchSizeBtn.addEventListener('click', () => {
        getSelectedItems(true).forEach((el) => {
          if (meta[2] === 'bar') {
            el.w = item.w;
            el.h = item.h;
          } else {
            el.size = item.size;
          }
        });
        drawPreview();
        callbacks.onMutate('inspector', false);
        callbacks.onCommit?.();
      });

      const alignXBtn = document.createElement('button');
      alignXBtn.className = 'mini-btn';
      alignXBtn.textContent = 'Align X';
      alignXBtn.title = 'Line up all selected elements vertically on the same X';
      alignXBtn.addEventListener('click', () => {
        getSelectedItems(false).forEach((el) => { el.x = item.x; });
        drawPreview();
        callbacks.onMutate('inspector', false);
        callbacks.onCommit?.();
      });

      const alignYBtn = document.createElement('button');
      alignYBtn.className = 'mini-btn';
      alignYBtn.textContent = 'Align Y';
      alignYBtn.title = 'Line up all selected elements horizontally on the same Y';
      alignYBtn.addEventListener('click', () => {
        getSelectedItems(false).forEach((el) => { el.y = item.y; });
        drawPreview();
        callbacks.onMutate('inspector', false);
        callbacks.onCommit?.();
      });

      batchRow.append(matchSizeBtn, alignXBtn, alignYBtn);
      controlsCol.appendChild(batchRow);
    }

    controlsCol.appendChild(makeToggleField('Visible', item.visible !== false, (v) => {
      getSelectedItems(false).forEach((el) => { el.visible = v; });
      drawPreview();
      callbacks.onMutate('inspector', false);
      callbacks.onCommit?.();
    }));
    controlsCol.appendChild(makeRangeField('X Pos', item.x ?? 0, 0, 290, hudSnapEnabled ? hudGridStep : 1, (v) => {
      const next = snapVal(v);
      const dx = next - (item.x ?? 0);
      getSelectedItems(false).forEach((el) => { el.x = Math.max(0, Math.min(296, Math.round((el.x ?? 0) + dx))); });
      drawPreview();
      callbacks.onMutate('inspector', false);
    }, callbacks.onCommit));
    controlsCol.appendChild(makeRangeField('Y Pos', item.y ?? 0, 0, 580, hudSnapEnabled ? hudGridStep : 1, (v) => {
      const next = snapVal(v);
      const dy = next - (item.y ?? 0);
      getSelectedItems(false).forEach((el) => { el.y = Math.max(0, Math.min(592, Math.round((el.y ?? 0) + dy))); });
      drawPreview();
      callbacks.onMutate('inspector', false);
    }, callbacks.onCommit));

    if (meta[2] === 'bar') {
      controlsCol.appendChild(makeRangeField('Width', item.w ?? 40, 8, 280, hudSnapEnabled ? hudGridStep : 1, (v) => {
        const next = Math.max(8, snapVal(v));
        getSelectedItems(true).forEach((el) => { el.w = next; });
        drawPreview();
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit));
      controlsCol.appendChild(makeRangeField('Height', item.h ?? 400, 16, 580, hudSnapEnabled ? hudGridStep : 2, (v) => {
        const next = Math.max(16, snapVal(v));
        getSelectedItems(true).forEach((el) => { el.h = next; });
        drawPreview();
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit));
    } else {
      controlsCol.appendChild(makeRangeField('Size', item.size ?? 66, 20, 160, hudSnapEnabled ? hudGridStep : 2, (v) => {
        const next = Math.max(20, snapVal(v));
        getSelectedItems(true).forEach((el) => { el.size = next; });
        drawPreview();
        callbacks.onMutate('inspector', false);
      }, callbacks.onCommit));
    }

    controlsCol.appendChild(makeColorField('Color', item.color || '#57f2af', (v) => {
      getSelectedItems(false).forEach((el) => { el.color = v; });
      drawPreview();
      callbacks.onMutate('inspector', false);
    }, callbacks.onCommit));

    controlsCol.appendChild(coordsTag);
  };

  function openExpandedHudModal(layout, cbs, syncSmall, syncControls) {
    const existing = document.getElementById('hud-expand-modal');
    if (existing) existing.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'hud-expand-modal';
    backdrop.style.cssText = 'position:fixed;inset:0;z-index:9998;background:rgba(24,34,47,0.48);display:flex;align-items:center;justify-content:center;backdrop-filter:blur(3px);';

    const modal = document.createElement('div');
    modal.style.cssText = 'background:#ffffff;border:1px solid var(--border-strong);border-radius:10px;padding:14px 16px;box-shadow:0 20px 50px rgba(0,0,0,0.25);display:flex;flex-direction:column;gap:10px;';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:16px;';
    header.innerHTML = '<strong style="font-size:13px;letter-spacing:0.04em;">WRIST HUD STUDIO (1:1 • DRAG HANDLES TO RESIZE)</strong>';

    const closeBtn = document.createElement('button');
    closeBtn.className = 'mini-btn danger';
    closeBtn.textContent = '✕ Close';
    closeBtn.addEventListener('click', () => backdrop.remove());
    header.appendChild(closeBtn);

    const bigCanvas = document.createElement('canvas');
    bigCanvas.width = 300;
    bigCanvas.height = 600;
    bigCanvas.style.cssText = 'width:300px;height:600px;border-radius:8px;border:1px solid var(--border-strong);background:repeating-conic-gradient(#d8e0ea 0% 25%, #f3f6fa 0% 50%) 50% / 16px 16px;';

    const redrawBoth = () => {
      paintCanvas(bigCanvas);
      syncSmall();
    };
    attachCanvasInteraction(bigCanvas, redrawBoth);
    paintCanvas(bigCanvas);

    const hint = document.createElement('div');
    hint.style.cssText = 'font-size:11px;color:var(--text-muted);text-align:center;';
    hint.textContent = 'Drag inside any element to move • Drag blue squares to resize • Toggle Black BG / Grid / Snap in Inspector';

    modal.append(header, bigCanvas, hint);
    backdrop.appendChild(modal);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
    document.body.appendChild(backdrop);
  }

  drawPreview();
  renderControls();

  wrap.append(canvas, controlsCol);
  card.appendChild(wrap);
  return card;
}

function makeCard(title, actionBtn) {
  const card = document.createElement('div');
  card.className = 'insp-card';
  const head = document.createElement('div');
  head.className = 'insp-card-title';
  const span = document.createElement('span');
  span.textContent = title;
  head.appendChild(span);
  if (actionBtn) {
    const list = Array.isArray(actionBtn) ? actionBtn : [actionBtn];
    const wrap = document.createElement('div');
    wrap.className = 'section-actions';
    list.forEach((cfg) => {
      const btn = document.createElement('button');
      btn.className = cfg.className || 'mini-btn accent';
      btn.textContent = cfg.label;
      btn.addEventListener('click', cfg.onClick);
      wrap.appendChild(btn);
    });
    head.appendChild(wrap);
  }
  card.appendChild(head);
  return card;
}

function makeToggleField(label, checked, onChange) {
  const row = document.createElement('div');
  row.className = 'field-row';
  const lbl = document.createElement('label');
  lbl.textContent = label;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = Boolean(checked);
  input.style.width = '16px';
  input.style.height = '16px';
  input.style.accentColor = 'var(--accent)';
  input.addEventListener('change', () => onChange(input.checked));
  row.append(lbl, input);
  return row;
}

function makeTextField(label, value, onChange) {
  const row = document.createElement('div');
  row.className = 'field-row';
  const lbl = document.createElement('label');
  lbl.textContent = label;
  const input = document.createElement('input');
  input.type = 'text';
  input.value = value;
  input.addEventListener('change', () => onChange(input.value));
  row.append(lbl, input);
  return row;
}

function makeSelectField(label, value, options, onChange) {
  const row = document.createElement('div');
  row.className = 'field-row';
  const lbl = document.createElement('label');
  lbl.textContent = label;
  const sel = document.createElement('select');
  options.forEach((opt) => {
    const o = document.createElement('option');
    o.value = opt;
    o.textContent = opt;
    if (String(opt) === String(value)) o.selected = true;
    sel.appendChild(o);
  });
  sel.addEventListener('change', () => onChange(sel.value));
  row.append(lbl, sel);
  return row;
}

function makeVec3Field(label, arr, step, onInput, onCommit) {
  const row = document.createElement('div');
  row.className = 'field-row';
  const lbl = document.createElement('label');
  lbl.textContent = label;
  const grid = document.createElement('div');
  grid.className = 'vec3-grid';

  ['X', 'Y', 'Z'].forEach((axis, i) => {
    const box = document.createElement('div');
    box.className = 'vec-input';
    const tag = document.createElement('span');
    tag.className = `ax-${axis.toLowerCase()}`;
    tag.textContent = axis;
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.step = String(step);
    inp.value = String(arr[i] ?? 0);
    inp.addEventListener('input', () => {
      const n = parseFloat(inp.value);
      if (!Number.isNaN(n)) {
        arr[i] = Math.round(n * 1000) / 1000;
        onInput();
      }
    });
    inp.addEventListener('change', () => onCommit?.());
    box.append(tag, inp);
    grid.appendChild(box);
  });

  row.append(lbl, grid);
  return row;
}

function makeRangeField(label, value, min, max, step, onInput, onCommit) {
  const row = document.createElement('div');
  row.className = 'field-row';
  const lbl = document.createElement('label');
  lbl.textContent = label;
  const wrap = document.createElement('div');
  wrap.className = 'range-wrap';

  const range = document.createElement('input');
  range.type = 'range';
  range.min = String(min);
  range.max = String(max);
  range.step = String(step);
  range.value = String(value);

  const val = document.createElement('span');
  val.className = 'range-val';
  val.textContent = String(Number(value).toFixed(step < 1 ? 2 : 0));

  range.addEventListener('input', () => {
    const n = parseFloat(range.value);
    val.textContent = String(n.toFixed(step < 1 ? 2 : 0));
    onInput(n);
  });
  range.addEventListener('change', () => onCommit?.());

  wrap.append(range, val);
  row.append(lbl, wrap);
  return row;
}

function makeColorField(label, value, onInput, onCommit) {
  const row = document.createElement('div');
  row.className = 'field-row';
  const lbl = document.createElement('label');
  lbl.textContent = label;
  const wrap = document.createElement('div');
  wrap.className = 'color-row';

  const picker = document.createElement('input');
  picker.type = 'color';
  picker.value = normalizeHex(value);

  const text = document.createElement('input');
  text.type = 'text';
  text.value = picker.value;

  picker.addEventListener('input', () => {
    text.value = picker.value;
    onInput(picker.value);
  });
  picker.addEventListener('change', () => onCommit?.());

  text.addEventListener('change', () => {
    if (/^#[0-9a-fA-F]{6}$/.test(text.value.trim())) {
      picker.value = text.value.trim();
      onInput(picker.value);
      onCommit?.();
    }
  });

  wrap.append(picker, text);
  row.append(lbl, wrap);
  return row;
}

function normalizeHex(hex) {
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  return '#000000';
}
