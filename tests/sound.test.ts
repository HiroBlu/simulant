import assert from "node:assert/strict";
import { test } from "node:test";
import { Sound, surfaceAt, type Soundscape } from "../src/audio.ts";
import { SURFACES } from "../src/surfaces.ts";
import { SPIRE } from "../src/map.ts";
import { BANK, SOUND_IDS, ingredients, type SoundId } from "../src/sound/bank.ts";
import { readFileSync } from "node:fs";
import type { Mixer, PlayOptions } from "../src/sound/mixer.ts";
import { loudness, render } from "../src/sound/synth.ts";

test("every take of every sound is clean and as loud as its recipe asks", () => {
  for (const id of SOUND_IDS) {
    const { takes = 1 } = BANK[id];
    for (let n = 0; n < takes; n++) {
      const [recipe, random] = ingredients(id, n), sides = render(recipe, random);
      const s = sides.reduce((a, b) => (loudness(a) >= loudness(b) ? a : b));
      let peak = 0, sum = 0;
      for (const v of s) { peak = Math.max(peak, Math.abs(v)); sum += v; }
      assert.ok(Number.isFinite(sum), `${id} has broken samples`);
      assert.ok(peak < 0.95, `${id} clips at ${peak}`);
      assert.ok(Math.abs(loudness(s) - recipe.level) < 1, `${id} is ${loudness(s)} dB, wanted ${recipe.level}`);
      assert.ok(Math.abs(sum / s.length) < 0.004, `${id} is off centre`);
      if (!recipe.loop) assert.ok(Math.abs(s[0]) < 0.12 && Math.abs(s[s.length - 1]) < 0.001, `${id} starts or ends with a pop`);
    }
  }
});

test("repeating sounds have no click where they join", () => {
  for (const id of SOUND_IDS) {
    const recipe = BANK[id];
    if (!recipe.loop) continue;
    for (const s of render(...ingredients(id, 0))) {
    const n = s.length;
    let biggest = 0;
    for (let i = 1; i < n; i++) biggest = Math.max(biggest, Math.abs(s[i] - s[i - 1]));
    assert.ok(Math.abs(s[0] - s[n - 1]) <= biggest, `${id} jumps at the seam`);
    }
  }
});

