import { PLAYER, STUN } from "./config.ts";
import type { Box } from "./map.ts";
import { Body, type Vec } from "./body.ts";
import { Climb } from "./moves/climb.ts";
import { Dash } from "./moves/dash.ts";
import { Run } from "./moves/run.ts";
import { Slide } from "./moves/slide.ts";
import type { MoveState, Wish } from "./moves/state.ts";
import { WallRun } from "./moves/wallRun.ts";

export interface MoveInput {
  /** -1 to 1. Positive is forward. */
  forward: number;
  /** -1 to 1. Positive is right. */
  strafe: number;
  sprint: boolean;
  /** True only on the step where the key was pressed, like dash and slide. */
  jump: boolean;
  dash: boolean;
  slide: boolean;
  yaw: number;
  /** Jump is held down, which makes you float. */
  glide?: boolean;
}

/** What the player just did, for sound and for enemies that listen. */
export type Move = { type: "jump" } | { type: "airJump" } | { type: "dash" } | { type: "slide" } | { type: "slideEnd" } | { type: "ledgeGrab" } | { type: "ledgeClimb" } | { type: "wallRun" } | { type: "wallJump" } | { type: "land"; speed: number };

const jumpSpeed = (height: number) => Math.sqrt(2 * PLAYER.gravity * height);

/** The player's body. How it moves is up to its states in moves/, and it is always in one of them. Jumping and floating belong to all of them. */
export class Player extends Body {
  private readonly foot = new Run(this);
  private readonly dash = new Dash(this);
  private readonly skid = new Slide(this);
  private readonly climb = new Climb(this);
  private readonly wall = new WallRun(this);
  /** Every way of moving. The first one that asks takes over. */
  readonly states: readonly MoveState[] = [this.dash, this.skid, this.climb, this.wall, this.foot];
  private state: MoveState = this.foot;

  /** Floating on a held jump. */
  gliding = false;
  /** Eye height above the feet. It moves smoothly in and out of a slide. */
  eye = PLAYER.eyeHeight;
  /** Emptied by the game after every step. */
  moves: Move[] = [];
  /** Seconds left of a stun, which slows you. A dash still works. */
  stunned = 0;
  private glideLeft: number = PLAYER.glideTime;
  private sinceGround = Infinity;
  private sinceJumpPress = Infinity;
  private airJumps: number = PLAYER.airJumps;

  constructor(colliders: Box[], spawn: Vec, ground?: (x: number, z: number) => number) {
    super(colliders, spawn, PLAYER, ground);
  }

  // ---------- What the picture, the sound and the arm show ----------

  /** Seconds left in the current dash, or 0. */
  get dashing() { return this.dash.left; }
  get dashesReady() { return this.dash.ready; }
  set dashesReady(n: number) { this.dash.ready = n; }
  get dashWait() { return this.dash.wait; }
  /** How far the next dash has come back, 0 to 1. */
  get dashProgress() { return 1 - this.dash.wait / PLAYER.dashCooldown; }
  /** Seconds since the slide began, or null. */
  get sliding() { return this.skid.time; }
  /** Pulling yourself onto an edge. */
  get climbing() { return this.climb.way; }
  /** Running along a wall: which way that looks. */
  get wallRunning(): { x: number; z: number } | null {
    const { on } = this.wall;
    return on && (on.axis === "x" ? { x: on.out, z: 0 } : { x: 0, z: on.out });
  }
  /** How much a stun holds you back, from 0 to 1. It eases off at the end. */
  get daze() { return Math.min(1, this.stunned / STUN.ease); }

  // ---------- For the states ----------

  /** Low enough to fit under a gap of about a metre. */
  get low() { return this.height < PLAYER.height; }
  get onFoot() { return this.state === this.foot; }
  /** Everything solid. */
  get surfaces(): readonly Box[] { return this.colliders; }

  private enter(state: MoveState, wish: Wish) {
    this.state.stop();
    this.state = state;
    state.begin(wish);
  }

  /** Whatever the player was doing is over. */
  run() {
    this.state.stop();
    this.state = this.foot;
  }

  /** Air jumps, floating and air dashes come back. */
  restore() {
    this.airJumps = PLAYER.airJumps;
    this.glideLeft = PLAYER.glideTime;
    for (const s of this.states) s.restore();
  }

