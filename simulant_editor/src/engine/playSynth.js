let sharedAudioCtx = null;
let activeNodes = [];

export function getAudioContext() {
  if (!sharedAudioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

export function stopAllSynth() {
  for (const n of activeNodes) {
    try { n.stop?.(); } catch {}
    try { n.disconnect?.(); } catch {}
  }
  activeNodes = [];
}

/**
 * Built-in free JS-friendly procedural sample presets that can be mixed as layers
 * into any weapon, enemy, player, surface, or ambient sound.
 */
export const AUDIO_PRESETS = {
  sub_kick: {
    label: 'Sub Kick Punch',
    layers: [
      { name: 'Sub Thump', kind: 'osc', wave: 'sine', freqStart: 155, freqEnd: 36, delay: 0, attack: 0.002, decay: 0.22, gain: 0.85, filterType: 'lowpass', filterFreq: 420, filterQ: 1.2 },
      { name: 'Click Transient', kind: 'noise', noiseType: 'white', delay: 0, attack: 0.001, decay: 0.018, gain: 0.35, filterType: 'bandpass', filterFreq: 2600, filterQ: 1.5 },
    ],
  },
  plasma_crack: {
    label: 'Plasma Crack',
    layers: [
      { name: 'Plasma Chirp', kind: 'osc', wave: 'sawtooth', freqStart: 2800, freqEnd: 240, delay: 0, attack: 0.002, decay: 0.14, gain: 0.55, filterType: 'lowpass', filterFreq: 5400, filterQ: 2.2 },
      { name: 'Arc Snap', kind: 'noise', noiseType: 'white', delay: 0.004, attack: 0.001, decay: 0.09, gain: 0.65, filterType: 'bandpass', filterFreq: 3400, filterQ: 1.1 },
    ],
  },
  metal_clack: {
    label: 'Metallic Clack',
    layers: [
      { name: 'Steel Ping A', kind: 'osc', wave: 'square', freqStart: 1680, freqEnd: 1420, delay: 0, attack: 0.001, decay: 0.065, gain: 0.4, filterType: 'bandpass', filterFreq: 2200, filterQ: 4.5 },
      { name: 'Steel Ping B', kind: 'osc', wave: 'triangle', freqStart: 2490, freqEnd: 2150, delay: 0.006, attack: 0.001, decay: 0.055, gain: 0.32, filterType: 'highpass', filterFreq: 1400, filterQ: 2.0 },
    ],
  },
  glass_shimmer: {
    label: 'Glass Shimmer',
    layers: [
      { name: 'Harmonic 1', kind: 'osc', wave: 'sine', freqStart: 1760, freqEnd: 1740, delay: 0, attack: 0.01, decay: 0.38, gain: 0.32, filterType: 'highpass', filterFreq: 900, filterQ: 1.0 },
      { name: 'Harmonic 2', kind: 'osc', wave: 'triangle', freqStart: 2637, freqEnd: 2680, delay: 0.015, attack: 0.012, decay: 0.32, gain: 0.25, filterType: 'bandpass', filterFreq: 3000, filterQ: 3.0 },
    ],
  },
  gravel_step: {
    label: 'Gravel / Grass Step',
    layers: [
      { name: 'Crunch', kind: 'noise', noiseType: 'pink', delay: 0, attack: 0.005, decay: 0.095, gain: 0.55, filterType: 'bandpass', filterFreq: 1350, filterQ: 1.4 },
      { name: 'Heel Thud', kind: 'osc', wave: 'sine', freqStart: 115, freqEnd: 48, delay: 0, attack: 0.003, decay: 0.075, gain: 0.45, filterType: 'lowpass', filterFreq: 260, filterQ: 1.0 },
    ],
  },
  servo_whir: {
    label: 'Robot Servo Whir',
    layers: [
      { name: 'Motor Sweep', kind: 'osc', wave: 'sawtooth', freqStart: 220, freqEnd: 680, delay: 0, attack: 0.03, decay: 0.26, gain: 0.35, filterType: 'bandpass', filterFreq: 1100, filterQ: 3.8 },
      { name: 'Air Hiss', kind: 'noise', noiseType: 'white', delay: 0.02, attack: 0.02, decay: 0.2, gain: 0.2, filterType: 'highpass', filterFreq: 3200, filterQ: 1.0 },
    ],
  },
  wind_gust: {
    label: 'Spire Wind Gust',
    layers: [
      { name: 'Low Wind', kind: 'noise', noiseType: 'brown', delay: 0, attack: 0.35, decay: 1.45, gain: 0.6, filterType: 'bandpass', filterFreq: 420, filterQ: 2.4 },
      { name: 'High Air', kind: 'noise', noiseType: 'pink', delay: 0.1, attack: 0.45, decay: 1.35, gain: 0.28, filterType: 'bandpass', filterFreq: 1450, filterQ: 3.2 },
    ],
  },
  synth_pad: {
    label: 'Ambient Synth Pad',
    layers: [
      { name: 'Root Drone', kind: 'osc', wave: 'sawtooth', freqStart: 110, freqEnd: 110, delay: 0, attack: 0.35, decay: 1.5, gain: 0.35, filterType: 'lowpass', filterFreq: 680, filterQ: 1.5 },
      { name: 'Fifth Shimmer', kind: 'osc', wave: 'triangle', freqStart: 165, freqEnd: 164.5, delay: 0.05, attack: 0.45, decay: 1.45, gain: 0.28, filterType: 'lowpass', filterFreq: 1100, filterQ: 1.2 },
      { name: 'Octave Air', kind: 'osc', wave: 'sine', freqStart: 220, freqEnd: 221, delay: 0.1, attack: 0.5, decay: 1.4, gain: 0.22, filterType: 'lowpass', filterFreq: 1400, filterQ: 1.0 },
    ],
  },
};

function createNoiseBuffer(ctx, duration, noiseType = 'white') {
  const len = Math.max(256, Math.floor(ctx.sampleRate * Math.max(0.05, duration)));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    if (noiseType === 'pink') {
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.22));
    } else if (noiseType === 'brown') {
      last = (last + 0.03 * white) / 1.03;
      data[i] = Math.max(-1, Math.min(1, last * 3.2));
    } else {
      data[i] = white;
    }
  }
  return buf;
}