test("game events reach the right sounds", () => {
  const heard: [SoundId, PlayOptions][] = [], kept: SoundId[] = [];
  const mixer = { play: (id: SoundId, o = {}) => heard.push([id, o]), keep: (id: SoundId) => kept.push(id), cut() {}, listen() {}, setRoom() {} } as unknown as Mixer;
  const sound = new Sound(mixer);
  const says = (e: Parameters<Sound["play"]>[0]) => { heard.length = 0; sound.play(e); return heard.map(([id]) => id).join(" "); };
  assert.equal(says({ type: "airJump" }), "doubleJump");
  assert.equal(says({ type: "shot", weapon: "hauteclere" }), "hauteclere");
  assert.equal(says({ type: "shot", weapon: 1 }), "durendal");
  assert.equal(says({ type: "shot", weapon: "colada", left: 0.1 }), "colada lowAmmo");
  assert.equal(says({ type: "reloadStep", weapon: "durendal", step: "shell" }), "durendal_shell");
  assert.equal(says({ type: "reloadStep", weapon: "new gun", step: "open" }), "reload");
  assert.equal(says({ type: "land", speed: 1 }), "");
  assert.equal(says({ type: "land", speed: 20 }), "landHard landGrass");
  assert.equal(says({ type: "something new" }), "");
  assert.equal(says({ type: "shieldHit" }) + says({ type: "hurt", health: 0 }), "shieldHurt", "the shield stopped all of it");
  assert.equal(says({ type: "shieldBreak" }) + " " + says({ type: "hurt", health: 4 }), "shieldGone hurt");
  const at = { x: 0, y: 0, z: 0 };
  const world = {
    player: { pos: at, vel: { x: 15, y: 0, z: 0 }, grounded: true, sliding: 0.1 }, health: 20,
    enemies: [{ kind: "brute", pos: at, presence: 1, shield: 0, stride: 0, cloaked: 0, def: { attack: { windup: 0.6 } } }],
  };
  sound.update(world, 0, 0.016);
  assert.deepEqual(kept, ["fieldLoop", "windLoop", "slideLoopGrass", "lowHealthLoop"]);
  const hover = (gliding: boolean) => { kept.length = 0; sound.update({ ...world, player: { ...world.player, gliding } }, 0, 0.1); return kept.includes("glideLoop"); };
  assert.deepEqual([hover(false), hover(true), hover(false), hover(false)], [false, true, true, false], "the jet engine winds down after a hover");
  assert.equal(says({ type: "launch", at, heavy: false }), "heavyShot");
  assert.equal(says({ type: "launch", at, heavy: true }), "heavyShot");
  assert.equal(says({ type: "lob", at }), "heavyLob");
  assert.equal(says({ type: "slash", at }), "smash");
  assert.equal(says({ type: "molt", at }), "enrage tentacleBurst");
  assert.equal(says({ type: "lob", kind: "trooper", at }), "trooperLob");
  assert.equal(says({ type: "dash" }) + " " + says({ type: "dash", kind: "brute", at }), "dash shieldRush");
  assert.equal(says({ type: "stunBurst", at }), "stunBurst");
  assert.equal(says({ type: "pulseAim", at, time: 1.1 }) + " " + says({ type: "pulse", at }), "pulseCharge stunPulse");
  assert.equal(says({ type: "launch", kind: "torus", at, heavy: true }) + " " + says({ type: "launch", kind: "torus", at, heavy: false }), "bossShot bossSpray");
  assert.equal(says({ type: "launch", at, weapon: "needles" }), "needleShot");
  assert.equal(says({ type: "windup", kind: "torus", at, weapon: "rail", time: 1 }), "sniperAim");
  assert.equal(heard[0][1].last, 1);
  assert.equal(says({ type: "ammoDrop", at, slot: "heavy" }), "dropHeavy");
  assert.equal(says({ type: "pickup", slot: "secondary" }), "pickSecondary");
  assert.equal(says({ type: "throw", what: "melee" }), "armOpen armCharge");
  assert.equal(says({ type: "armBlast", at }), "armBlast armClose");
  for (const [kind, weapon, ids] of [["sniper", "blade", "stalkerBladeAim stalkerBlade stalkerBladeHit"], ["brute", "smash", "smashAim smash smashHit"], ["giant", "smash", "smashAim smash smashHit"]])
    assert.equal([says({ type: "windup", kind, at, weapon, time: 0.5 }), says({ type: "slash", kind, at, weapon }), says({ type: "meleeHit", kind, at })].join(" "), ids);
  assert.equal(says({ type: "smash", kind: "giant", at }), "smashGround");
  assert.equal(says({ type: "slash", kind: "trooper", at, weapon: "blade" }), "slash");
  assert.equal(says({ type: "cycle", weapon: "hauteclere" }), "hauteclere_cool");
  assert.equal(says({ type: "cycle", weapon: "durendal" }), "durendal_rack");
  assert.equal(says({ type: "cycle", weapon: "gaebolg" }), "hauteclere_rack", "it borrows a reload, not the cooling coils");
  assert.equal(says({ type: "reloadStep", weapon: "gungnir", step: "magIn" }), "colada_magIn");
  assert.ok(heard[0][1].rate! < 1, "a heavier gun handles lower");
  assert.equal(says({ type: "charge", weapon: "hauteclere", time: 0.3 }), "hauteclere_charge");
  assert.equal(says({ type: "teleport", at, kind: "trooper", time: 1.2 }), "teleport");
  assert.equal(says({ type: "teleport", at, kind: "torus", time: 2.4 }), "teleportBig");
  assert.equal(says({ type: "awake", at, kind: "sniper" }), "awakeStalker");
  assert.equal(says({ type: "awake", at, kind: "torus" }), "", "the boss has its own arrival");
  assert.equal(says({ type: "hexUp", at, kind: "torus" }), "hexUpSentry");
  assert.equal(says({ type: "hexUp", at, kind: "brute" }), "hexUp");
  assert.equal(says({ type: "slash", at, kind: "rusher", weapon: "blade" }), "spiderStrike");
  let pieces = "";
  for (let i = 0; i < 12; i++) pieces += says({ type: "debris", at, kind: "trooper", size: "small", speed: 5 }) ? "x" : "";
  assert.equal(pieces, "xxxx", "a heap of small pieces is thinned out");
  assert.equal(says({ type: "grenadeLand", at, time: 2 }), "grenadeCharge");
  assert.equal(says({ type: "slash", at, weapon: "blade" }), "smash");
  assert.equal(says({ type: "shot", weapon: "failnot" }), "failnot");
  heard.length = 0;
  const box = { slot: "heavy", pos: at, landed: false };
  sound.update({ ...world, drops: { list: [box] } }, 0, 0);
  assert.equal(says({ type: "ammoDrop", at, slot: "heavy" }), "", "a box is heard when it lands");
  box.landed = true;
  for (let i = 0; i < 2; i++) sound.update({ ...world, drops: { list: [box] } }, 0, 0);
  assert.equal(heard.filter(([id]) => id === "dropHeavy").length, 1);
  assert.equal(says({ type: "reloadStep", weapon: "brionac", step: "magIn" }), "brionac_magIn");
  heard.length = 0;
  const runner = { ...world.enemies[0], kind: "trooper", charging: true };
  for (runner.stride of [0, 0.7, 1.4, 2.8]) sound.update({ ...world, enemies: [runner] }, 0, 0);
  assert.equal(heard.filter(([id]) => id === "chargeStep").length, 2);
  assert.equal(says({ type: "land", at, kind: "sniper" }), "stalkerLand");
  const shell = { to: at, time: 0.6, flight: 1.4 };
  for (let i = 0; i < 3; i++) sound.update({ ...world, mortars: [shell], enemies: [{ ...world.enemies[0], lobbing: 0 }] }, 0, 0.016);
  assert.equal(heard.filter(([id]) => id === "shellFall").length, 1);
  assert.equal(says({ type: "shock", what: "melee", at }), "shockSmall");
  assert.equal(says({ type: "stunned", kind: "trooper", at }), "stunned");
});

