import { PLAYER, STUN } from "./config.ts";
import type { Box } from "./map.ts";
import { Body, type Vec } from "./body.ts";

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
export type Move = { type: "jump" } | { type: "airJump" } | { type: "dash" } | { type: "slide" } | { type: "slideEnd" } | { type: "ledgeGrab" } | { type: "ledgeClimb" } | { type: "land"; speed: number };

const jumpSpeed = (height: number) => Math.sqrt(2 * PLAYER.gravity * height);

export class Player extends Body {
  /** Seconds left in the current dash, or 0. */
  dashing = 0;
  /** Dashes you could do now. */
  dashesReady: number = PLAYER.dashes;
  /** Seconds until the next dash comes back, or 0 with all of them ready. */
  dashWait = 0;
  /** Floating on a held jump. */
  gliding = false;
  /** Pulling yourself onto an edge: where from, where to, and for how long already. */
  climbing: { from: Vec; to: Vec; time: number } | null = null;
  private glideLeft: number = PLAYER.glideTime;
  private sinceDash = Infinity;
  /** Seconds since the slide began, or null. */
  sliding: number | null = null;
  /** Eye height above the feet. It moves smoothly in and out of a slide. */
  eye = PLAYER.eyeHeight;
  /** Emptied by the game after every step. */
  moves: Move[] = [];
  /** Seconds left of a stun, which slows you. A dash still works. */
  stunned = 0;
  private sinceGround = Infinity;
  private sinceJumpPress = Infinity;
  private sinceSlidePress = Infinity;
  private sinceSlide = Infinity;
  private airJumps: number = PLAYER.airJumps;
  private airDashes: number = PLAYER.airDashes;
  private dashTo = { x: 0, z: 0 };

  constructor(colliders: Box[], spawn: Vec) {
    super(colliders, spawn, PLAYER);
  }

  /** How far the next dash has come back, 0 to 1. */
  get dashProgress() { return 1 - this.dashWait / PLAYER.dashCooldown; }

  /** How much a stun holds you back, from 0 to 1. It eases off at the end. */
  get daze() { return Math.min(1, this.stunned / STUN.ease); }

  /** Low enough to fit under a gap of about a metre. */
  get low() { return this.height < PLAYER.height; }

  override teleport(p: Vec) {
    super.teleport(p);
    this.dashing = 0;
    this.climbing = null;
    this.sliding = null;
    this.stunned = 0;
    this.height = PLAYER.height;
  }

  update(dt: number, input: MoveInput) {
    this.stepped = 0;
    this.stunned = Math.max(0, this.stunned - dt);
    this.sinceGround = this.grounded ? 0 : this.sinceGround + dt;
    this.sinceJumpPress = input.jump ? 0 : this.sinceJumpPress + dt;
    this.sinceSlidePress = input.slide ? 0 : this.sinceSlidePress + dt;
    this.sinceSlide += dt;
    this.sinceDash += dt;
    if (this.dashWait > 0) {
      this.dashWait = Math.max(0, this.dashWait - dt);
      if (this.dashWait === 0 && ++this.dashesReady < PLAYER.dashes) this.dashWait = PLAYER.dashCooldown;
    }
    if (this.climbing) return this.climbOn(dt, this.climbing);
    if (this.grounded) {
      this.airJumps = PLAYER.airJumps;
      this.airDashes = PLAYER.airDashes;
      this.glideLeft = PLAYER.glideTime;
    }

    // Wanted velocity on the ground plane. Pitch is never used, so looking up can't lift you.
    const len = Math.max(1, Math.hypot(input.forward, input.strafe));
    const speed = (this.sliding === null && this.low ? PLAYER.crawlSpeed : input.sprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed) * (1 - (1 - STUN.speed) * this.daze);
    const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw);
    const toWorld = (f: number, s: number) => ({ x: -sin * f + cos * s, z: -cos * f - sin * s });
    const want = toWorld((input.forward / len) * speed, (input.strafe / len) * speed);
    const moving = input.forward !== 0 || input.strafe !== 0;
    /** Where the keys point, or straight ahead with none held. */
    const keys = moving ? { x: want.x / Math.hypot(want.x, want.z), z: want.z / Math.hypot(want.x, want.z) } : toWorld(1, 0);

