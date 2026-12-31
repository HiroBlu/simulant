import {
  AUDIO_PRESETS,
  playSynth,
  stopAllSynth,
  computeSoundDuration,
  renderAndAnalyzeSound,
  renderLayerPreview,
} from '../engine/playSynth.js';

export class AudioStudioView {
  constructor(hostEl, callbacks) {
    this.hostEl = hostEl;
    this.callbacks = callbacks;
    this.currentSound = null;
    this.allSounds = [];
    this.lastAnalysis = null;
    this.returnTarget = null;
    this.timelineZoom = 1.0;
    this.loopTimer = null;
    this.playheadRaf = null;
    this.playStartMs = 0;
    this.playDurMs = 0;

    this._buildDom();
  }

  setReturnTarget(target) {
    this.returnTarget = target;
    if (this.backBtn) {
      if (target) {
        this.backBtn.textContent = `← Back to ${target.label}`;
        this.backBtn.classList.remove('hidden');
      } else {
        this.backBtn.classList.add('hidden');
      }
    }
  }

  _buildDom() {
    this.hostEl.innerHTML = `
      <div class="audio-studio">
        <div class="audio-transport">
          <div class="audio-transport-left">
            <button class="mini-btn hidden" id="audio-btn-back">← Back</button>
            <button class="btn-play" id="audio-btn-play">▶ Play Combined</button>
            <button class="mini-btn" id="audio-btn-stop">■ Stop</button>
            <label class="audio-loop-toggle"><input type="checkbox" id="audio-chk-loop" /> Loop</label>
          </div>
          <div class="audio-transport-right">
            <select id="audio-mix-preset" class="audio-select">
              <option value="">+ Mix Preset...</option>
            </select>
            <select id="audio-mix-sound" class="audio-select">
              <option value="">+ Mix Sound...</option>
            </select>
          </div>
        </div>

        <div class="daw-toolbar">
          <div class="audio-quick-add">
            <button class="mini-btn accent" data-quick="osc:sine">+ Sine</button>
            <button class="mini-btn accent" data-quick="osc:sawtooth">+ Saw</button>
            <button class="mini-btn accent" data-quick="osc:square">+ Square</button>
            <button class="mini-btn accent" data-quick="osc:triangle">+ Tri</button>
            <button class="mini-btn accent" data-quick="noise:white">+ White Noise</button>
            <button class="mini-btn accent" data-quick="noise:pink">+ Pink Noise</button>
            <button class="mini-btn" data-preset="sub_kick">+ Sub Kick</button>
            <button class="mini-btn" data-preset="plasma_crack">+ Plasma</button>
            <button class="mini-btn" data-preset="metal_clack">+ Metal</button>
          </div>
          <label class="daw-zoom">Zoom <input type="range" id="daw-zoom" min="0.5" max="3" step="0.1" value="1" /></label>
        </div>

        <!-- DAW Multi-Track Timeline -->
        <div class="daw-shell">
          <div class="daw-ruler-row">
            <div class="daw-corner">TRACKS</div>
            <div class="daw-ruler-host" id="daw-ruler-host">
              <canvas id="daw-ruler-canvas" width="600" height="24"></canvas>
            </div>
          </div>
          <div class="daw-tracks-body" id="daw-tracks-body"></div>
          <div class="daw-master-row">
            <div class="daw-master-head">
              <div class="daw-track-top">
                <span class="daw-num master">MIX</span>
                <strong>Combined Output</strong>
              </div>
              <span class="muted-tag" id="daw-master-meta">Game Ready</span>
            </div>
            <div class="daw-master-lane">
              <canvas id="audio-canvas-wave" width="600" height="64"></canvas>
            </div>
          </div>
        </div>

        <!-- AI Acoustic Telemetry + FFT & Spectrogram -->
        <div class="audio-telemetry" id="audio-telemetry"></div>

        <div class="audio-viz-row-2">
          <div class="audio-viz-card">
            <div class="audio-viz-head">
              <span>FREQUENCY SPECTRUM (FFT)</span>
              <span id="audio-fft-meta" class="muted-tag">20 Hz – 16 kHz</span>
            </div>
            <canvas id="audio-canvas-fft" width="420" height="120"></canvas>
          </div>

          <div class="audio-viz-card">
            <div class="audio-viz-head">
              <span>SPECTROGRAM (TIME × FREQUENCY)</span>
              <span class="muted-tag">Low → High Hz</span>
            </div>
            <canvas id="audio-canvas-spec" width="420" height="120"></canvas>
          </div>
        </div>
      </div>
    `;

    this.backBtn = this.hostEl.querySelector('#audio-btn-back');
    this.playBtn = this.hostEl.querySelector('#audio-btn-play');
    this.stopBtn = this.hostEl.querySelector('#audio-btn-stop');
    this.loopChk = this.hostEl.querySelector('#audio-chk-loop');
    this.zoomRange = this.hostEl.querySelector('#daw-zoom');
    this.presetSel = this.hostEl.querySelector('#audio-mix-preset');
    this.soundSel = this.hostEl.querySelector('#audio-mix-sound');
    this.rulerCanvas = this.hostEl.querySelector('#daw-ruler-canvas');
    this.tracksBody = this.hostEl.querySelector('#daw-tracks-body');
    this.masterMetaEl = this.hostEl.querySelector('#daw-master-meta');
    this.telemetryEl = this.hostEl.querySelector('#audio-telemetry');
    this.fftMetaEl = this.hostEl.querySelector('#audio-fft-meta');
    this.waveCanvas = this.hostEl.querySelector('#audio-canvas-wave');
    this.fftCanvas = this.hostEl.querySelector('#audio-canvas-fft');
    this.specCanvas = this.hostEl.querySelector('#audio-canvas-spec');

    for (const [id, preset] of Object.entries(AUDIO_PRESETS)) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = `+ Preset: ${preset.label}`;
      this.presetSel.appendChild(opt);
    }