test("the place, the machines and the score follow the player", () => {
  const kept = new Map<string, PlayOptions>(), asked: string[] = [];
  const mixer = { play() {}, keep: (id: SoundId, o = {}, name = id) => kept.set(name, o), cut() {}, listen() {}, setRoom() {} } as unknown as Mixer;
  const sound = new Sound(mixer);
  sound.music.follow = (mood, heat) => { asked.push(heat ? `${mood} ${heat.toFixed(2)}` : mood); };
  const machine = { id: "wheel", x: 0, y: 0, z: 0, reach: 5, speed: 20, hum: "large" };
  const map = { sound: { start: "field", below: { y: -6, scene: "under" }, after: "spire" } as Soundscape, checkpoints: [{ x: 0, y: 0, z: 0 }, { x: 0, y: -12, z: 0 }, { x: 0, y: 0, z: 0 }], machines: [machine, { ...machine, id: "silent", hum: "none" }] };
  const go = (y: number, z: number, more = {}) => {
    kept.clear();
    sound.update({ player: { pos: { x: 0, y, z }, vel: { x: 0, y: 0, z: 0 }, grounded: true }, health: 100, enemies: [], map, ...more }, 0, 0);
    return `${asked.at(-1)}: ${[...kept.keys()].join(" ")}`;
  };
  assert.equal(go(0, 200), "field: fieldLoop");
  assert.equal(go(-12, 200, { checkpoint: 1 }), "under: underLoop");
  assert.equal(go(-12, 200, { checkpoint: 1, fight: { wave: 0 } }), "fightUnder 0.35: underLoop");
  assert.equal(go(20, 200, { checkpoint: 2 }), "climb: spireLoop");
  assert.equal(go(50, 200, { checkpoint: 2, area: { scene: "summit", music: "boss", boss: {} }, boss: { phase: 1 } }), "boss 0.70: summitLoop");
  // Every other mission has fights, an end and a victory of its own.
  for (const start of ["desert", "reactor", "jungle"] as const) {
    const own = { map: { sound: { start } } }, last = { fight: { wave: 0 }, area: { bomb: { fuse: 80 } } }, loop = start === "jungle" ? "" : `${start}Loop`; // nothing blows in the jungle
    assert.equal(go(0, 0, { ...own, fight: { wave: 1 } }), `${start}Fight 0.70: ${loop}`);
    assert.equal(go(0, 0, { ...own, ...last, bomb: { state: "planted", left: 40 } }), `${start}Final 0.65: ${loop}`);
    assert.equal(go(0, 0, { ...own, fight: { wave: 0 }, area: { laser: {}, music: "boss" }, laser: { destroyed: 0, required: 9 } }), `${start}Final 0.30: ${loop}`);
    sound.play({ type: "won" });
    assert.equal(asked.at(-1), `${start}Won`);
  }
  assert.equal(go(0, 30), "field: fieldLoop machine wheel");
  const far = kept.get("machine wheel")!.near!;
  go(0, 10);
  assert.ok(kept.get("machine wheel")!.near! > far * 2, "a machine grows louder as you come closer");
});

