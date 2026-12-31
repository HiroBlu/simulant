const EASINGS = {
  linear: (t) => t,
  easeIn: (t) => t * t,
  easeOut: (t) => 1 - (1 - t) * (1 - t),
  easeInOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  backOut: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
};

export const EASING_NAMES = Object.keys(EASINGS);

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpVec3(a = [0, 0, 0], b = [0, 0, 0], t) {
  return [
    lerp(a[0] || 0, b[0] || 0, t),
    lerp(a[1] || 0, b[1] || 0, t),
    lerp(a[2] || 0, b[2] || 0, t),
  ];
}

/**
 * Evaluate a single track at time `timeSec`, returning { pos, rot, scale } offsets.
 */
export function evaluateTrack(track, timeSec) {
  const keys = [...(track.keyframes || [])].sort((a, b) => (a.time || 0) - (b.time || 0));
  if (keys.length === 0) {
    return { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] };
  }
  if (timeSec <= keys[0].time) {
    return {
      pos: [...(keys[0].pos || [0, 0, 0])],
      rot: [...(keys[0].rot || [0, 0, 0])],
      scale: [...(keys[0].scale || [1, 1, 1])],
    };
  }
  const last = keys[keys.length - 1];
  if (timeSec >= last.time) {
    return {
      pos: [...(last.pos || [0, 0, 0])],
      rot: [...(last.rot || [0, 0, 0])],
      scale: [...(last.scale || [1, 1, 1])],
    };
  }

  for (let i = 0; i < keys.length - 1; i++) {
    const k0 = keys[i];
    const k1 = keys[i + 1];
    if (timeSec >= k0.time && timeSec <= k1.time) {
      const span = Math.max(0.0001, k1.time - k0.time);
      const rawT = (timeSec - k0.time) / span;
      const easeFn = EASINGS[k1.ease || k0.ease || 'easeInOut'] || EASINGS.easeInOut;
      const t = easeFn(Math.max(0, Math.min(1, rawT)));
      return {
        pos: lerpVec3(k0.pos || [0, 0, 0], k1.pos || [0, 0, 0], t),
        rot: lerpVec3(k0.rot || [0, 0, 0], k1.rot || [0, 0, 0], t),
        scale: lerpVec3(k0.scale || [1, 1, 1], k1.scale || [1, 1, 1], t),
      };
    }
  }
  return { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] };
}

/**
 * Evaluate all tracks of an animation clip at `timeSec` -> Map<targetGroup, { pos, rot, scale }>.
 */
export function evaluateClip(clip, timeSec) {
  const result = {};
  for (const track of clip?.tracks || []) {
    if (track.muted) continue;
    result[track.target || 'root'] = evaluateTrack(track, timeSec);
  }
  return result;
}

