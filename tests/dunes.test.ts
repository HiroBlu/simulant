import test from "node:test";
import assert from "node:assert/strict";
import { Sound, surfaceAt } from "../src/audio.ts";
import { HEALTH, LOOP, type EnemyKind } from "../src/config.ts";
import { Enemy } from "../src/enemy.ts";
import { Game, type GameEvent, type Input } from "../src/game.ts";
import { MAPS, toBox } from "../src/map.ts";
import { FlowField } from "../src/nav.ts";
import type { Mixer } from "../src/sound/mixer.ts";
import { terrainHeight } from "../src/terrain.ts";
import { idle } from "./pilot.ts";

const DUNES = MAPS.dunes;
const tower = DUNES.areas.find((a) => a.id === "solarTower")!;
const laserSite = tower.laser!;
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const run = (g: Game, seconds: number, input: Partial<Input> = {}, { kill = true, heal = true, until = () => false as boolean } = {}) => {
  const seen: GameEvent[] = [];
  for (let i = 0; i < seconds / LOOP.step && !g.over && !until(); i++) {
    if (heal) g.health = HEALTH.max;
    g.step(LOOP.step, { ...idle, ...input });
    if (kill) for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) { e.shield = 0; g.damageEnemy(e, 1000, "body", e.pos); }
    seen.push(...g.events.splice(0));
  }
  return seen;
};

const walkTo = (g: Game, x: number, z: number, maxSeconds = 60) => {
  const seen: GameEvent[] = [];
  for (let i = 0; i < maxSeconds / LOOP.step && !g.over; i++) {
    g.health = HEALTH.max;
    const p = g.player.pos, dx = x - p.x, dz = z - p.z;
    if (Math.hypot(dx, dz) < 1.5 && !g.fight) break;
    const input = g.fight ? idle : { ...idle, forward: 1, sprint: true, yaw: Math.atan2(p.x - x, p.z - z) };
    g.step(LOOP.step, input);
    for (const e of g.enemies.filter((e) => e.presence === 1 && e.state !== "dying")) { e.shield = 0; g.damageEnemy(e, 1000, "body", e.pos); }
    seen.push(...g.events.splice(0));
  }
  return seen;
};