test("the shield alarm beeps until the shield recharges", () => {
  const heard: string[] = [];
  const sound = new Sound({ play: (id: SoundId) => heard.push(id), keep() {}, cut() {}, listen() {}, setRoom() {} } as unknown as Mixer);
  const world = { player: { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, grounded: true }, health: 100, enemies: [] };
  const run = (shield: number, seconds: number, more = {}) => { heard.length = 0; for (let t = 0; t < seconds; t += 0.05) sound.update({ ...world, shield, ...more }, 0, 0.05); return heard.filter((id) => id.startsWith("shield")).join(" "); };
  assert.equal(run(50, 1), "");
  assert.equal(run(0, 1.8), "shieldAlarm shieldAlarm shieldAlarm shieldAlarm");
  assert.equal(run(5, 1), "shieldRise");
  assert.equal(run(0, 2, { down: 3 }), "");
  run(0, 0.2, { health: 10 });
  assert.equal(run(100, 0.5), "", "a regen orb fills the shield at once");
  assert.ok(!heard.includes("regen"), "and health too");
  run(100, 0.2, { health: 50 });
  run(100, 0.2, { health: 51 });
  assert.ok(heard.includes("regen"), "slow healing is heard");
});

test("the ground under the player is known on every floor of the map", () => {
  const on = (id: string) => { const p = SPIRE.platforms.find((p) => p.id === id)!; return surfaceAt({ x: (p.x0 + p.x1) / 2, y: p.top, z: (p.z0 + p.z1) / 2 }, SPIRE); };
  for (const p of SPIRE.platforms) assert.ok(on(p.id), `${p.id} has no surface`);
  assert.deepEqual(["field", "court", "A.1", "bridge.1", "porch", "crown"].map(on), ["Grass", "Stone", "Metal", "Metal", "Metal", "Glass"]);
  assert.equal(surfaceAt({ x: 0, y: 0, z: 212 }, SPIRE), "Stone", "the landing circle is bare");
});

test("test maps have no music, and missions do", () => {
  const mixer = { play() {}, keep() {}, cut() {}, listen() {}, setRoom() {} } as unknown as Mixer, sound = new Sound(mixer), at = { x: 0, y: 0, z: 0 };
  let quiet: boolean | null = null;
  sound.music.hush = (on) => { quiet = on; };
  for (const test of [true, false]) {
    sound.update({ player: { pos: at, vel: at, grounded: true }, health: 100, enemies: [], map: { ...SPIRE, test }, fight: { wave: 0 } } as never, 0, 0.02);
    assert.equal(quiet, test);
  }
});

test("every kind of ground has steps, landings and slides of its own", () => {
  const at = { x: 0, y: 1, z: 0 }, sounds = new Set<SoundId>();
  for (const steps of SURFACES) {
    let heard: SoundId[] = [];
    const mixer = { play: (id: SoundId) => heard.push(id), keep: (id: SoundId) => heard.push(id), cut() {}, listen() {}, setRoom() {} } as unknown as Mixer;
    const sound = new Sound(mixer), player = { pos: at, vel: { x: 9, y: 0, z: 0 }, grounded: true, sliding: 1 };
    // Thin and in the role of metal, so only its own word can tell. A bed of grass beside it doesn't count.
    const map = { blocks: [{ x: 0, y: 0.5, z: 0, w: 4, h: 1, d: 4, role: "mid", solid: true, steps }], grass: [{ x: 0, y: 1, z: 0, w: 9, d: 9 }] };
    sound.update({ player, health: 100, enemies: [], map } as never, 0, 0.02);
    const slide = heard.find((id) => id.startsWith("slideLoop"))!;
    heard = [];
    sound.play({ type: "step", sprint: false });
    sound.play({ type: "step", sprint: true });
    sound.play({ type: "land", speed: 8 });
    assert.equal(heard.length, 3, steps);
    for (const id of [slide, ...heard]) { assert.ok(id in BANK && !sounds.has(id), `${steps}: ${id}`); sounds.add(id); }
  }
});

test("every recording belongs to a sound and lies inside the file", () => {
  // 56 kbit/s, so 7000 bytes a second.
  const seconds = readFileSync(new URL("../src/sound/samples/reloads.mp3", import.meta.url)).length / 7000;
  let end = 0;
  const cuts = SOUND_IDS.flatMap((id) => (BANK[id].recorded ?? []).map(([at, long]) => ({ id, at, long }))).sort((a, b) => a.at - b.at);
  for (const { id, at, long } of cuts) { assert.ok(at >= end && long > 0.02 && at + long < seconds, `${id} is cut wrongly`); end = at + long; }
  for (const id of SOUND_IDS) if (BANK[id].group === "reloads") assert.ok(BANK[id].recorded, `${id} has no recording`);
});

