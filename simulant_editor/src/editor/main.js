import { FILE_TABS, freeId, newEnemyPart, newMapItem, pathOf, toFile, toText, toView } from '../assets.ts';
import { ENEMY_TONES } from '../engine/buildModel.js';
import { playSynth } from '../engine/playSynth.js';
import { ANIM_PRESETS, evaluateClip } from '../engine/animateModel.js';
import { StudioViewport } from './viewport.js';
import { AudioStudioView } from './audioView.js';
import { AnimStudioView } from './animView.js';
import { renderExplorer } from './explorer.js';
import { renderInspector, SHAPE_NUMBERS } from './inspector.js';
import { CodePanel, stripCodeFences } from './codePanel.js';

const deepClone = (v) => JSON.parse(JSON.stringify(v));

const savedView = (() => {
  try { return JSON.parse(sessionStorage.getItem('simulant_studio_view') || 'null'); } catch { return null; }
})();

/** Shows what is wrong in the asset files, or hides that again. */
function showProblems(title, problems) {
  const box = document.getElementById('problems');
  box.classList.toggle('hidden', problems.length === 0);
  box.replaceChildren();
  if (!problems.length) return;
  const close = document.createElement('button');
  close.className = 'mini-btn';
  close.textContent = 'Close';
  close.addEventListener('click', () => box.classList.add('hidden'));
  const head = document.createElement('strong');
  head.textContent = title;
  const list = document.createElement('ul');
  problems.forEach((p) => {
    const li = document.createElement('li');
    li.textContent = p;
    list.appendChild(li);
  });
  box.append(close, head, list);
}

// The files the game uses, as they were when the editor last read or wrote them.
const loaded = await (await fetch('/__editor/content')).json();
const disk = loaded.files;
const isFileTab = (tab) => FILE_TABS.includes(tab);
Object.assign(ENEMY_TONES, JSON.parse(disk['enemies/colors.json']));
delete ENEMY_TONES.outline;

function readAssets() {
  const data = { weapons: [], enemies: [], player: [], maps: [] };
  const unread = [];
  for (const [path, text] of Object.entries(disk)) {
    if (path === 'enemies/colors.json') continue;
    const tab = path === 'player.json' ? 'player' : path.split('/')[0];
    try {
      data[tab].push(toView(tab, JSON.parse(text)));
    } catch (err) {
      unread.push(`content/${path}: can't be opened (${err.message})`);
    }
  }
  const order = (tab, view) => JSON.parse(disk[pathOf(tab, view.id)] ?? '{}').order ?? 0;
  for (const tab of ['weapons', 'enemies', 'maps']) data[tab].sort((a, b) => order(tab, a) - order(tab, b));
  // A file that can't be opened must not count as deleted.
  if (unread.length) throw Object.assign(new Error('unread'), { problems: unread });
  return data;
}

showProblems('Fix these before you save. The game reads the same files:', loaded.problems);
let assets;
try {
  assets = readAssets();
} catch (err) {
  showProblems('The editor can\'t start until these files are fixed:', err.problems ?? [err.message]);
  throw err;
}
const drafts = { audio: loaded.drafts['audio.json'], animations: loaded.drafts['animations.json'] };

const state = {
  tab: savedView?.tab || 'weapons', // 'weapons' | 'enemies' | 'player' | 'maps' | 'audio' | 'animations'
  data: { ...assets, audio: JSON.parse(drafts.audio), animations: JSON.parse(drafts.animations) },
  activeIds: {},
  checkedIds: {
    weapons: new Set(),
    enemies: new Set(),
    player: new Set(),
    maps: new Set(),
    audio: new Set(),
    animations: new Set(),
  },
  checkedParts: new Set(),
  partClipboard: [],
  mapClipboard: null,
  selection: null,
  searchQuery: '',
  dirty: false,
  fpsMode: false,
  showMuzzle: true,
  snapEnabled: false,
  gridVisible: true,
  gizmoMode: 'translate',
};

for (const tab of Object.keys(state.data)) state.activeIds[tab] = savedView?.activeIds?.[tab] || state.data[tab][0]?.id || null;

// Undo / Redo stack
const undoStack = [];
const redoStack = [];
const MAX_HISTORY = 60;

/** Every asset as text. What didn't change shares its text with the step before, so sixty steps of a big map stay small. */
function snapshot() {
  const last = undoStack.at(-1);
  const data = Object.fromEntries(Object.entries(state.data).map(([tab, list]) => [tab, list.map((asset, i) => {
    const text = JSON.stringify(asset), before = last?.data[tab][i];
    return text === before ? before : text;
  })]));
  return { data, activeIds: { ...state.activeIds } };
}

function restore({ data, activeIds }) {
  state.data = Object.fromEntries(Object.entries(data).map(([tab, list]) => [tab, list.map((text) => JSON.parse(text))]));
  state.activeIds = { ...activeIds };
}

function pushUndoSnapshot() {
  const next = snapshot(), last = undoStack.at(-1);
  if (last && JSON.stringify(last.data) === JSON.stringify(next.data)) return;
  undoStack.push(next);
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack.length = 0;
  updateUndoButtons();
}

function undo() {
  if (undoStack.length <= 1) return;
  const current = undoStack.pop();
  redoStack.push(current);
  restore(undoStack[undoStack.length - 1]);
  state.selection = null;
  markDirty();
  refreshAll({ preserveCamera: true, forceCode: true });
  updateUndoButtons();
  toast('Undid last change');
}

function redo() {
  if (redoStack.length === 0) return;
  const next = redoStack.pop();
  undoStack.push(next);
  restore(next);
  state.selection = null;
  markDirty();
  refreshAll({ preserveCamera: true, forceCode: true });
  updateUndoButtons();
  toast('Redid change');
}

function updateUndoButtons() {
  document.getElementById('btn-undo').disabled = undoStack.length <= 1;
  document.getElementById('btn-redo').disabled = redoStack.length === 0;
}

function getActiveList(tab = state.tab) {
  return state.data[tab];
}

function getActiveAsset(tab = state.tab) {
  const list = getActiveList(tab);
  const id = state.activeIds[tab];
  return list.find((a) => a.id === id) || list[0] || null;
}

function markDirty(isDirty = true) {
  state.dirty = isDirty;
  document.getElementById('dirty-badge').classList.toggle('hidden', !isDirty);
}