test("The Dunes plays end-to-end: big approach dune, active CIWS fire, dual rings, single-entrance tower control room & Phalanx CIWS destroying 90% of 3x3 mirrors", () => {
  const g = new Game(DUNES, "mission", seeded(11));
  assert.ok(!g.isClosed("plant.entry"), "outer ring gate is open on approach");
  assert.ok(g.isClosed("plant.inner"), "second ring gate starts closed");
  assert.ok(g.isClosed("control.south"), "single control room entrance barrier starts closed until second ring is cleared");
  assert.equal(DUNES.gates.some((gt) => gt.id === "control.north"), false, "control room has only ONE entrance");

  const startY = g.player.pos.y;
  assert.ok(startY > 12 && g.player.pos.z >= 430, `spawns far south on a tall dune crest (${g.player.pos.z}, y=${startY.toFixed(2)})`);

  // Walk over the monumental approach sand dune toward the plant
  walkTo(g, 0, 175, 50);
  assert.ok(g.player.pos.y > 24, `crests the monumental approach sand dune (y=${g.player.pos.y.toFixed(2)})`);
  assert.equal(g.enemies.length, 0, "crossing the wild dunes is peaceful");

  // Approaching the facility triggers lighter units AND hostile bursts from the uncaptured CIWS tower
  const approachEvents = walkTo(g, 0, -18, 45);
  assert.equal(g.deck.id, "plantApproach");
  assert.ok(g.enemies.length + g.kills > 0, "lighter perimeter units engage on approach");
  const towerFire = [...approachEvents, ...run(g, 4, {}, { kill: false })];
  assert.ok(towerFire.some((e) => e.type === "aaFire"), "uncaptured tower fires bursts at the approaching player");

  // Enter Outer Security Ring (`mirrorField`) and clear it
  walkTo(g, 0, -76, 25);
  run(g, 40, {}, { until: () => g.cleared.has("mirrorField") });
  assert.ok(g.cleared.has("mirrorField"), "outer ring cleared");
  assert.ok(!g.isClosed("plant.inner"), "second ring gate opens");

  // Enter Second Security Ring (`innerRing`) with Stalkers leaping between dry desert hex pillars and clear it
  walkTo(g, 0, -114, 25);
  run(g, 40, {}, { until: () => g.cleared.has("innerRing") });
  assert.ok(g.cleared.has("innerRing"), "second ring cleared");
  assert.ok(!g.isClosed("control.south"), "single tower control room entrance opens after clearing second ring");

  // Walk inside the tower control room and take control of the Phalanx CIWS
  walkTo(g, 0, laserSite.at[2] + 0.5, 35);
  assert.ok(g.laser.near, "at the tower control room Phalanx CIWS console");
  run(g, laserSite.capture + 0.2, { use: true }, { until: () => g.laser.state === "captured" });
  assert.equal(g.laser.state, "captured");
  assert.equal(g.laser.controlling, true, "player enters elevated Phalanx CIWS turret view");
  assert.ok(g.isClosed("control.south"), "single control room barrier seals tightly while operating Phalanx CIWS");
  assert.ok(g.laser.barrierMax >= 1000, `strong barrier rewards accurate aiming (hp=${g.laser.barrierMax})`);
  assert.ok(g.laser.waveCooldown >= 6, `opening breather before Wave 1 arrives (${g.laser.waveCooldown.toFixed(1)}s)`);

  // Shred 90% of the 3x3 heliostat mirrors with rapid Phalanx CIWS 20mm tracer fire!
  const mirrors = DUNES.objects.filter((p) => p.object.file.id === "heliostat");
  const v = g.laser.vantage;
  let brokenEvents = 0;
  for (const m of mirrors) {
    if (g.laser.destroyed >= g.laser.required) break;
    if (g.laser.isBroken(m.name)) continue;
    const dx = m.at.x - v.x, dy = m.at.y + 4.1 - v.y, dz = m.at.z - v.z;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    // In short bursts, so that the gun stays cool.
    if (g.laser.heat > 0.6) run(g, 3);
    const seen = run(g, 0.9, { fire: true, yaw, pitch }, { until: () => g.laser.isBroken(m.name) || g.laser.destroyed >= g.laser.required });
    brokenEvents += seen.filter((e) => e.type === "mirrorBreak").length;
  }
  assert.ok(g.laser.destroyed >= g.laser.required, `destroyed ${g.laser.destroyed} / ${g.laser.required}`);
  assert.ok(brokenEvents >= g.laser.required, "emitted mirrorBreak events");
  run(g, 3);
  assert.equal(g.over, "won", "destroying 90% of the solar mirrors completes the mission");
});

