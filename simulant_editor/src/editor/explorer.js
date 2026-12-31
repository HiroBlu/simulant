export function renderExplorer({
  tab,
  assets,
  activeId,
  checkedIds,
  checkedParts,
  clipboardCount,
  searchQuery,
  activeAsset,
  selection,
  callbacks,
}) {
  const titleEl = document.getElementById('explorer-title');
  const assetListEl = document.getElementById('asset-list');
  const hierarchyTitleEl = document.getElementById('hierarchy-title');
  const hierarchyAddBar = document.getElementById('hierarchy-add-bar');
  const hierarchyListEl = document.getElementById('hierarchy-list');

  const tabLabels = {
    weapons: 'Weapons',
    enemies: 'Enemies',
    player: 'Player & HUD',
    maps: 'Maps / Spires',
    audio: 'Audio Bank',
    animations: 'Animations',
  };
  titleEl.textContent = `${tabLabels[tab]} (${assets.length})`;

  // Render Asset List
  assetListEl.innerHTML = '';
  const q = (searchQuery || '').trim().toLowerCase();
  const filtered = assets.filter((a) => {
    if (!q) return true;
    return (
      (a.name || '').toLowerCase().includes(q) ||
      (a.id || '').toLowerCase().includes(q) ||
      (a.type || a.archetype || a.theme || '').toLowerCase().includes(q)
    );
  });

  filtered.forEach((asset) => {
    const row = document.createElement('div');
    row.className = 'asset-item' + (asset.id === activeId ? ' active' : '');

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checkedIds.has(asset.id);
    cb.title = 'Check to include in multi-asset Code / Copy';
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => callbacks.onToggleCheck(asset.id, cb.checked));

    const main = document.createElement('div');
    main.className = 'item-main';
    const nameEl = document.createElement('div');
    nameEl.className = 'item-name';
    nameEl.textContent = asset.name || asset.id;
    const subEl = document.createElement('div');
    subEl.className = 'item-sub';
    if (tab === 'weapons') {
      subEl.textContent = `${asset.id} • ${asset.type || 'Weapon'}`;
    } else if (tab === 'enemies') {
      subEl.textContent = `${asset.id} • HP ${asset.stats?.hp ?? 0}`;
    } else if (tab === 'player') {
      subEl.textContent = `${asset.id} • ${(asset.parts || []).length} parts`;
    } else if (tab === 'audio') {
      subEl.textContent = `${asset.subcategory || asset.category || 'sfx'} • ${(asset.layers || []).length} layers`;
    } else if (tab === 'animations') {
      subEl.textContent = `${asset.ownerId || 'global'} • ${(asset.duration ?? 1.5).toFixed(2)}s • ${(asset.tracks || []).length} tracks`;
    } else {
      subEl.textContent = `${asset.id} • ${(asset.platforms || []).length} platforms`;
    }
    main.append(nameEl, subEl);

    const badge = document.createElement('span');
    badge.className = 'item-badge';
    if (tab === 'weapons') badge.textContent = `S${asset.slot ?? 1}`;
    else if (tab === 'enemies') badge.textContent = asset.archetype || 'unit';
    else if (tab === 'player') badge.textContent = 'hud';
    else if (tab === 'audio') badge.textContent = asset.category || 'sfx';
    else if (tab === 'animations') badge.textContent = asset.clipType || 'anim';
    else badge.textContent = 'map';

    row.append(cb, main, badge);
    row.addEventListener('click', () => callbacks.onSelectAsset(asset.id));
    assetListEl.appendChild(row);
  });

  // Render Hierarchy
  hierarchyAddBar.innerHTML = '';
  hierarchyListEl.innerHTML = '';

  if (!activeAsset) {
    hierarchyTitleEl.textContent = 'Hierarchy';
    return;
  }

  if (tab === 'audio') {
    const layers = activeAsset.layers || [];
    hierarchyTitleEl.textContent = `Layers (${layers.length})`;

    [
      ['osc', '+ Osc'],
      ['noise', '+ Noise'],
    ].forEach(([kind, label]) => {
      const btn = document.createElement('button');
      btn.className = 'mini-btn accent';
      btn.textContent = label;
      btn.addEventListener('click', () => callbacks.onAddAudioLayer?.(kind));
      hierarchyAddBar.appendChild(btn);
    });

    layers.forEach((layer, index) => {
      const isActive = selection?.kind === 'audioLayer' && selection.layerIndex === index;
      const row = document.createElement('div');
      row.className = 'part-item' + (isActive ? ' active' : '');

      const main = document.createElement('div');
      main.className = 'item-main';
      const detail = layer.kind === 'noise'
        ? `${layer.noiseType || 'white'} noise • ${layer.filterFreq || 2400}Hz`
        : `${layer.wave || 'saw'} • ${layer.freqStart}→${layer.freqEnd}Hz`;
      main.innerHTML = `<div class="item-name">${escapeHtml(layer.name || `Layer ${index + 1}`)}</div><div class="item-sub">${escapeHtml(detail)}</div>`;

      const actions = document.createElement('div');
      actions.className = 'part-actions';

      const muteBtn = document.createElement('button');
      muteBtn.className = 'part-icon-btn' + (layer.muted ? ' dim' : '');
      muteBtn.textContent = layer.muted ? 'M' : '🔊';
      muteBtn.title = 'Mute / Unmute layer';
      muteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onToggleAudioLayerMute?.(index);
      });

      const dupBtn = document.createElement('button');
      dupBtn.className = 'part-icon-btn';
      dupBtn.textContent = '⧉';
      dupBtn.title = 'Duplicate layer';
      dupBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onDuplicateAudioLayer?.(index);
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'part-icon-btn';
      delBtn.textContent = '✕';
      delBtn.title = 'Delete layer';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onDeleteAudioLayer?.(index);
      });

      actions.append(muteBtn, dupBtn, delBtn);
      row.append(main, actions);
      row.addEventListener('click', () => callbacks.onSelectObject({ kind: 'audioLayer', layerIndex: index }));
      hierarchyListEl.appendChild(row);
    });
    return;
  }

  if (tab === 'animations') {
    const tracks = activeAsset.tracks || [];
    const totalKeys = tracks.reduce((s, t) => s + (t.keyframes?.length || 0), 0);
    hierarchyTitleEl.textContent = `Tracks (${tracks.length}) • ${totalKeys} Keys`;

    tracks.forEach((tr, ti) => {
      const hdr = document.createElement('div');
      hdr.className = 'part-item';
      hdr.style.background = '#f8fafc';
      hdr.style.fontWeight = '600';
      hdr.innerHTML = `<div class="item-main"><div class="item-name">[${escapeHtml(tr.target || 'root')}] ${escapeHtml(tr.name || tr.target)}</div><div class="item-sub">${(tr.keyframes || []).length} keyframes</div></div>`;
      hierarchyListEl.appendChild(hdr);

      (tr.keyframes || []).forEach((kf, ki) => {
        const isActive =
          selection?.kind === 'keyframe' &&
          selection.trackIndex === ti &&
          selection.keyIndex === ki;
        const row = document.createElement('div');
        row.className = 'part-item' + (isActive ? ' active' : '');
        row.style.paddingLeft = '18px';
        row.innerHTML = `<div class="item-main"><div class="item-name">◆ ${(Number(kf.time) || 0).toFixed(2)}s</div><div class="item-sub">${escapeHtml(kf.ease || 'easeInOut')}</div></div>`;
        row.addEventListener('click', () => callbacks.onSelectObject({ kind: 'keyframe', trackIndex: ti, keyIndex: ki }));
        hierarchyListEl.appendChild(row);
      });
    });
    return;
  }

  if (tab === 'weapons' || tab === 'enemies' || tab === 'player') {
    const checkedN = checkedParts?.size || 0;
    hierarchyTitleEl.textContent = checkedN > 0
      ? `Parts (${checkedN} sel)`
      : `Parts (${(activeAsset.parts || []).length})`;

    const copyBtn = document.createElement('button');
    copyBtn.className = 'mini-btn';
    copyBtn.textContent = checkedN > 1 ? `Copy (${checkedN})` : 'Copy';
    copyBtn.title = 'Copy selected/checked part(s) to paste onto another asset (Ctrl+C)';
    copyBtn.addEventListener('click', () => callbacks.onCopyParts?.());
    hierarchyAddBar.appendChild(copyBtn);

    const cutBtn = document.createElement('button');
    cutBtn.className = 'mini-btn';
    cutBtn.textContent = 'Cut';
    cutBtn.title = 'Cut (move) selected/checked part(s) to another asset (Ctrl+X)';
    cutBtn.addEventListener('click', () => callbacks.onCutParts?.());
    hierarchyAddBar.appendChild(cutBtn);

    if (clipboardCount > 0) {
      const pasteBtn = document.createElement('button');
      pasteBtn.className = 'mini-btn accent';
      pasteBtn.textContent = `Paste (${clipboardCount})`;
      pasteBtn.title = 'Paste copied part(s) onto this asset (Ctrl+V)';
      pasteBtn.addEventListener('click', () => callbacks.onPasteParts?.());
      hierarchyAddBar.appendChild(pasteBtn);
    }

    // Special markers & Diegetic UI displays
    if (tab === 'weapons') {
      hierarchyListEl.appendChild(
        makeSpecialRow('Muzzle Offset', 'marker', selection?.kind === 'muzzle', () => callbacks.onSelectObject({ kind: 'muzzle' }))
      );
      hierarchyListEl.appendChild(
        makeSpecialRow('Ammo Counter (Top)', 'ui', selection?.kind === 'ammoCounter', () => callbacks.onSelectObject({ kind: 'ammoCounter' }))
      );
      hierarchyListEl.appendChild(
        makeSpecialRow('Reserve Display (Side)', 'ui', selection?.kind === 'sideDisplay', () => callbacks.onSelectObject({ kind: 'sideDisplay' }))
      );
    } else if (tab === 'player') {
      hierarchyListEl.appendChild(
        makeSpecialRow('Wrist HUD Display', 'ui', selection?.kind === 'wristHud', () => callbacks.onSelectObject({ kind: 'wristHud' }))
      );
    } else if (tab === 'enemies' && activeAsset.hitbox?.critZone) {
      const cRow = makeSpecialRow(
        'CritZone Weakpoint',
        'crit',
        selection?.kind === 'critZone',
        () => callbacks.onSelectObject({ kind: 'critZone' })
      );
      hierarchyListEl.appendChild(cRow);
    }

    (activeAsset.parts || []).forEach((part, index) => {
      const isActive =
        (selection?.kind === 'part' && selection.partIndex === index) ||
        (checkedParts?.has(index) || false);
      const row = document.createElement('div');
      row.className = 'part-item' + (isActive ? ' active' : '');

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = checkedParts?.has(index) || false;
      cb.title = 'Check multiple parts (e.g. a scope) to copy/move together';
      cb.addEventListener('click', (e) => e.stopPropagation());
      cb.addEventListener('change', () => callbacks.onTogglePartCheck?.(index, cb.checked));

      const main = document.createElement('div');
      main.className = 'item-main';
      main.innerHTML = `<div class="item-name">${escapeHtml(part.name || `${part.type}_${index}`)}</div><div class="item-sub">${part.type || 'box'}</div>`;

      const actions = document.createElement('div');
      actions.className = 'part-actions';

      const visBtn = document.createElement('button');
      visBtn.className = 'part-icon-btn' + (part.visible === false ? ' dim' : '');
      visBtn.textContent = part.visible === false ? '○' : '●';
      visBtn.title = 'Toggle visibility';
      visBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onTogglePartVisible(index);
      });

      const dupBtn = document.createElement('button');
      dupBtn.className = 'part-icon-btn';
      dupBtn.textContent = '⧉';
      dupBtn.title = 'Duplicate part';
      dupBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onDuplicatePart(index);
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'part-icon-btn';
      delBtn.textContent = '✕';
      delBtn.title = 'Delete part';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onDeletePart(index);
      });

      actions.append(visBtn, dupBtn, delBtn);
      row.append(cb, main, actions);
      row.addEventListener('click', (e) =>
        callbacks.onSelectObject({ kind: 'part', partIndex: index }, { shiftKey: e.shiftKey })
      );
      hierarchyListEl.appendChild(row);
    });
  } else {
    // Map objects
    const total =
      (activeAsset.platforms?.length || 0) +
      (activeAsset.gates?.length || 0) +
      (activeAsset.checkpoints?.length || 0) +
      (activeAsset.trees?.length || 0) +
      (activeAsset.formations?.length || 0) +
      (activeAsset.encounters?.length || 0);
    hierarchyTitleEl.textContent = `Map Objects (${total})`;

    [
      ['platforms', '+Plat'],
      ['trees', '+Tree'],
      ['formations', '+Rock'],
      ['gates', '+Gate'],
      ['checkpoints', '+CP'],
      ['encounters', '+Enemy'],
    ].forEach(([collection, label]) => {
      const btn = document.createElement('button');
      btn.className = 'mini-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => callbacks.onAddMapObject(collection));
      hierarchyAddBar.appendChild(btn);
    });

    if (activeAsset.spawn) {
      hierarchyListEl.appendChild(
        makeSpecialRow(
          'Player Spawn',
          'spawn',
          selection?.collection === 'spawn',
          () => callbacks.onSelectObject({ kind: 'spawn', collection: 'spawn', index: 0 })
        )
      );
    }

    const groups = [
      ['trees', 'tree', 'Tree'],
      ['formations', 'formation', 'Formation'],
      ['gates', 'gate', 'Gate'],
      ['checkpoints', 'checkpoint', 'Checkpoint'],
      ['encounters', 'encounter', 'Encounter'],
      ['platforms', 'platform', 'Platform'],
    ];

    groups.forEach(([collection, kind, label]) => {
      (activeAsset[collection] || []).forEach((item, index) => {
        const isActive = selection?.collection === collection && selection.index === index;
        const row = document.createElement('div');
        row.className = 'part-item' + (isActive ? ' active' : '');

        const main = document.createElement('div');
        main.className = 'item-main';
        const title = item.name || item.id || `${label} ${index + 1}`;
        const sub = item.type || item.enemyId || item.trigger || label;
        main.innerHTML = `<div class="item-name">${escapeHtml(title)}</div><div class="item-sub">${escapeHtml(sub)}</div>`;

        const actions = document.createElement('div');
        actions.className = 'part-actions';
        const delBtn = document.createElement('button');
        delBtn.className = 'part-icon-btn';
        delBtn.textContent = '✕';
        delBtn.title = `Delete ${label}`;
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          callbacks.onDeleteMapObject(collection, index);
        });
        actions.appendChild(delBtn);

        row.append(main, actions);
        row.addEventListener('click', () =>
          callbacks.onSelectObject({ kind, collection, index })
        );
        hierarchyListEl.appendChild(row);
      });
    });
  }
}

function makeSpecialRow(title, badgeText, active, onClick) {
  const row = document.createElement('div');
  row.className = 'part-item' + (active ? ' active' : '');
  row.innerHTML = `<div class="item-main"><div class="item-name">${escapeHtml(title)}</div></div><span class="item-badge">${escapeHtml(badgeText)}</span>`;
  row.addEventListener('click', onClick);
  return row;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