  /** Returns whether there is room to stand. Without room you stay low and crawl. */
  standUp(): boolean {
    if (!this.low) return true;
    this.height = PLAYER.height;
    if (!this.overlaps()) {
      this.run();
      return true;
    }
    this.height = PLAYER.slideHeight;
    return false;
  }

  // ---------- Each step ----------

  override teleport(p: Vec) {
    super.teleport(p);
    this.run();
    this.stunned = 0;
    this.height = PLAYER.height;
  }

  update(dt: number, input: MoveInput) {
    this.stepped = 0;
    this.stunned = Math.max(0, this.stunned - dt);
    this.sinceGround = this.grounded ? 0 : this.sinceGround + dt;
    this.sinceJumpPress = input.jump ? 0 : this.sinceJumpPress + dt;
    for (const s of this.states) s.tick(dt, input);
    if (this.state.alone) return this.state.steer(dt, this.wish(input));
    if (this.grounded) this.restore();

    const wish = this.wish(input);
    for (const s of this.states) if (s !== this.state && s.asks(wish)) this.enter(s, wish);
    this.state.steer(dt, wish);
    if (this.onFoot && this.low) this.standUp();

    const hold = wish.moving && !this.grounded && this.states.find((s) => s.grabs(wish));
    if (hold) return this.enter(hold, wish);

    this.jumpIfAsked(wish);
    this.float(dt, !!input.glide);

    const falling = -this.vel.y, wasUp = !this.grounded;
    this.move(dt);
    this.state.after();
    if (wasUp && this.grounded) this.moves.push({ type: "land", speed: Math.max(0, falling) });
    const eye = this.low ? PLAYER.slideEyeHeight : PLAYER.eyeHeight;
    this.eye += (eye - this.eye) * (1 - Math.exp(-16 * dt));
  }

  /** Wanted velocity on the ground plane. Pitch is never used, so looking up can't lift you. */
  private wish(input: MoveInput): Wish {
    const len = Math.max(1, Math.hypot(input.forward, input.strafe));
    const speed = (this.onFoot && this.low ? PLAYER.crawlSpeed : input.sprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed) * (1 - (1 - STUN.speed) * this.daze);
    const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw);
    const toWorld = (f: number, s: number) => ({ x: -sin * f + cos * s, z: -cos * f - sin * s });
    const want = toWorld((input.forward / len) * speed, (input.strafe / len) * speed);
    const moving = input.forward !== 0 || input.strafe !== 0;
    return { input, moving, want, keys: moving ? { x: want.x / Math.hypot(want.x, want.z), z: want.z / Math.hypot(want.x, want.z) } : toWorld(1, 0) };
  }

  /** Holding jump slows the fall for a while. A tap is a plain, quick jump. */
  private float(dt: number, held: boolean) {
    this.gliding = held && !this.grounded && this.state.canJump && this.glideLeft > 0 && this.vel.y < PLAYER.glideFrom;
    if (!this.gliding) return;
    this.glideLeft -= dt;
    // Gravity follows in the same step, so take most of it off here.
    this.vel.y += PLAYER.gravity * (1 - PLAYER.glideGravity) * dt;
    if (this.vel.y < -PLAYER.glideFall) this.vel.y += (-PLAYER.glideFall - this.vel.y) * (1 - Math.exp(-9 * dt)) + PLAYER.gravity * PLAYER.glideGravity * dt;
  }

  private jumpIfAsked({ moving, want }: Wish) {
    if (this.sinceJumpPress > PLAYER.jumpBuffer) return;
    if (this.state.jumps()) return void (this.sinceGround = this.sinceJumpPress = Infinity);
    const onGround = this.sinceGround <= PLAYER.coyoteTime;
    // A press in the air is an air jump, unless there is none left. Then it waits for the landing.
    if ((!onGround && (this.airJumps === 0 || this.sinceJumpPress > 0)) || !this.state.canJump) return;
    this.state.leave();
    if (!this.standUp()) return;
    if (!onGround) {
      this.airJumps--;
      if (moving) {
        this.vel.x += (want.x - this.vel.x) * PLAYER.airJumpTurn;
        this.vel.z += (want.z - this.vel.z) * PLAYER.airJumpTurn;
      }
    }
    this.vel.y = jumpSpeed(onGround ? PLAYER.jumpHeight : PLAYER.airJumpHeight);
    this.grounded = false;
    this.sinceGround = this.sinceJumpPress = Infinity;
    this.moves.push({ type: onGround ? "jump" : "airJump" });
  }
}
