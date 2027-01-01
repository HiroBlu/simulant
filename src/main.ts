import { Feed } from "./feed.ts";
import { PLAYER_FILE } from "../content/index.ts";
import { ArmDisplay, LOW_HEALTH } from "./armDisplay.ts";
import { BulletView } from "./bulletView.ts";
import { BombView } from "./bombView.ts";
import { LaserView } from "./laserView.ts";
import { PortView } from "./portView.ts";
import { RackView } from "./rackView.ts";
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
import { isNew, isUnlocked, markCompleted, nextMissionId, namesToReset, parseCompleted, parseOpened, pickMissionId, saveName } from "./campaign.ts";
import { MAPS, type GameMap } from "./map.ts";
import { DEFAULT_PALETTE, PALETTES, type Palette, type PaletteKey } from "./palettes.ts";
import { PREVIEWS } from "./previews.ts";
import { placeCamera, ReviveOrb, RevivePath } from "./revive.ts";
import { MapView } from "./scene.ts";
import { showTitle, skipTitleOnce, titleWanted } from "./title.ts";
import { WeaponView } from "./weaponView.ts";
import { LoadoutScreen } from "./loadout.ts";
import { showIntro, type Intro } from "./intro.ts";
import { drawOverview } from "./overview.ts";
import { readLoadout, type Loadout } from "./weapons.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** The test version, which the dev server has at /test/. A build is always the base game, and holds nothing of it. */
const TESTING = import.meta.env.DEV && location.pathname.startsWith("/test/");

// Settings are a convenience only, so carry on if storage is blocked. The test version shares them, but keeps its own progress and scores.
const keyOf = (key: string) => saveName(key, TESTING);
const store = {
  get(key: string) { try { return localStorage.getItem(keyOf(key)); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(keyOf(key), value); } catch { /* blocked */ } },
};
/** Every mission is open in the test version, until you switch that off. */
const readUnlockAll = () => (store.get("unlockAll") ?? (TESTING ? "1" : "0")) === "1";

/** The missions that are open to this player, also after the order changed. */
function readOpened(ids: readonly string[]): string[] {
  // Up to v0.3.1 the list was saved as "opened", and had the second mission in it for everyone with a save from v0.1. So that one is left alone.
  const opened = parseOpened(store.get("open"), ids, parseCompleted(store.get("completed"), ids));
  store.set("open", JSON.stringify(opened));
  return opened;
}

/** What only the test version has: test maps, exploring without enemies, and tools. */
export interface Tools {
  /** The test maps, by id. */
  maps: Record<string, GameMap>;
  /** Adds its own buttons to the menu. */
  menu(map: GameMap, explore: () => void): void;
  loadout: Partial<Loadout>;
  watch(game: Game, input: Input): void;
  /** After each frame of play, and how fast time runs. */
  update(game: Game): void;
  readonly speed: number;
}

const mixer = new Mixer(true, () => new SoundWorker());
void mixer.addRecordings(reloads);
const sound = new Sound(mixer);

