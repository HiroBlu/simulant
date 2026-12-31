import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { buildModel, buildMapGroup } from '../engine/buildModel.js';

const round3 = (n) => Math.round(n * 1000) / 1000;

export class StudioViewport {
  constructor(hostEl, callbacks) {
    this.hostEl = hostEl;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#e4e9f0');

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2500);
    this.camera.position.set(1.6, 1.1, 2.2);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.hostEl.appendChild(this.renderer.domElement);

    // Lighting (matches Simulant alpha bright crisp studio look)
    const hemi = new THREE.HemisphereLight('#f4ffff', '#7c9693', 1.45);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#ecfffb', 2.0);
    key.position.set(4, 8, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight('#6bebff', 0.85);
    rim.position.set(-6, 4, -5);
    this.scene.add(rim);

    // Grid & Axes (clean bright studio gray)
    this.grid = new THREE.GridHelper(20, 40, '#9aa6b5', '#c8d1dc');
    this.scene.add(this.grid);

    // Controls
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;

    this.transform = new TransformControls(this.camera, this.renderer.domElement);
    this.transform.setSize(0.85);
    const helper = typeof this.transform.getHelper === 'function' ? this.transform.getHelper() : this.transform;
    this.scene.add(helper);

    this.isDraggingGizmo = false;
    this.transform.addEventListener('dragging-changed', (e) => {
      this.isDraggingGizmo = e.value;
      this.orbit.enabled = !e.value && !this.fpsMode;
      if (e.value) {
        const obj = this.transform.object;
        if (obj) {
          this.callbacks.onBeginTransform?.({
            pos: [obj.position.x, obj.position.y, obj.position.z],
            rot: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
            scale: [obj.scale.x, obj.scale.y, obj.scale.z],
          });
        }
      } else {
        this.callbacks.onCommitTransform?.();
      }
    });

    this.transform.addEventListener('objectChange', () => {
      const obj = this.transform.object;
      if (!obj || !this.currentSelection) return;
      const pos = [round3(obj.position.x), round3(obj.position.y), round3(obj.position.z)];
      const rot = [round3(obj.rotation.x), round3(obj.rotation.y), round3(obj.rotation.z)];
      const scale = [round3(obj.scale.x), round3(obj.scale.y), round3(obj.scale.z)];
      this.callbacks.onLiveTransform?.(this.currentSelection, { pos, rot, scale });
    });

    // Asset containers
    this.assetContainer = new THREE.Group();
    this.scene.add(this.assetContainer);

    // Procedural Animation VFX container (green teleport beam, death shatter flash, dash streaks, energy blast)
    this.fxContainer = new THREE.Group();
    this.scene.add(this.fxContainer);

    this.overlayContainer = new THREE.Group();
    this.scene.add(this.overlayContainer);

    this.selectionBox = new THREE.BoxHelper(new THREE.Object3D(), 0x58a6ff);
    this.selectionBox.visible = false;
    this.scene.add(this.selectionBox);

    // Muzzle flash FX
    this.flashLight = new THREE.PointLight('#ffaa44', 0, 6);
    this.scene.add(this.flashLight);
    this.flashMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#ffdd88', transparent: true, opacity: 0.9 })
    );
    this.flashMesh.visible = false;
    this.scene.add(this.flashMesh);

    // State
    this.currentTab = 'weapons';
    this.currentSelection = null;
    this.fpsMode = false;
    this.showMuzzle = true;
    this.showHitbox = true;
    this.snapEnabled = false;
    this.recoilAmount = 0;
    this.flashTimer = 0;

