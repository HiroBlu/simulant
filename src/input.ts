import { actionFor, fresh, type Action, type Bindings } from "./bindings.ts";
import { ABILITY_IDS, type AbilityId } from "./abilities/files.ts";
import { VIEW } from "./config.ts";
import type { Input as GameInput } from "./game.ts";

/** Presses that count once, however long the key is held. */
type Tap = "jump" | "dash" | "slide" | "reload" | AbilityId;
const TAPS = new Set<Action>(["jump", "dash", "slide", "reload", ...ABILITY_IDS]);
const SLOTS: Partial<Record<Action, GameInput["select"]>> = { primary: 0, secondary: 1, heavy: 2, last: "last" };

/** Keyboard and mouse state. Uses pointer lock, or dragging where the browser refuses it. */
export class Input {
  yaw = 0;
  pitch = 0;
  sensitivity = 1;
  bindings: Bindings = fresh();
  playing = false;
  onPlayingChange: (playing: boolean) => void = () => {};
  onLockRefused: () => void = () => {};
  /** Set to the current zoom, so aiming turns more slowly. */
  zoom = 1;
  private held = new Set<string>();
  private taps = new Set<Tap>();
  private select: GameInput["select"] = null;
  private dragMode = false;
  private dragging = false;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    addEventListener("keydown", (e) => {
      if (!this.playing) return;
      if (e.code === "Escape" && this.dragMode) return this.setPlaying(false);
      // Leave browser shortcuts alone, unless Ctrl itself is a game key.
      const shortcut = e.metaKey || (e.ctrlKey && !this.ctrlHeld() && !e.code.startsWith("Control"));
      if (!shortcut && this.press(e.code, e.repeat)) e.preventDefault();
    });
    addEventListener("keyup", (e) => this.held.delete(e.code));
    addEventListener("blur", () => {
      this.held.clear();
      if (this.dragMode) this.setPlaying(false);
    });
    document.addEventListener("mousemove", (e) => {
      if (this.playing && (!this.dragMode || this.dragging)) this.look(e.movementX, e.movementY);
    });
    addEventListener("mousedown", (e) => {
      if (!this.playing) return;
      // Buttons 4 and 5 would otherwise leave the page.
      if (e.button > 0) e.preventDefault();
      if (this.dragMode && e.button === 0) this.dragging = true;
      else this.press(`Mouse${e.button}`, false);
    });
    addEventListener("mouseup", (e) => {
      if (e.button === 0) this.dragging = false;
      if (this.playing && e.button > 0) e.preventDefault();
      this.held.delete(`Mouse${e.button}`);
    });
    // Some browsers go back a page on these instead.
    for (const type of ["auxclick", "contextmenu"]) addEventListener(type, (e) => { if (this.playing) e.preventDefault(); });
    addEventListener("wheel", (e) => {
      if (!this.playing) return;
      // Ctrl with the wheel would zoom the page.
      if (e.ctrlKey) e.preventDefault();
      if (e.deltaY) this.select = "next";
    }, { passive: false });
    // A page can't stop Ctrl with W from closing the tab, but it can have the browser ask first.
    addEventListener("beforeunload", (e) => { if (this.playing && this.ctrlHeld()) e.preventDefault(); });
    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === canvas;
      if (locked) this.dragMode = false;
      this.setPlaying(locked);
    });
  }

  /** Whether Ctrl is down as a game key. */
  private ctrlHeld(): boolean {
    return this.held.has("ControlLeft") || this.held.has("ControlRight");
  }

  /** Returns whether the code does anything in the game. */
  private press(code: string, repeat: boolean): boolean {
    const action = actionFor(this.bindings, code);
    if (!action) return false;
    this.held.add(code);
    if (repeat) return true;
    if (TAPS.has(action)) this.taps.add(action as Tap);
    else if (action in SLOTS) this.select = SLOTS[action]!;
    return true;
  }

  /** Call from a click. Browsers refuse it otherwise, and for about a second after Esc. */
  async capture() {
    try {
      // Older browsers return nothing here and report failure through an event instead.
      const failed = new Promise<never>((_, reject) =>
        document.addEventListener("pointerlockerror", () => reject(new Error("refused")), { once: true }));
      failed.catch(() => {});
      await Promise.race([this.canvas.requestPointerLock(), failed]);
    } catch {
      this.onLockRefused();
    }
  }

  playByDragging() {
    this.dragMode = true;
    this.setPlaying(true);
  }

  /** Hand the mouse back, which pauses. */
  release() {
    if (this.dragMode) this.setPlaying(false);
    else document.exitPointerLock();
  }

  private setPlaying(playing: boolean) {
    this.held.clear();
    this.taps.clear();
    this.dragging = false;
    this.select = null;
    if (playing === this.playing) return;
    this.playing = playing;
    this.onPlayingChange(playing);
  }

  private look(dx: number, dy: number) {
    const k = (VIEW.radiansPerPixel * this.sensitivity) / this.zoom;
    const max = (VIEW.maxPitchDeg * Math.PI) / 180;
    this.yaw -= dx * k;
    this.pitch = Math.max(-max, Math.min(max, this.pitch - dy * k));
  }

  /** Input for one simulation step. Reading it uses up queued presses. */
  read(): GameInput {
    const on = (action: Action) => this.bindings[action].some((code) => code !== "" && this.held.has(code));
    const { taps, select } = this;
    const input: GameInput = {
      forward: Number(on("forward")) - Number(on("back")),
      strafe: Number(on("right")) - Number(on("left")),
      sprint: on("sprint"), fire: on("fire"), aim: on("aim"), use: on("use"),
      jump: taps.has("jump"), dash: taps.has("dash"), slide: taps.has("slide"), reload: taps.has("reload"),
      ...Object.fromEntries(ABILITY_IDS.map((id) => [id, taps.has(id)])), glide: on("jump"),
      yaw: this.yaw, pitch: this.pitch, select,
    };
    taps.clear();
    this.select = null;
    return input;
  }
}