/** With an `intro` on the screen, the run begins as soon as the player goes on from there, without the menu. */
function start(map: GameMap, tools?: Tools, intro?: Intro | null) {
  const canvas = $<HTMLCanvasElement>("view");
  const view = new MapView(canvas, map);
  const combat = new CombatView(view.scene);
  const bullets = new BulletView(view.scene);
  const gun = new WeaponView();
  const arm = new ArmDisplay();
  gun.armMount.add(arm.root);
  const orb = new ReviveOrb(view.scene);
  const bomb = new BombView(view.scene);
  const laser = new LaserView(view.scene);
  const racks = new RackView(view.scene, map);
  const ports = new PortView(view.scene, map);
  let path: RevivePath | null = null;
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
    void enter();
  };

  // ---------- Campaign & Settings ----------
  const campaignIds = Object.keys(MAPS);
  const readCompleted = () => parseCompleted(store.get("completed"), campaignIds);
  const listed = !!map.id && campaignIds.includes(map.id);
  const goToMap = (id: string) => {
    store.set("map", id);
    skipTitleOnce();
    if (tools) location.assign(`?map=${id}`);
    else location.reload();
  };
  /** A tile of the map view: a picture of the map, its name and where you stand with it. */
  const tile = (id: string, name: string, status: string, open: boolean) => {
    const li = document.createElement("li"), btn = document.createElement("button"), title = document.createElement("span"), state = document.createElement("span");
    const picture = PREVIEWS[id] ? Object.assign(new Image(), { src: PREVIEWS[id], alt: "" }) : Object.assign(document.createElement("span"), { className: "blank" });
    btn.type = "button";
    btn.className = "mission";
    btn.disabled = !open;
    btn.setAttribute("aria-current", String(id === map.id));
    title.className = "title";
    title.textContent = name;
    state.className = "state";
    state.textContent = status;
    btn.append(picture, title, state);
    btn.addEventListener("click", () => { if (id !== map.id) goToMap(id); });
    li.append(btn);
    return li;
  };
  const drawCampaign = () => {
    const completed = readCompleted(), unlockAll = readUnlockAll(), opened = readOpened(campaignIds);
    $("mapGoal").textContent = map.goal ?? "";
    const tiles = Object.entries<GameMap>(MAPS).map(([id, m]) => {
      const open = isUnlocked(id, campaignIds, completed, unlockAll, opened);
      return tile(id, m.name ?? id, completed.includes(id) ? "Completed" : open ? "Not completed" : "Locked", open);
    });
    for (const [id, m] of Object.entries(tools?.maps ?? {})) tiles.push(tile(id, m.name ?? id, "Test map", true));
    $("missions").replaceChildren(...tiles);
  };
  drawCampaign();

  const unlockAllBox = $<HTMLInputElement>("unlockAll");
  unlockAllBox.checked = readUnlockAll();
  unlockAllBox.addEventListener("change", () => {
    store.set("unlockAll", unlockAllBox.checked ? "1" : "0");
    $("progressNote").textContent = unlockAllBox.checked ? "All missions are unlocked." : "Missions unlock in story order.";
    drawCampaign();
  });
  $("resetProgress").addEventListener("click", () => {
    store.set("completed", "[]");
    store.set("open", "[]");
    store.set("unlockAll", "0");
    unlockAllBox.checked = false;
    $("progressNote").textContent = "Progress cleared. Scores, loadout and settings are still there.";
    drawCampaign();
  });
  // Deletes everything, so it asks once more. Any other click or closing the settings takes the question back.
  const fullReset = $<HTMLButtonElement>("fullReset");
  let sure = false;
  const ask = (on: boolean) => {
    if (sure === on) return;
    sure = on;
    fullReset.textContent = on ? "Yes, delete everything" : "Full reset";
    fullReset.classList.toggle("danger", on);
    $("progressNote").textContent = on ? "This deletes your progress, scores, loadout, keys and settings. The game then starts as new, with the intro." : "";
  };
  fullReset.addEventListener("click", () => {
    if (!sure) return ask(true);
    try { for (const name of namesToReset(Object.keys(localStorage), TESTING)) localStorage.removeItem(name); } catch { /* blocked */ }
    if (location.search || location.hash) location.replace(location.pathname); // such links skip the title and the intro
    else location.reload();
  });
  fullReset.addEventListener("blur", () => ask(false));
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
    laser.applyPalette(p);
    racks.applyPalette(p);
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
  const drawPaused = () => drawOverview($("paused"), input.bindings, game.loadout, (id) => setup.picture(id));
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
    const useLabel = map.areas.some((a) => a.laser) ? "Use the tower gun" : map.areas.some((a) => a.bomb?.kind === "meltdown") ? "Disable cooling" : "Plant the bomb";
    const list: [string, string][] = [
      [key("forward", "left", "back", "right"), "Move"], [key("jump"), "Jump, twice in the air, hold to float"], [key("sprint"), "Sprint"],
      [key("dash"), "Dash"], [key("slide"), "Slide"], [key("fire"), "Fire"], [key("reload"), "Reload"], [key("aim"), "Aim"], ...(map.areas.some((a) => a.bomb || a.laser) ? [[key("use"), useLabel] as [string, string]] : []), ...ABILITY_IDS.map((id): [string, string] => [key(id), ABILITIES[id].name]), [key("primary", "secondary", "heavy"), "Weapons"], ["Esc", "Pause"],
    ];
    $("keys").replaceChildren(...list.flatMap(([k, what]) => {
      const dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = k;
      dd.textContent = what;
      return [dt, dd];
    }));
    if (!$("paused").hidden) drawPaused();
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
    $("progressNote").textContent = "";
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
  const message = { words: "", left: 0, small: false };
  /** `small` is for numbers you keep an eye on while you aim: they stay at the top, out of the view. */
  const say = (words: string, seconds = 2.2, small = false) => Object.assign(message, { words, left: seconds, small });

  // ---------- Menu ----------
  document.addEventListener("click", (e) => {
    const button = (e.target as Element).closest("button");
    if (!button) return;
    // The setup screen makes its own sounds.
    if (!button.dataset.bind && !button.closest("#intro, #menu[hidden], .loadout, #loadout")) sound.ui(button.id === "closeSettings" || button.id === "backToMenu" ? "uiBack" : "uiClick");
  }, true);
  document.addEventListener("pointerover", (e) => {
    const button = (e.target as Element).closest?.("button");
    if (button && !button.contains(e.relatedTarget as Node | null)) sound.ui("uiHover");
  });
  const play = $<HTMLButtonElement>("play");
  const newRun = (mode: Mode) => {
    game = new Game(map, mode, Math.random, setup.loadout);
    game.difficulty = difficulty.value as Difficulty;
    tools?.watch(game, input);
    combat.reset();
    bullets.reset();
    bomb.reset();
    laser.reset();
    racks.reset();
    ports.reset();
    previous = { ...game.player.pos };
    input.yaw = map.spawn.yaw;
    input.pitch = 0;
    arm.reset();
    path = null;
    pending = eyeOffset = hurtGlow = freeze = 0;
    started = true;
    promptedWin = false;
    endTimer = 1.6;
    message.left = 0;
    if (map.goal && (mode === "mission" || map.test)) say(map.goal, 6);
  };
  const enter = () => {
    sound.start();
    return input.capture();
  };
  play.addEventListener("click", () => {
    if (!started || game.over) choose(first);
    else void enter();
  });
  tools?.menu(map, () => choose("explore"));
  $("restart").addEventListener("click", () => {
    choose(game.mode);
  });
  $("drag").addEventListener("click", () => {
    sound.start();
    input.playByDragging();
  });
  input.onLockRefused = () => { $("refused").hidden = false; };
  /** Each map has its own best score. */
  const bestKey = map.id === "spire" || !map.id ? "best" : `best.${map.id}`;
  const missionComplete = $<HTMLDialogElement>("missionComplete");
  let promptedWin = false;
  $("nextMission").addEventListener("click", () => {
    const next = map.id ? nextMissionId(map.id, campaignIds, readCompleted()) : null;
    missionComplete.close();
    if (next) goToMap(next);
  });
  $("replayMission").addEventListener("click", () => {
    missionComplete.close();
    choose(first);
  });
  $("backToMenu").addEventListener("click", () => {
    missionComplete.close();
  });
  const showMenu = () => {
    const over = game.over;
    play.textContent = over ? "Play again" : "Resume";
    $("restart").hidden = !!over;
    $("paused").hidden = !!over;
    if (!over) drawPaused();
    // A finished mission shows its result in its own window.
    $("result").hidden = !over || listed;
    if (!over) return;
    const title = map.won ?? "You made it";
    $("resultTitle").textContent = title;
    if (map.course) {
      const key = `${bestKey}.time`, best = Math.min(Number(store.get(key)) || Infinity, game.time);
      store.set(key, String(best));
      $("resultStats").textContent = `${clock(game.time)} (best ${clock(best)}), ${game.deaths} ${game.deaths === 1 ? "fall" : "falls"}.`;
      return;
    }
    const accuracy = game.arms.fired ? Math.round((game.arms.landed / game.arms.fired) * 100) : 0;
    const before = Number(store.get(bestKey)) || 0, best = Math.max(before, game.score);
    store.set(bestKey, String(best));
    const stats = `Score ${game.score.toLocaleString("en")} (best ${best.toLocaleString("en")}). `
      + `${game.kills} ${game.kills === 1 ? "kill" : "kills"}, ${accuracy}% accuracy, ${game.deaths} ${game.deaths === 1 ? "death" : "deaths"}, ${clock(game.time)}, on ${DIFFICULTY[game.difficulty].name.toLowerCase()}.`;
    $("resultStats").textContent = stats;
    if (!listed || map.test) return;
    const updated = markCompleted(map.id!, campaignIds, readCompleted());
    store.set("completed", JSON.stringify(updated));
    drawCampaign();
    if (promptedWin) return;
    promptedWin = true;
    // The map that ends the game suggests nothing after it, even if an earlier mission isn't completed.
    const nextId = map.ending ? null : nextMissionId(map.id!, campaignIds, updated);
    missionComplete.classList.toggle("ending", !!map.ending);
    $("completeKicker").textContent = map.ending ? "The end" : "Mission complete";
    $("completeTitle").textContent = map.ending ?? title;
    $("completeLine").textContent = map.ending ? title : "";
    missionComplete.querySelector("#completeScore strong")!.textContent = game.score.toLocaleString("en");
    missionComplete.querySelector<HTMLElement>("#completeScore em")!.hidden = game.score <= before;
    $("completeStats").replaceChildren(...Object.entries({
      "Best score": best.toLocaleString("en"), Time: clock(game.time), Difficulty: DIFFICULTY[game.difficulty].name,
      Kills: String(game.kills), Accuracy: `${accuracy}%`, Deaths: String(game.deaths),
    }).map(([name, value]) => {
      const box = document.createElement("div");
      box.append(Object.assign(document.createElement("dt"), { textContent: name }), Object.assign(document.createElement("dd"), { textContent: value }));
      return box;
    }));
    $("nextBox").hidden = !!map.ending;
    $("nextPicture").hidden = !nextId;
    const nextBtn = $<HTMLButtonElement>("nextMission"), replayBtn = $<HTMLButtonElement>("replayMission");
    if (nextId) {
      const next: GameMap = MAPS[nextId as keyof typeof MAPS];
      $("nextTitle").textContent = `Next: ${next.name ?? nextId}`;
      $("nextGoal").textContent = next.goal ?? "";
      $<HTMLImageElement>("nextPicture").src = PREVIEWS[nextId] ?? "";
      nextBtn.hidden = false;
      nextBtn.textContent = "Continue";
      replayBtn.className = "secondary";
    } else {
      $("nextTitle").textContent = "All missions completed";
      $("nextGoal").textContent = "";
      nextBtn.hidden = true;
      replayBtn.className = "primary";
    }
    if (!missionComplete.open) missionComplete.showModal();
  };
  input.onPlayingChange = (playing) => {
    $("menu").hidden = playing;
    $("hud").hidden = !playing;
    $("refused").hidden = true;
    if (playing) (document.activeElement as HTMLElement | null)?.blur();
    else if (!setup.isOpen) showMenu();
  };

  const overviewOf = (shown: Intro) => drawOverview(shown.side, input.bindings, setup.loadout, (id) => setup.picture(id));
  if (intro) {
    overviewOf(intro);
    void intro.done.then(async () => {
      store.set("intro", "1");
      sound.ui("start");
      newRun(first);
      await enter(); // refused, this leads to the menu, which says what to do
      intro.close();
    });
  }
  $("showIntro").addEventListener("click", () => {
    const shown = showIntro("Press any key to go back");
    overviewOf(shown);
    void shown.done.then(() => shown.close());
  });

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
  /** Until the player has run along a wall once, the game says how when one is close. */
  const runWalls = map.blocks.filter((b) => b.run);
  let wallRan = !!store.get("wallRan");
  const drawMessage = () => {
    const { boss } = game, useKey = label(input.bindings.use[0] || input.bindings.use[1]);
    const meltdown = game.bomb.area?.bomb?.kind === "meltdown";
    // What to do here stays for as long as you can do it.
    if (game.outOfBounds > 0) say(`Return to the mission area (${Math.ceil(game.outOfBounds)})`, 0.15);
    else if (game.laser.controlling) {
      const waveNote = game.laser.waveCooldown > 0
        ? `Next wave: ${Math.ceil(game.laser.waveCooldown)}s`
        : `Wave ${game.laser.waveNow}: ${game.enemiesLeft} left`;
      say(`Mirrors: ${game.laser.destroyed}/${game.laser.required} · ${waveNote} · ${useKey} exit`, 0.12, true);
    } else if (game.laser.barrierDown > 0) {
      say(game.laser.overheated ? `Gun overheated, barrier down. Hold them off (${Math.ceil(game.laser.barrierDown)})` : `Barrier broken. Hold them off (${Math.ceil(game.laser.barrierDown)})`, 0.12, true);
    } else if (game.laser.capturing) say("Sealing the control room", 0.1);
    else if (game.laser.near) say(game.laser.state === "captured" ? `Press ${useKey} to use the gun` : `Hold ${useKey} to use the gun`, 0.1);
    else if (game.bomb.planting) say(meltdown ? "Disabling cooling system" : "Planting the bomb", 0.1);
    else if (game.bomb.near) say(meltdown ? `Hold ${useKey} to disable the cooling` : `Hold ${useKey} to plant the bomb`, 0.1);
    else if (!wallRan && !game.fight && game.player.grounded && message.left <= 0.1 && runWalls.some((b) => Math.hypot(b.x - game.player.pos.x, b.z - game.player.pos.z) < 14 && Math.abs(b.y - game.player.pos.y) < 6)) say("Jump along the arrows to run on the wall", 0.1, true);
    else if (game.racks.task && (message.left <= 0 || message.small)) {
      const { site, left, of, parts } = game.racks.task, big = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
      say(left ? (parts.length > 1 ? parts.map((p) => `${big(p.name)} ${p.of - p.left}/${p.of}`).join(" · ") : `${big(site.name)} ${of - left}/${of}`) : `${big(parts.length > 1 ? "all" : site.name)} down. ${game.enemiesLeft} left`, 0.12, true);
    }
    // The words stay in place while they fade.
    if (message.left > 0) text("message", message.words);
    $("message").classList.toggle("show", message.left > 0);
    if (message.left > 0) $("message").classList.toggle("small", message.small);
    const tower = game.laser, manned = tower.controlling || (tower.barrierDown > 0 && tower.overheated);
    $("gun").hidden = !manned;
    if (manned) {
      text("gunHeatName", tower.overheated ? "Overheated, cooling down" : "Gun heat");
      $("gunHeatBar").style.transform = `scaleX(${tower.heat})`;
      $("gunHeat").classList.toggle("hot", tower.heat > 0.75 && !tower.overheated);
      $("gunBarrierBar").style.transform = `scaleX(${tower.barrierShare})`;
      $("gunBarrier").classList.toggle("low", tower.barrierShare < 0.3);
    }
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
    racks.event(e);
    ports.event(e);
    if (e.type === "portBreak") say(e.left ? `Power coil down. ${e.left} left` : "The Overseer has lost its power", e.left ? 2 : 3.5);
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
    } else if (e.type === "wallRun") { if (!wallRan) store.set("wallRan", "1"); wallRan = true; }
    else if (e.type === "fight") { if (e.area.racks) say(`Destroy the ${e.area.racks.name}`, 3.5); else if (!e.area.bomb && !e.area.laser) say(e.area.name); }
    else if (e.type === "checkpoint") { if (map.course && !game.over) say(clock(game.time), 1.6, true); }
    else if (e.type === "backup") say("Backup incoming");
    else if (e.type === "boss") say(e.name);
    else if (e.type === "cleared" && game.goal) say(e.area.cleared ?? (e.area.boss ? "Shields down" : "Area clear"));
    else if (e.type === "won") { if (!map.areas.at(-1)?.bomb) say(map.won ?? "Sentry destroyed"); }
    else if (e.type === "laserSite") say("Take control of the tower gun", 4);
    else if (e.type === "laserCapture") say("Destroy the solar mirrors", 4.5);
    else if (e.type === "barrierReady") say("Barrier recharged. Return to the gun", 4);
    else if (e.type === "bombSite") {
      const site = game.bomb.area?.bomb;
      say(site?.kind === "meltdown" ? "Disable the reactor cooling" : `Plant the bomb at the ${site?.target ?? "generator"}`, 4);
    } else if (e.type === "bombPlanted") {
      const meltdown = game.bomb.area?.bomb?.kind === "meltdown";
      say(meltdown ? "Hold them off until meltdown" : "Hold them off until it explodes", 3.5);
    } else if (e.type === "bombWave") say(`Wave ${e.wave} of ${e.of}`);
    else if (e.type === "bombTime") {
      const site = game.bomb.area?.bomb;
      say(e.last ? (site?.kind === "meltdown" ? "Get away from the reactor" : `Get away from the ${site?.target ?? "generator"}`) : `${e.left} seconds`, e.last ? 3.5 : 1.8);
    } else if (e.type === "bombBlast") {
      const site = game.bomb.area?.bomb, what = site?.target ?? "generator";
      say(site?.kind === "meltdown" ? "Reactor melted down" : `${what.charAt(0).toUpperCase()}${what.slice(1)} destroyed`, 4);
    }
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
    const wall = p.wallRunning, tilt = wall ? -0.15 * (wall.x * Math.cos(input.yaw) - wall.z * Math.sin(input.yaw)) : 0;
    lean += ((p.sliding !== null ? 0.05 : 0) + tilt - (p.dashing > 0 ? across * 0.0016 : 0) - lean) * settle;
    rush += ((p.dashing > 0 ? 1 : p.sliding !== null ? 0.6 : wall ? 0.5 : 0) - rush) * settle;
    const { arms } = game;
    input.zoom = 1 + (arms.now.zoom - 1) * arms.aim;
    view.setRush(rush, input.zoom);
    const quake = bomb.shake * 0.05, wave = now / 1000;
    if (game.laser.controlling) {
      const v = game.laser.vantage;
      view.camera.position.set(v.x, v.y, v.z);
      view.camera.rotation.set(input.pitch, input.yaw, 0);
    } else {
      view.camera.rotation.set(input.pitch + arms.kick.pitch + quake * Math.sin(wave * 71), input.yaw + arms.kick.yaw + quake * Math.sin(wave * 57 + 1), lean + quake * Math.sin(wave * 43 + 2));
    }
    if (revive) placeCamera(view.camera, revive);
    view.camera.updateMatrixWorld();
    orb.update(revive, view.camera, now / 1000);
    // The gun is posed first, because your shots are drawn from its muzzle.
    if (input.playing && !revive && !game.laser.controlling) {
      const { vel, grounded, climbing } = game.player;
      arm.update(armReading(), moving);
      arm.slide(arms.now.look.armForward ? arms.aim : 0);
      gun.update(arms, moving || 0.001, input.yaw, input.pitch, { speed: Math.hypot(vel.x, vel.z), grounded: grounded || !!wall, climb: climbing ? climbing.time / PLAYER.climbTime : 0, daze: game.player.daze });
    }
    combat.update(game, moving, now / 1000, view.camera, gun.muzzle(view.camera));
    bullets.update(arms.bullets.list, moving, gun.muzzle(view.camera), view.camera.position);
    bomb.update(game, moving, now / 1000, view.camera.position);
    laser.update(game, now / 1000);
    racks.update(game, view.camera.position, game.time, moving);
    ports.update(game, view.camera.position, game.time, moving);
    view.update(game, moving);
    view.render(now / 1000, game.time - LOOP.step * (1 - t));
    const calls = view.renderer.info.render.calls;
    message.left -= moving;
    if (input.playing && !revive && !game.laser.controlling && (!arms.now.scope || arms.aim < 0.9)) gun.render(view.renderer);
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