    if (input.dash && this.dashesReady > 0 && this.sinceDash > PLAYER.dashGap && this.airDashes > 0 && this.standUp()) {
      this.dashing = PLAYER.dashTime;
      this.dashesReady--;
      this.dashWait ||= PLAYER.dashCooldown;
      this.sinceDash = 0;
      if (!this.grounded) this.airDashes--;
      this.dashTo = keys;
      this.moves.push({ type: "dash" });
    }
    if (this.sinceSlidePress <= PLAYER.slideBuffer && this.sliding === null && !this.dashing && this.grounded && !this.low && moving && this.sinceSlide > PLAYER.slideCooldown) {
      this.sinceSlidePress = Infinity;
      this.sliding = 0;
      this.height = PLAYER.slideHeight;
      this.vel.x = keys.x * PLAYER.slideSpeed;
      this.vel.z = keys.z * PLAYER.slideSpeed;
      this.moves.push({ type: "slide" });
    }

    if (this.dashing > 0) {
      this.dashing = Math.max(0, this.dashing - dt);
      // Leaves you with a sprint's worth of speed.
      const v = this.dashing > 0 ? PLAYER.dashSpeed : PLAYER.sprintSpeed;
      this.vel = { x: this.dashTo.x * v, y: this.grounded ? 0 : PLAYER.gravity * dt, z: this.dashTo.z * v };
    } else if (this.sliding !== null) this.slideOn(dt, moving ? keys : null);
    else {
      // In the air with no keys held, keep momentum.
      const accel = this.grounded ? PLAYER.groundAccel : moving ? (this.gliding ? PLAYER.glideAccel : PLAYER.airAccel) : 0;
      const k = 1 - Math.exp(-accel * dt);
      this.vel.x += (want.x - this.vel.x) * k;
      this.vel.z += (want.z - this.vel.z) * k;
    }
    if (this.sliding === null && this.low) this.standUp();

    if (moving && !this.grounded && this.grab(keys)) return;

    this.jumpIfAsked(moving ? want : null);
    this.float(dt, !!input.glide);