function toast(msg, kind = 'info') {
  const host = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

// Multi-part gizmo transform snapshot
let multiTransformSnap = null;

function handleSelectObject(sel, opts = {}) {
  const shiftKey = !!opts.shiftKey;
  if (shiftKey && sel?.kind === 'part' && (state.tab === 'weapons' || state.tab === 'enemies' || state.tab === 'player')) {
    if (state.checkedParts.size === 0 && state.selection?.kind === 'part') {
      state.checkedParts.add(state.selection.partIndex);
    }
    if (state.checkedParts.has(sel.partIndex)) {
      state.checkedParts.delete(sel.partIndex);
    } else {
      state.checkedParts.add(sel.partIndex);
    }
    if (state.checkedParts.size > 0) {
      const anchor = state.checkedParts.has(sel.partIndex)
        ? sel.partIndex
        : Array.from(state.checkedParts)[state.checkedParts.size - 1];
      state.selection = { kind: 'part', partIndex: anchor };
    } else {
      state.selection = null;
    }
  } else {
    state.checkedParts.clear();
    state.selection = sel;
  }
  viewport.attachSelection(state.selection);
  renderExplorerUI();
  renderInspectorUI();
  updateViewportHud();
}

// Initialize Viewport
const viewport = new StudioViewport(document.getElementById('viewport-canvas-host'), {
  onSelectObject(sel, opts) {
    handleSelectObject(sel, opts);
  },
  onBeginTransform(anchorStart) {
    const asset = getActiveAsset();
    if (!asset?.parts || state.selection?.kind !== 'part' || state.checkedParts.size <= 1) {
      multiTransformSnap = null;
      return;
    }
    const indices = Array.from(state.checkedParts).filter((i) => asset.parts[i]);
    if (!indices.includes(state.selection.partIndex)) indices.push(state.selection.partIndex);
    multiTransformSnap = {
      anchorIndex: state.selection.partIndex,
      anchorStart: deepClone(anchorStart),
      parts: Object.fromEntries(
        indices.map((i) => [
          i,
          {
            pos: deepClone(asset.parts[i].pos || [0, 0, 0]),
            rot: deepClone(asset.parts[i].rot || [0, 0, 0]),
            scale: deepClone(asset.parts[i].scale || [1, 1, 1]),
          },
        ])
      ),
    };
  },
  onLiveTransform(sel, { pos, rot, scale }) {
    const asset = getActiveAsset();
    if (!asset || !sel) return;

    if (sel.kind === 'part' && asset.parts?.[sel.partIndex]) {
      const p = asset.parts[sel.partIndex];
      p.pos = pos;
      p.rot = rot;
      p.scale = scale;

      // Apply delta transform to all other Shift-selected parts!
      if (multiTransformSnap && multiTransformSnap.anchorIndex === sel.partIndex) {
        const a0 = multiTransformSnap.anchorStart;
        const dPos = [pos[0] - a0.pos[0], pos[1] - a0.pos[1], pos[2] - a0.pos[2]];
        const dRot = [rot[0] - a0.rot[0], rot[1] - a0.rot[1], rot[2] - a0.rot[2]];
        const sRatio = [
          a0.scale[0] ? scale[0] / a0.scale[0] : 1,
          a0.scale[1] ? scale[1] / a0.scale[1] : 1,
          a0.scale[2] ? scale[2] / a0.scale[2] : 1,
        ];
        const r3 = (n) => Math.round(n * 1000) / 1000;
        const updatedIndices = [];
        for (const [idxStr, snap] of Object.entries(multiTransformSnap.parts)) {
          const idx = Number(idxStr);
          if (idx === sel.partIndex || !asset.parts[idx]) continue;
          const other = asset.parts[idx];
          const rel = [
            snap.pos[0] - a0.pos[0],
            snap.pos[1] - a0.pos[1],
            snap.pos[2] - a0.pos[2],
          ];
          other.pos = [
            r3(a0.pos[0] + rel[0] * sRatio[0] + dPos[0]),
            r3(a0.pos[1] + rel[1] * sRatio[1] + dPos[1]),
            r3(a0.pos[2] + rel[2] * sRatio[2] + dPos[2]),
          ];
          other.rot = [
            r3(snap.rot[0] + dRot[0]),
            r3(snap.rot[1] + dRot[1]),
            r3(snap.rot[2] + dRot[2]),
          ];
          other.scale = [
            r3(Math.max(0.002, snap.scale[0] * sRatio[0])),
            r3(Math.max(0.002, snap.scale[1] * sRatio[1])),
            r3(Math.max(0.002, snap.scale[2] * sRatio[2])),
          ];
          updatedIndices.push(idx);
        }
        viewport.syncMultiPartMeshes(asset.parts, updatedIndices);
      }
    } else if (sel.kind === 'muzzle') {
      asset.muzzle = pos;
    } else if (sel.kind === 'counter' || sel.kind === 'reserve') {
      asset[sel.kind].at = pos;
    } else if (sel.kind === 'wristHud') {
      Object.assign(asset.arm.mount, { pos, rot, scale: Math.round(((scale[0] + scale[1] + scale[2]) / 3) * 100) / 100 });
    } else if (state.tab === 'maps' && sel.collection) {
      // Markers stand a little above the place they mark.
      const above = { spawn: 1.2, checkpoints: 0.25 }[sel.collection] ?? 0;
      const item = sel.collection === 'spawn' ? asset.spawn : asset[sel.collection]?.[sel.index];
      if (item) {
        item.pos = [pos[0], Math.round((pos[1] - above) * 1000) / 1000, pos[2]];
        if (above) item.yaw = rot[1];
        else item.scale = scale;
      }
    }

    markDirty();
    // Live-update Graphical Inspector AND Live Code panel while dragging mouse!
    renderInspectorUI();
    syncCodePanel();
  },
  onCommitTransform() {
    multiTransformSnap = null;
    pushUndoSnapshot();
    // Things on maps can't be turned, and markers keep their size. Drawing them again shows what was kept.
    if (state.tab === 'maps') viewport.renderAsset(state.tab, getActiveAsset(), state.selection, true);
  },
});

// Initialize Audio Studio View
const audioView = new AudioStudioView(document.getElementById('audio-studio-host'), {
  onAnalysisUpdated() {
    syncCodePanel();
  },
  onMutate(rebuildTracks = false) {
    markDirty();
    syncCodePanel();
    audioView.render(getActiveAsset('audio'), state.data.audio, rebuildTracks);
    if (rebuildTracks) {
      renderExplorerUI();
      renderInspectorUI();
    }
  },
  onCommit() {
    pushUndoSnapshot();
  },
  onSelectLayer(layerIndex) {
    state.selection = { kind: 'audioLayer', layerIndex };
    renderExplorerUI();
    renderInspectorUI();
  },
  onReturn(target) {
    audioView.stop();
    audioView.setReturnTarget(null);
    state.tab = target.tab;
    state.selection = null;
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === target.tab));
    refreshAll({ preserveCamera: true, forceCode: true });
  },
  onMixLayers(newLayers, label) {
    const sound = getActiveAsset('audio');
    if (!sound) return;
    sound.layers = sound.layers || [];
    const startIdx = sound.layers.length;
    newLayers.forEach((l) => sound.layers.push(deepClone(l)));
    state.selection = { kind: 'audioLayer', layerIndex: startIdx };
    pushUndoSnapshot();
    markDirty();
    refreshAll({ preserveCamera: true, forceCode: true });
    audioView.playCurrent();
    toast(`Mixed "${label}" (${newLayers.length} layer${newLayers.length === 1 ? '' : 's'}) into ${sound.name || sound.id}!`, 'success');
  },
});

// Initialize Animation Studio Dock
const animView = new AnimStudioView(document.getElementById('anim-dock-host'), {
  onPoseUpdated(poseMap, fxState) {
    viewport.applyAnimationPose(poseMap, fxState);
  },
  onSelectKeyframe(trackIndex, keyIndex) {
    if (trackIndex === null || keyIndex === null) {
      state.selection = null;
    } else {
      state.selection = { kind: 'keyframe', trackIndex, keyIndex };
    }
    renderExplorerUI();
    renderInspectorUI();
    updateViewportHud();
  },
  onClipChanged({ rerender = false, selectFirstKeyframe = false } = {}) {
    if (selectFirstKeyframe) {
      const clip = getActiveAsset('animations');
      if (clip?.tracks?.[0]?.keyframes?.length) {
        state.selection = { kind: 'keyframe', trackIndex: 0, keyIndex: 0 };
      } else {
        state.selection = null;
      }
    }
    markDirty();
    pushUndoSnapshot();
    syncCodePanel();
    if (rerender) {
      animView.render(getActiveAsset('animations'), state.selection);
      renderExplorerUI();
      renderInspectorUI();
    }
  },
  onReturnBack() {
    const target = animView.returnTo;
    animView.stop();
    animView.setReturnTarget(null);
    viewport.resetAnimationPose();
    if (!target) return;
    state.tab = target.tab;
    state.selection = null;
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === target.tab));
    refreshAll({ preserveCamera: false, forceCode: true });
  },
});

