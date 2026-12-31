import { evaluateClip, evaluateTrack, ANIM_PRESETS } from '../engine/animateModel.js';

const TRACK_TARGETS = ['root', 'mag', 'slide', 'lid', 'body'];

const TARGET_COLORS = {
  root: '#2563eb',
  mag: '#d97706',
  slide: '#059669',
  lid: '#7c3aed',
  body: '#475569',
};

export class AnimStudioView {
  constructor(hostEl, callbacks) {
    this.hostEl = hostEl;
    this.callbacks = callbacks;
    this.clip = null;
    this.selection = null;
    this.returnTo = null;
    this.currentTime = 0;
    this.playing = false;
    this.rafId = null;
    this.lastFrameMs = 0;
    this._scrubbing = false;
    this._dragKey = null;
  }

  setReturnTarget(returnTo) {
    this.returnTo = returnTo;
  }

  stop() {
    this.playing = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  render(clip, selection) {
    const clipChanged = this.clip?.id !== clip?.id;
    this.clip = clip;
    this.selection = selection;

    if (!clip) {
      this.stop();
      this.hostEl.innerHTML = `<div class="anim-dock-empty">No animation clip selected.</div>`;
      return;
    }

    const duration = Math.max(0.1, Number(clip.duration) || 1.5);
    if (clipChanged) {
      this.currentTime = 0;
      this.playing = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else if (this.currentTime > duration) {
      this.currentTime = duration;
    }

    // Apply current pose to 3D viewport immediately
    this._applyPose();

    const fps = Math.max(1, Number(clip.fps) || 60);
    const speed = Number(clip.speed) || 1;
    const loop = clip.loop !== false;
    const pct = Math.max(0, Math.min(100, (this.currentTime / duration) * 100));
    const curFrame = Math.round(this.currentTime * fps);
    const totalFrames = Math.round(duration * fps);

    // Ruler ticks
    const tickCount = duration <= 0.6 ? 6 : duration <= 1.2 ? 6 : 8;
    const ticksHtml = Array.from({ length: tickCount + 1 }, (_, i) => {
      const t = (duration * i) / tickCount;
      const p = (i / tickCount) * 100;
      return `<div class="anim-ruler-tick" style="left:${p.toFixed(2)}%"><span>${t.toFixed(2)}s</span></div>`;
    }).join('');

    const tracksHtml = (clip.tracks || []).map((track, ti) => {
      const target = track.target || 'root';
      const badgeColor = TARGET_COLORS[target] || '#2563eb';
      const isSelectedTrack = this.selection?.kind === 'keyframe' && this.selection.trackIndex === ti;
      const keysHtml = (track.keyframes || []).map((kf, ki) => {
        const kp = Math.max(0, Math.min(100, ((Number(kf.time) || 0) / duration) * 100));
        const active =
          this.selection?.kind === 'keyframe' &&
          this.selection.trackIndex === ti &&
          this.selection.keyIndex === ki;
        return `
          <button
            class="anim-kf ${active ? 'active' : ''}"
            data-ti="${ti}"
            data-ki="${ki}"
            style="left:${kp.toFixed(2)}%;--kf-color:${badgeColor}"
            title="${target} @ ${(Number(kf.time) || 0).toFixed(2)}s (${kf.ease || 'easeInOut'}) — Drag to re-time"
          ></button>
        `;
      }).join('');

      return `
        <div class="anim-track-row ${track.muted ? 'muted' : ''} ${isSelectedTrack ? 'selected' : ''}" data-ti="${ti}">
          <div class="anim-track-head">
            <span class="anim-target-pill" style="background:${badgeColor}">${target}</span>
            <span class="anim-track-name" title="${this._esc(track.name || target)}">${this._esc(track.name || target)}</span>
            <button class="anim-mini-btn ${track.muted ? 'active' : ''}" data-act="mute-track" data-ti="${ti}" title="Mute / Unmute Track">M</button>
            <button class="anim-mini-btn" data-act="add-kf" data-ti="${ti}" title="Insert Keyframe at Playhead">+Key</button>
            <button class="anim-mini-btn danger" data-act="del-track" data-ti="${ti}" title="Delete Track">✕</button>
          </div>
          <div class="anim-track-lane" data-ti="${ti}">
            <div class="anim-lane-line"></div>
            ${keysHtml}
            <div class="anim-playhead-bar" style="left:${pct.toFixed(2)}%"></div>
          </div>
        </div>
      `;
    }).join('');

    const presetOptions = Object.entries(ANIM_PRESETS)
      .map(([k, v]) => `<option value="${k}">${v.label} (${v.duration}s)</option>`)
      .join('');

    this.hostEl.innerHTML = `
      <div class="anim-dock">
        <div class="anim-toolbar">
          <div class="anim-tb-left">
            ${this.returnTo ? `<button class="btn btn-sm" id="anim-back-btn">← Back to ${this._esc(this.returnTo.label)}</button>` : ''}
            <button class="btn btn-sm ${this.playing ? 'btn-primary' : ''}" id="anim-play-btn">${this.playing ? '⏸ Pause' : '▶ Play'}</button>
            <button class="btn btn-sm" id="anim-stop-btn" title="Stop & Rewind">■</button>
            <label class="anim-inline-check"><input type="checkbox" id="anim-loop-chk" ${loop ? 'checked' : ''} /> Loop</label>
            <label class="anim-inline-field">Speed
              <select id="anim-speed-sel">
                ${[0.25, 0.5, 0.75, 1, 1.5, 2].map((s) => `<option value="${s}" ${Math.abs(speed - s) < 0.01 ? 'selected' : ''}>${s}x</option>`).join('')}
              </select>
            </label>
            <label class="anim-inline-field">Dur
              <input type="number" id="anim-dur-inp" value="${duration.toFixed(2)}" min="0.1" max="10" step="0.05" />s
            </label>
            <label class="anim-inline-field">FPS
              <input type="number" id="anim-fps-inp" value="${fps}" min="12" max="120" step="6" />
            </label>
            <span class="anim-timecode" id="anim-timecode">${this.currentTime.toFixed(2)}s / ${duration.toFixed(2)}s · F${curFrame}/${totalFrames}</span>
          </div>
          <div class="anim-tb-right">
            <select id="anim-preset-sel" class="anim-preset-sel">
              <option value="">Apply FPS Preset...</option>
              ${presetOptions}
            </select>
            <button class="btn btn-sm" id="anim-add-track-btn">+ Track</button>
          </div>
        </div>

        <div class="anim-timeline">
          <div class="anim-ruler-row">
            <div class="anim-ruler-label">TRACKS (${(clip.tracks || []).length})</div>
            <div class="anim-ruler-lane" id="anim-ruler-lane" title="Click or drag to scrub animation time">
              ${ticksHtml}
              <div class="anim-playhead-head" id="anim-playhead-head" style="left:${pct.toFixed(2)}%"></div>
            </div>
          </div>
          <div class="anim-tracks-body">
            ${tracksHtml || '<div class="anim-dock-empty">No tracks yet — click <b>+ Track</b> or apply an FPS Preset above.</div>'}
          </div>
        </div>
      </div>
    `;

    this._bindEvents();
  }

  _bindEvents() {
    const clip = this.clip;
    if (!clip) return;
    const duration = Math.max(0.1, Number(clip.duration) || 1.5);

    this.hostEl.querySelector('#anim-back-btn')?.addEventListener('click', () => {
      this.stop();
      this.callbacks.onReturnBack?.();
    });

    this.hostEl.querySelector('#anim-play-btn')?.addEventListener('click', () => {
      if (this.playing) this._pause();
      else this._play();
    });

    this.hostEl.querySelector('#anim-stop-btn')?.addEventListener('click', () => {
      this.stop();
      this.currentTime = 0;
      this._applyPose();
      this._updatePlayheadDom();
      const btn = this.hostEl.querySelector('#anim-play-btn');
      if (btn) {
        btn.textContent = '▶ Play';
        btn.classList.remove('btn-primary');
      }
    });

    this.hostEl.querySelector('#anim-loop-chk')?.addEventListener('change', (e) => {
      clip.loop = e.target.checked;
      this.callbacks.onClipChanged?.();
    });

    this.hostEl.querySelector('#anim-speed-sel')?.addEventListener('change', (e) => {
      clip.speed = Number(e.target.value) || 1;
      this.callbacks.onClipChanged?.();
    });

    this.hostEl.querySelector('#anim-dur-inp')?.addEventListener('change', (e) => {
      clip.duration = Math.max(0.1, Math.min(20, Number(e.target.value) || 1.5));
      this.callbacks.onClipChanged?.({ rerender: true });
    });

    this.hostEl.querySelector('#anim-fps-inp')?.addEventListener('change', (e) => {
      clip.fps = Math.max(12, Math.min(120, Math.round(Number(e.target.value) || 60)));
      this.callbacks.onClipChanged?.({ rerender: true });
    });

    this.hostEl.querySelector('#anim-preset-sel')?.addEventListener('change', (e) => {
      const key = e.target.value;
      if (!key || !ANIM_PRESETS[key]) return;
      const preset = structuredClone(ANIM_PRESETS[key]);
      clip.duration = preset.duration;
      clip.fx = preset.fx || 'none';
      clip.tracks = preset.tracks;
      this.currentTime = 0;
      this.callbacks.onClipChanged?.({ rerender: true, selectFirstKeyframe: true });
      this._play();
    });

    this.hostEl.querySelector('#anim-add-track-btn')?.addEventListener('click', () => {
      const used = new Set((clip.tracks || []).map((t) => t.target));
      const nextTarget = TRACK_TARGETS.find((t) => !used.has(t)) || 'root';
      clip.tracks = clip.tracks || [];
      clip.tracks.push({
        target: nextTarget,
        name: `${nextTarget.toUpperCase()} Motion`,
        keyframes: [
          { time: 0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: Number((duration * 0.5).toFixed(2)), pos: [0, 0.04, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeOut' },
          { time: Number(duration.toFixed(2)), pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      });
      this.callbacks.onClipChanged?.({ rerender: true });
    });

    // Track buttons
    this.hostEl.querySelectorAll('[data-act="mute-track"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ti = Number(btn.dataset.ti);
        const tr = clip.tracks?.[ti];
        if (!tr) return;
        tr.muted = !tr.muted;
        this._applyPose();
        this.callbacks.onClipChanged?.({ rerender: true });
      });
    });

    this.hostEl.querySelectorAll('[data-act="add-kf"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ti = Number(btn.dataset.ti);
        const tr = clip.tracks?.[ti];
        if (!tr) return;
        const pose = evaluateTrack(tr, this.currentTime);
        tr.keyframes = tr.keyframes || [];
        const newKf = {
          time: Number(this.currentTime.toFixed(2)),
          pos: pose.pos.map((v) => Number(v.toFixed(4))),
          rot: pose.rot.map((v) => Number(v.toFixed(4))),
          scale: pose.scale.map((v) => Number(v.toFixed(4))),
          ease: 'easeInOut',
        };
        tr.keyframes.push(newKf);
        tr.keyframes.sort((a, b) => (a.time || 0) - (b.time || 0));
        const ki = tr.keyframes.indexOf(newKf);
        this.callbacks.onSelectKeyframe?.(ti, ki);
        this.callbacks.onClipChanged?.({ rerender: true });
      });
    });

    this.hostEl.querySelectorAll('[data-act="del-track"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ti = Number(btn.dataset.ti);
        if (!clip.tracks?.[ti]) return;
        clip.tracks.splice(ti, 1);
        this.callbacks.onSelectKeyframe?.(null, null);
        this.callbacks.onClipChanged?.({ rerender: true });
      });
    });

    // Ruler scrubbing
    const rulerLane = this.hostEl.querySelector('#anim-ruler-lane');
    if (rulerLane) {
      const scrubAt = (clientX) => {
        const rect = rulerLane.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
        this.currentTime = Number((frac * duration).toFixed(3));
        this._applyPose();
        this._updatePlayheadDom();
      };
      rulerLane.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this._pause();
        this._scrubbing = true;
        scrubAt(e.clientX);
        const onMove = (ev) => {
          if (this._scrubbing) scrubAt(ev.clientX);
        };
        const onUp = () => {
          this._scrubbing = false;
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }

    // Keyframe click & horizontal drag re-timing
    this.hostEl.querySelectorAll('.anim-kf').forEach((el) => {
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        this._pause();
        const ti = Number(el.dataset.ti);
        const ki = Number(el.dataset.ki);
        const tr = clip.tracks?.[ti];
        const kf = tr?.keyframes?.[ki];
        if (!kf) return;

        // Jump playhead to this keyframe & select it in Inspector
        this.currentTime = Number(kf.time) || 0;
        this._applyPose();
        this._updatePlayheadDom();
        this.callbacks.onSelectKeyframe?.(ti, ki);

        const lane = el.closest('.anim-track-lane');
        const startX = e.clientX;
        let moved = false;

        const onMove = (ev) => {
          if (Math.abs(ev.clientX - startX) > 3) moved = true;
          if (!moved || !lane) return;
          const rect = lane.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
          kf.time = Number((frac * duration).toFixed(2));
          this.currentTime = kf.time;
          el.style.left = `${(frac * 100).toFixed(2)}%`;
          this._applyPose();
          this._updatePlayheadDom();
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          if (moved) {
            tr.keyframes.sort((a, b) => (a.time || 0) - (b.time || 0));
            const newKi = tr.keyframes.indexOf(kf);
            this.callbacks.onSelectKeyframe?.(ti, newKi);
            this.callbacks.onClipChanged?.({ rerender: true });
          }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    });
  }

  playPreview() {
    this.currentTime = 0;
    this._play();
  }

  _play() {
    if (!this.clip) return;
    if (this.playing) return;
    const duration = Math.max(0.1, Number(this.clip.duration) || 1.5);
    if (this.currentTime >= duration - 0.005) {
      this.currentTime = 0;
    }
    this.playing = true;
    this.lastFrameMs = performance.now();
    const btn = this.hostEl.querySelector('#anim-play-btn');
    if (btn) {
      btn.textContent = '⏸ Pause';
      btn.classList.add('btn-primary');
    }
    const step = (now) => {
      if (!this.playing || !this.clip) return;
      const dt = Math.min(0.05, (now - this.lastFrameMs) / 1000);
      this.lastFrameMs = now;
      const dur = Math.max(0.1, Number(this.clip.duration) || 1.5);
      const spd = Number(this.clip.speed) || 1;
      this.currentTime += dt * spd;
      if (this.currentTime >= dur) {
        if (this.clip.loop !== false) {
          this.currentTime = this.currentTime % dur;
        } else {
          this.currentTime = dur;
          this._applyPose();
          this._updatePlayheadDom();
          this._pause();
          return;
        }
      }
      this._applyPose();
      this._updatePlayheadDom();
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  _pause() {
    this.playing = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const btn = this.hostEl.querySelector('#anim-play-btn');
    if (btn) {
      btn.textContent = '▶ Play';
      btn.classList.remove('btn-primary');
    }
  }

  _applyPose() {
    if (!this.clip) return;
    const poseMap = evaluateClip(this.clip, this.currentTime);
    const fxState = {
      fx: this.clip.fx || null,
      time: this.currentTime,
      duration: Math.max(0.1, Number(this.clip.duration) || 1.5),
    };
    this.callbacks.onPoseUpdated?.(poseMap, fxState);
  }

  _updatePlayheadDom() {
    if (!this.clip) return;
    const duration = Math.max(0.1, Number(this.clip.duration) || 1.5);
    const fps = Math.max(1, Number(this.clip.fps) || 60);
    const pct = Math.max(0, Math.min(100, (this.currentTime / duration) * 100));
    const head = this.hostEl.querySelector('#anim-playhead-head');
    if (head) head.style.left = `${pct.toFixed(2)}%`;
    this.hostEl.querySelectorAll('.anim-playhead-bar').forEach((bar) => {
      bar.style.left = `${pct.toFixed(2)}%`;
    });
    const tc = this.hostEl.querySelector('#anim-timecode');
    if (tc) {
      tc.textContent = `${this.currentTime.toFixed(2)}s / ${duration.toFixed(2)}s · F${Math.round(this.currentTime * fps)}/${Math.round(duration * fps)}`;
    }
  }

  _esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
}