function makeDriveCurve(drive = 0) {
  const k = Math.max(0, Number(drive) || 0) * 35;
  const n = 256;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = k > 0.01 ? ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x)) : x;
  }
  return curve;
}

/**
 * Normalize either legacy single-layer weapon sfxConfig OR rich multi-layer sound asset.
 */
export function normalizeSoundAsset(cfg = {}) {
  if (Array.isArray(cfg.layers) && cfg.layers.length > 0) {
    return {
      masterGain: cfg.masterGain ?? 0.75,
      drive: cfg.drive ?? 0.15,
      layers: cfg.layers,
    };
  }
  // Legacy single-object weapon SFX format
  const dur = Math.max(0.03, Number(cfg.duration) || 0.18);
  const nMix = Math.max(0, Math.min(1, Number(cfg.noiseMix) || 0));
  const layers = [];
  if (nMix < 0.98) {
    layers.push({
      name: 'Oscillator',
      kind: 'osc',
      wave: cfg.wave || 'sawtooth',
      freqStart: cfg.freqStart ?? 880,
      freqEnd: cfg.freqEnd ?? 120,
      delay: 0,
      attack: 0.002,
      decay: dur,
      gain: 1 - nMix * 0.6,
      filterType: 'lowpass',
      filterFreq: cfg.filterCutoff ?? 2800,
      filterQ: 1.4,
    });
  }
  if (nMix > 0.02) {
    layers.push({
      name: 'Noise Burst',
      kind: 'noise',
      noiseType: 'white',
      delay: 0,
      attack: 0.002,
      decay: dur * 0.85,
      gain: nMix,
      filterType: 'lowpass',
      filterFreq: cfg.filterCutoff ?? 2800,
      filterQ: 1.2,
    });
  }
  return { masterGain: cfg.gain ?? 0.5, drive: 0.1, layers };
}