function getAnimTargetModel(clip) {
  if (!clip) return { previewTab: 'weapons', asset: state.data.weapons[0] || null };
  if (clip.ownerType === 'enemy') {
    const e = state.data.enemies.find((x) => x.id === clip.ownerId) || state.data.enemies[0] || null;
    return { previewTab: 'enemies', asset: e };
  }
  if (clip.ownerType === 'player') {
    const p = state.data.player.find((x) => x.id === clip.ownerId) || state.data.player[0] || null;
    return { previewTab: 'player', asset: p };
  }
  const w = state.data.weapons.find((x) => x.id === clip.ownerId) || state.data.weapons[0] || null;
  return { previewTab: 'weapons', asset: w };
}

let inlineAnimRaf = null;
function stopInlineAnimPreview() {
  if (inlineAnimRaf) {
    cancelAnimationFrame(inlineAnimRaf);
    inlineAnimRaf = null;
  }
}

function previewAnimInObjectView(clipId, presetKey) {
  stopInlineAnimPreview();
  const clip = (clipId && state.data.animations.find((a) => a.id === clipId)) ||
    ANIM_PRESETS[presetKey] ||
    ANIM_PRESETS.tactical_reload;
  if (!clip) return;

  const duration = Math.max(0.1, Number(clip.duration) || 1.5);
  const speed = Number(clip.speed) || 1;
  const startMs = performance.now();

  const tick = (now) => {
    const t = ((now - startMs) / 1000) * speed;
    if (t >= duration) {
      inlineAnimRaf = null;
      viewport.resetAnimationPose();
      return;
    }
    viewport.applyAnimationPose(evaluateClip(clip, t), { fx: clip.fx || null, time: t, duration });
    inlineAnimRaf = requestAnimationFrame(tick);
  };
  inlineAnimRaf = requestAnimationFrame(tick);
}

// Initialize Code Panel
const codePanel = new CodePanel({
  onScopeChange() {
    syncCodePanel(true);
  },
  onCodeEdit(parsed, scope) {
    applyCodePayload(parsed, scope);
  },
  onCommit() {
    pushUndoSnapshot();
  },
  async onCopyJson(text) {
    try {
      await navigator.clipboard.writeText(text);
      const count = getCodeTargetCount();
      toast(`Copied JSON (${count} asset${count === 1 ? '' : 's'})`, 'success');
    } catch {
      toast('Clipboard blocked — select and Ctrl+C in Code panel', 'error');
    }
  },
  async onCopyForClaude(text, scope) {
    const targets = getCodeTargetAssets();
    const files = isFileTab(state.tab)
      ? targets.map((a) => `\`content/${pathOf(state.tab, a.id)}\``)
      : [`\`simulant_editor/src/data/${state.tab}.json\``];
    const extra = state.tab === 'audio' ? ['', audioView.getClaudeSummaryText()] : [];
    const prompt = [
      `Update ${files.join(', ')} in Simulant to this:`,
      ...extra,
      '',
      '```json',
      text.trim(),
      '```',
      '',
      isFileTab(state.tab)
        ? 'The game and the editor both read this file. Run `npm run content` afterwards: it checks every asset file and names what is wrong.'
        : 'This is a draft of the editor. The game does not play it yet.',
    ].join('\n');

    try {
      await navigator.clipboard.writeText(prompt);
      toast(`Copied Claude Code prompt for ${targets.length} asset(s)`, 'success');
    } catch {
      toast('Clipboard blocked — copy manually from Code panel', 'error');
    }
  },
  async onPasteJson() {
    let raw = '';
    try {
      raw = await navigator.clipboard.readText();
    } catch {
      raw = window.prompt('Paste JSON for 1 or multiple assets:') || '';
    }
    if (!raw.trim()) return;
    try {
      const parsed = JSON.parse(stripCodeFences(raw));
      const count = importAssetsPayload(parsed);
      pushUndoSnapshot();
      markDirty();
      refreshAll({ preserveCamera: true, forceCode: true });
      toast(`Imported / updated ${count} asset${count === 1 ? '' : 's'}!`, 'success');
    } catch (err) {
      toast(`Paste failed: ${err.message}`, 'error');
    }
  },
});

function getCodeTargetAssets() {
  const list = getActiveList();
  const checked = state.checkedIds[state.tab];
  if (codePanel.scope === 'all') return list;
  if (codePanel.scope === 'checked') {
    const selected = list.filter((a) => checked.has(a.id));
    return selected.length > 0 ? selected : (getActiveAsset() ? [getActiveAsset()] : []);
  }
  const active = getActiveAsset();
  return active ? [active] : [];
}

function getCodeTargetCount() {
  return getCodeTargetAssets().length;
}

function getCodePayload() {
  if (!isFileTab(state.tab)) return JSON.stringify(codePanel.scope === 'active' ? getActiveAsset() ?? {} : getCodeTargetAssets(), null, 2);
  const texts = getCodeTargetAssets().map((a) => toText(state.tab, a).trim());
  return codePanel.scope === 'active' ? texts[0] ?? '{}' : `[\n${texts.join(',\n')}\n]`;
}

let codeTimer = null;
function syncCodePanel(force = false) {
  codePanel.setCheckedCount(state.checkedIds[state.tab].size);
  clearTimeout(codeTimer);
  // A map is a long file, so while something is being dragged its text waits for a pause.
  if (force) codePanel.syncFromState(getCodePayload(), true);
  else codeTimer = setTimeout(() => codePanel.syncFromState(getCodePayload()), 120);
}

/** An asset as pasted or typed, in the format of its file, turned into what the editor shows. */
const readAsset = (tab, asset) => (isFileTab(tab) ? toView(tab, asset) : asset);

function applyCodePayload(parsed, scope) {
  const list = getActiveList();
  if (scope === 'active') {
    if (Array.isArray(parsed)) {
      importAssetsPayload(parsed);
    } else if (parsed && typeof parsed === 'object') {
      if (parsed.weapons || parsed.enemies || parsed.maps) {
        importAssetsPayload(parsed);
      } else {
        const active = getActiveAsset();
        const idx = list.findIndex((a) => a.id === active?.id);
        if (idx >= 0) {
          const newId = parsed.id || active.id;
          list[idx] = readAsset(state.tab, { ...parsed, id: newId });
          state.activeIds[state.tab] = newId;
        }
      }
    }
  } else if (scope === 'checked') {
    if (Array.isArray(parsed)) {
      importAssetsPayload(parsed);
    } else if (parsed && typeof parsed === 'object') {
      importAssetsPayload(parsed);
    }
  } else if (scope === 'all') {
    if (Array.isArray(parsed)) {
      state.data[state.tab] = parsed.map((a) => readAsset(state.tab, a));
      if (!parsed.some((a) => a.id === state.activeIds[state.tab])) {
        state.activeIds[state.tab] = parsed[0]?.id || null;
      }
    }
  }

  markDirty();
  if (state.tab === 'audio') {
    audioView.render(getActiveAsset('audio'), state.data.audio);
  } else {
    viewport.renderAsset(state.tab, getActiveAsset(), state.selection, true);
  }
  renderExplorerUI();
  renderInspectorUI();
  updateViewportHud();
}

function importAssetsPayload(parsed) {
  let count = 0;

  const upsertInto = (tab, items) => {
    const list = state.data[tab];
    items.forEach((item) => {
      if (!item || typeof item !== 'object') return;
      const id = item.id || `${tab.slice(0, -1)}_${Date.now().toString(36).slice(-4)}`;
      const normalized = readAsset(tab, { ...item, id });
      const idx = list.findIndex((a) => a.id === id);
      if (idx >= 0) {
        list[idx] = normalized;
      } else {
        list.push(normalized);
      }
      state.activeIds[tab] = id;
      count++;
    });
  };

  if (Array.isArray(parsed)) {
    upsertInto(state.tab, parsed);
  } else if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.weapons) || Array.isArray(parsed.enemies) || Array.isArray(parsed.maps)) {
      if (Array.isArray(parsed.weapons)) upsertInto('weapons', parsed.weapons);
      if (Array.isArray(parsed.enemies)) upsertInto('enemies', parsed.enemies);
      if (Array.isArray(parsed.maps)) upsertInto('maps', parsed.maps);
    } else {
      upsertInto(state.tab, [parsed]);
    }
  }

  return count;
}