test("Phalanx CIWS has wave cooldowns between cleared waves, strong barrier that regenerates when clear, and automatic breach/recharge loop", () => {
  const g = new Game(DUNES, "mission", seeded(7));
  g.cleared.add("mirrorField");
  g.cleared.add("innerRing");
  for (const gate of ["plant.inner", "control.south"]) (g as unknown as { setGate(id: string, closed: boolean): void }).setGate(gate, false);
  g.player.teleport({ x: 0, y: 0, z: laserSite.at[2] });
  run(g, 0.2, {}, { kill: false });
  run(g, laserSite.capture + 0.2, { use: true }, { kill: false, until: () => g.laser.state === "captured" });
  assert.equal(g.laser.controlling, true);
  assert.ok(g.isClosed("control.south"), "single control room barrier sealed");

  // Wait for Wave 1 to arrive after the opening cooldown
  run(g, 10, {}, { kill: false, until: () => g.enemiesLeft > 0 });
  assert.ok(g.enemiesLeft > 0, "Wave 1 spawned");

  // Verify the Phalanx CIWS melts enemies directly from the turret
  const target = g.place("trooper", { x: 0, y: 0, z: -130 });
  run(g, 0.6, {}, { kill: false });
  const v = g.laser.vantage;
  const dx = target.pos.x - v.x, dy = target.pos.y + 1.1 - v.y, dz = target.pos.z - v.z;
  const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
  run(g, 2.0, { fire: true, yaw, pitch }, { kill: false, until: () => target.hp <= 0 || !g.enemies.includes(target) });
  assert.ok(!g.enemies.includes(target) || target.state === "dying", "Phalanx CIWS 20mm tracer fire kills enemies");

  // Clearing all enemies of Wave 1 starts a calm cooldown before Wave 2 arrives!
  run(g, 2, {}, { kill: true, until: () => g.enemiesLeft === 0 && g.laser.waveCooldown > 0 });
  assert.equal(g.enemiesLeft, 0);
  assert.ok(g.laser.waveCooldown >= laserSite.every - 2, `wave cooldown started after clearing wave (${g.laser.waveCooldown.toFixed(1)}s)`);
  run(g, 6, {}, { kill: false });
  assert.equal(g.enemiesLeft, 0, "no enemies spawn during the wave cooldown breather");

  // Verify barrier durability: even when attacked right outside the single entrance, barrier drains fairly & automatically ejects only at 0 HP
  g.laser.barrierHp = 55;
  for (const [x, z] of [[-12, -148], [12, -148], [0, -146], [-8, -148], [8, -148]]) g.place("trooper", { x, y: 0, z });
  const breakSeen = run(g, 8, {}, { kill: false, until: () => g.laser.barrierDown > 0 });
  assert.ok(breakSeen.some((e) => e.type === "barrierBreak"), "barrier breaks automatically when depleted");
  assert.equal(g.laser.controlling, false, "player is automatically ejected to fight by hand when barrier breaks");
  assert.ok(!g.isClosed("control.south"), "single control room barrier opens on breach");

  // Recharges cleanly once countdown finishes — even if an enemy walked INSIDE the control room while the barrier was down, re-sealing evicts it outside and protects the player!
  const intruder = g.place("trooper", { x: 0, y: 0, z: -162 });
  const readySeen = run(g, (laserSite.barrierRecharge ?? 12) + 0.5, {}, { kill: false, until: () => g.laser.barrierDown === 0 });
  assert.ok(readySeen.some((e) => e.type === "barrierReady"), "emits barrierReady once recharged");
  assert.equal(g.laser.barrierHp, g.laser.barrierMax);
  // Put intruder right next to player inside control room just before re-entering
  intruder.teleport({ x: 2, y: 0, z: -163 });
  run(g, 0.1, { use: true }, { kill: false });
  assert.equal(g.laser.controlling, true, "re-entering Phalanx CIWS seals barrier again");
  assert.ok(g.isClosed("control.south"));
  assert.ok(Math.hypot(intruder.pos.x - v.x, intruder.pos.z - v.z) >= 22, `intruder evicted outside control room when barrier re-activated (dist=${Math.hypot(intruder.pos.x - v.x, intruder.pos.z - v.z).toFixed(1)}m)`);
  const hpBefore = g.health, shBefore = g.shield;
  g.hurtPlayer(30, { x: 0, y: 1, z: -140 });
  assert.deepEqual([g.health, g.shield], [hpBefore, shBefore], "player takes zero direct damage while sealed behind intact barrier");

  // Shattering a mirror spawns persistent tumbling shards that settle on the desert floor!
  const sampleMirror = DUNES.objects.find((p) => p.object.file.id === "heliostat")!;
  const mdx = sampleMirror.at.x - v.x, mdy = sampleMirror.at.y + 4.1 - v.y, mdz = sampleMirror.at.z - v.z;
  run(g, 0.9, { fire: true, yaw: Math.atan2(-mdx, -mdz), pitch: Math.atan2(mdy, Math.hypot(mdx, mdz)) }, { kill: false, until: () => g.laser.isBroken(sampleMirror.name) });
  assert.ok(g.laser.shards.length >= 8, `shattered mirror produced physical shards (${g.laser.shards.length})`);
  run(g, 4.5, {}, { kill: false });
  assert.ok(g.laser.shards.some((s) => s.resting && s.pos.y < 1.0), "mirror shards tumble down and remain resting on the desert floor");
});