    this.backBtn.addEventListener('click', () => {
      if (this.returnTarget) this.callbacks.onReturn?.(this.returnTarget);
    });
    this.playBtn.addEventListener('click', () => this.playCurrent());
    this.stopBtn.addEventListener('click', () => this.stop());
    this.loopChk.addEventListener('change', () => {
      if (this.currentSound) {
        this.currentSound.loop = this.loopChk.checked;
        this.callbacks.onMutate?.(false);
      }
      if (!this.loopChk.checked && this.loopTimer) {
        clearInterval(this.loopTimer);
        this.loopTimer = null;
      }
    });
    this.zoomRange.addEventListener('input', () => {
      this.timelineZoom = parseFloat(this.zoomRange.value) || 1;
      if (this.currentSound) this._renderTimelineTracks(this.currentSound);
    });

    this.hostEl.querySelectorAll('[data-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [kind, sub] = btn.dataset.quick.split(':');
        const layer = kind === 'noise'
          ? { name: `${sub} Noise`, kind: 'noise', noiseType: sub, delay: 0, attack: 0.004, decay: 0.16, gain: 0.45, pan: 0, filterType: 'bandpass', filterFreq: 2200, filterQ: 1.5 }
          : { name: `${sub} Osc`, kind: 'osc', wave: sub, freqStart: 520, freqEnd: 120, delay: 0, attack: 0.004, decay: 0.2, gain: 0.5, pan: 0, filterType: 'lowpass', filterFreq: 2800, filterQ: 1.4 };
        this.callbacks.onMixLayers?.([layer], layer.name);
      });
    });

    this.hostEl.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = AUDIO_PRESETS[btn.dataset.preset];
        if (p) this.callbacks.onMixLayers?.(p.layers, p.label);
      });
    });

    this.presetSel.addEventListener('change', () => {
      const key = this.presetSel.value;
      this.presetSel.value = '';
      if (key && AUDIO_PRESETS[key]) {
        this.callbacks.onMixLayers?.(AUDIO_PRESETS[key].layers, AUDIO_PRESETS[key].label);
      }
    });

    this.soundSel.addEventListener('change', () => {
      const id = this.soundSel.value;
      this.soundSel.value = '';
      const src = this.allSounds.find((s) => s.id === id);
      if (src?.layers) {
        this.callbacks.onMixLayers?.(src.layers, src.name || src.id);
      }
    });
  }

  stop() {
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    if (this.playheadRaf) {
      cancelAnimationFrame(this.playheadRaf);
      this.playheadRaf = null;
    }
    stopAllSynth();
    this._updatePlayheadLines(-1);
    if (this.lastAnalysis) this._drawWaveform(this.lastAnalysis, -1);
  }

  playCurrent() {
    if (!this.currentSound) return;
    this.stop();
    const res = playSynth(this.currentSound);
    const durMs = Math.max(80, (res?.duration || 0.3) * 1000);
    this.playStartMs = performance.now();
    this.playDurMs = durMs;

    const tick = () => {
      const elapsed = performance.now() - this.playStartMs;
      const frac = elapsed / this.playDurMs;
      if (frac <= 1) {
        this._updatePlayheadLines(frac);
        if (this.lastAnalysis) this._drawWaveform(this.lastAnalysis, frac);
        this.playheadRaf = requestAnimationFrame(tick);
      } else {
        this._updatePlayheadLines(-1);
        if (this.lastAnalysis) this._drawWaveform(this.lastAnalysis, -1);
        this.playheadRaf = null;
      }
    };
    this.playheadRaf = requestAnimationFrame(tick);

    if (this.loopChk.checked) {
      this.loopTimer = setInterval(() => {
        playSynth(this.currentSound);
        this.playStartMs = performance.now();
      }, Math.max(200, durMs));
    }
  }

  _updatePlayheadLines(frac) {
    this.tracksBody.querySelectorAll('.daw-playhead').forEach((el) => {
      if (frac < 0 || frac > 1) {
        el.style.display = 'none';
      } else {
        el.style.display = 'block';
        el.style.left = `${(frac * 100).toFixed(2)}%`;
      }
    });
  }

  _drawRuler(totalSec) {
    const c = this.rulerCanvas;
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#f5f7fa';
    ctx.fillRect(0, 0, W, H);

    const ticks = 8;
    ctx.strokeStyle = '#c8d1dc';
    ctx.fillStyle = '#5a6778';
    ctx.font = '600 10px monospace';
    for (let i = 0; i <= ticks; i++) {
      const x = (i / ticks) * W;
      const t = (i / ticks) * totalSec;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, H - 8);
      ctx.lineTo(x + 0.5, H);
      ctx.stroke();
      if (i < ticks) ctx.fillText(`${t.toFixed(2)}s`, x + 4, 12);
    }
  }

  async _renderTimelineTracks(sound) {
    this.tracksBody.innerHTML = '';
    const layers = sound?.layers || [];
    const totalSec = Math.max(0.25, computeSoundDuration(sound) / this.timelineZoom);
    this._drawRuler(totalSec);

    if (layers.length === 0) {
      this.tracksBody.innerHTML = '<div class="muted-tag" style="padding:12px;">No layers yet — click + Sine, + Saw, + White Noise, or a Preset above to add tracks.</div>';
      return;
    }

    layers.forEach((layer, idx) => {
      const row = document.createElement('div');
      row.className = 'daw-track-row' + (layer.muted ? ' muted' : '');

      // LEFT: Track Header (matches DAW reference: 01 Name X | ▶ M S wave | Gain | Pan)
      const head = document.createElement('div');
      head.className = 'daw-track-head';

      const top = document.createElement('div');
      top.className = 'daw-track-top';
      const num = document.createElement('span');
      num.className = 'daw-num';
      num.textContent = String(idx + 1).padStart(2, '0');

      const nameBtn = document.createElement('button');
      nameBtn.className = 'mixer-track-name';
      nameBtn.textContent = layer.name || `Layer ${idx + 1}`;
      nameBtn.title = 'Click to edit full parameters in Inspector';
      nameBtn.addEventListener('click', () => this.callbacks.onSelectLayer?.(idx));

      const delBtn = document.createElement('button');
      delBtn.className = 'part-icon-btn';
      delBtn.textContent = '✕';
      delBtn.title = 'Delete track';
      delBtn.addEventListener('click', () => {
        sound.layers.splice(idx, 1);
        this.callbacks.onMutate?.(true);
      });
      top.append(num, nameBtn, delBtn);

      const btnRow = document.createElement('div');
      btnRow.className = 'daw-track-btns';

      const playLayerBtn = document.createElement('button');
      playLayerBtn.className = 'mini-btn';
      playLayerBtn.textContent = '▶';
      playLayerBtn.title = 'Play ONLY this layer';
      playLayerBtn.addEventListener('click', () => {
        playSynth({
          masterGain: sound.masterGain ?? 0.8,
          drive: sound.drive ?? 0.1,
          layers: [{ ...layer, delay: 0, muted: false, solo: false }],
        });
      });

      const muteBtn = document.createElement('button');
      muteBtn.className = 'mini-btn' + (layer.muted ? ' danger' : '');
      muteBtn.textContent = 'M';
      muteBtn.title = 'Mute / turn off layer';
      muteBtn.addEventListener('click', () => {
        layer.muted = !layer.muted;
        this.callbacks.onMutate?.(true);
      });

      const soloBtn = document.createElement('button');
      soloBtn.className = 'mini-btn' + (layer.solo ? ' accent' : '');
      soloBtn.textContent = 'S';
      soloBtn.title = 'Solo layer';
      soloBtn.addEventListener('click', () => {
        layer.solo = !layer.solo;
        this.callbacks.onMutate?.(true);
      });

      const typeSel = document.createElement('select');
      typeSel.className = 'mixer-select';
      const opts = [
        ['osc:sine', 'Sine'], ['osc:sawtooth', 'Saw'], ['osc:square', 'Sqr'], ['osc:triangle', 'Tri'],
        ['noise:white', 'Wht'], ['noise:pink', 'Pnk'], ['noise:brown', 'Brn'],
      ];
      const curKey = layer.kind === 'noise' ? `noise:${layer.noiseType || 'white'}` : `osc:${layer.wave || 'sawtooth'}`;
      opts.forEach(([v, l]) => {
        const o = document.createElement('option');
        o.value = v; o.textContent = l;
        if (v === curKey) o.selected = true;
        typeSel.appendChild(o);
      });
      typeSel.addEventListener('change', () => {
        const [k, sub] = typeSel.value.split(':');
        layer.kind = k;
        if (k === 'noise') layer.noiseType = sub;
        else { layer.wave = sub; layer.freqStart = layer.freqStart || 440; layer.freqEnd = layer.freqEnd || 120; }
        this.callbacks.onMutate?.(true);
      });

      btnRow.append(playLayerBtn, muteBtn, soloBtn, typeSel);

      // Gain & Pan mini faders
      const mkFader = (lbl, val, min, max, step, fmt, onIn) => {
        const f = document.createElement('div');
        f.className = 'daw-fader';
        const l = document.createElement('span');
        l.textContent = lbl;
        const r = document.createElement('input');
        r.type = 'range'; r.min = String(min); r.max = String(max); r.step = String(step); r.value = String(val);
        const vEl = document.createElement('b');
        vEl.textContent = fmt(val);
        r.addEventListener('input', () => {
          const n = parseFloat(r.value);
          vEl.textContent = fmt(n);
          onIn(n);
        });
        r.addEventListener('change', () => this.callbacks.onCommit?.());
        f.append(l, r, vEl);
        return f;
      };

      const gainFader = mkFader('Gain', layer.gain ?? 0.5, 0, 1.4, 0.02, (n) => `${Math.round(n * 100)}%`, (v) => {
        layer.gain = v;
        this.callbacks.onMutate?.(false);
      });
      const panFader = mkFader('Pan', layer.pan ?? 0, -1, 1, 0.05, (n) => (Math.abs(n) < 0.05 ? 'C' : n < 0 ? `L${Math.round(-n * 100)}` : `R${Math.round(n * 100)}`), (v) => {
        layer.pan = v;
        this.callbacks.onMutate?.(false);
      });

      head.append(top, btnRow, gainFader, panFader);

      // RIGHT: Timeline Lane with Draggable & Resizable Waveform Clip!
      const lane = document.createElement('div');
      lane.className = 'daw-lane';

      const playhead = document.createElement('div');
      playhead.className = 'daw-playhead';
      lane.appendChild(playhead);

      const delay = Math.max(0, Number(layer.delay) || 0);
      const dur = Math.max(0.02, (Number(layer.attack) || 0.003) + (Number(layer.decay) || 0.16));
      const leftPct = Math.min(95, (delay / totalSec) * 100);
      const widthPct = Math.max(4, Math.min(100 - leftPct, (dur / totalSec) * 100));

      const clip = document.createElement('div');
      clip.className = 'daw-clip';
      clip.style.left = `${leftPct.toFixed(2)}%`;
      clip.style.width = `${widthPct.toFixed(2)}%`;

      const clipLabel = document.createElement('div');
      clipLabel.className = 'daw-clip-label';
      clipLabel.textContent = `${layer.name || `Layer ${idx + 1}`} (${Math.round(delay * 1000)}ms • ${Math.round(dur * 1000)}ms)`;

      const clipCanvas = document.createElement('canvas');
      clipCanvas.className = 'daw-clip-canvas';
      clipCanvas.width = 240;
      clipCanvas.height = 46;

      const resizeHandle = document.createElement('div');
      resizeHandle.className = 'daw-clip-resize';
      resizeHandle.title = 'Drag right edge to stretch/trim decay duration';

      clip.append(clipLabel, clipCanvas, resizeHandle);
      lane.appendChild(clip);

      // Drag clip horizontally to change delay, or drag right edge to change decay!
      clip.addEventListener('pointerdown', (e) => {
        if (e.target === resizeHandle) return;
        this.callbacks.onSelectLayer?.(idx);
        const startX = e.clientX;
        const startDelay = Number(layer.delay) || 0;
        const laneW = lane.clientWidth || 400;
        clip.setPointerCapture(e.pointerId);
        const onMove = (ev) => {
          const dt = ((ev.clientX - startX) / laneW) * totalSec;
          layer.delay = Math.max(0, Math.round((startDelay + dt) * 1000) / 1000);
          clip.style.left = `${Math.min(95, (layer.delay / totalSec) * 100).toFixed(2)}%`;
          clipLabel.textContent = `${layer.name || `Layer ${idx + 1}`} (${Math.round(layer.delay * 1000)}ms • ${Math.round(dur * 1000)}ms)`;
          this.callbacks.onMutate?.(false);
        };
        const onUp = () => {
          clip.removeEventListener('pointermove', onMove);
          clip.removeEventListener('pointerup', onUp);
          this.callbacks.onCommit?.();
        };
        clip.addEventListener('pointermove', onMove);
        clip.addEventListener('pointerup', onUp);
      });

      resizeHandle.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        const startX = e.clientX;
        const startDecay = Number(layer.decay) || 0.16;
        const laneW = lane.clientWidth || 400;
        resizeHandle.setPointerCapture(e.pointerId);
        const onMove = (ev) => {
          const dt = ((ev.clientX - startX) / laneW) * totalSec;
          layer.decay = Math.max(0.02, Math.round((startDecay + dt) * 1000) / 1000);
          const newDur = (Number(layer.attack) || 0.003) + layer.decay;
          clip.style.width = `${Math.max(4, Math.min(100 - leftPct, (newDur / totalSec) * 100)).toFixed(2)}%`;
          clipLabel.textContent = `${layer.name || `Layer ${idx + 1}`} (${Math.round(delay * 1000)}ms • ${Math.round(newDur * 1000)}ms)`;
          this.callbacks.onMutate?.(false);
        };
        const onUp = () => {
          resizeHandle.removeEventListener('pointermove', onMove);
          resizeHandle.removeEventListener('pointerup', onUp);
          this.callbacks.onCommit?.();
          this._renderTimelineTracks(sound);
        };
        resizeHandle.addEventListener('pointermove', onMove);
        resizeHandle.addEventListener('pointerup', onUp);
      });

      // Async render individual layer waveform into clipCanvas
      renderLayerPreview(layer, sound.masterGain ?? 0.8, sound.drive ?? 0.1).then(({ peaks }) => {
        const ctx = clipCanvas.getContext('2d');
        const W = clipCanvas.width, H = clipCanvas.height;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = layer.muted ? '#9aa7b8' : '#18222f';
        const barW = W / peaks.length;
        for (let i = 0; i < peaks.length; i++) {
          const h = Math.max(2, peaks[i] * (H - 4));
          ctx.fillRect(i * barW, (H - h) / 2, Math.max(1, barW - 0.6), h);
        }
      }).catch(() => {});

      row.append(head, lane);
      this.tracksBody.appendChild(row);
    });
  }

  async render(sound, allSounds, rebuildTracks = true) {
    this.currentSound = sound;
    this.allSounds = allSounds || [];

    const prevVal = this.soundSel.value;
    this.soundSel.innerHTML = '<option value="">+ Mix Sound...</option>';
    this.allSounds.forEach((s) => {
      if (s.id === sound?.id) return;
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = `+ Mix: ${s.name || s.id}`;
      this.soundSel.appendChild(opt);
    });
    this.soundSel.value = prevVal;

    if (!sound) return;
    this.loopChk.checked = !!sound.loop;
    if (rebuildTracks) this._renderTimelineTracks(sound);

    try {
      const analysis = await renderAndAnalyzeSound(sound);
      this.lastAnalysis = analysis;

      // Persist AI-readable acoustic representation directly onto the sound JSON!
      sound.analysis = analysis.aiSummary;
      this.callbacks.onAnalysisUpdated?.();

      this._renderTelemetry(analysis);
      this._drawWaveform(analysis, -1);
      this._drawSpectrum(analysis);
      this._drawSpectrogram(analysis);
    } catch (err) {
      console.error('Audio analysis error:', err);
    }
  }

  getClaudeSummaryText() {
    const a = this.lastAnalysis;
    if (!a) return '';
    return [
      `Acoustic Analysis (persisted in sound.analysis):`,
      `- Profile: ${a.descriptor}`,
      `- ASCII Waveform: [${a.asciiWaveform}]`,
      `- Peak: ${a.peakDb} dBFS | RMS: ${a.rmsDb} dBFS | Crest: ${a.crestDb} dB | ZCR: ${a.zeroCrossingRateHz} Hz`,
      `- Band Energy: Sub ${a.bandEnergyPct.sub}% | Bass ${a.bandEnergyPct.bass}% | Mid ${a.bandEnergyPct.mid}% | High ${a.bandEnergyPct.high}% | Air ${a.bandEnergyPct.air}%`,
    ].join('\n');
  }

  _renderTelemetry(a) {
    this.masterMetaEl.textContent = `${a.durationMs}ms • Peak ${a.peakDb}dB`;
    this.fftMetaEl.textContent = `Dom ${a.dominantHz} Hz (${a.note}) • Centroid ${a.spectralCentroidHz} Hz`;

    const metrics = [
      ['Duration', `${a.durationMs} ms`],
      ['Peak', `${a.peakDb} dB`],
      ['RMS', `${a.rmsDb} dB`],
      ['Crest', `${a.crestDb} dB`],
      ['Dominant', `${a.dominantHz} Hz (${a.note})`],
      ['Centroid', `${a.spectralCentroidHz} Hz`],
      ['ZCR', `${a.zeroCrossingRateHz} Hz`],
    ];

    const bands = [
      ['Sub', a.bandEnergyPct.sub, '#6366f1'],
      ['Bass', a.bandEnergyPct.bass, '#0969da'],
      ['Mid', a.bandEnergyPct.mid, '#00b56a'],
      ['High', a.bandEnergyPct.high, '#d29922'],
      ['Air', a.bandEnergyPct.air, '#cf222e'],
    ];

    this.telemetryEl.innerHTML = `
      <div class="telemetry-pills">
        ${metrics.map(([k, v]) => `<div class="tele-pill"><span>${k}</span><strong>${v}</strong></div>`).join('')}
      </div>
      <div class="telemetry-bands">
        ${bands.map(([k, pct, col]) => `
          <div class="band-chip">
            <span class="band-lbl">${k} <b>${pct}%</b></span>
            <div class="band-bar"><i style="width:${pct}%;background:${col}"></i></div>
          </div>
        `).join('')}
      </div>
    `;
  }

  _drawWaveform(a, playheadFrac = -1) {
    const c = this.waveCanvas;
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.5);
    ctx.lineTo(W, H * 0.5);
    ctx.stroke();

    const pcm = a.pcm;
    const step = Math.max(1, Math.floor(pcm.length / W));
    ctx.fillStyle = '#0969da';
    for (let x = 0; x < W; x++) {
      let min = 1, max = -1;
      const start = x * step;
      for (let j = 0; j < step && start + j < pcm.length; j++) {
        const v = pcm[start + j];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const yTop = (1 - max) * 0.5 * (H - 8) + 4;
      const yBot = (1 - min) * 0.5 * (H - 8) + 4;
      ctx.fillRect(x, yTop, 1, Math.max(1, yBot - yTop));
    }

    if (playheadFrac >= 0 && playheadFrac <= 1) {
      const px = playheadFrac * W;
      ctx.strokeStyle = '#18222f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
      ctx.stroke();
    }
  }

  _drawSpectrum(a) {
    const c = this.fftCanvas;
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);

    const spec = a.avgSpectrum;
    let maxMag = 0.0001;
    for (let k = 1; k < spec.length; k++) if (spec[k] > maxMag) maxMag = spec[k];

    const bars = 64;
    const barW = W / bars;
    for (let i = 0; i < bars; i++) {
      const idx = Math.min(spec.length - 1, Math.max(1, Math.floor(Math.pow(spec.length, i / bars))));
      const val = Math.sqrt(spec[idx] / maxMag);
      const bh = val * (H - 20);
      const hue = 215 - (i / bars) * 145;
      ctx.fillStyle = `hsl(${hue}, 78%, 48%)`;
      ctx.fillRect(i * barW + 1, H - 16 - bh, Math.max(2, barW - 2), bh);
    }

    ctx.fillStyle = '#5a6778';
    ctx.font = '600 10px system-ui, sans-serif';
    ['60Hz', '250Hz', '1kHz', '4kHz', '12kHz'].forEach((lbl, idx) => {
      ctx.fillText(lbl, 8 + idx * (W / 5), H - 3);
    });
  }

  _drawSpectrogram(a) {
    const c = this.specCanvas;
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);

    const slices = a.spectrogram;
    if (!slices.length) return;
    let maxM = 0.0001;
    for (const s of slices) for (let k = 1; k < s.length; k++) if (s[k] > maxM) maxM = s[k];

    const colW = W / slices.length;
    const rows = 64;
    const rowH = H / rows;

    for (let t = 0; t < slices.length; t++) {
      const s = slices[t];
      for (let r = 0; r < rows; r++) {
        const bin = Math.min(s.length - 1, Math.max(1, Math.floor(Math.pow(s.length, r / rows))));
        const norm = Math.min(1, Math.sqrt(s[bin] / maxM));
        const hue = 215 - norm * 205;
        ctx.fillStyle = `hsla(${hue}, 88%, ${92 - norm * 44}%, ${0.2 + norm * 0.8})`;
        ctx.fillRect(t * colW, H - (r + 1) * rowH, colW + 0.6, rowH + 0.6);
      }
    }
  }
}