function copyParts(isCut = false) {
  const asset = getActiveAsset();
  if (!asset) return;

  // Map / Spire object copy & cut
  if (state.tab === 'maps') {
    const sel = state.selection;
    if (!sel?.collection || sel.collection === 'spawn' || !asset[sel.collection]?.[sel.index]) {
      toast('Select a tree, formation, platform, gate, checkpoint, or enemy first', 'error');
      return;
    }
    const item = deepClone(asset[sel.collection][sel.index]);
    state.mapClipboard = { collection: sel.collection, kind: sel.kind, item };
    if (isCut) {
      asset[sel.collection].splice(sel.index, 1);
      state.selection = null;
      pushUndoSnapshot();
      markDirty();
      refreshAll({ preserveCamera: true, forceCode: true });
      toast(`Cut ${item.name || item.id || sel.kind} — press Ctrl+V to paste`, 'success');
    } else {
      renderViewportAddBar();
      toast(`Copied ${item.name || item.id || sel.kind} — press Ctrl+V to paste`, 'success');
    }
    return;
  }

  if (!asset.parts) return;
  let indices = [];
  if (state.checkedParts.size > 0) {
    indices = Array.from(state.checkedParts).filter((i) => asset.parts[i]).sort((a, b) => a - b);
  } else if (state.selection?.kind === 'part' && asset.parts[state.selection.partIndex]) {
    indices = [state.selection.partIndex];
  }
  if (indices.length === 0) {
    toast('Select or check a part first to copy', 'error');
    return;
  }

  state.partClipboard = indices.map((i) => deepClone(asset.parts[i]));
  state.partClipboardOf = state.tab === 'enemies' ? 'enemies' : 'guns and arms';

  if (isCut) {
    for (let k = indices.length - 1; k >= 0; k--) {
      asset.parts.splice(indices[k], 1);
    }
    state.checkedParts.clear();
    state.selection = null;
    pushUndoSnapshot();
    markDirty();
    refreshAll({ preserveCamera: true, forceCode: true });
    toast(`Cut ${state.partClipboard.length} part(s) — switch guns & press Ctrl+V to paste`, 'success');
  } else {
    renderExplorerUI();
    renderViewportAddBar();
    toast(`Copied ${state.partClipboard.length} part(s) — switch guns & press Ctrl+V to paste`, 'success');
  }
}

const freePartId = (asset, want) => freeId(want, asset.parts.map((p) => p.id));
const hasBone = ({ numbers: { rig } }, bone) => bone in rig.joints || bone in (rig.hinges ?? {});

function pasteParts() {
  const asset = getActiveAsset();
  if (!asset) return;

  // Map / Spire object paste
  if (state.tab === 'maps') {
    if (!state.mapClipboard) {
      toast('Map clipboard is empty — select a map object & press Ctrl+C first', 'error');
      return;
    }
    const { collection, kind, item } = state.mapClipboard;
    asset[collection] = asset[collection] || [];
    const clone = deepClone(item);
    // Every other thing on a map has an id of its own. Blocks can share one, and trees have none.
    const named = 'name' in clone ? 'name' : 'id';
    if (collection !== 'trees' && clone[named]) clone[named] = freeId(clone[named], asset[collection].map((x) => x[named]));
    if (Array.isArray(clone.pos)) {
      clone.pos = [
        Math.round((clone.pos[0] + 3) * 1000) / 1000,
        clone.pos[1],
        Math.round((clone.pos[2] + 3) * 1000) / 1000,
      ];
    }
    asset[collection].push(clone);
    state.selection = { kind, collection, index: asset[collection].length - 1 };
    pushUndoSnapshot();
    markDirty();
    refreshAll({ preserveCamera: true, forceCode: true });
    toast(`Pasted ${clone.name || clone.id || kind}!`, 'success');
    return;
  }

  if (state.tab !== 'weapons' && state.tab !== 'enemies' && state.tab !== 'player') return;
  if (state.partClipboard.length === 0) {
    toast('Part clipboard is empty — select a part & press Ctrl+C first', 'error');
    return;
  }
  if (state.partClipboardOf !== (state.tab === 'enemies' ? 'enemies' : 'guns and arms')) {
    toast(`These parts come from ${state.partClipboardOf}, which are built differently`, 'error');
    return;
  }
  const startIdx = asset.parts.length;
  state.checkedParts.clear();
  state.partClipboard.forEach((p, idx) => {
    const clone = deepClone(p);
    clone.id = freePartId(asset, clone.id);
    // A bone that this enemy doesn't have: hang it from the first one.
    if (clone.bone && !hasBone(asset, clone.bone)) clone.bone = Object.keys(asset.numbers.rig.joints)[0];
    asset.parts.push(clone);
    if (state.partClipboard.length > 1) {
      state.checkedParts.add(startIdx + idx);
    }
  });
  state.selection = { kind: 'part', partIndex: startIdx };
  pushUndoSnapshot();
  markDirty();
  refreshAll({ preserveCamera: true, forceCode: true });
  toast(`Pasted ${state.partClipboard.length} part(s) onto ${asset.name || asset.id}!`, 'success');
}

function renderExplorerUI() {
  renderExplorer({
    tab: state.tab,
    assets: getActiveList(),
    activeId: state.activeIds[state.tab],
    checkedIds: state.checkedIds[state.tab],
    checkedParts: state.checkedParts,
    clipboardCount: state.partClipboard.length,
    searchQuery: state.searchQuery,
    activeAsset: getActiveAsset(),
    selection: state.selection,
    callbacks: {
      onSelectAsset(id) {
        state.activeIds[state.tab] = id;
        state.selection = null;
        state.checkedParts.clear();
        refreshAll({ preserveCamera: state.tab !== 'maps', forceCode: true });
      },
      onTogglePartCheck(index, checked) {
        if (checked) state.checkedParts.add(index);
        else state.checkedParts.delete(index);
        renderExplorerUI();
      },
      onCopyParts() {
        copyParts(false);
      },
      onCutParts() {
        copyParts(true);
      },
      onPasteParts() {
        pasteParts();
      },
      onToggleCheck(id, checked) {
        const set = state.checkedIds[state.tab];
        if (checked) set.add(id);
        else set.delete(id);
        if (set.size > 1 && codePanel.scope === 'active') {
          codePanel.setScope('checked');
        } else if (set.size === 0 && codePanel.scope === 'checked') {
          codePanel.setScope('active');
        } else {
          syncCodePanel(true);
        }
      },
      onSelectObject(sel, opts) {
        handleSelectObject(sel, opts);
      },
      onAddPart(type) {
        addShapeToActiveAsset(type);
      },
      onTogglePartVisible(index) {
        const asset = getActiveAsset();
        const part = asset?.parts?.[index];
        if (!part) return;
        // Only hides it here, to reach what is behind it.
        part.visible = part.visible === false;
        refreshAll({ preserveCamera: true, forceCode: true });
      },
      onDuplicatePart(index) {
        const asset = getActiveAsset();
        const part = asset?.parts?.[index];
        if (!part) return;
        const copy = deepClone(part);
        copy.id = freePartId(asset, part.id);
        copy.pos[0] = Math.round((copy.pos[0] + 0.08) * 1000) / 1000;
        asset.parts.splice(index + 1, 0, copy);
        state.selection = { kind: 'part', partIndex: index + 1 };
        pushUndoSnapshot();
        markDirty();
        refreshAll({ preserveCamera: true, forceCode: true });
      },
      onDeletePart(index) {
        const asset = getActiveAsset();
        if (!asset?.parts) return;
        asset.parts.splice(index, 1);
        state.selection = null;
        pushUndoSnapshot();
        markDirty();
        refreshAll({ preserveCamera: true, forceCode: true });
      },
      onAddAudioLayer(kind) {
        const sound = getActiveAsset('audio');
        if (!sound) return;
        sound.layers = sound.layers || [];
        const n = sound.layers.length + 1;
        const layer = kind === 'noise'
          ? { name: `Noise ${n}`, kind: 'noise', noiseType: 'white', delay: 0, attack: 0.005, decay: 0.16, gain: 0.45, filterType: 'bandpass', filterFreq: 2400, filterQ: 1.5 }
          : { name: `Osc ${n}`, kind: 'osc', wave: 'sawtooth', freqStart: 640, freqEnd: 140, delay: 0, attack: 0.004, decay: 0.18, gain: 0.5, filterType: 'lowpass', filterFreq: 2800, filterQ: 1.4 };
        sound.layers.push(layer);
        state.selection = { kind: 'audioLayer', layerIndex: sound.layers.length - 1 };
        pushUndoSnapshot();
        markDirty();
        refreshAll({ preserveCamera: true, forceCode: true });
      },
      onToggleAudioLayerMute(index) {
        const sound = getActiveAsset('audio');
        const layer = sound?.layers?.[index];
        if (!layer) return;
        layer.muted = !layer.muted;
        pushUndoSnapshot();
        markDirty();
        refreshAll({ preserveCamera: true, forceCode: true });
      },
      onDuplicateAudioLayer(index) {
        const sound = getActiveAsset('audio');
        const layer = sound?.layers?.[index];
        if (!layer) return;
        const copy = deepClone(layer);
        copy.name = `${layer.name || 'Layer'} Copy`;
        sound.layers.splice(index + 1, 0, copy);
        state.selection = { kind: 'audioLayer', layerIndex: index + 1 };
        pushUndoSnapshot();
        markDirty();
        refreshAll({ preserveCamera: true, forceCode: true });
      },
      onDeleteAudioLayer(index) {
        const sound = getActiveAsset('audio');
        if (!sound?.layers) return;
        sound.layers.splice(index, 1);
        state.selection = null;
        pushUndoSnapshot();
        markDirty();
        refreshAll({ preserveCamera: true, forceCode: true });
      },
      onAddMapObject(collection) {
        addMapObject(collection);
      },
      onDeleteMapObject(collection, index) {
        const map = getActiveAsset();
        if (!map?.[collection]) return;
        map[collection].splice(index, 1);
        state.selection = null;
        pushUndoSnapshot();
        markDirty();
        refreshAll({ preserveCamera: true, forceCode: true });
      },
    },
  });
}