test("the dome hums while it stands and thins out a volley", () => {
  let heard: SoundId[] = [], kept: SoundId[] = [];
  const mixer = { play: (id: SoundId) => heard.push(id), keep: (id: SoundId) => kept.push(id), cut() {}, listen() {}, setRoom() {} } as unknown as Mixer;
  const sound = new Sound(mixer), at = { x: 0, y: 0, z: 0 };
  const world = { player: { pos: at, vel: at, grounded: true }, health: 100, enemies: [] };
  const pass = (seconds: number) => { heard = []; for (let i = 0; i < seconds * 50; i++) { kept = []; sound.update(world, 0, 0.02); } return heard; };
  sound.play({ type: "ward", at, radius: 5, time: 10 });
  assert.deepEqual(heard, ["domeUp"]);
  pass(8);
  assert.ok(kept.includes("domeLoop"));
  sound.play({ type: "wardEnding", at });
  assert.deepEqual(heard.slice(-1), ["domeEnding"]);
  heard = [];
  for (let i = 0; i < 20; i++) sound.play({ type: "wardHit", at });
  assert.equal(heard.length, 4);
  sound.play({ type: "wardEnd", at });
  assert.equal(heard.at(-1), "domeDown");
  pass(0.1);
  assert.ok(!kept.includes("domeLoop"), "the hum stops");
  sound.play({ type: "ward", at, radius: 5, time: 10 });
  pass(12);
  assert.ok(!kept.includes("domeLoop"), "it stops by itself too");
});

test("Spiders and Lurkers are silent until they attack", () => {
  const heard: SoundId[] = [], kept = new Map<string, PlayOptions>();
  const mixer = { play: (id: SoundId) => { if (BANK[id].group !== "places") heard.push(id); }, keep: (id: SoundId, o = {}) => kept.set(id, o), cut() {}, listen() {}, setRoom() {} } as unknown as Mixer;
  const sound = new Sound(mixer), at = { x: 0, y: 0, z: 0 }, far = { x: 0, y: 0, z: 9 };
  const enemies = ["rusher", "lurker"].map((kind) => ({ kind, pos: { x: 3, y: 0, z: 0 }, presence: 1, shield: 0, stride: 0, cloaked: 0, charging: true, def: { attack: { windup: 0.7 } } }));
  const shots: { pos: typeof at; weapon: string }[] = [];
  const step = () => sound.update({ player: { pos: at, vel: at, grounded: true }, health: 100, enemies, shots }, 0, 0.02);
  // They run, climb, hide and show themselves for ten seconds, right beside the player.
  for (let i = 0; i < 500; i++) {
    for (const e of enemies) (e.stride += 0.12), (e.cloaked = i % 100 < 50 ? 1 : 0);
    step();
  }
  for (const kind of ["rusher", "lurker"])
    for (const type of ["awake", "charge", "leap", "windup", "dash", "dodge", "climb"]) sound.play({ type, kind, at, time: 0.7, weapon: kind === "lurker" ? "seeker" : "blade" });
  sound.play({ type: "land", kind: "rusher", at: far });
  assert.deepEqual(heard, []);
  assert.deepEqual([...kept.keys()], ["fieldLoop"]);
  sound.play({ type: "teleport", kind: "rusher", at, time: 1.6 });
  assert.equal(heard.length, 1, "only its arrival is heard");
  heard.length = 0;

  sound.play({ type: "land", kind: "rusher", at });
  sound.play({ type: "slash", kind: "rusher", at, weapon: "blade" });
  sound.play({ type: "playerStunned", time: 2 });
  sound.play({ type: "launch", kind: "lurker", at: far, weapon: "seeker" });
  assert.deepEqual(heard, ["spiderLand", "spiderStrike", "dazed", "seekerShot"]);
  shots.push({ pos: { x: 0, y: 0, z: 20 }, weapon: "seeker" });
  step();
  const rate = kept.get("seekerLoop")!.rate!;
  shots[0].pos.z = 4;
  step();
  assert.ok(kept.get("seekerLoop")!.rate! > rate, "a homing shot rises as it comes closer");
});