/** The map picked in the menu, or the current mission in the story. */
function savedMap(): GameMap {
  const maps: Record<string, GameMap> = MAPS, ids = Object.keys(maps);
  const completed = parseCompleted(store.get("completed"), ids), unlockAll = readUnlockAll();
  return maps[pickMissionId(store.get("map"), ids, completed, unlockAll, readOpened(ids))] ?? Object.values(maps)[0];
}

/** The title comes first. The game is made behind it once the player goes on, and then it fades away. */
async function title(): Promise<() => void> {
  const away = () => $("title").remove();
  titleShown = titleWanted();
  if (!titleShown) return away;
  const saved = store.get("palette");
  try {
    return await showTitle(PALETTES[saved && saved in PALETTES ? (saved as PaletteKey) : DEFAULT_PALETTE]);
  } catch (error) { // the game itself says what is wrong
    console.error(error);
    return away;
  }
}

// The music begins on the title screen and plays on into the menu. Most browsers allow no sound on a fresh page until the first
// click or key, so it is tried at once and then again with each of those. A page that loads in the background stays quiet until it is seen.
sound.setVolume(Number(store.get("volume") ?? 0.6));
sound.setMusicVolume(Number(store.get("music") ?? 0.6));
const wake = () => { if (!document.hidden) sound.start(); };
wake();
for (const type of ["pointerdown", "pointerup", "touchend", "keydown", "click", "visibilitychange"]) document.addEventListener(type, wake, true);