function addMapObject(collection, preset) {
  const map = getActiveAsset();
  if (!map) return;
  const word = { platforms: 'block', gates: 'gate', checkpoints: 'stop', formations: preset ?? 'rock' }[collection] ?? 'tree';
  const item = newMapItem(collection, freeId(word, map[collection].map((x) => x.name ?? x.id)), viewport.lookedAt(), preset);
  map[collection].push(item);
  state.selection = { kind: collection.slice(0, -1), collection, index: map[collection].length - 1 };
  pushUndoSnapshot();
  markDirty();
  refreshAll({ preserveCamera: true, forceCode: true });
}

function addShapeToActiveAsset(type) {
  const asset = getActiveAsset();
  if (!asset) return;
  let part;
  if (state.tab === 'enemies') {
    part = newEnemyPart(type, freePartId(asset, type), Object.keys(asset.numbers.rig.joints)[0]);
  } else {
    part = {
      id: freePartId(asset, type),
      type,
      tone: type === 'tube' ? 'dark' : 'shell',
      pos: [0, 0.05, -0.18],
      rot: type === 'tube' ? [-1.5708, 0, 0] : [0, 0, 0],
      scale: { box: [0.06, 0.06, 0.16], roundedBox: [0.07, 0.07, 0.18], tube: [1, 1, 1], plate: [1, 1, 1], dart: [1, 1, 1] }[type] ?? [0.08, 0.08, 0.08],
      ...deepClone(SHAPE_NUMBERS[type] ?? {}),
    };
  }

  asset.parts.push(part);
  state.selection = { kind: 'part', partIndex: asset.parts.length - 1 };
  pushUndoSnapshot();
  markDirty();
  refreshAll({ preserveCamera: true, forceCode: true });
  toast(`Added ${part.id} — drag gizmo or press R to resize`, 'success');
}

function renderViewportAddBar() {
  const bar = document.getElementById('viewport-add-bar');
  if (!bar) return;
  bar.innerHTML = '';

  const lbl = document.createElement('span');
  lbl.className = 'viewport-add-label';
  lbl.textContent = 'Add:';
  bar.appendChild(lbl);

  if (state.tab === 'weapons' || state.tab === 'enemies' || state.tab === 'player') {
    (state.tab === 'enemies' ? [['box', '+ Box'], ['sphere', '+ Ball'], ['tube', '+ Tube']] : [
      ['box', '+ Box'],
      ['roundedBox', '+ RoundBox'],
      ['tube', '+ Tube'],
      ['plate', '+ Plate'],
      ['dart', '+ Dart'],
      ['sphere', '+ Sphere'],
      ['cone', '+ Cone'],
      ['torus', '+ Ring'],
    ]).forEach(([type, label]) => {
      const btn = document.createElement('button');
      btn.className = 'mini-btn accent';
      btn.textContent = label;
      btn.addEventListener('click', () => addShapeToActiveAsset(type));
      bar.appendChild(btn);
    });

    if (state.partClipboard.length > 0) {
      const pBtn = document.createElement('button');
      pBtn.className = 'mini-btn';
      pBtn.style.borderColor = '#1a7f37';
      pBtn.style.color = '#1a7f37';
      pBtn.textContent = `Paste (${state.partClipboard.length})`;
      pBtn.title = 'Paste copied part(s) onto this asset (Ctrl+V)';
      pBtn.addEventListener('click', () => pasteParts());
      bar.appendChild(pBtn);
    }
  } else {
    [
      ['trees', '+ Tree', null],
      ['formations', '+ Rock', 'rock'],
      ['formations', '+ Pillar', 'pillar'],
      ['formations', '+ Cover', 'cover'],
      ['platforms', '+ Block', null],
      ['gates', '+ Gate', null],
      ['checkpoints', '+ Checkpoint', null],
    ].forEach(([col, label, preset]) => {
      const btn = document.createElement('button');
      btn.className = 'mini-btn accent';
      btn.textContent = label;
      btn.addEventListener('click', () => addMapObject(col, preset ?? undefined));
      bar.appendChild(btn);
    });

    if (state.mapClipboard) {
      const pBtn = document.createElement('button');
      pBtn.className = 'mini-btn';
      pBtn.style.borderColor = '#1a7f37';
      pBtn.style.color = '#1a7f37';
      pBtn.textContent = `Paste ${state.mapClipboard.kind}`;
      pBtn.title = 'Paste copied map object (Ctrl+V)';
      pBtn.addEventListener('click', () => pasteParts());
      bar.appendChild(pBtn);
    }
  }
}