test("leaving the desert playArea starts a return countdown and kills with default death animation if ignored", () => {
  const g = new Game(DUNES, "mission", seeded(5));
  const area = DUNES.playArea!;
  g.player.pos.x = area.x1 - 1;
  g.player.pos.z = 200;
  g.player.pos.y = terrainHeight(DUNES.terrain!, g.player.pos.x, g.player.pos.z);

  const outside = run(g, 1.2, { forward: 1, sprint: true, yaw: -Math.PI / 2 }, { kill: false, heal: false });
  assert.ok(g.player.pos.x > area.x1, "player crossed playArea edge");
  assert.ok(g.outOfBounds > 0 && g.outOfBounds < area.countdown, "return countdown is active");
  assert.ok(outside.some((e) => e.type === "outOfBounds"), "emits outOfBounds warning event");
  assert.equal(g.deaths, 0);

  run(g, 1.8, { forward: 1, sprint: true, yaw: Math.PI / 2 }, { kill: false, heal: false });
  assert.ok(g.player.pos.x < area.x1, "player returned inside playArea");
  assert.equal(g.outOfBounds, 0, "countdown resets on returning to playArea");

  g.player.pos.x = area.x1 + 10;
  g.player.pos.y = terrainHeight(DUNES.terrain!, g.player.pos.x, g.player.pos.z);
  const fatal = run(g, area.countdown + 0.5, {}, { kill: false, heal: false, until: () => g.deaths > 0 });
  assert.equal(g.deaths, 1, "countdown expiry kills the player");
  assert.ok(g.down > 0, "uses default death/respawn animation");
  assert.equal(g.outOfBounds, 0, "outOfBounds clears after death");
  assert.ok(fatal.some((e) => e.type === "lost"), "emits standard death event");
});

test("wild sand dunes sound like sand, the hexagonal tower court sounds like stone, and desert ambience & serene music follow the map", () => {
  assert.equal(surfaceAt({ x: -52, y: DUNES.spawn.y, z: 440 }, DUNES), "Sand");
  assert.equal(surfaceAt({ x: 30, y: terrainHeight(DUNES.terrain!, 30, 120), z: 120 }, DUNES), "Sand");
  assert.equal(surfaceAt({ x: -30, y: 0, z: -90 }, DUNES), "Sand");
  assert.equal(surfaceAt({ x: 0, y: 0.01, z: -172 }, DUNES), "Stone");

  const kept: string[] = [], played: string[] = [], moods: string[] = [];
  const mixer = { play: (id: string) => played.push(id), keep: (id: string) => kept.push(id), cut() {}, listen() {}, setRoom() {} } as unknown as Mixer;
  const sound = new Sound(mixer);
  sound.music.follow = (mood) => { moods.push(mood); };
  sound.update({ player: { pos: { x: -42, y: DUNES.spawn.y, z: 270 }, vel: { x: 0, y: 0, z: 0 }, grounded: true }, health: 100, enemies: [], map: DUNES }, 0, 0.016);
  assert.ok(kept.includes("desertLoop"));
  assert.equal(moods.at(-1), "desert");
  sound.play({ type: "step", sprint: false });
  sound.play({ type: "step", sprint: true });
  sound.play({ type: "land", speed: 6 });
  assert.deepEqual(played, ["stepSand", "sprintSand", "landSand"]);
});

test("each desert area can be crossed by walkers, has clear spawns, and uses zero spiders or lurkers", () => {
  const walls = [...DUNES.blocks.filter((b) => b.solid), ...DUNES.gates].map(toBox);
  for (const { id, bounds, ground, perches, air, waves = [], pressure } of DUNES.areas) {
    // Verify ZERO spiders (rusher) and ZERO lurkers anywhere on Dunes!
    for (const w of [...waves, ...(pressure?.backups ?? [])]) {
      assert.equal(w.rusher ?? 0, 0, `${id} has zero spider (rusher) enemies`);
      assert.equal(w.lurker ?? 0, 0, `${id} has zero lurker enemies`);
    }
    const field = new FlowField(walls, bounds, 0.95);
    const target = id === "solarTower" ? { x: 0, y: 0, z: -130 } : DUNES.checkpoints.find((c) => c.id === id)!;
    field.aim(target);
    const clear = (kind: EnemyKind, x: number, y: number, z: number) =>
      assert.equal(new Enemy(kind, walls, { x, y, z }, Math.random).overlaps(), false, `${kind} in ${id} at ${x}, ${z}`);
    for (const [x, z] of ground) {
      clear("brute", x, bounds.top, z);
      assert.ok(field.direction(x, z), `route in ${id} from ${x}, ${z}`);
    }
    for (const p of perches) clear("sniper", ...p);
    for (const p of air) clear("drone", ...p);
  }
  for (const { at, kind = "drone" } of DUNES.climbDrones) {
    assert.ok(kind !== "rusher" && kind !== "lurker", `approach patrol has no spiders or lurkers (${kind})`);
    for (const [x, y, z] of at) assert.equal(new Enemy(kind, walls, { x, y, z }, Math.random).overlaps(), false, `${kind} at ${x}, ${z}`);
  }
});