/** New players get the intro. In the test version, ?intro shows it to anyone. It is no use without a mouse, and the menu says so. */
const introWanted = () => (TESTING && new URLSearchParams(location.search).has("intro")) || (isNew((key) => store.get(key)) && titleShown && matchMedia("(any-pointer: fine)").matches);

let titleShown = false;
let leaveTitle = () => $("title").remove();
try {
  leaveTitle = await title();
  let intro: Intro | null = null;
  if (introWanted()) {
    intro = showIntro();
    // The map takes all the time there is, so the black comes first.
    await intro.covered;
    document.getElementById("intro")!.classList.add("covered"); // also if the page was too slow to fade it in
    leaveTitle();
    leaveTitle = () => {};
  }
  const firstMap = Object.values<GameMap>(MAPS)[0];
  if (TESTING) {
    const { tools, chosenMap } = await import("./dev.ts");
    start(chosenMap() ?? (intro ? firstMap : savedMap()), tools, intro);
  } else start(intro ? firstMap : savedMap(), undefined, intro);
} catch (error) {
  console.error(error);
  $("menu").innerHTML = "<h1>SIMULANT // ERGO</h1><p>The game could not start. It needs WebGL 2, so try a current browser with hardware acceleration turned on.</p>";
  if (import.meta.env.DEV) $("menu").lastElementChild!.textContent = String(error);
}
leaveTitle();