function deleteSelectedObject() {
  const asset = getActiveAsset();
  const sel = state.selection;
  if (!asset) return;

  if (state.checkedParts.size > 1 && asset.parts) {
    const indices = Array.from(state.checkedParts).filter((i) => asset.parts[i]).sort((a, b) => b - a);
    indices.forEach((i) => asset.parts.splice(i, 1));
    state.checkedParts.clear();
    state.selection = null;
    pushUndoSnapshot();
    markDirty();
    refreshAll({ preserveCamera: true, forceCode: true });
    toast(`Deleted ${indices.length} parts (Ctrl+Z to undo)`);
    return;
  }
  if (!sel) return;

  if (sel.kind === 'audioLayer' && state.tab === 'audio' && asset.layers?.[sel.layerIndex]) {
    asset.layers.splice(sel.layerIndex, 1);
    state.selection = null;
    pushUndoSnapshot();
    markDirty();
    refreshAll({ preserveCamera: true, forceCode: true });
    toast('Deleted audio layer (Ctrl+Z to undo)');
    return;
  }

  if (sel.kind === 'part' && asset.parts?.[sel.partIndex]) {
    const removed = asset.parts.splice(sel.partIndex, 1)[0];
    state.checkedParts.clear();
    state.selection = null;
    pushUndoSnapshot();
    markDirty();
    refreshAll({ preserveCamera: true, forceCode: true });
    toast(`Deleted ${removed?.id || 'part'} (Ctrl+Z to undo)`);
  } else if (state.tab === 'maps' && sel.collection && sel.collection !== 'spawn' && asset[sel.collection]?.[sel.index]) {
    asset[sel.collection].splice(sel.index, 1);
    state.selection = null;
    pushUndoSnapshot();
    markDirty();
    refreshAll({ preserveCamera: true, forceCode: true });
    toast(`Deleted ${sel.collection.slice(0, -1)} (Ctrl+Z to undo)`);
  }
}

function renderInspectorUI() {
  renderInspector({
    tab: state.tab,
    activeAsset: getActiveAsset(),
    selection: state.selection,
    checkedParts: state.checkedParts,
    enemyIds: state.data.enemies.map((e) => e.id),
    weaponIds: state.data.weapons.map((w) => w.id),
    audioList: state.data.audio,
    animList: state.data.animations,
    gizmoMode: state.gizmoMode,
    callbacks: {
      onPlaySoundById(soundId) {
        const s = state.data.audio.find((a) => a.id === soundId);
        if (s) playSynth(s);
      },
      onPreviewAnimInView(clipId, presetKey) {
        previewAnimInObjectView(clipId, presetKey);
      },
      onSelectKeyframe(ti, ki) {
        state.selection = ti === null || ki === null ? null : { kind: 'keyframe', trackIndex: ti, keyIndex: ki };
        renderExplorerUI();
        renderInspectorUI();
      },
      onOpenAnimEditor(clipId, presetKey, createCfg, ownerLabel) {
        const prevTab = state.tab;
        let targetId = clipId;
        if (!targetId) {
          const preset = ANIM_PRESETS[presetKey] || ANIM_PRESETS.tactical_reload;
          const created = {
            ...createCfg,
            duration: preset.duration,
            fps: 60,
            speed: 1.0,
            loop: true,
            fx: preset.fx || 'none',
            tracks: deepClone(preset.tracks),
          };
          const existingIdx = state.data.animations.findIndex((a) => a.id === created.id);
          if (existingIdx >= 0) {
            targetId = state.data.animations[existingIdx].id;
          } else {
            state.data.animations.push(created);
            targetId = created.id;
            pushUndoSnapshot();
            markDirty();
          }
        }
        state.tab = 'animations';
        state.activeIds.animations = targetId;
        state.selection = { kind: 'keyframe', trackIndex: 0, keyIndex: 0 };
        animView.setReturnTarget({ tab: prevTab, label: ownerLabel });
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'animations'));
        refreshAll({ preserveCamera: false, forceCode: true });
        animView.playPreview();
      },
      onOpenAudioMixer(exactId, fallbackId, createCfg, ownerLabel) {
        const prevTab = state.tab;
        let targetId = exactId;
        if (!targetId) {
          const tpl = state.data.audio.find((a) => a.id === fallbackId);
          const created = {
            ...(tpl ? deepClone(tpl) : { masterGain: 0.8, drive: 0.15, layers: [] }),
            ...createCfg,
          };
          const existingIdx = state.data.audio.findIndex((a) => a.id === created.id);
          if (existingIdx >= 0) {
            targetId = state.data.audio[existingIdx].id;
          } else {
            state.data.audio.push(created);
            targetId = created.id;
            pushUndoSnapshot();
            markDirty();
          }
        }
        state.tab = 'audio';
        state.activeIds.audio = targetId;
        state.selection = { kind: 'audioLayer', layerIndex: 0 };
        audioView.setReturnTarget({ tab: prevTab, label: ownerLabel });
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'audio'));
        refreshAll({ preserveCamera: true, forceCode: true });
        audioView.playCurrent();
      },
      onSetGizmoMode(mode) {
        setGizmoMode(mode);
        renderInspectorUI();
      },
      onCopySelected() {
        copyParts(false);
      },
      onCutSelected() {
        copyParts(true);
      },
      onDeleteSelected() {
        deleteSelectedObject();
      },
      onMutate(_source, rebuildExplorer) {
        markDirty();
        if (state.tab === 'audio') {
          audioView.render(getActiveAsset('audio'), state.data.audio);
        } else if (state.tab === 'animations') {
          const clip = getActiveAsset('animations');
          const { previewTab, asset: targetAsset } = getAnimTargetModel(clip);
          if (rebuildExplorer) {
            viewport.renderAsset(previewTab, targetAsset, null, true);
          }
          animView.render(clip, state.selection);
        } else {
          viewport.renderAsset(state.tab, getActiveAsset(), state.selection, true);
        }
        if (rebuildExplorer) {
          renderExplorerUI();
          renderInspectorUI();
        }
        syncCodePanel();
        updateViewportHud();
      },
      onPlayAudio() {
        audioView.playCurrent();
      },
      onCommit() {
        pushUndoSnapshot();
      },
      onRenameAssetId(oldId, newId) {
        const asset = getActiveAsset();
        if (!asset || oldId === newId) return;
        asset.id = newId;
        state.activeIds[state.tab] = newId;
        const set = state.checkedIds[state.tab];
        if (set.has(oldId)) {
          set.delete(oldId);
          set.add(newId);
        }
        pushUndoSnapshot();
        markDirty();
        refreshAll({ preserveCamera: true, forceCode: true });
      },
      onTestFire() {
        triggerTestFire();
      },
    },
  });
}

function triggerTestFire() {
  const asset = getActiveAsset();
  if (state.tab !== 'weapons' || !asset) return;
  const linkedFire = state.data.audio.find(
    (s) => s.category === 'weapon' && s.subcategory === 'fire' && s.weaponId === asset.id
  );
  // The game's own sound comes with the sound lab. Until then this plays the draft, if there is one.
  if (linkedFire) playSynth(linkedFire);
  viewport.triggerTestFire(asset.muzzle, asset.stats.kick);
}

function updateViewportHud() {
  const asset = getActiveAsset();
  document.getElementById('viewport-asset-badge').textContent = asset ? `${asset.name || asset.id}` : 'No Asset';
  const selBadge = document.getElementById('viewport-selection-badge');
  if (state.checkedParts.size > 1) {
    selBadge.textContent = `Multi-Select: ${state.checkedParts.size} parts (Shift+Click to add/remove)`;
  } else if (!state.selection) {
    selBadge.textContent = 'Click or Shift+Click parts in 3D to edit';
  } else if (state.selection.kind === 'part') {
    const part = asset?.parts?.[state.selection.partIndex];
    selBadge.textContent = `Selected: ${part?.id}`;
  } else if (state.selection.kind === 'muzzle') {
    selBadge.textContent = 'Selected: Muzzle Offset Marker';
  } else if (state.selection.kind === 'counter') {
    selBadge.textContent = 'Selected: Ammo Counter (Top)';
  } else if (state.selection.kind === 'reserve') {
    selBadge.textContent = 'Selected: Reserve Display (Side)';
  } else if (state.selection.kind === 'wristHud') {
    selBadge.textContent = 'Selected: Wrist HUD Display';
  } else if (state.selection.kind === 'keyframe') {
    const tr = asset?.tracks?.[state.selection.trackIndex];
    const kf = tr?.keyframes?.[state.selection.keyIndex];
    selBadge.textContent = tr && kf
      ? `Keyframe: [${tr.target}] @ ${(Number(kf.time) || 0).toFixed(2)}s (${kf.ease || 'easeInOut'})`
      : 'Animation Keyframe';
  } else {
    selBadge.textContent = `Selected: ${state.selection.collection} #${state.selection.index + 1}`;
  }

  const hint = document.getElementById('viewport-hint');
  if (state.tab === 'maps') {
    hint.textContent = 'LMB: Select / Drag Gizmo • Hold RMB + WASD/QE: Fly-Cam • W/E/R: Move/Rot/Scale • G: Snap';
  } else {
    hint.textContent = 'LMB: Select / Drag Gizmo • Orbit: Drag Empty • Zoom: Scroll • W/E/R: Move/Rot/Scale • G: Snap';
  }
}

