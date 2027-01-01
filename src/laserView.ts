import * as THREE from "three";
import type { Game } from "./game.ts";
import type { Palette } from "./palettes.ts";

// Draws the defense console marker, the unobstructed first-person Phalanx CIWS 6-barrel rotary gun,
// instanced 20mm tracer streams, and persistent shattered solar mirror debris shards on the floor!

const MAX_TRACERS = 96;
/** Enough for every panel of the plant. */
const MAX_SHARDS = 4600;
/** Metres from the eye to where a tracer is first seen, so that none starts in your face. */
const TRACER_FROM = 6;

/** Half a pane, about the middle of the triangle. Its thin side is z. */
function halfPane() {
  const t = new THREE.Shape([[-1 / 3, -1 / 3], [2 / 3, -1 / 3], [-1 / 3, 2 / 3]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(t, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

export class LaserView {
  private root = new THREE.Group();
  private spot = new THREE.Group();
  private light = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  private filledMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
  private arrow: THREE.Mesh;
  private reach: THREE.Mesh;
  private filled: THREE.Mesh;

  // Instanced 20mm Phalanx CIWS tracers (2 draw calls total)
  private coreInst: THREE.InstancedMesh;
  private glowInst: THREE.InstancedMesh;

  // Persistent shattered solar mirror debris shards lying on the desert floor (2 draw calls total!)
  private glassShards: THREE.InstancedMesh;
  private frameShards: THREE.InstancedMesh;
  private lastShardsVersion = -1;
  private glassMat: THREE.MeshStandardMaterial;
  private drawn: boolean[] = [];
  private shardMatrix = new THREE.Matrix4();

  private dummy = new THREE.Object3D();
  private vA = new THREE.Vector3();
  private vB = new THREE.Vector3();
  private vMid = new THREE.Vector3();

  // First-person Phalanx CIWS M61 Vulcan 6-barrel rotary gun mounted cleanly on lower-right!
  private gunRig = new THREE.Group();
  private barrels = new THREE.Group();
  private flash: THREE.Mesh;
  private flashMat = new THREE.MeshBasicMaterial({ color: "#FFE08A", transparent: true, opacity: 0.9, depthWrite: false });

  private readyColor = new THREE.Color("#E5A952");
  private warnColor = new THREE.Color("#FF5C3E");
  private spin = 0;

  private hostileFlash: THREE.Mesh;
  private barrelMat: THREE.MeshStandardMaterial;
  /** The barrels as they heat up. */
  private hot = new THREE.Color("#FF4A1C");

  constructor(scene: THREE.Scene) {
    this.arrow = new THREE.Mesh(new THREE.OctahedronGeometry(0.32).scale(1, 1.6, 1), this.light);
    this.reach = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2), this.light);
    this.filled = new THREE.Mesh(new THREE.RingGeometry(0, 0.9, 48).rotateX(-Math.PI / 2), this.filledMat);
    this.spot.add(this.arrow, this.reach, this.filled);

    const coreGeo = new THREE.CylinderGeometry(0.06, 0.08, 1, 5).rotateX(Math.PI / 2);
    const glowGeo = new THREE.CylinderGeometry(0.18, 0.24, 1, 5).rotateX(Math.PI / 2);
    const coreMat = new THREE.MeshBasicMaterial({ color: "#FFFCE8", transparent: true, opacity: 0.96, depthWrite: false });
    const glowMat = new THREE.MeshBasicMaterial({ color: "#FF922E", transparent: true, opacity: 0.55, depthWrite: false });
    this.coreInst = new THREE.InstancedMesh(coreGeo, coreMat, MAX_TRACERS);
    this.glowInst = new THREE.InstancedMesh(glowGeo, glowMat, MAX_TRACERS);
    this.coreInst.count = this.glowInst.count = 0;
    this.coreInst.frustumCulled = this.glowInst.frustumCulled = false;

    // Instanced shattered solar mirror shards (reflective glass + dark aluminum frame bars)
    const shardGeo = new THREE.BoxGeometry(1, 1, 1);
    const glassMat = this.glassMat = new THREE.MeshStandardMaterial({ color: "#ECF8FD", roughness: 0.25, metalness: 0.35, flatShading: true });
    const frameMat = new THREE.MeshStandardMaterial({ color: "#3A444A", roughness: 0.75, flatShading: true });
    this.glassShards = new THREE.InstancedMesh(halfPane(), glassMat, MAX_SHARDS);
    this.frameShards = new THREE.InstancedMesh(shardGeo, frameMat, MAX_SHARDS);
    this.glassShards.castShadow = this.frameShards.castShadow = true;
    this.glassShards.receiveShadow = this.frameShards.receiveShadow = true;
    this.glassShards.count = this.frameShards.count = 0;
    this.glassShards.frustumCulled = this.frameShards.frustumCulled = false;

    // First-person Phalanx CIWS M61 Vulcan 6-barrel Gatling cluster cleanly offset to lower-right (100% unobstructed view!)
    const gunmetal = new THREE.MeshStandardMaterial({ color: "#282F35", roughness: 0.55, metalness: 0.4, flatShading: true });
    const cradleMat = new THREE.MeshStandardMaterial({ color: "#A2ACB2", roughness: 0.75, flatShading: true });

    const cradleL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 1.15), cradleMat);
    cradleL.position.set(-0.2, 0, -0.75);
    const cradleR = cradleL.clone();
    cradleR.position.x = 0.2;
    const cradleBot = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 1.15), cradleMat);
    cradleBot.position.set(0, -0.14, -0.75);

    this.barrelMat = gunmetal.clone();
    const barrelGeo = new THREE.CylinderGeometry(0.028, 0.028, 2.25, 6).rotateX(Math.PI / 2);
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      const b = new THREE.Mesh(barrelGeo, this.barrelMat);
      b.position.set(Math.cos(a) * 0.075, Math.sin(a) * 0.075, -1.55);
      this.barrels.add(b);
    }
    const clampMid = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.12, 8).rotateX(Math.PI / 2), gunmetal);
    clampMid.position.set(0, 0, -1.75);
    const muzzleClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.125, 0.34, 8).rotateX(Math.PI / 2), gunmetal);
    muzzleClamp.position.set(0, 0, -2.55);
    this.barrels.add(clampMid, muzzleClamp);

    this.flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), this.flashMat);
    this.flash.position.set(0, 0, -2.85);

    const gunOffset = new THREE.Group();
    // Low in the right corner, and away from the crosshair.
    gunOffset.position.set(0.7, -0.68, -0.35);
    gunOffset.scale.setScalar(0.62);
    gunOffset.add(cradleL, cradleR, cradleBot, this.barrels, this.flash);
    this.gunRig.add(gunOffset);
    this.gunRig.visible = false;
    this.gunRig.rotation.order = "YXZ";

    this.hostileFlash = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: "#FFB38A", transparent: true, opacity: 0.9, depthWrite: false }));
    this.hostileFlash.visible = false;
    this.root.add(this.hostileFlash, this.spot, this.coreInst, this.glowInst, this.glassShards, this.frameShards, this.gunRig);
    scene.add(this.root);
    this.reset();
  }

  applyPalette(_p: Palette) {
    this.light.color.copy(this.readyColor);
    this.filledMat.color.copy(this.readyColor);
  }

  reset() {
    this.spot.visible = false;
    this.gunRig.visible = false;
    this.coreInst.count = this.glowInst.count = 0;
    this.glassShards.count = this.frameShards.count = 0;
    this.drawn.length = 0;
    this.lastShardsVersion = -1;
  }

  update(game: Game, time: number) {
    const l = game.laser, site = l.area?.laser;
    const recharging = l.barrierDown > 0;
    this.spot.visible = !!site && l.state !== "won" && !l.controlling;
    if (this.spot.visible && site) {
      const { x, y, z } = l.at;
      this.spot.position.set(x, y, z);
      this.light.color.copy(recharging ? this.warnColor : this.readyColor);
      this.filledMat.color.copy(recharging ? this.warnColor : this.readyColor);
      this.arrow.position.y = 1.6 + Math.sin(time * 3) * 0.16;
      this.arrow.rotation.y = time * (recharging ? 4.2 : 1.4);
      this.reach.position.y = 0.06;
      this.reach.scale.setScalar(site.reach);
      this.filled.position.y = 0.05;
      const fill = recharging
        ? 1 - l.barrierDown / (site.barrierRecharge ?? 12)
        : l.state === "captured"
          ? 1
          : l.progress;
      this.filled.scale.setScalar(site.reach * Math.max(0.05, fill));
    }

    // Fire at the muzzle of the gun while it is hostile.
    const { turret } = l;
    this.hostileFlash.visible = turret.flash > 0;
    if (turret.flash > 0) {
      const { x, y, z } = turret.muzzle, { dir } = turret;
      this.hostileFlash.position.set(x + dir.x, y + dir.y, z + dir.z);
      this.hostileFlash.lookAt(x + dir.x * 9, y + dir.y * 9, z + dir.z * 9);
      this.hostileFlash.scale.set(0.8, 0.8, 2.2 + Math.sin(time * 90) * 0.6);
    }

    // Update instanced 20mm Phalanx CIWS tracer bolts
    const eye = l.vantage;
    const flown = (p: { x: number; y: number; z: number }) => Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
    const list = l.projectiles.filter((p) => flown(p.pos) > TRACER_FROM + 0.5);
    const count = Math.min(list.length, MAX_TRACERS);
    this.coreInst.count = this.glowInst.count = count;
    for (let i = 0; i < count; i++) {
      const p = list[i], tail = Math.min(5.2, flown(p.pos) - TRACER_FROM);
      this.vB.set(p.pos.x, p.pos.y, p.pos.z);
      this.vA.set(p.pos.x - p.dir.x * tail, p.pos.y - p.dir.y * tail, p.pos.z - p.dir.z * tail);
      this.vMid.copy(this.vA).add(this.vB).multiplyScalar(0.5);
      this.dummy.position.copy(this.vMid);
      this.dummy.lookAt(this.vB);
      this.dummy.scale.set(1, 1, tail);
      this.dummy.updateMatrix();
      this.coreInst.setMatrixAt(i, this.dummy.matrix);
      this.glowInst.setMatrixAt(i, this.dummy.matrix);
    }
    if (count > 0) {
      this.coreInst.instanceMatrix.needsUpdate = true;
      this.glowInst.instanceMatrix.needsUpdate = true;
    }

    // Pieces of broken panels. Those that lie still are never touched again.
    // Glass that holds data still shimmers on the floor of its dark room.
    const old = game.area?.racks?.object === "glassShelf";
    this.glassMat.color.set(old ? "#8D9399" : "#ECF8FD");
    this.glassMat.emissive.set(old ? "#34383C" : "#000000");
    const { shards, shardsVersion } = game.racks.any ? game.racks : l;
    if (shardsVersion !== this.lastShardsVersion) {
      this.lastShardsVersion = shardsVersion;
      if (shards.length < this.drawn.length) this.drawn.length = 0;
      let glass = 0, frame = 0;
      shards.forEach((s, i) => {
        const mesh = s.glass ? this.glassShards : this.frameShards, n = s.glass ? glass++ : frame++;
        if (this.drawn[i] || n >= MAX_SHARDS) return;
        this.drawn[i] = s.resting;
        mesh.setMatrixAt(n, this.shardMatrix.compose(s.pos, s.quat, s.size));
      });
      this.glassShards.count = Math.min(glass, MAX_SHARDS);
      this.frameShards.count = Math.min(frame, MAX_SHARDS);
      this.glassShards.instanceMatrix.needsUpdate = this.frameShards.instanceMatrix.needsUpdate = true;
    }

    // Update unobstructed lower-right first-person Phalanx CIWS rotary barrels
    this.gunRig.visible = l.controlling;
    if (l.controlling) {
      const v = l.vantage;
      this.gunRig.position.set(v.x, v.y, v.z);
      this.gunRig.rotation.set(l.aimPitch, game.facing, 0);
      if (l.firing) this.spin += 0.72;
      this.barrels.rotation.z = this.spin;
      this.barrelMat.emissive.copy(this.hot).multiplyScalar(Math.max(0, l.heat - 0.35) * 1.3);
      const lit = l.firing && l.muzzleFlash > 0;
      this.flash.visible = lit;
      if (lit) {
        this.flash.scale.setScalar(0.75 + Math.sin(time * 95) * 0.35);
        this.flash.rotation.z = time * 60;
      }
    }
  }
}