    // Raycasting
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };

    // Fly-Cam state (RMB + WASD)
    this.rmbDown = false;
    this.flyKeys = new Set();
    this.flyEuler = new THREE.Euler(0, 0, 0, 'YXZ');

    this._bindEvents();
    this._resize();
    this.resizeObserver = new ResizeObserver(() => this._resize());
    this.resizeObserver.observe(this.hostEl);

    this.clock = new THREE.Clock();
    this._animate();
  }

  _bindEvents() {
    const dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      if (e.button === 2 && this.currentTab === 'maps') {
        this.rmbDown = true;
        this.flyEuler.setFromQuaternion(this.camera.quaternion);
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (e.button === 2) this.rmbDown = false;
    });

    dom.addEventListener('pointermove', (e) => {
      if (this.rmbDown && this.currentTab === 'maps') {
        this.flyEuler.y -= e.movementX * 0.004;
        this.flyEuler.x = Math.max(-1.45, Math.min(1.45, this.flyEuler.x - e.movementY * 0.004));
        this.camera.quaternion.setFromEuler(this.flyEuler);
        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
        this.orbit.target.copy(this.camera.position).addScaledVector(dir, 10);
      }
    });

    dom.addEventListener('click', (e) => {
      if (this.isDraggingGizmo) return;
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 5) return; // Ignore orbit drag

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const targets = [];
      this.assetContainer.traverse((obj) => {
        if (obj.isMesh && obj.visible && obj.userData?.selectable) targets.push(obj);
      });
      this.overlayContainer.traverse((obj) => {
        if (obj.isMesh && obj.visible && obj.userData?.selectable) targets.push(obj);
      });

      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const hit = hits[0].object;
        this.callbacks.onSelectObject?.(hit.userData, { shiftKey: e.shiftKey });
      } else if (!e.shiftKey) {
        this.callbacks.onSelectObject?.(null, { shiftKey: false });
      }
    });

    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      this.flyKeys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.flyKeys.delete(e.code);
    });
  }

  _resize() {
    const w = this.hostEl.clientWidth || 640;
    const h = this.hostEl.clientHeight || 480;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setGizmoMode(mode) {
    this.transform.setMode(mode);
  }

  setSnap(enabled) {
    this.snapEnabled = enabled;
    const step = this.currentTab === 'maps' ? 0.5 : 0.05;
    this.transform.setTranslationSnap(enabled ? step : null);
    this.transform.setRotationSnap(enabled ? THREE.MathUtils.degToRad(15) : null);
    this.transform.setScaleSnap(enabled ? 0.05 : null);
  }

  setGridVisible(visible) {
    this.grid.visible = visible;
  }

  setFpsMode(enabled) {
    this.fpsMode = enabled && (this.currentTab === 'weapons' || this.currentTab === 'animations');
    if (this.fpsMode) {
      this.camera.position.set(-0.26, 0.22, 0.58);
      this.orbit.target.set(0.02, 0.04, -0.6);
      this.orbit.enabled = false;
      this.camera.lookAt(this.orbit.target);
    } else {
      this.orbit.enabled = true;
      this.frameCurrentTab();
    }
  }

  resize() {
    this._resize();
  }

  applyAnimationPose(poseMap, fxState = null) {
    if (!poseMap) {
      this.resetAnimationPose();
      return;
    }
    this.animPoseActive = true;
    const root = poseMap.root || { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] };
    this.assetContainer.position.set(root.pos[0] || 0, root.pos[1] || 0, root.pos[2] || 0);
    this.assetContainer.rotation.set(root.rot[0] || 0, root.rot[1] || 0, root.rot[2] || 0);
    this.assetContainer.scale.set(
      Math.max(0.01, root.scale[0] ?? 1),
      Math.max(0.01, root.scale[1] ?? 1),
      Math.max(0.01, root.scale[2] ?? 1)
    );
    // Keep overlays (ammo counter, muzzle) moving with the root weapon
    this.overlayContainer.position.copy(this.assetContainer.position);
    this.overlayContainer.rotation.copy(this.assetContainer.rotation);
    this.overlayContainer.scale.copy(this.assetContainer.scale);

    const fx = fxState?.fx || null;
    const dur = Math.max(0.05, Number(fxState?.duration) || 1);
    const t = Math.max(0, Number(fxState?.time) || 0);
    const u = Math.max(0, Math.min(1, t / dur));

    // Compute approximate rest bounds once for scaling VFX to the object (weapon vs drone vs sentry)
    const meshes = [];
    let minY = Infinity, maxY = -Infinity, maxR = 0.25;
    this.assetContainer.traverse((obj) => {
      if (!obj.isMesh || !obj.userData?.basePos) return;
      meshes.push(obj);
      const bp = obj.userData.basePos;
      if (bp[1] < minY) minY = bp[1];
      if (bp[1] > maxY) maxY = bp[1];
      const r = Math.hypot(bp[0], bp[2]);
      if (r > maxR) maxR = r;
    });
    if (!Number.isFinite(minY)) { minY = 0; maxY = 1.6; }
    const height = Math.max(0.5, maxY - minY + 0.35);
    const midY = (minY + maxY) * 0.5;
    const radius = Math.max(0.4, maxR + 0.3);

    // Precompute coherent debris chunks for Simulant alpha's real death fall-apart (d3 + w4)
    let debrisChunks = null;
    if (fx === 'death_shatter') {
      const groups = new Map();
      meshes.forEach((obj) => {
        const bp = obj.userData.basePos;
        const rawGrp = obj.userData.partGroup;
        let key;
        if (rawGrp && rawGrp !== 'body') {
          key = rawGrp;
        } else if (bp[1] > minY + height * 0.68) {
          key = 'head';
        } else if (Math.abs(bp[0]) > radius * 0.28) {
          key = bp[0] > 0 ? (bp[2] >= 0 ? 'armR' : 'legR') : (bp[2] >= 0 ? 'armL' : 'legL');
        } else if (bp[1] < minY + height * 0.28) {
          key = bp[2] >= 0 ? 'footF' : 'footB';
        } else {
          key = 'torso';
        }
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(obj);
      });

      const rScale = Math.min(1.6, Math.sqrt(height / 2.2));
      const gravity = 19; // exact w4.gravity from Simulant alpha
      const bounce = 0.28; // exact w4.bounce from Simulant alpha
      debrisChunks = new Map();

      let gIdx = 0;
      for (const [key, list] of groups.entries()) {
        gIdx++;
        // Chunk centroid
        let cx = 0, cy = 0, cz = 0;
        let minChunkY = Infinity;
        for (const o of list) {
          const bp = o.userData.basePos;
          cx += bp[0]; cy += bp[1]; cz += bp[2];
          if (bp[1] < minChunkY) minChunkY = bp[1];
        }
        cx /= list.length; cy /= list.length; cz /= list.length;
        const floorOffset = Math.max(0.08, cy - minChunkY + 0.06);

        const hash = (k) => {
          const v = Math.sin(gIdx * 91.7 + k * 37.3) * 43758.5453;
          return v - Math.floor(v);
        };
        const uChunk = key === 'torso' ? 0.5 : 1.0;
        let lx = cx, lz = cz;
        const lLen = Math.hypot(lx, lz);
        if (lLen < 0.05) {
          lx = hash(1) * 2 - 1;
          lz = hash(2) * 2 - 1;
        }
        const nLen = Math.max(0.001, Math.hypot(lx, lz));
        lx /= nLen; lz /= nLen;

        // Exact d3.add velocities from Simulant alpha
        const horiz = (1.3 + hash(3) * 1.4) * rScale * uChunk;
        const vx0 = lx * horiz;
        const vz0 = lz * horiz;
        const vy0 = (key === 'head' ? 3.4 : 1.2 + hash(4) * 1.6) * rScale * uChunk;
        const spinAmp = (key === 'head' ? 6 : 3.2) * uChunk;
        const sx = (hash(5) * 2 - 1) * spinAmp;
        const sy = (hash(6) * 2 - 1) * spinAmp;
        const sz = (hash(7) * 2 - 1) * spinAmp;

        // Deterministic step simulation (60Hz fixed steps up to `t`) so scrubbing is 100% accurate
        let px = cx, py = cy, pz = cz;
        let vx = vx0, vy = vy0, vz = vz0;
        let rx = 0, ry = 0, rz = 0;
        let spx = sx, spy = sy, spz = sz;
        const stepDt = 1 / 60;
        const steps = Math.min(180, Math.floor(t / stepDt));
        for (let st = 0; st < steps; st++) {
          vy -= gravity * stepDt;
          px += vx * stepDt;
          py += vy * stepDt;
          pz += vz * stepDt;
          rx += spx * stepDt;
          ry += spy * stepDt;
          rz += spz * stepDt;
          if (py < floorOffset) {
            py = floorOffset;
            if (vy < -0.5) vy = -vy * bounce;
            else vy = 0;
            const damp = Math.exp(-3.2 * stepDt);
            vx *= damp;
            vz *= damp;
            spx *= Math.exp(-4.5 * stepDt);
            spy *= Math.exp(-4.5 * stepDt);
            spz *= Math.exp(-4.5 * stepDt);
          }
        }
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
        debrisChunks.set(key, { cx, cy, cz, px, py, pz, q, list });
      }
    }

    // Exact Simulant alpha teleportation presence & clip level (rb.presence / Eb.update)
    const teleportPresence = fx === 'spawn_teleport'
      ? Math.max(0, Math.min(1, (u - 0.22) / 0.55))
      : 1;
    const teleportLevel = -0.12 + 1.35 * teleportPresence;

    meshes.forEach((obj) => {
      const grp = obj.userData.partGroup || 'body';
      const trackPose = poseMap[grp];
      const bp = obj.userData.basePos;
      const br = obj.userData.baseRot;
      const bs = obj.userData.baseScale;

      if (obj.material && !obj.userData.origMat) {
        obj.userData.origMat = {
          emissiveHex: obj.material.emissive ? obj.material.emissive.getHex() : 0,
          emissiveIntensity: obj.material.emissiveIntensity ?? 0,
          opacity: obj.material.opacity ?? 1,
          transparent: Boolean(obj.material.transparent),
          visible: obj.visible,
        };
      }
      const orig = obj.userData.origMat;
      if (orig && obj.material) {
        if (obj.material.emissive) obj.material.emissive.setHex(orig.emissiveHex);
        obj.material.emissiveIntensity = orig.emissiveIntensity;
        obj.material.opacity = orig.opacity;
        obj.material.transparent = orig.transparent;
        obj.visible = orig.visible;
      }

      if (fx === 'death_shatter' && debrisChunks) {
        // Find which coherent chunk owns this mesh and transform rigidly with its chunk!
        let chunk = null;
        for (const c of debrisChunks.values()) {
          if (c.list.includes(obj)) { chunk = c; break; }
        }
        if (chunk) {
          const rel = new THREE.Vector3(bp[0] - chunk.cx, bp[1] - chunk.cy, bp[2] - chunk.cz).applyQuaternion(chunk.q);
          obj.position.set(chunk.px + rel.x, chunk.py + rel.y, chunk.pz + rel.z);
          const baseQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(br[0], br[1], br[2]));
          obj.quaternion.copy(chunk.q).multiply(baseQ);
          obj.scale.set(bs[0], bs[1], bs[2]);
        }
      } else {
        if (trackPose) {
          obj.position.set(
            bp[0] + (trackPose.pos[0] || 0),
            bp[1] + (trackPose.pos[1] || 0),
            bp[2] + (trackPose.pos[2] || 0)
          );
          obj.rotation.set(
            br[0] + (trackPose.rot[0] || 0),
            br[1] + (trackPose.rot[1] || 0),
            br[2] + (trackPose.rot[2] || 0)
          );
          obj.scale.set(
            Math.max(0.002, bs[0] * (trackPose.scale[0] ?? 1)),
            Math.max(0.002, bs[1] * (trackPose.scale[1] ?? 1)),
            Math.max(0.002, bs[2] * (trackPose.scale[2] ?? 1))
          );
        } else {
          obj.position.set(bp[0], bp[1], bp[2]);
          obj.rotation.set(br[0], br[1], br[2]);
          obj.scale.set(bs[0], bs[1], bs[2]);
        }

        // Exact Simulant alpha bottom-to-top scanline reveal during spawn_teleport
        if (fx === 'spawn_teleport') {
          const cutY = minY + teleportLevel * height;
          obj.visible = (orig ? orig.visible : true) && bp[1] <= cutY;
        }
      }
    });

    this._renderAnimVfx(fx, u, t, { minY, maxY, midY, height, radius, rootPos: this.assetContainer.position });
  }

  _renderAnimVfx(fx, u, t, dims) {
    this._clearGroup(this.fxContainer);
    if (!fx || fx === 'none') return;
    const { minY, height, midY, radius, rootPos } = dims;

    if (fx === 'spawn_teleport') {
      // EXACT Simulant alpha Eb teleportation curtain shader (56 vertical strips, rippling folds, rising scanline)
      const open = Math.max(0, Math.min(1, u / 0.25));
      const close = Math.max(0, Math.min(1, (u - 0.7) / 0.3));
      const presence = Math.max(0, Math.min(1, (u - 0.22) / 0.55));
      const level = -0.12 + 1.35 * presence;
      if (close >= 0.999) return;

      const wide = Math.max(height * 0.85, radius * 2.6);
      const tall = height * 1.25;
      const geom = new THREE.PlaneGeometry(wide, tall, 40, 1);
      geom.translate(0, minY + tall * 0.5, 0);

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          open: { value: open },
          close: { value: close },
          time: { value: t },
          level: { value: level },
          wide: { value: wide },
          light: { value: new THREE.Color('#00e07a') },
        },
        vertexShader: `
          uniform float open, time, wide; varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 p = position;
            p.z += (sin(uv.x * 15.0 + time * 2.3) + 0.6 * sin(uv.x * 27.0 - time * 3.1)) * 0.035 * wide * open;
            p.x *= max(open, 0.012);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: `
          uniform float open, close, time, level; uniform vec3 light; varying vec2 vUv;
          float hash(float n) { return fract(sin(n * 91.7) * 4375.85); }
          void main() {
            float strip = floor(vUv.x * 56.0), n = hash(strip), across = abs(fract(vUv.x * 56.0) - 0.5) * 2.0;
            float gone = smoothstep(n * 0.7, n * 0.7 + 0.3, close);
            float top = (0.8 + 0.2 * n) * smoothstep(0.0, 0.7, open + 0.25 * n), mid = 0.5;
            if (vUv.y > mix(top, mid, gone) || vUv.y < mix(0.0, mid, gone) || across > 1.0 - gone) discard;
            float rise = fract(vUv.y * (1.2 + n) - time * (0.8 + n) + n * 7.0), streak = smoothstep(0.75, 1.0, rise);
            float side = smoothstep(0.94, 1.0, abs(vUv.x - 0.5) * 2.0), tip = smoothstep(0.0, 0.3, top - vUv.y);
            float scan = smoothstep(0.035, 0.0, abs(vUv.y * 1.25 - level)) * step(0.01, level) * step(level, 1.02);
            float thread = 1.0 - open;
            float fold = 0.5 + 0.5 * sin(vUv.x * 15.0 + time * 2.3 + 1.2);
            float a = 0.14 + 0.26 * fold + 0.12 * n + 0.4 * streak + 0.6 * side + 0.6 * scan + thread + 0.5 * gone;
            a *= mix(0.5, 1.0, smoothstep(0.0, 0.25, vUv.y)) * mix(0.08, 1.0, tip);
            gl_FragColor = vec4(mix(light, vec3(1.0), clamp(0.5 * scan + 0.6 * thread + 0.35 * streak, 0.0, 0.8)), clamp(a, 0.0, 0.95));
          }
        `,
      });
      const curtain = new THREE.Mesh(geom, mat);
      curtain.renderOrder = 2;
      curtain.userData = { disposableGeom: true };
      this.fxContainer.add(curtain);
    } else if (fx === 'energy_blast') {
      // Subtle Simulant mint/cyan energy pulse on release
      if (u < 0.55) {
        const cu = u / 0.55;
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(radius * (0.12 + cu * 0.32), 16, 14),
          new THREE.MeshBasicMaterial({
            color: '#57f2af',
            transparent: true,
            opacity: 0.28 + cu * 0.35,
            depthWrite: false,
          })
        );
        orb.position.set(rootPos.x, rootPos.y + midY, rootPos.z - radius * 0.55);
        orb.userData = { disposableGeom: true };
        this.fxContainer.add(orb);
      } else {
        const bu = (u - 0.55) / 0.45;
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(radius * (0.35 + bu * 1.4), 0.035, 8, 28),
          new THREE.MeshBasicMaterial({
            color: '#6bebff',
            transparent: true,
            opacity: (1 - bu) * 0.65,
            depthWrite: false,
          })
        );
        ring.position.set(rootPos.x, rootPos.y + midY, rootPos.z - radius * (0.55 + bu * 1.2));
        ring.userData = { disposableGeom: true };
        this.fxContainer.add(ring);
      }
    }
  }

  resetAnimationPose() {
    this.animPoseActive = false;
    this._clearGroup(this.fxContainer);
    this.assetContainer.position.set(0, 0, 0);
    this.assetContainer.rotation.set(0, 0, 0);
    this.assetContainer.scale.set(1, 1, 1);
    this.overlayContainer.position.set(0, 0, 0);
    this.overlayContainer.rotation.set(0, 0, 0);
    this.overlayContainer.scale.set(1, 1, 1);
    this.assetContainer.traverse((obj) => {
      if (!obj.isMesh || !obj.userData?.basePos) return;
      const bp = obj.userData.basePos;
      const br = obj.userData.baseRot;
      const bs = obj.userData.baseScale;
      obj.position.set(bp[0], bp[1], bp[2]);
      obj.rotation.set(br[0], br[1], br[2]);
      obj.scale.set(bs[0], bs[1], bs[2]);
      const orig = obj.userData.origMat;
      if (orig && obj.material) {
        if (obj.material.emissive) obj.material.emissive.setHex(orig.emissiveHex);
        obj.material.emissiveIntensity = orig.emissiveIntensity;
        obj.material.opacity = orig.opacity;
        obj.material.transparent = orig.transparent;
        obj.visible = orig.visible;
      }
    });
  }

  setShowMuzzle(enabled) {
    this.showMuzzle = enabled;
  }

  setShowHitbox(enabled) {
    this.showHitbox = enabled;
  }

  frameCurrentTab() {
    if (this.currentTab === 'weapons') {
      this.grid.scale.set(0.18, 0.18, 0.18);
      this.camera.position.set(0.58, 0.24, 0.56);
      this.orbit.target.set(0, 0.0, -0.14);
    } else if (this.currentTab === 'player') {
      this.grid.scale.set(0.14, 0.14, 0.14);
      this.camera.position.set(0.32, 0.22, 0.44);
      this.orbit.target.set(-0.02, -0.01, 0.14);
    } else if (this.currentTab === 'enemies') {
      this.grid.scale.set(0.7, 0.7, 0.7);
      this.camera.position.set(3.2, 2.5, 4.4);
      this.orbit.target.set(0, 1.4, 0);
    } else {
      this.grid.scale.set(22, 22, 22);
      this.camera.position.set(55, 72, 285);
      this.orbit.target.set(-20, 12, 125);
    }
    this.orbit.update();
    this.setSnap(this.snapEnabled);
  }

  triggerTestFire(muzzleOffset = [0, 0.04, -0.8], recoil = 0.6) {
    this.recoilAmount = Math.min(0.18, 0.04 + recoil * 0.035);
    this.flashTimer = 0.08;
    const pos = new THREE.Vector3(muzzleOffset[0] || 0, muzzleOffset[1] || 0, muzzleOffset[2] || -0.6);
    this.flashMesh.position.copy(pos);
    this.flashMesh.visible = true;
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = 6;
  }

  renderAsset(tab, asset, selection, preserveCamera = true) {
    const tabChanged = this.currentTab !== tab;
    this.currentTab = tab;
    this.currentSelection = selection;

    if (tab !== 'weapons' && this.fpsMode) {
      this.fpsMode = false;
      this.orbit.enabled = true;
    }

    this.transform.detach();
    this._clearGroup(this.assetContainer);
    this._clearGroup(this.overlayContainer);
    this.selectionBox.visible = false;

    if (!asset) return;

    if (tab === 'weapons' || tab === 'enemies' || tab === 'player') {
      const model = buildModel(asset.parts || []);
      this.assetContainer.add(model);

      // Weapon muzzle marker + editable Ammo Counter & Side Reserve Display
      if (tab === 'weapons') {
        if (this.showMuzzle) {
          const m = asset.muzzleOffset || [0, 0, -0.5];
          const marker = new THREE.Mesh(
            new THREE.SphereGeometry(0.028, 16, 16),
            new THREE.MeshBasicMaterial({ color: '#ff9500', transparent: true, opacity: 0.92 })
          );
          marker.name = 'Muzzle Offset';
          marker.position.set(m[0] || 0, m[1] || 0, m[2] || 0);
          marker.userData = { selectable: true, kind: 'muzzle', disposableGeom: true };
          this.overlayContainer.add(marker);
        }

        if (asset.ammoCounter && asset.ammoCounter.visible !== false) {
          const ac = asset.ammoCounter;
          const at = ac.at || [0, 0.05, 0.03];
          const w = ac.width || 0.088;
          const showBg = ac.background !== false;
          const tex = this._makeHudTexture(String(asset.stats?.magazineSize ?? 30), 'AMMO', '#b794f4', showBg ? '#182422' : null);
          const acMesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, w * 0.52, showBg ? 0.012 : 0.002),
            new THREE.MeshBasicMaterial({ map: tex, transparent: !showBg })
          );
          acMesh.name = 'Ammo Counter';
          acMesh.position.set(at[0] || 0, at[1] || 0.05, at[2] || 0);
          acMesh.rotation.x = -0.22;
          acMesh.userData = { selectable: true, kind: 'ammoCounter', disposableGeom: true };
          this.overlayContainer.add(acMesh);
        }

        if (asset.sideDisplay && asset.sideDisplay.visible !== false) {
          const sd = asset.sideDisplay;
          const at = sd.at || [-0.02, -0.014, -0.06];
          const w = sd.width || 0.13;
          const reserve = (asset.stats?.magazineSize ?? 30) * 4;
          const tex = this._makeHudTexture(String(reserve), 'RES', '#b794f4', '#182422');
          const sdMesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, w * 0.34, 0.008),
            new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: sd.plate ? 0.96 : 0.82 })
          );
          sdMesh.name = 'Side Reserve Display';
          sdMesh.position.set(at[0] || -0.02, at[1] || -0.014, at[2] || -0.06);
          sdMesh.rotation.set(-(sd.lean || 0), -Math.PI / 2, 0, 'YXZ');
          sdMesh.userData = { selectable: true, kind: 'sideDisplay', disposableGeom: true };
          this.overlayContainer.add(sdMesh);
        }
      }

      // Player Wrist HUD interactive display
      if (tab === 'player' && asset.hud && asset.hud.visible !== false) {
        const hud = asset.hud;
        const wp = hud.wristPos || [-0.04, 0.007, 0.18];
        const wr = hud.wristRot || [-0.05, 0, 0];
        const ws = hud.wristScale ?? 1;
        const showPanel = hud.layout?.showPanel !== false;
        const tex = this._makeWristHudTexture(hud.layout);
        const hudMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.066, showPanel ? 0.006 : 0.002, 0.132),
          new THREE.MeshBasicMaterial({ map: tex, transparent: !showPanel })
        );
        hudMesh.name = 'Wrist HUD Display';
        hudMesh.position.set(wp[0] || 0, wp[1] || 0, wp[2] || 0);
        hudMesh.rotation.set(wr[0] || 0, wr[1] || 0, wr[2] || 0);
        hudMesh.scale.setScalar(Math.max(0.2, ws));
        hudMesh.userData = { selectable: true, kind: 'wristHud', disposableGeom: true };
        this.overlayContainer.add(hudMesh);
      }

      // Enemy Hitbox & CritZone overlays
      if (tab === 'enemies' && this.showHitbox && asset.hitbox) {
        const hb = asset.hitbox;
        const off = hb.offset || [0, 1, 0];
        let hbGeo;
        if (hb.shape === 'cylinder') {
          hbGeo = new THREE.CylinderGeometry(hb.radius || 0.6, hb.radius || 0.6, hb.height || 1.6, 20);
        } else {
          const s = hb.size || [1, 1.8, 1];
          hbGeo = new THREE.BoxGeometry(s[0] || 1, s[1] || 1.8, s[2] || 1);
        }
        const hbMesh = new THREE.Mesh(
          hbGeo,
          new THREE.MeshBasicMaterial({ color: '#39d353', wireframe: true, transparent: true, opacity: 0.6 })
        );
        hbMesh.position.set(off[0] || 0, off[1] || 0, off[2] || 0);
        this.overlayContainer.add(hbMesh);

        if (hb.critZone) {
          const cz = hb.critZone;
          const co = cz.offset || [0, 1.6, 0];
          const czMesh = new THREE.Mesh(
            new THREE.SphereGeometry(cz.radius || 0.28, 18, 14),
            new THREE.MeshBasicMaterial({ color: '#f85149', wireframe: true, transparent: true, opacity: 0.85 })
          );
          czMesh.name = 'Crit Zone';
          czMesh.position.set(co[0] || 0, co[1] || 0, co[2] || 0);
          czMesh.userData = { selectable: true, kind: 'critZone' };
          this.overlayContainer.add(czMesh);
        }
      }
    } else if (tab === 'maps') {
      const mapGroup = buildMapGroup(asset);
      this.assetContainer.add(mapGroup);
    }

    if (tabChanged || !preserveCamera) {
      this.frameCurrentTab();
    }

    this.attachSelection(selection);
  }

  syncMultiPartMeshes(parts, indices) {
    if (!indices || indices.length === 0) return;
    const set = new Set(indices);
    this.assetContainer.traverse((obj) => {
      if (obj.isMesh && obj.userData?.kind === 'part' && set.has(obj.userData.partIndex)) {
        const pt = parts[obj.userData.partIndex];
        if (!pt) return;
        const p = pt.pos || [0, 0, 0];
        const r = pt.rot || [0, 0, 0];
        const s = pt.scale || [1, 1, 1];
        obj.position.set(p[0] || 0, p[1] || 0, p[2] || 0);
        obj.rotation.set(r[0] || 0, r[1] || 0, r[2] || 0);
        obj.scale.set(Math.max(0.002, s[0] ?? 1), Math.max(0.002, s[1] ?? 1), Math.max(0.002, s[2] ?? 1));
      }
    });
  }

  attachSelection(selection) {
    this.currentSelection = selection;
    this.transform.detach();
    this.selectionBox.visible = false;
    if (!selection) return;

    let target = null;
    const search = (root) => {
      root.traverse((obj) => {
        if (target || !obj.userData?.selectable) return;
        const u = obj.userData;
        if (selection.kind === 'part' && u.kind === 'part' && u.partIndex === selection.partIndex) {
          target = obj;
        } else if (selection.kind === 'muzzle' && u.kind === 'muzzle') {
          target = obj;
        } else if (selection.kind === 'ammoCounter' && u.kind === 'ammoCounter') {
          target = obj;
        } else if (selection.kind === 'sideDisplay' && u.kind === 'sideDisplay') {
          target = obj;
        } else if (selection.kind === 'wristHud' && u.kind === 'wristHud') {
          target = obj;
        } else if (selection.kind === 'critZone' && u.kind === 'critZone') {
          target = obj;
        } else if (
          selection.collection &&
          u.collection === selection.collection &&
          u.index === selection.index
        ) {
          target = u.selectGroup || obj;
        }
      });
    };

    search(this.assetContainer);
    if (!target) search(this.overlayContainer);

    if (target) {
      this.transform.attach(target);
      this.selectionBox.setFromObject(target);
      this.selectionBox.visible = true;
    }
  }

  _makeHudTexture(value, label, fg = '#b794f4', bg = '#182422') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 256, 128);
      ctx.strokeStyle = '#6bebff';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, 248, 120);
    } else {
      ctx.clearRect(0, 0, 256, 128);
    }
    ctx.fillStyle = fg;
    ctx.font = '700 72px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, 128, 56);
    ctx.fillStyle = '#6bebff';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(label, 128, 104);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  _makeWristHudTexture(layout) {
    const L = layout || {
      showPanel: true,
      bgColor: '#14201e',
      borderColor: '#00e07a',
      health: { visible: true, x: 18, y: 40, w: 46, h: 538, color: '#57f2af' },
      shield: { visible: true, x: 76, y: 40, w: 26, h: 538, color: '#6bebff' },
      dash: { visible: true, x: 206, y: 112, size: 66, color: '#b794f4' },
      grenade: { visible: true, x: 206, y: 312, size: 66, color: '#b794f4' },
      melee: { visible: true, x: 206, y: 486, size: 66, color: '#b794f4' },
    };
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 600;
    const ctx = canvas.getContext('2d');
    if (L.showPanel !== false) {
      ctx.fillStyle = L.bgColor || '#14201e';
      ctx.fillRect(0, 0, 300, 600);
      ctx.strokeStyle = L.borderColor || '#00e07a';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, 292, 592);
    } else {
      ctx.clearRect(0, 0, 300, 600);
    }

    const drawBar = (b, fillRatio) => {
      if (!b || b.visible === false) return;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      const fh = b.h * fillRatio;
      ctx.fillStyle = b.color || '#57f2af';
      ctx.fillRect(b.x, b.y + (b.h - fh), b.w, fh);
    };
    drawBar(L.health, 0.92);
    drawBar(L.shield, 0.78);
    drawBar(L.ultimate, 0.65);

    const drawIcon = (ic, label) => {
      if (!ic || ic.visible === false) return;
      const s = ic.size || 66;
      ctx.strokeStyle = ic.color || '#b794f4';
      ctx.fillStyle = ic.color || '#b794f4';
      ctx.lineWidth = 5;
      ctx.strokeRect(ic.x - s / 2, ic.y - s / 2, s, s);
      ctx.font = `700 ${Math.max(18, Math.round(s * 0.42))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ic.x, ic.y);
    };
    drawIcon(L.dash, '»');
    drawIcon(L.grenade, '●');
    drawIcon(L.melee, '⚡');

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        if (obj.userData?.disposableGeom && obj.geometry) {
          obj.geometry.dispose();
        }
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());

    // Fly-Cam movement (RMB + WASD in Map mode)
    if (this.rmbDown && this.currentTab === 'maps') {
      const speed = (this.flyKeys.has('ShiftLeft') || this.flyKeys.has('ShiftRight') ? 38 : 16) * dt;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const delta = new THREE.Vector3();
      if (this.flyKeys.has('KeyW')) delta.addScaledVector(forward, speed);
      if (this.flyKeys.has('KeyS')) delta.addScaledVector(forward, -speed);
      if (this.flyKeys.has('KeyD')) delta.addScaledVector(right, speed);
      if (this.flyKeys.has('KeyA')) delta.addScaledVector(right, -speed);
      if (this.flyKeys.has('KeyE')) delta.y += speed;
      if (this.flyKeys.has('KeyQ')) delta.y -= speed;
      this.camera.position.add(delta);
      this.orbit.target.add(delta);
    }

    // Weapon test-fire recoil animation
    if (this.recoilAmount > 0.001) {
      this.assetContainer.position.z = this.recoilAmount;
      this.assetContainer.rotation.x = this.recoilAmount * 0.85;
      this.recoilAmount *= Math.pow(0.001, dt);
    } else if (!this.animPoseActive && this.assetContainer.position.z !== 0) {
      this.assetContainer.position.z = 0;
      this.assetContainer.rotation.x = 0;
    }

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.flashMesh.visible = false;
        this.flashLight.intensity = 0;
      }
    }

    if (this.selectionBox.visible && this.transform.object) {
      this.selectionBox.update();
    }

    if (!this.fpsMode && !this.rmbDown) {
      this.orbit.update();
    }
    this.renderer.render(this.scene, this.camera);
  }
}