function renderModeTools() {
  const host = document.getElementById('mode-tools');
  host.innerHTML = '';

  if (state.tab === 'weapons') {
    const fpsBtn = makeToolBtn('FPS Cam', state.fpsMode, () => {
      state.fpsMode = !state.fpsMode;
      viewport.setFpsMode(state.fpsMode);
      renderModeTools();
    });
    const muzzleBtn = makeToolBtn('Muzzle', state.showMuzzle, () => {
      state.showMuzzle = !state.showMuzzle;
      viewport.setShowMuzzle(state.showMuzzle);
      viewport.renderAsset(state.tab, getActiveAsset(), state.selection, true);
      renderModeTools();
    });
    const fireBtn = makeToolBtn('▶ Test Fire', false, () => triggerTestFire());
    host.append(fpsBtn, muzzleBtn, fireBtn);
  } else if (state.tab === 'animations') {
    const fpsBtn = makeToolBtn('FPS Cam', state.fpsMode, () => {
      state.fpsMode = !state.fpsMode;
      viewport.setFpsMode(state.fpsMode);
      renderModeTools();
    });
    const frameBtn = makeToolBtn('Reset Cam', false, () => {
      state.fpsMode = false;
      viewport.setFpsMode(false);
      viewport.frameCurrentTab();
      renderModeTools();
    });
    host.append(fpsBtn, frameBtn);
  } else {
    const frameBtn = makeToolBtn('Reset Cam', false, () => viewport.frameCurrentTab());
    host.append(frameBtn);
  }
}

function makeToolBtn(label, active, onClick) {
  const btn = document.createElement('button');
  btn.className = 'icon-btn' + (active ? ' active' : '');
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

function refreshAll({ preserveCamera = true, forceCode = false } = {}) {
  stopInlineAnimPreview();
  try {
    sessionStorage.setItem('simulant_studio_view', JSON.stringify({ tab: state.tab, activeIds: state.activeIds }));
  } catch {}
  document.querySelectorAll('.tab-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));

  const isAudio = state.tab === 'audio';
  const isAnim = state.tab === 'animations';
  const wrapEl = document.getElementById('viewport-wrap');
  wrapEl?.classList.toggle('with-anim-dock', isAnim);
  document.getElementById('viewport-canvas-host').classList.toggle('hidden', isAudio);
  document.getElementById('audio-studio-host').classList.toggle('hidden', !isAudio);
  document.getElementById('anim-dock-host').classList.toggle('hidden', !isAnim);
  document.getElementById('viewport-hud-top').classList.toggle('hidden', isAudio);
  document.getElementById('viewport-add-bar').classList.toggle('hidden', isAudio || isAnim);
  document.getElementById('viewport-hud-bottom').classList.toggle('hidden', isAudio || isAnim);

  renderModeTools();
  if (!isAudio && !isAnim) renderViewportAddBar();
  renderExplorerUI();
  renderInspectorUI();
  if (isAudio) {
    animView.stop();
    viewport.resetAnimationPose();
    audioView.render(getActiveAsset('audio'), state.data.audio);
  } else if (isAnim) {
    audioView.stop();
    const clip = getActiveAsset('animations');
    const { previewTab, asset: targetAsset } = getAnimTargetModel(clip);
    viewport.renderAsset(previewTab, targetAsset, null, preserveCamera);
    animView.render(clip, state.selection);
    requestAnimationFrame(() => viewport.resize());
  } else {
    audioView.stop();
    animView.stop();
    viewport.resetAnimationPose();
    viewport.renderAsset(state.tab, getActiveAsset(), state.selection, preserveCamera);
    requestAnimationFrame(() => viewport.resize());
  }
  syncCodePanel(forceCode);
  updateViewportHud();
}

// Create / Duplicate / Delete Assets
function createNewAsset() {
  const list = getActiveList();
  const suffix = (list.length + 1).toString();
  const ids = list.map((a) => a.id);
  const fresh = (word) => { for (let n = list.length + 1; ; n++) if (!ids.includes(`${word}${n}`)) return `${word}${n}`; };
  let item;
  if (state.tab === 'weapons') {
    // The numbers and the grip come from the weapon you are on. Only the shape starts from nothing.
    item = deepClone(getActiveAsset());
    Object.assign(item, {
      id: fresh('weapon'),
      order: Math.max(...list.map((w) => w.order)) + 1,
      name: `NEW WEAPON ${suffix}`,
      blurb: 'Built in Simulant Studio.',
      parts: [
        { id: 'body', type: 'box', tone: 'shell', pos: [0, 0, -0.1], rot: [0, 0, 0], scale: [0.1, 0.13, 0.55] },
        { id: 'barrel', type: 'cylinder', tone: 'dark', pos: [0, 0.04, -0.45], rot: [1.5708, 0, 0], scale: [0.04, 0.3, 0.04] },
        { id: 'light', type: 'box', tone: 'glow', pos: [0, 0.08, -0.2], rot: [0, 0, 0], scale: [0.03, 0.02, 0.4], pulse: 0 },
      ],
    });
  } else if (state.tab === 'enemies' || state.tab === 'player') {
    toast(state.tab === 'enemies' ? 'A new enemy needs its behaviour in the game first. Ask Claude for one' : 'The game has one player', 'error');
    return;
  } else if (state.tab === 'audio') {
    item = {
      id: `sound_${suffix}`,
      name: `New Sound ${suffix}`,
      category: 'weapon',
      subcategory: 'fire',
      loop: false,
      masterGain: 0.8,
      drive: 0.15,
      layers: [
        { name: 'Osc 1', kind: 'osc', wave: 'sawtooth', freqStart: 780, freqEnd: 120, delay: 0, attack: 0.003, decay: 0.18, gain: 0.6, filterType: 'lowpass', filterFreq: 2800, filterQ: 1.5 },
        { name: 'Noise 1', kind: 'noise', noiseType: 'white', delay: 0, attack: 0.002, decay: 0.08, gain: 0.35, filterType: 'bandpass', filterFreq: 2600, filterQ: 1.2 },
      ],
    };
  } else if (state.tab === 'animations') {
    const preset = ANIM_PRESETS.tactical_reload;
    const firstW = state.data.weapons[0]?.id || 'tilida';
    item = {
      id: `anim_${suffix}`,
      name: `New Animation ${suffix}`,
      ownerType: 'weapon',
      ownerId: firstW,
      clipType: 'reload',
      duration: preset.duration,
      fps: 60,
      speed: 1.0,
      loop: true,
      tracks: deepClone(preset.tracks),
    };
  } else {
    // A new map starts as the test arena, and is only published once you turn off "Test map".
    item = toView('maps', JSON.parse(disk['maps/arena.json'] ?? disk['maps/spire.json']));
    item.id = fresh('map');
    item.name = `New map ${suffix}`;
    item.test = true;
    item.file.order = Math.max(...list.map((m) => m.file.order)) + 1;
  }

  list.push(item);
  state.activeIds[state.tab] = item.id;
  state.selection = null;
  pushUndoSnapshot();
  markDirty();
  refreshAll({ preserveCamera: false, forceCode: true });
  toast(`Created ${item.name}`, 'success');
}

function duplicateActiveAsset() {
  const active = getActiveAsset();
  if (!active) return;
  if (state.tab === 'enemies' || state.tab === 'player') {
    toast('The game knows these by their id, so there can\'t be a second one', 'error');
    return;
  }
  const copy = deepClone(active);
  const ids = getActiveList().map((a) => a.id);
  for (let n = 2; ids.includes(copy.id); n++) copy.id = `${active.id}_${n}`;
  const owner = state.tab === 'maps' ? copy.file : copy;
  if ('order' in owner) owner.order = Math.max(...getActiveList().map((a) => (a.file ?? a).order)) + 1;
  copy.name = `${active.name || active.id} Copy`;
  getActiveList().push(copy);
  state.activeIds[state.tab] = copy.id;
  state.selection = null;
  pushUndoSnapshot();
  markDirty();
  refreshAll({ preserveCamera: true, forceCode: true });
  toast(`Duplicated to ${copy.id}`, 'success');
}

function deleteActiveAsset() {
  const list = getActiveList();
  if (state.tab === 'enemies') {
    toast('The game needs all seven enemies', 'error');
    return;
  }
  if (list.length <= 1) {
    toast('Keep at least one asset in the category', 'error');
    return;
  }
  const active = getActiveAsset();
  if (!active) return;
  const idx = list.findIndex((a) => a.id === active.id);
  list.splice(idx, 1);
  state.checkedIds[state.tab].delete(active.id);
  state.activeIds[state.tab] = list[Math.max(0, idx - 1)]?.id || null;
  state.selection = null;
  pushUndoSnapshot();
  markDirty();
  refreshAll({ preserveCamera: true, forceCode: true });
  toast(`Deleted ${active.id}`);
}

async function playInGame() {
  if (!(await saveToDisk(true))) return;
  const { id } = getActiveAsset() ?? {};
  const asked = state.tab === 'maps' ? { map: id } : state.tab === 'weapons' ? { map: 'arena', weapon: id } : { map: 'arena' };
  // The same tab each time, so that old games don't keep running.
  window.open(`/?${new URLSearchParams(asked)}`, 'simulant-play');
}

/** Writes what changed to the files the game uses. Nothing is written while anything is wrong. */
async function saveToDisk(silent = false) {
  try {
    const now = {};
    const files = {};
    for (const tab of FILE_TABS) {
      for (const view of state.data[tab]) {
        const path = pathOf(tab, view.id);
        if (now[path] !== undefined) throw new Error(`Two of the ${tab} have the id "${view.id}"`);
        now[path] = toText(tab, view);
        if (now[path] !== disk[path]) files[path] = toFile(tab, view);
      }
    }
    const removed = Object.keys(disk).filter((path) => path !== 'enemies/colors.json' && now[path] === undefined);
    const changed = [...Object.keys(files), ...removed];
    const newDrafts = {};
    for (const tab of ['audio', 'animations']) {
      // Listening to a sound measures it, which alone is no change.
      const unmeasured = (list) => JSON.stringify(list, (key, v) => (key === 'analysis' ? undefined : v));
      if (unmeasured(state.data[tab]) !== unmeasured(JSON.parse(drafts[tab]))) newDrafts[`${tab}.json`] = state.data[tab];
    }
    const res = await fetch('/__editor/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files, removed, before: Object.fromEntries(changed.map((p) => [p, disk[p]])), drafts: newDrafts }),
    });
    const { problems, files: saved } = await res.json();
    showProblems('Nothing was saved. Fix these first:', problems);
    if (problems.length) return false;
    for (const path of Object.keys(files)) disk[path] = saved[path];
    for (const path of removed) delete disk[path];
    for (const [file, list] of Object.entries(newDrafts)) drafts[file.slice(0, -5)] = JSON.stringify(list);
    markDirty(false);
    const names = [...changed.map((p) => `content/${p}`), ...Object.keys(newDrafts)];
    if (!silent) toast(names.length ? `Saved ${names.join(', ')}` : 'Nothing has changed', 'success');
    return true;
  } catch (err) {
    showProblems('Nothing was saved:', [err.message]);
    return false;
  }
}

// Leaving with unsaved changes asks first.
window.addEventListener('beforeunload', (e) => { if (state.dirty) e.preventDefault(); });

// Wire Header & Global Controls
document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextTab = btn.dataset.tab;
    if (nextTab === state.tab) return;
    state.tab = nextTab;
    state.selection = null;
    state.fpsMode = false;
    if (codePanel.scope === 'checked' && state.checkedIds[nextTab].size === 0) {
      codePanel.setScope('active');
    }
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === nextTab));
    refreshAll({ preserveCamera: false, forceCode: true });
  });
});