export function computeSoundDuration(sound) {
  const norm = normalizeSoundAsset(sound);
  let maxT = 0.08;
  for (const l of norm.layers) {
    if (l.muted) continue;
    const t = (Number(l.delay) || 0) + (Number(l.attack) || 0.003) + (Number(l.decay) || 0.15);
    if (t > maxT) maxT = t;
  }
  return Math.min(6.0, maxT + 0.04);
}

function scheduleSoundGraph(ctx, destination, sound, startTime, trackNodes = null) {
  const norm = normalizeSoundAsset(sound);
  const master = ctx.createGain();
  master.gain.setValueAtTime(Math.max(0.01, Math.min(2, norm.masterGain ?? 0.75)), startTime);

  const shaper = ctx.createWaveShaper();
  shaper.curve = makeDriveCurve(norm.drive ?? 0);
  shaper.oversample = '2x';

  shaper.connect(master);
  master.connect(destination);

  const hasSolo = norm.layers.some((l) => l.solo && !l.muted);

  for (const layer of norm.layers) {
    if (layer.muted) continue;
    if (hasSolo && !layer.solo) continue;

    const t0 = startTime + Math.max(0, Number(layer.delay) || 0);
    const atk = Math.max(0.001, Number(layer.attack) || 0.003);
    const dec = Math.max(0.01, Number(layer.decay) || 0.16);
    const tEnd = t0 + atk + dec;
    const gVal = Math.max(0.001, Math.min(1.5, Number(layer.gain) ?? 0.5));

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(gVal, t0 + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

    const filter = ctx.createBiquadFilter();
    filter.type = ['lowpass', 'highpass', 'bandpass'].includes(layer.filterType) ? layer.filterType : 'lowpass';
    const fHz = Math.max(30, Math.min(18000, Number(layer.filterFreq) || 3200));
    filter.frequency.setValueAtTime(fHz, t0);
    filter.Q.value = Math.max(0.2, Math.min(18, Number(layer.filterQ) || 1.2));

    filter.connect(env);
    if (typeof ctx.createStereoPanner === 'function' && layer.pan) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, Number(layer.pan) || 0)), t0);
      env.connect(panner);
      panner.connect(shaper);
    } else {
      env.connect(shaper);
    }

    if (layer.kind === 'noise') {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, atk + dec + 0.05, layer.noiseType || 'white');
      src.connect(filter);
      src.start(t0);
      src.stop(tEnd + 0.03);
      trackNodes?.push(src);
    } else {
      const osc = ctx.createOscillator();
      osc.type = ['sine', 'square', 'sawtooth', 'triangle'].includes(layer.wave) ? layer.wave : 'sawtooth';
      const fStart = Math.max(20, Math.min(18000, Number(layer.freqStart) || 440));
      const fEnd = Math.max(20, Math.min(18000, Number(layer.freqEnd) || fStart));
      osc.frequency.setValueAtTime(fStart, t0);
      osc.frequency.exponentialRampToValueAtTime(fEnd, tEnd);
      if (layer.detune) osc.detune.setValueAtTime(Number(layer.detune), t0);
      osc.connect(filter);
      osc.start(t0);
      osc.stop(tEnd + 0.03);
      trackNodes?.push(osc);
    }
  }
}

/**
 * Play any legacy or multi-layer sound asset live through Web Audio.
 * Optionally returns an AnalyserNode for real-time visualization.
 */
