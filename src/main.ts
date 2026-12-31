import { Feed } from "./feed.ts";
import "./style.css";
import { PLAYER_FILE } from "../content/index.ts";
import { ArmDisplay, LOW_HEALTH } from "./armDisplay.ts";
import { BulletView } from "./bulletView.ts";
import { BombView } from "./bombView.ts";
import { CombatView } from "./combatView.ts";
import { edgesOn, setEdges } from "./edges.ts";
import { Sound } from "./audio.ts";
import { ABILITIES, ABILITY_IDS, WARD } from "./abilities/index.ts";
import { Mixer } from "./sound/mixer.ts";
import reloads from "./sound/samples/reloads.mp3?inline";
import SoundWorker from "./sound/worker.ts?worker&inline";
import { ACTIONS, assign, fresh, label, parse, RESERVED, type Action } from "./bindings.ts";
import { DEFAULT_DIFFICULTY, DIFFICULTY, FIGHT, HEALTH, LOOP, PLAYER, SHIELD, type Difficulty } from "./config.ts";
import type { BombEvent } from "./bomb.ts";
import { Game, type GameEvent, type Mode } from "./game.ts";
import { Input } from "./input.ts";
import { MAPS, type GameMap } from "./map.ts";
import { DEFAULT_PALETTE, PALETTES, type Palette, type PaletteKey } from "./palettes.ts";
import { placeCamera, ReviveOrb, RevivePath } from "./revive.ts";
import { MapView } from "./scene.ts";
import { WeaponView } from "./weaponView.ts";
import { LoadoutScreen } from "./loadout.ts";
import { readLoadout, type Loadout } from "./weapons.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// Settings are a convenience only, so carry on if storage is blocked.
const store = {
  get(key: string) { try { return localStorage.getItem(`simulant.${key}`); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(`simulant.${key}`, value); } catch { /* blocked */ } },
};

/** Test maps and tools. They are only there when the game runs from its source, never in a published build. */
export interface Tools {
  loadout: Partial<Loadout>;
  watch(game: Game): void;
  /** After each frame of play, and how fast time runs. */
  update(game: Game): void;
  readonly speed: number;
}