export const ANIM_PRESETS = {
  tactical_reload: {
    label: 'Tactical Mag Reload',
    duration: 1.6,
    tracks: [
      {
        target: 'root',
        name: 'Whole Gun Tilt',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.25, pos: [-0.04, 0.05, 0.02], rot: [0.34, 0.14, 0.52], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 1.15, pos: [-0.03, 0.04, 0.03], rot: [0.3, 0.1, 0.46], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 1.35, pos: [-0.01, 0.02, 0.05], rot: [0.12, 0.04, 0.15], scale: [1, 1, 1], ease: 'backOut' },
          { time: 1.6, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      },
      {
        target: 'mag',
        name: 'Magazine Drop & Insert',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.3, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeIn' },
          { time: 0.62, pos: [-0.02, -0.28, 0.04], rot: [0.22, 0, 0.1], scale: [1, 1, 1], ease: 'easeIn' },
          { time: 0.78, pos: [-0.04, -0.32, 0.06], rot: [0.15, 0, 0], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 1.05, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'backOut' },
          { time: 1.6, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'linear' },
        ],
      },
      {
        target: 'slide',
        name: 'Bolt / Slide Rack',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'linear' },
          { time: 1.18, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 1.32, pos: [0, 0, 0.085], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 1.44, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'backOut' },
        ],
      },
    ],
  },
  recoil_kick: {
    label: 'Snappy Recoil Kick',
    duration: 0.28,
    tracks: [
      {
        target: 'root',
        name: 'Weapon Kickback',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 0.05, pos: [0, 0.015, 0.075], rot: [0.14, 0, -0.03], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 0.28, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'backOut' },
        ],
      },
      {
        target: 'slide',
        name: 'Slide Blowback',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 0.04, pos: [0, 0, 0.045], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 0.14, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      },
    ],
  },
  equip_draw: {
    label: 'Fast Equip Draw',
    duration: 0.35,
    tracks: [
      {
        target: 'root',
        name: 'Raise Weapon',
        keyframes: [
          { time: 0.0, pos: [0.06, -0.22, 0.12], rot: [-0.55, 0.25, -0.2], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 0.24, pos: [0, 0.015, -0.01], rot: [0.05, -0.02, 0.02], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 0.35, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      },
    ],
  },
  enemy_spawn: {
    label: 'Simulant Teleport Curtain (Real)',
    duration: 1.15,
    fx: 'spawn_teleport',
    tracks: [
      {
        target: 'root',
        name: 'Arrival Hold',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'linear' },
          { time: 1.15, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'linear' },
        ],
      },
    ],
  },
  enemy_idle: {
    label: 'Enemy Idle / Hover',
    duration: 1.8,
    tracks: [
      {
        target: 'root',
        name: 'Hover Bob & Sway',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.45, pos: [0.04, 0.16, 0], rot: [0.04, 0.06, -0.05], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.9, pos: [0, 0.02, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 1.35, pos: [-0.04, -0.12, 0], rot: [-0.04, -0.06, 0.05], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 1.8, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      },
    ],
  },
  enemy_move: {
    label: 'Enemy Move / Stride',
    duration: 0.8,
    tracks: [
      {
        target: 'root',
        name: 'Forward Lean & Stride',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0.18, 0, 0.08], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.2, pos: [0.06, 0.14, -0.08], rot: [0.22, -0.05, -0.08], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.4, pos: [0, 0, 0], rot: [0.18, 0, -0.08], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.6, pos: [-0.06, 0.14, -0.08], rot: [0.22, 0.05, 0.08], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.8, pos: [0, 0, 0], rot: [0.18, 0, 0.08], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      },
    ],
  },
  enemy_attack: {
    label: 'Enemy Shoot / Recoil',
    duration: 0.45,
    tracks: [
      {
        target: 'root',
        name: 'Charge & Recoil',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeIn' },
          { time: 0.12, pos: [0, 0.05, -0.06], rot: [-0.08, 0, 0], scale: [1.04, 1.04, 1.04], ease: 'easeOut' },
          { time: 0.2, pos: [0, 0.08, 0.22], rot: [0.24, 0, 0], scale: [0.96, 1.02, 1.06], ease: 'easeOut' },
          { time: 0.45, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'backOut' },
        ],
      },
    ],
  },
  enemy_melee: {
    label: 'Enemy Melee Strike',
    duration: 0.58,
    tracks: [
      {
        target: 'root',
        name: 'Wind-up & Lunge Slash',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeIn' },
          { time: 0.18, pos: [0.14, 0.12, 0.26], rot: [-0.22, -0.52, -0.16], scale: [1, 1, 1], ease: 'easeIn' },
          { time: 0.3, pos: [-0.12, -0.04, -0.55], rot: [0.34, 0.65, 0.22], scale: [1.06, 0.96, 1.08], ease: 'easeOut' },
          { time: 0.58, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      },
    ],
  },
  enemy_blast: {
    label: 'Enemy Energy Blast (VFX)',
    duration: 0.95,
    fx: 'energy_blast',
    tracks: [
      {
        target: 'root',
        name: 'Charge Pulse & Release',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.32, pos: [0, 0.28, 0.12], rot: [-0.26, 0, 0], scale: [0.9, 1.14, 0.9], ease: 'easeIn' },
          { time: 0.5, pos: [0, 0.34, 0.16], rot: [-0.32, 0, 0], scale: [1.16, 1.16, 1.16], ease: 'easeOut' },
          { time: 0.62, pos: [0, 0.08, -0.24], rot: [0.28, 0, 0], scale: [1.22, 0.92, 1.22], ease: 'backOut' },
          { time: 0.95, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      },
    ],
  },
  enemy_dash: {
    label: 'Spider / Rusher Dash Lunge',
    duration: 0.78,
    fx: 'spider_dash',
    tracks: [
      {
        target: 'root',
        name: 'Coil & High-Speed Dash',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeIn' },
          { time: 0.2, pos: [0, -0.18, 0.32], rot: [-0.22, 0, 0], scale: [1.12, 0.78, 1.12], ease: 'easeIn' },
          { time: 0.44, pos: [0, 0.26, -1.65], rot: [0.32, 0, 0], scale: [0.9, 0.95, 1.28], ease: 'easeOut' },
          { time: 0.6, pos: [0, 0.02, -1.25], rot: [0.14, 0, 0], scale: [1.04, 0.92, 1.04], ease: 'easeOut' },
          { time: 0.78, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      },
    ],
  },
  enemy_death: {
    label: 'Simulant Debris Fall-Apart (Real)',
    duration: 1.5,
    fx: 'death_shatter',
    tracks: [
      {
        target: 'root',
        name: 'Debris Physics',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'linear' },
          { time: 1.5, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'linear' },
        ],
      },
    ],
  },
  player_melee: {
    label: 'Player Melee Strike',
    duration: 0.42,
    tracks: [
      {
        target: 'root',
        name: 'Arm Punch & Snap Back',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeIn' },
          { time: 0.1, pos: [-0.06, -0.04, 0.1], rot: [-0.25, 0.22, -0.3], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 0.2, pos: [0.12, 0.05, -0.24], rot: [0.22, -0.38, 0.45], scale: [1, 1, 1], ease: 'easeOut' },
          { time: 0.42, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'backOut' },
        ],
      },
    ],
  },
  player_blast: {
    label: 'Player Energy Blast (VFX)',
    duration: 0.65,
    fx: 'energy_blast',
    tracks: [
      {
        target: 'root',
        name: 'Wrist Charge & Palm Push',
        keyframes: [
          { time: 0.0, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
          { time: 0.22, pos: [0.04, 0.08, 0.06], rot: [0.42, -0.25, 0.35], scale: [1.04, 1.04, 1.04], ease: 'easeIn' },
          { time: 0.36, pos: [0.08, 0.04, -0.22], rot: [-0.15, -0.1, 0.12], scale: [1.08, 1.08, 1.08], ease: 'backOut' },
          { time: 0.65, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ease: 'easeInOut' },
        ],
      },
    ],
  },
};