test("desert facility is optimized, has zero green accents, dry desert hex pillars, single-entrance tower hub, Phalanx CIWS, and walk-under 3x3 mirrors", () => {
  const solidCount = DUNES.blocks.filter((b) => b.solid).length;
  assert.ok(solidCount < 1200, `collision boxes optimized for high framerate (${solidCount} solids)`);

  const core = DUNES.objects.find((p) => p.object.file.id === "solarTower")!;
  const tx = core.at.x, tz = core.at.z;

  // Phalanx CIWS vantage sits cleanly above the radome so 360° aim view is completely unobstructed
  assert.ok(laserSite.vantage[1] >= 58, `CIWS camera vantage clears the radome (${laserSite.vantage[1]}m)`);
  // Phalanx CIWS parts present on solarTower (white radome, FLIR pod, 6-barrel Vulcan cluster, ammo drum)
  const towerPartIds = new Set(core.object.file.parts.map((p) => p.id));
  for (const id of ["ciws-radome-cyl", "ciws-radome-top", "ciws-flir-pod", "ciws-drum", "ciws-b0", "ciws-b5", "ciws-clamp"]) {
    assert.ok(towerPartIds.has(id), `Phalanx CIWS part ${id} present on tower`);
  }

  // Zero green accents on any desert facility object and dry desertBasalt pillars with no moss
  assert.equal(DUNES.objects.filter((o) => o.object.file.id === "basalt").length, 0, "no mossy green basalt pillars in the desert");
  const desertPillars = DUNES.objects.filter((o) => o.object.file.id === "desertBasalt" && Math.hypot(o.at.x - tx, o.at.z - tz) < 70);
  assert.ok(desertPillars.length >= 8, `multiple dry hexagonal desert pillars in second ring (${desertPillars.length})`);
  const facilityIds = new Set(["desertBasalt", "heliostat", "solarTower", "hexWing", "hexPortal", "hexCanopy", "solarFence", "solarPod"]);
  for (const p of DUNES.objects) {
    if (!facilityIds.has(p.object.file.id)) continue;
    for (const part of p.object.file.parts) {
      assert.notEqual(part.tone, "green", `${p.object.file.id}.${part.id} has no green accent`);
      assert.notEqual(part.tone, "leafB", `${p.object.file.id}.${part.id} has no green moss`);
    }
  }

  // Single-entrance hexagonal tower base: 5 solid wings + 1 South portal
  assert.equal(DUNES.objects.filter((p) => p.object.file.id === "hexWing").length, 5, "5 solid wings enclose the tower control room");
  assert.equal(DUNES.objects.filter((p) => p.object.file.id === "hexPortal").length, 1, "exactly 1 entrance portal into the tower control room");

  // 3x3 walk-under heliostat mirrors
  const mirrors = DUNES.objects.filter((p) => p.object.file.id === "heliostat");
  assert.ok(mirrors.length >= 80, `many mirrors encircle the tower (${mirrors.length})`);
  const sample = mirrors[0];
  assert.equal(sample.object.file.parts.filter((p) => p.id.startsWith("pane-")).length, 9, "each heliostat mirror is split into 3x3 small mirrors");
  const g = new Game(DUNES, "explore");
  assert.equal(g.player.overlaps({ x: sample.at.x + 1.5, y: 0, z: sample.at.z }), false, "player walks unobstructed under heliostat mirror");
});