function start(map: GameMap, tools?: Tools) {
  const canvas = $<HTMLCanvasElement>("view");
  const view = new MapView(canvas, map);
  const combat = new CombatView(view.scene);
  const bullets = new BulletView(view.scene);
  const gun = new WeaponView();
  const arm = new ArmDisplay();
  gun.armMount.add(arm.root);
  const orb = new ReviveOrb(view.scene);
  const bomb = new BombView(view.scene);
  let path: RevivePath | null = null;
  const mixer = new Mixer(true, () => new SoundWorker());
  void mixer.addRecordings(reloads);
  const sound = new Sound(mixer);
  const input = new Input(canvas);
  const first: Mode = map.test ? "explore" : "mission";
  let game = new Game(map);
  let previous = { ...game.player.pos };
  let started = false;
  combat.reset();
  input.yaw = map.spawn.yaw;

  // Choose weapons before every new run.
  const setup = new LoadoutScreen({ ...readLoadout(store.get("loadout")), ...tools?.loadout });
  let nextMode = first;
  const choose = (mode: Mode) => {
    nextMode = mode;
    $("menu").hidden = true;
    setup.open();
  };
  setup.onSound = (id) => sound.ui(id);
  setup.onBack = () => { $("menu").hidden = false; };
  setup.onDeploy = (loadout) => {
    store.set("loadout", JSON.stringify(loadout));
    setup.close();
    $("menu").hidden = false; // hidden again as soon as the mouse is captured
    newRun(nextMode);
    enter();
  };

  // ---------- Settings ----------
  // With one map there is nothing to choose.
  const mapSelect = $<HTMLSelectElement>("map");
  mapSelect.append(...Object.entries(MAPS).map(([id, m]) => new Option(m.name, id)));
  const listed = Object.values<GameMap>(MAPS).includes(map);
  if (!listed) mapSelect.append(new Option(map.name, map.id));
  mapSelect.value = map.id ?? "";
  $("mapChoice").hidden = mapSelect.options.length < 2;
  $("mapNote").textContent = $("mapAbout").textContent = map.about ?? "";
  mapSelect.addEventListener("change", () => {
    store.set("map", mapSelect.value);
    // A test map in the address would win over this.
    location.search = "";
    location.reload();
  });
  const paletteSelect = $<HTMLSelectElement>("palette");
  for (const [key, p] of Object.entries(PALETTES)) paletteSelect.add(new Option(p.label, key));
  const setPalette = (key: PaletteKey) => {
    const p: Palette = PALETTES[key];
    view.applyPalette(p);
    combat.applyPalette(p);
    gun.applyPalette(p);
    arm.applyPalette(p);
    orb.applyPalette(p);
    bomb.applyPalette(p);
    setup.applyPalette(p);
    for (const name of ["ink", "mint", "accent", "core", "hudText", "plate", "threatPeak"] as const) document.documentElement.style.setProperty(`--${name}`, p[name]);
    paletteSelect.value = key;
  };
  const savedPalette = store.get("palette");
  setPalette(savedPalette && savedPalette in PALETTES ? (savedPalette as PaletteKey) : DEFAULT_PALETTE);
  paletteSelect.addEventListener("change", () => {
    setPalette(paletteSelect.value as PaletteKey);
    store.set("palette", paletteSelect.value);
  });

  const difficulty = $<HTMLSelectElement>("difficulty");
  difficulty.append(...Object.entries(DIFFICULTY).map(([key, d]) => new Option(d.name, key)));
  const savedDifficulty = store.get("difficulty");
  difficulty.value = savedDifficulty && savedDifficulty in DIFFICULTY ? savedDifficulty : DEFAULT_DIFFICULTY;
  game.difficulty = difficulty.value as Difficulty;
  difficulty.addEventListener("change", () => {
    game.difficulty = difficulty.value as Difficulty;
    store.set("difficulty", difficulty.value);
  });

  const slider = (id: string, fallback: number, apply: (v: number) => string) => {
    const el = $<HTMLInputElement>(id);
    const set = (v: number) => {
      el.value = String(v);
      $(`${id}Value`).textContent = apply(v);
    };
    const saved = store.get(id), v = saved === null ? fallback : Number(saved);
    set(Number.isFinite(v) ? Math.min(Number(el.max), Math.max(Number(el.min), v)) : fallback);
    el.addEventListener("input", () => {
      set(Number(el.value));
      store.set(id, el.value);
    });
  };
  slider("sensitivity", 1, (v) => {
    input.sensitivity = v;
    return v.toFixed(2);
  });
  slider("volume", 0.6, (v) => {
    sound.setVolume(v);
    return `${Math.round(v * 100)}%`;
  });

  slider("music", 0.6, (v) => {
    sound.setMusicVolume(v);
    return `${Math.round(v * 100)}%`;
  });
  for (const kind of ["ambience", "movement", "weapons"] as const) slider(kind, 0.6, (v) => {
    sound.setChannel(kind, v);
    return `${Math.round(v * 100)}%`;
  });
  slider("fov", 94, (v) => {
    // The slider gives the angle across a 16:9 screen, as most games do.
    view.fov = (2 * Math.atan(Math.tan((v * Math.PI) / 360) * (9 / 16)) * 180) / Math.PI;
    return `${v}°`;
  });

  const edges = $<HTMLInputElement>("edges");
  edges.checked = edgesOn();
  edges.addEventListener("change", () => setEdges(edges.checked));

  // ---------- Key mapping ----------
  const settings = $<HTMLDialogElement>("settings");
  let listening: { action: Action; place: 0 | 1 } | null = null;
  input.bindings = parse(store.get("keys"));
  const note = (words = "Pick a box, then press a key or a mouse button. Backspace clears it.") => { $("bindNote").textContent = words; };
  const drawKeys = () => {
    const rows = (Object.keys(ACTIONS) as Action[]).map((action) => {
      const row = document.createElement("tr"), name = document.createElement("td");
      name.textContent = ACTIONS[action];
      row.append(name, ...([0, 1] as const).map((place) => {
        const cell = document.createElement("td"), button = document.createElement("button"), code = input.bindings[action][place];
        const active = listening?.action === action && listening.place === place;
        button.textContent = active ? "Press a key" : label(code);
        button.className = active ? "listening" : code ? "" : "empty";
        button.dataset.bind = `${action}${place}`;
        button.setAttribute("aria-label", `${ACTIONS[action]}, ${place ? "second key" : "key"}: ${label(code)}`);
        button.addEventListener("click", () => {
          listening = { action, place };
          note(`Press a key or mouse button for "${ACTIONS[action]}". Esc cancels.`);
          drawKeys();
        });
        cell.append(button);
        return cell;
      }));
      return row;
    });
    $("bindings").querySelector("tbody")!.replaceChildren(...rows);
    // The short list in the menu shows the keys in use.
    const b = input.bindings, key = (...actions: Action[]) => actions.map((a) => label(b[a][0] || b[a][1])).join(" ");
    const list: [string, string][] = [
      [key("forward", "left", "back", "right"), "Move"], [key("jump"), "Jump, twice in the air, hold to float"], [key("sprint"), "Sprint"],
      [key("dash"), "Dash"], [key("slide"), "Slide"], [key("fire"), "Fire"], [key("reload"), "Reload"], [key("aim"), "Aim"], ...(map.areas.some((a) => a.bomb) ? [[key("use"), "Plant the bomb"] as [string, string]] : []), ...ABILITY_IDS.map((id): [string, string] => [key(id), ABILITIES[id].name]), [key("primary", "secondary", "heavy"), "Weapons"], ["Esc", "Pause"],
    ];
    $("keys").replaceChildren(...list.flatMap(([k, what]) => {
      const dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = k;
      dd.textContent = what;
      return [dt, dd];
    }));
    $("dragFire").textContent = b.fire.filter((c) => c && !c.startsWith("Mouse")).map(label)[0] ?? "a key you set in the settings";
  };
  const bind = (code: string) => {
    if (!listening) return;
    const { action, place } = listening, clear = code === "Backspace" || code === "Delete";
    if (RESERVED.has(code) && code !== "Escape") {
      sound.ui("uiDeny");
      return note(`${label(code)} can't be used. Press something else, or Esc to cancel.`);
    }
    listening = null;
    if (code === "Escape") note();
    else {
      const lost = assign(input.bindings, action, place, clear ? "" : code);
      store.set("keys", JSON.stringify(input.bindings));
      sound.ui("uiBind");
      note(clear ? `Cleared a key for "${ACTIONS[action]}".` : `"${ACTIONS[action]}" is now ${label(code)}.${lost ? ` It no longer does "${ACTIONS[lost]}".` : ""}${code.startsWith("Control") ? " Careful: Ctrl with W closes the tab." : ""}`);
    }
    drawKeys();
    settings.querySelector<HTMLElement>(`[data-bind="${action}${place}"]`)?.focus();
  };
  addEventListener("keydown", (e) => {
    if (!listening) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) bind(e.code);
  }, true);
  // Catch the whole click, so the button that was just bound does nothing else.
  let swallow = false;
  addEventListener("mousedown", (e) => {
    swallow = false;
    if (!listening) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    swallow = true;
    bind(`Mouse${e.button}`);
  }, true);
  for (const type of ["mouseup", "click", "auxclick", "contextmenu"]) {
    addEventListener(type, (e) => {
      const side = "button" in e && Number(e.button) > 2;
      if (!swallow && !(side && settings.open)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type !== "mouseup") swallow = false;
    }, true);
  }
  $("resetKeys").addEventListener("click", () => {
    input.bindings = fresh();
    listening = null;
    store.set("keys", JSON.stringify(input.bindings));
    note("All keys are back to normal.");
    drawKeys();
  });
  // One tab for each topic. The arrow keys move between them.
  const tabs = [...settings.querySelectorAll<HTMLButtonElement>("[role=tab]")];
  const openTab = (tab: HTMLButtonElement) => {
    listening = null;
    note();
    drawKeys();
    for (const t of tabs) {
      t.setAttribute("aria-selected", String(t === tab));
      t.tabIndex = t === tab ? 0 : -1;
      $(t.getAttribute("aria-controls")!).hidden = t !== tab;
    }
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => openTab(tab));
    tab.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const next = tabs[(i + step + tabs.length) % tabs.length];
      openTab(next);
      next.focus();
    });
  });
  openTab(tabs[0]);
  $("openSettings").addEventListener("click", () => {
    note();
    settings.showModal();
  });
  $("closeSettings").addEventListener("click", () => settings.close());
  settings.addEventListener("cancel", (e) => { if (listening) e.preventDefault(); });
  settings.addEventListener("close", () => {
    listening = null;
    drawKeys();
  });
  drawKeys();

  /** The words in the middle of the screen, and how many seconds they stay. */
  const message = { words: "", left: 0 };
  const say = (words: string, seconds = 2.2) => Object.assign(message, { words, left: seconds });

  // ---------- Menu ----------
  document.addEventListener("click", (e) => {
    const button = (e.target as Element).closest("button");
    if (!button) return;
    sound.start();
    // The setup screen makes its own sounds.
    if (!button.dataset.bind && !button.closest("#menu[hidden], .loadout, #loadout")) sound.ui(button.id === "closeSettings" ? "uiBack" : "uiClick");
  }, true);
  document.addEventListener("pointerover", (e) => {
    const button = (e.target as Element).closest?.("button");
    if (button && !button.contains(e.relatedTarget as Node | null)) sound.ui("uiHover");
  });
  const play = $<HTMLButtonElement>("play");
  const newRun = (mode: Mode) => {
    game = new Game(map, mode, Math.random, setup.loadout);
    game.difficulty = difficulty.value as Difficulty;
    tools?.watch(game);
    combat.reset();
    bullets.reset();
    bomb.reset();
    previous = { ...game.player.pos };
    input.yaw = map.spawn.yaw;
    input.pitch = 0;
    arm.reset();
    path = null;
    pending = eyeOffset = hurtGlow = freeze = 0;
    started = true;
    endTimer = 1.6;
    message.left = 0;
    if (map.goal && (mode === "mission" || map.test)) say(map.goal, 6);
  };
  const enter = () => {
    sound.start();
    void input.capture();
  };
  play.addEventListener("click", () => {
    if (!started || game.over) choose(first);
    else enter();
  });
  $("explore").addEventListener("click", () => {
    settings.close();
    choose("explore");
  });
  $("restart").addEventListener("click", () => {
    choose(first);
  });
  $("drag").addEventListener("click", () => {
    sound.start();
    input.playByDragging();
  });
  input.onLockRefused = () => { $("refused").hidden = false; };
  /** Each map has its own best score. */
  const bestKey = map.id === "spire" || !map.id ? "best" : `best.${map.id}`;
  const showMenu = () => {
    const over = game.over;
    play.textContent = over ? "Play again" : "Resume";
    $("restart").hidden = !!over;
    $("result").hidden = !over;
    if (!over) return;
    $("resultTitle").textContent = map.won ?? "You made it";
    const accuracy = game.arms.fired ? Math.round((game.arms.landed / game.arms.fired) * 100) : 0;
    const best = Math.max(Number(store.get(bestKey)) || 0, game.score);
    store.set(bestKey, String(best));
    $("resultStats").textContent = `Score ${game.score.toLocaleString("en")} (best ${best.toLocaleString("en")}). `
      + `${game.kills} ${game.kills === 1 ? "kill" : "kills"}, ${accuracy}% accuracy, ${game.deaths} ${game.deaths === 1 ? "death" : "deaths"}, ${clock(game.time)}, on ${DIFFICULTY[game.difficulty].name.toLowerCase()}.`;
  };
  input.onPlayingChange = (playing) => {
    $("menu").hidden = playing;
    $("hud").hidden = !playing;
    $("refused").hidden = true;
    if (playing) (document.activeElement as HTMLElement | null)?.blur();
    else if (!setup.isOpen) showMenu();
  };

  let debug = new URLSearchParams(location.search).has("debug");
  $("debug").hidden = !debug;
  // With ?debug in the address, browser tests can reach the running game.
  if (debug) Object.assign(window, { simulant: { input, get game() { return game; } } });
  addEventListener("keydown", (e) => {
    if (e.code === "Backquote") $("debug").hidden = !(debug = !debug);
  });

  // ---------- HUD ----------
  const text = (id: string, value: string) => {
    const el = $(id);
    if (el.textContent !== value) el.textContent = value;
  };
  $("scopeShield").style.stroke = PLAYER_FILE.display.shield.color;
  $("hud").style.setProperty("--crosshair", PLAYER_FILE.crosshair.color);
  $("hud").style.setProperty("--crosshairSize", String(PLAYER_FILE.crosshair.scale));
  $("phases").innerHTML = "<i></i>".repeat(2);
  const drawMessage = () => {
    const { boss } = game;
    // What to do here stays for as long as you can do it.
    if (game.bomb.planting) say("Planting the bomb", 0.1);
    else if (game.bomb.near) say(`Hold ${label(input.bindings.use[0] || input.bindings.use[1])} to plant the bomb`, 0.1);
    // The words stay in place while they fade.
    if (message.left > 0) text("message", message.words);
    $("message").classList.toggle("show", message.left > 0);
    $("boss").hidden = !boss;
    if (boss) {
      text("bossName", boss.def.name);
      $("bossHealth").style.transform = `scaleX(${Math.max(0, boss.hp / boss.def.hp)})`;
      $("shieldTrack").hidden = !boss.def.hex;
      $("bossShield").style.transform = `scaleX(${boss.def.hex ? boss.shield / boss.def.hex.hp : 0})`;
      $("boss").classList.toggle("safe", boss.invulnerable > 0);
    }
  };
  const armReading = () => ({
    health: game.health / HEALTH.max,
    shield: game.shield / SHIELD.max,
    // The two dashes, then grenade and melee.
    dashes: Array.from({ length: PLAYER.dashes }, (_, i) => i < game.player.dashesReady ? 1 : i === game.player.dashesReady ? game.player.dashProgress : 0),
    ready: Object.fromEntries(game.arms.gear.abilities.map((a) => [a.id, a.ready])),
    ultimate: { charge: game.charge, left: game.ward ? 1 - game.ward.time / WARD.time : 0 },
    daze: game.player.daze,
  });
  const drawHud = () => {
    drawMessage();
    // Everything about you is on your arm and your gun. A scope hides both, so its edge carries them too.
    const { arms } = game, { health, shield } = armReading();
    const { scope } = arms.now, scoped = !!scope && arms.aim > 0.9;
    $("scope").hidden = !scoped;
    if (scope) {
      const { style, classList } = $("scope");
      classList.toggle("rect", scope.shape === "rect");
      style.setProperty("--scopeWidth", `${scope.width}vw`);
      style.setProperty("--scopeHeight", `${scope.height}vh`);
      style.setProperty("--scopeShade", String(scope.opacity));
    }
    // The gun and its display are out of view behind the scope.
    if (scoped) text("scopeAmmo", arms.progress !== null ? "Reload" : `${arms.ammo[arms.slot].magazine} / ${arms.ammo[arms.slot].reserve}`);
    $("crosshair").style.opacity = String(scoped ? 0 : 1);
    $("scopeHealth").style.strokeDasharray = `${health * 100} 200`;
    $("scopeHealth").classList.toggle("low", health <= LOW_HEALTH);
    $("scopeAlarm").classList.toggle("alarm", arm.warning);
    $("scopeShield").style.strokeDasharray = `${shield * 100} 200`;
  };
  const flash = (id: string) => {
    const el = $(id);
    el.classList.remove("show");
    void el.offsetWidth; // restart the animation
    el.classList.add("show");
  };

  // ---------- Loop ----------
  let last = performance.now(), pending = 0, eyeOffset = 0, fps = 60;
  const feed = new Feed(view.renderer);
  let hurtGlow = 0, freeze = 0, endTimer = 1.6, lean = 0, rush = 0;

  const react = (e: GameEvent) => {
    combat.handle(e, gun.muzzle(view.camera));
    const p = game.player.pos;
    sound.play(e);
    if (e.type.startsWith("bomb")) bomb.handle(e as BombEvent);
    if (e.type === "shot") gun.fired(e.weapon);
    else if (e.type === "swap") gun.swapped();
    else if (e.type === "cycle") gun.cycled(e.weapon);
    else if (e.type === "hit") {
      $("hitmark").classList.toggle("core", e.zone === "head");
      flash("hitmark");
    } else if (e.type === "kill") freeze = 0.034; // two frames of hitstop
    else if (e.type === "hurt") {
      hurtGlow = Math.min(1, hurtGlow + (e.health > 0 ? 0.35 + e.health / 60 : 0.12));
      const angle = Math.atan2(e.from.x - p.x, e.from.z - p.z) - input.yaw;
      $("hurtFrom").style.transform = `rotate(${Math.PI - angle}rad)`;
      flash("hurtFrom");
    } else if (e.type === "fight") { if (!e.area.bomb) say(e.area.name); }
    else if (e.type === "backup") say("Backup incoming");
    else if (e.type === "boss") say(e.name);
    else if (e.type === "cleared" && game.goal) say(e.area.boss ? "Shields down" : "Area clear");
    else if (e.type === "won") { if (!map.areas.at(-1)?.bomb) say("Sentry destroyed"); }
    else if (e.type === "bombSite") say("Plant the bomb at the generator", 4);
    else if (e.type === "bombPlanted") say("Hold them off until it explodes", 3.5);
    else if (e.type === "bombTime") say(e.last ? "Get away from the generator" : `${e.left} seconds`, e.last ? 3.5 : 1.8);
    else if (e.type === "bombBlast") say("Generator destroyed", 4);
    else if (e.type === "lost") {
      say("You died");
      path = new RevivePath(p, input.yaw, game.home, game.walls);
    }
    else if (e.type === "risen") {
      path = null;
      gun.swapped(); // the gun comes up as if just drawn
    }
    else if (e.type === "fell") {
      hurtGlow = 0.8;
      eyeOffset = 0;
    } else if (e.type === "respawn") {
      arm.reset();
      input.yaw = e.yaw;
      input.pitch = hurtGlow = eyeOffset = 0;
    }
  };

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const elapsed = Math.max(0, (now - last) / 1000);
    const dt = Math.min(elapsed, LOOP.maxFrame);
    last = now;
    let moving = 0; // time the world advances this frame

    if (input.playing) {
      if (freeze > 0) freeze -= dt;
      else if (!game.over) {
        moving = dt;
        pending += dt * (tools?.speed ?? 1);
        while (pending >= LOOP.step) {
          previous = { ...game.player.pos };
          game.step(LOOP.step, input.read());
          // Put back on a platform: go there at once, without sliding through the air.
          if (Math.abs(game.player.pos.y - previous.y) > 1 || Math.abs(game.player.pos.x - previous.x) > 1) previous = { ...game.player.pos };
          if (game.player.stepped) {
            // Raise the feet at once but let the eyes follow smoothly.
            eyeOffset -= game.player.stepped;
            previous.y += game.player.stepped;
          }
          pending -= LOOP.step;
        }
      } else {
        moving = dt * 0.4;
        endTimer -= dt;
        if (endTimer <= 0) input.release();
      }
      tools?.update(game);
      if (!game.over) sound.update(game, input.yaw, moving);
      game.events.splice(0).forEach(react);
    }
    eyeOffset *= Math.exp(-14 * dt);
    hurtGlow *= Math.exp(-2.2 * dt);
    feed.update(game.down > 0 || game.over ? 0 : game.player.daze, moving);

    const t = Math.min(1, pending / LOOP.step), feet = game.player.pos;
    const mix = (a: number, b: number) => a + (b - a) * t;
    const revive = path?.at(game.down, FIGHT.respawn, game.rising, FIGHT.rise) ?? null;
    view.camera.position.set(
      mix(previous.x, feet.x),
      mix(previous.y, feet.y) + game.player.eye + eyeOffset,
      mix(previous.z, feet.z),
    );
    const p = game.player, across = p.vel.x * Math.cos(input.yaw) - p.vel.z * Math.sin(input.yaw);
    const settle = 1 - Math.exp(-10 * dt);
    // Lean into sideways dashes and slides, and widen the view with speed.
    lean += ((p.sliding !== null ? 0.05 : 0) - (p.dashing > 0 ? across * 0.0016 : 0) - lean) * settle;
    rush += ((p.dashing > 0 ? 1 : p.sliding !== null ? 0.6 : 0) - rush) * settle;
    const { arms } = game;
    input.zoom = 1 + (arms.now.zoom - 1) * arms.aim;
    view.setRush(rush, input.zoom);
    const quake = bomb.shake * 0.05, wave = now / 1000;
    view.camera.rotation.set(input.pitch + arms.kick.pitch + quake * Math.sin(wave * 71), input.yaw + arms.kick.yaw + quake * Math.sin(wave * 57 + 1), lean + quake * Math.sin(wave * 43 + 2));
    if (revive) placeCamera(view.camera, revive);
    view.camera.updateMatrixWorld();
    orb.update(revive, view.camera, now / 1000);
    // The gun is posed first, because your shots are drawn from its muzzle.
    if (input.playing && !revive) {
      const { vel, grounded, climbing } = game.player;
      arm.update(armReading(), moving);
      arm.slide(arms.now.look.armForward ? arms.aim : 0);
      gun.update(arms, moving || 0.001, input.yaw, input.pitch, { speed: Math.hypot(vel.x, vel.z), grounded, climb: climbing ? climbing.time / PLAYER.climbTime : 0, daze: game.player.daze });
    }
    combat.update(game, moving, now / 1000, view.camera, gun.muzzle(view.camera));
    bullets.update(arms.bullets.list, moving, gun.muzzle(view.camera), view.camera.position);
    bomb.update(game, moving, now / 1000, view.camera.position);
    view.update(game, moving);
    view.render(now / 1000, game.time - LOOP.step * (1 - t));
    const calls = view.renderer.info.render.calls;
    message.left -= moving;
    if (input.playing && !revive && (!arms.now.scope || arms.aim < 0.9)) gun.render(view.renderer);
    feed.render(view.renderer);

    $("veil").style.opacity = String(revive?.veil ?? 0);

    drawHud();
    $("crosshair").style.visibility = revive ? "hidden" : "";
    $("hurt").style.opacity = String(Math.min(1, hurtGlow + (game.health < 30 && !revive && input.playing ? 0.35 : 0)));
    if (debug) {
      if (elapsed > 0) fps += (1 / elapsed - fps) * 0.05;
      const { x, y, z } = feet;
      $("debug").textContent = `${fps.toFixed(0)} fps  x ${x.toFixed(2)}  y ${y.toFixed(2)}  z ${z.toFixed(2)}  `
        + `yaw ${input.yaw.toFixed(2)}  pitch ${input.pitch.toFixed(2)}  ${game.player.grounded ? "ground" : "air"}  `
        + `${calls} calls  enemies ${game.enemies.map((e) => `${e.kind}@${e.pos.x.toFixed(1)},${e.pos.y.toFixed(1)},${e.pos.z.toFixed(1)}`).join(" ")}`;
    }
  };
  requestAnimationFrame(frame);
}

function clock(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${(seconds % 60).toFixed(2).padStart(5, "0")}`;
}

/** The map picked in the menu, or the first one. */
function savedMap(): GameMap {
  const maps: Record<string, GameMap> = MAPS;
  return maps[store.get("map") ?? ""] ?? Object.values(maps)[0];
}

try {
  if (import.meta.env.DEV) {
    const { tools, chosenMap } = await import("./dev.ts");
    start(chosenMap() ?? savedMap(), tools);
  } else start(savedMap());
} catch (error) {
  console.error(error);
  $("menu").innerHTML = "<h1>SIMULANT</h1><p>The game could not start. It needs WebGL 2, so try a current browser with hardware acceleration turned on.</p>";
  if (import.meta.env.DEV) $("menu").lastElementChild!.textContent = String(error);
}