export function playSynth(soundConfig = {}, { analyser = null } = {}) {
  const ctx = getAudioContext();
  if (!ctx) return null;
  const dest = analyser || ctx.destination;
  if (analyser) {
    try { analyser.connect(ctx.destination); } catch {}
  }
  const nodes = [];
  scheduleSoundGraph(ctx, dest, soundConfig, ctx.currentTime + 0.005, nodes);
  activeNodes.push(...nodes);
  return { duration: computeSoundDuration(soundConfig) };
}

/**
 * Offline-render a sound to a PCM AudioBuffer and compute comprehensive
 * Waveform, FFT Spectrum, Spectrogram, and Claude-friendly acoustic metrics!
 */
export async function renderAndAnalyzeSound(soundConfig) {
  const sampleRate = 44100;
  const duration = computeSoundDuration(soundConfig);
  const length = Math.max(1024, Math.ceil(sampleRate * duration));
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const off = new OfflineCtx(1, length, sampleRate);
  scheduleSoundGraph(off, off.destination, soundConfig, 0.002);
  const buffer = await off.startRendering();
  const pcm = buffer.getChannelData(0);

  // Amplitude metrics
  let peak = 0;
  let sumSq = 0;
  let zeroCrossings = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i];
    const av = Math.abs(v);
    if (av > peak) peak = av;
    sumSq += v * v;
    if (i > 0 && ((pcm[i - 1] >= 0 && v < 0) || (pcm[i - 1] < 0 && v >= 0))) {
      zeroCrossings++;
    }
  }
  const rms = Math.sqrt(sumSq / pcm.length);
  const toDb = (val) => (val <= 1e-6 ? -96 : Math.round(20 * Math.log10(val) * 10) / 10);
  const peakDb = toDb(peak);
  const rmsDb = toDb(rms);
  const crestDb = Math.round((peakDb - rmsDb) * 10) / 10;
  const zcr = Math.round((zeroCrossings / duration) * 10) / 10;

  // Lightweight Radix-2 DFT / Spectrogram (256-pt window, 48 time slices)
  const fftSize = 256;
  const bins = fftSize / 2;
  const numSlices = 48;
  const spectrogram = [];
  const avgSpectrum = new Float32Array(bins);

  // Precompute Hann window
  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));

  for (let s = 0; s < numSlices; s++) {
    const start = Math.floor((s / numSlices) * Math.max(1, pcm.length - fftSize));
    const slice = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
      let re = 0, im = 0;
      const freq = (2 * Math.PI * k) / fftSize;
      for (let n = 0; n < fftSize; n++) {
        const sample = (pcm[start + n] || 0) * hann[n];
        const ang = freq * n;
        re += sample * Math.cos(ang);
        im -= sample * Math.sin(ang);
      }
      const mag = Math.sqrt(re * re + im * im) / (fftSize * 0.5);
      slice[k] = mag;
      avgSpectrum[k] += mag / numSlices;
    }
    spectrogram.push(slice);
  }

  // Spectral centroid, dominant frequency, band energy
  const binHz = sampleRate / fftSize;
  let domBin = 1, domMag = 0;
  let weightedSum = 0, magSum = 0;
  const bands = { sub: 0, bass: 0, mid: 0, high: 0, air: 0 };

  for (let k = 1; k < bins; k++) {
    const hz = k * binHz;
    const m = avgSpectrum[k];
    if (m > domMag) { domMag = m; domBin = k; }
    weightedSum += hz * m;
    magSum += m;
    if (hz < 180) bands.sub += m;
    else if (hz < 500) bands.bass += m;
    else if (hz < 2500) bands.mid += m;
    else if (hz < 7500) bands.high += m;
    else bands.air += m;
  }

  const dominantHz = Math.round(domBin * binHz);
  const spectralCentroidHz = magSum > 1e-6 ? Math.round(weightedSum / magSum) : 0;
  const totalBand = Object.values(bands).reduce((a, b) => a + b, 0) || 1;
  const bandPct = Object.fromEntries(
    Object.entries(bands).map(([k, v]) => [k, Math.round((v / totalBand) * 100)])
  );

  // Convert dominantHz to closest musical note
  const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const midi = dominantHz > 20 ? Math.round(69 + 12 * Math.log2(dominantHz / 440)) : 0;
  const note = midi > 0 ? `${noteNames[midi % 12]}${Math.floor(midi / 12) - 1}` : 'N/A';

  // Build compact AI-readable 16-bin amplitude envelope, 16-bin log spectrum, and ASCII waveform
  const envelope16 = [];
  const envStep = Math.max(1, Math.floor(pcm.length / 16));
  const envPeak = Math.max(0.0001, peak);
  for (let i = 0; i < 16; i++) {
    let m = 0;
    const s0 = i * envStep;
    for (let j = 0; j < envStep && s0 + j < pcm.length; j++) {
      const av = Math.abs(pcm[s0 + j]);
      if (av > m) m = av;
    }
    envelope16.push(Math.round((m / envPeak) * 100) / 100);
  }

  let maxSpec = 0.0001;
  for (let k = 1; k < bins; k++) if (avgSpectrum[k] > maxSpec) maxSpec = avgSpectrum[k];
  const spectrum16 = [];
  for (let i = 0; i < 16; i++) {
    const bin = Math.min(bins - 1, Math.max(1, Math.floor(Math.pow(bins, i / 16))));
    spectrum16.push(Math.round(Math.sqrt(avgSpectrum[bin] / maxSpec) * 100) / 100);
  }

  const bars = [' ', '▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
  const asciiWaveform = envelope16.map((v) => bars[Math.min(8, Math.round(v * 8))]).join('');

  const toneWord = spectralCentroidHz < 650 ? 'dark/subby' : spectralCentroidHz < 1800 ? 'warm/mid' : spectralCentroidHz < 4200 ? 'bright/crisp' : 'sharp/airy';
  const dynWord = crestDb > 13 ? 'punchy transient' : crestDb > 8 ? 'balanced' : 'sustained/dense';
  const descriptor = `${dynWord}, ${toneWord} (${dominantHz}Hz ${note}, centroid ${spectralCentroidHz}Hz), ${Math.round(duration * 1000)}ms`;

  const aiSummary = {
    durationMs: Math.round(duration * 1000),
    peakDb,
    rmsDb,
    crestDb,
    dominantHz,
    note,
    spectralCentroidHz,
    zeroCrossingRateHz: zcr,
    bandEnergyPct: bandPct,
    envelope16,
    spectrum16,
    asciiWaveform,
    descriptor,
  };

  return {
    pcm,
    ...aiSummary,
    sampleRate,
    avgSpectrum,
    spectrogram,
    binHz,
    aiSummary,
  };
}

/**
 * Render a single layer to a compact 120-point min/max waveform array for DAW timeline clips.
 */
export async function renderLayerPreview(layer, masterGain = 0.8, drive = 0.1) {
  const dur = Math.min(4.0, Math.max(0.05, (Number(layer.attack) || 0.003) + (Number(layer.decay) || 0.15) + 0.02));
  const sampleRate = 22050;
  const length = Math.max(256, Math.ceil(sampleRate * dur));
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const off = new OfflineCtx(1, length, sampleRate);
  scheduleSoundGraph(off, off.destination, {
    masterGain,
    drive,
    layers: [{ ...layer, delay: 0, muted: false, solo: false }],
  }, 0.001);
  const buf = await off.startRendering();
  const pcm = buf.getChannelData(0);
  const cols = 120;
  const step = Math.max(1, Math.floor(pcm.length / cols));
  const peaks = new Float32Array(cols);
  for (let i = 0; i < cols; i++) {
    let m = 0;
    const s0 = i * step;
    for (let j = 0; j < step && s0 + j < pcm.length; j++) {
      const av = Math.abs(pcm[s0 + j]);
      if (av > m) m = av;
    }
    peaks[i] = m;
  }
  return { peaks, duration: dur };
}