    const falling = -this.vel.y, wasUp = !this.grounded;
    this.move(dt);
    if (this.dashing > 0) this.vel.y = 0; // no falling during a dash
    if (wasUp && this.grounded) this.moves.push({ type: "land", speed: Math.max(0, falling) });
    const eye = this.low ? PLAYER.slideEyeHeight : PLAYER.eyeHeight;
    this.eye += (eye - this.eye) * (1 - Math.exp(-16 * dt));
  }

  /** Takes hold of an edge in the direction the keys point. Returns whether there was one. */
  private grab(keys: { x: number; z: number }): boolean {
    if (this.low || this.vel.y > PLAYER.climbBelow) return false;
    const { pos: p, halfWidth: r } = this, near = PLAYER.climbNear;
    let best: Vec | null = null;
    for (const b of this.colliders) {
      const up = b.maxY - p.y;
      if (up < PLAYER.climbFrom || up > PLAYER.climbReach || (best && b.maxY <= best.y)) continue;
      // The side you face most, out of those you are beside.
      const sides = [
        { gap: b.minX - (p.x + r), facing: keys.x, ax: 1 }, { gap: p.x - r - b.maxX, facing: -keys.x, ax: -1 },
        { gap: b.minZ - (p.z + r), facing: keys.z, az: 1 }, { gap: p.z - r - b.maxZ, facing: -keys.z, az: -1 },
      ];
      const side = sides.find((s) => s.gap > -0.02 && s.gap < near && s.facing > 0.5
        && (s.ax ? p.z + r * 0.5 > b.minZ && p.z - r * 0.5 < b.maxZ : p.x + r * 0.5 > b.minX && p.x - r * 0.5 < b.maxX));
      if (!side) continue;
      const inward = side.gap + r + 0.15;
      const to = { x: p.x + (side.ax ?? 0) * inward, y: b.maxY + 0.01, z: p.z + (side.az ?? 0) * inward };
      // There must be room to rise, and then room to stand.
      if (this.overlaps({ ...p, y: to.y }) || this.overlaps(to)) continue;
      best = to;
    }
    if (!best) return false;
    this.climbing = { from: { ...p }, to: best, time: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.dashing = 0;
    this.gliding = false;
    this.moves.push({ type: "ledgeGrab" }, { type: "ledgeClimb" });
    return true;
  }

  /** Up first, then forward over the edge. */
  private climbOn(dt: number, c: { from: Vec; to: Vec; time: number }) {
    c.time += dt;
    const k = Math.min(1, c.time / PLAYER.climbTime), ease = (v: number) => v * v * (3 - 2 * v);
    const up = ease(Math.min(1, k / 0.7)), over = ease(Math.max(0, (k - 0.7) / 0.3));
    const next = { x: c.from.x + (c.to.x - c.from.x) * over, y: c.from.y + (c.to.y - c.from.y) * up, z: c.from.z + (c.to.z - c.from.z) * over };
    // A door may have shut in the way.
    if (this.overlaps(next)) return void (this.climbing = null);
    this.pos = next;
    if (k < 1) return;
    this.climbing = null;
    this.airJumps = PLAYER.airJumps;
    this.airDashes = PLAYER.airDashes;
    this.glideLeft = PLAYER.glideTime;
    // You come out of it with some speed.
    const dx = c.to.x - c.from.x, dz = c.to.z - c.from.z, l = Math.hypot(dx, dz) || 1;
    this.vel = { x: (dx / l) * 5, y: 0, z: (dz / l) * 5 };
  }

  /** Holding jump slows the fall for a while. A tap is a plain, quick jump. */
  private float(dt: number, held: boolean) {
    this.gliding = held && !this.grounded && !this.dashing && this.glideLeft > 0 && this.vel.y < PLAYER.glideFrom;
    if (!this.gliding) return;
    this.glideLeft -= dt;
    // Gravity follows in the same step, so take most of it off here.
    this.vel.y += PLAYER.gravity * (1 - PLAYER.glideGravity) * dt;
    if (this.vel.y < -PLAYER.glideFall) this.vel.y += (-PLAYER.glideFall - this.vel.y) * (1 - Math.exp(-9 * dt)) + PLAYER.gravity * PLAYER.glideGravity * dt;
  }

  private jumpIfAsked(want: { x: number; z: number } | null) {
    if (this.sinceJumpPress > PLAYER.jumpBuffer) return;
    const onGround = this.sinceGround <= PLAYER.coyoteTime;
    // A press in the air is an air jump, unless there is none left. Then it waits for the landing.
    if ((!onGround && (this.airJumps === 0 || this.sinceJumpPress > 0)) || this.dashing > 0) return;
    if (this.sliding !== null) this.endSlide();
    if (!this.standUp()) return;
    if (!onGround) {
      this.airJumps--;
      if (want) {
        this.vel.x += (want.x - this.vel.x) * PLAYER.airJumpTurn;
        this.vel.z += (want.z - this.vel.z) * PLAYER.airJumpTurn;
      }
    }
    this.vel.y = jumpSpeed(onGround ? PLAYER.jumpHeight : PLAYER.airJumpHeight);
    this.grounded = false;
    this.sinceGround = this.sinceJumpPress = Infinity;
    this.moves.push({ type: onGround ? "jump" : "airJump" });
  }

  /** Carries the slide on, slowing down, with a little steering. */
  private slideOn(dt: number, keys: { x: number; z: number } | null) {
    this.sliding! += dt;
    const { slideSpeed, slideEndSpeed, slideTime, slideTurn } = PLAYER;
    const now = Math.hypot(this.vel.x, this.vel.z);
    if (this.sliding! >= slideTime || !this.grounded || now < 3) return this.endSlide();
    let a = Math.atan2(this.vel.x, this.vel.z);
    if (keys) {
      const turn = Math.atan2(keys.x, keys.z) - a, most = (slideTurn * Math.PI * dt) / 180;
      a += Math.max(-most, Math.min(most, Math.atan2(Math.sin(turn), Math.cos(turn))));
    }
    const v = slideSpeed + (slideEndSpeed - slideSpeed) * (this.sliding! / slideTime);
    this.vel.x = Math.sin(a) * v;
    this.vel.z = Math.cos(a) * v;
  }

  private endSlide() {
    this.sliding = null;
    this.sinceSlide = 0;
    this.moves.push({ type: "slideEnd" });
    this.standUp();
  }

  /** Returns whether there is room to stand. Without room you stay low and crawl. */
  private standUp(): boolean {
    if (!this.low) return true;
    this.height = PLAYER.height;
    if (!this.overlaps()) {
      this.sliding = null;
      return true;
    }
    this.height = PLAYER.slideHeight;
    return false;
  }
}