document.querySelectorAll('.icon-btn[data-gizmo]').forEach((btn) => {
  btn.addEventListener('click', () => setGizmoMode(btn.dataset.gizmo));
});

function setGizmoMode(mode) {
  state.gizmoMode = mode;
  viewport.setGizmoMode(mode);
  document.querySelectorAll('.icon-btn[data-gizmo]').forEach((b) =>
    b.classList.toggle('active', b.dataset.gizmo === mode)
  );
}

document.getElementById('btn-snap').addEventListener('click', () => {
  state.snapEnabled = !state.snapEnabled;
  viewport.setSnap(state.snapEnabled);
  document.getElementById('btn-snap').classList.toggle('active', state.snapEnabled);
});

document.getElementById('btn-grid').addEventListener('click', () => {
  state.gridVisible = !state.gridVisible;
  viewport.setGridVisible(state.gridVisible);
  document.getElementById('btn-grid').classList.toggle('active', state.gridVisible);
});

document.getElementById('btn-undo').addEventListener('click', undo);
document.getElementById('btn-redo').addEventListener('click', redo);
document.getElementById('btn-save').addEventListener('click', () => saveToDisk(false));
document.getElementById('btn-play-game').addEventListener('click', playInGame);
document.getElementById('btn-asset-new').addEventListener('click', createNewAsset);
document.getElementById('btn-asset-dup').addEventListener('click', duplicateActiveAsset);
document.getElementById('btn-asset-del').addEventListener('click', deleteActiveAsset);

document.getElementById('asset-search').addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  renderExplorerUI();
});

document.getElementById('btn-select-all').addEventListener('click', () => {
  const list = getActiveList();
  const set = state.checkedIds[state.tab];
  if (set.size === list.length) {
    set.clear();
    if (codePanel.scope === 'checked') codePanel.setScope('active');
  } else {
    list.forEach((a) => set.add(a.id));
    codePanel.setScope('checked');
  }
  renderExplorerUI();
  syncCodePanel(true);
});

// Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveToDisk();
    return;
  }

  const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (inField) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
    if (state.selection?.kind === 'part' || state.checkedParts.size > 0 || (state.tab === 'maps' && state.selection?.collection)) {
      e.preventDefault();
      copyParts(false);
    }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
    if (state.selection?.kind === 'part' || state.checkedParts.size > 0 || (state.tab === 'maps' && state.selection?.collection)) {
      e.preventDefault();
      copyParts(true);
    }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
    if (state.tab === 'maps' && state.mapClipboard) {
      e.preventDefault();
      pasteParts();
    } else if (state.partClipboard.length > 0 && (state.tab === 'weapons' || state.tab === 'enemies' || state.tab === 'player')) {
      e.preventDefault();
      pasteParts();
    }
    return;
  }

  const key = e.key.toLowerCase();
  if (key === 'delete' || key === 'backspace') {
    if (state.selection) {
      e.preventDefault();
      deleteSelectedObject();
    }
    return;
  }
  if (key === 'w') setGizmoMode('translate');
  else if (key === 'e') setGizmoMode('rotate');
  else if (key === 'r') setGizmoMode('scale');
  else if (key === 'g') {
    state.snapEnabled = !state.snapEnabled;
    viewport.setSnap(state.snapEnabled);
    document.getElementById('btn-snap').classList.toggle('active', state.snapEnabled);
  }
});

// Initial boot
pushUndoSnapshot();
refreshAll({ preserveCamera: false, forceCode: true });
