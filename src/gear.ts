// The left hand. What it can do is up to the classes in abilities/.
import { HAND_ABILITIES, type AbilityId } from "./abilities/index.ts";
import type { HandAbility, Thrown } from "./abilities/ability.ts";
import type { Host, Trigger } from "./arsenal.ts";
import type { Vec } from "./body.ts";
import type { EnemyKind } from "./config.ts";
import { canSee } from "./ray.ts";

export type GearEvent =
  | { type: "throw"; what: AbilityId; /** Until it leaves the hand. */ time: number }
  | { type: "grenadeBounce"; at: Vec }
  /** The grenade touched the ground. It hovers over that spot and sends out its blast after this many seconds. */
  | { type: "grenadeLand"; at: Vec; time: number }
  /** The left hand, turned into a blaster, fires. */
  | { type: "armBlast"; at: Vec }
  /** Its charge was lost, because the player died or started again. */
  | { type: "armLost" }
  | { type: "shock"; what: AbilityId; at: Vec; radius: number }
  | { type: "stunned"; at: Vec; kind: EnemyKind }
  | { type: "hexHit"; at: Vec }
  | { type: "gearReady"; what: AbilityId }
  /** Pressed while it is still charging. */
  | { type: "gearWait"; what: AbilityId };

const look = ({ yaw, pitch }: Trigger): Vec => ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });

export class Gear {
  readonly abilities: HandAbility[];
  /** What the hand is doing. `time` counts from the press. */
  private busy: { with: HandAbility; time: number } | null = null;
  private host: Host;

  constructor(host: Host) {
    this.host = host;
    this.abilities = Object.values(HAND_ABILITIES).map((A) => new A(host));
  }

  /** For the picture of the hand. */
  get hand(): { what: AbilityId; time: number; numbers: HandAbility["numbers"] } | null { return this.busy && { what: this.busy.with.id, time: this.busy.time, numbers: this.busy.with.numbers }; }
  /** In the air. */
  get thrown(): Thrown[] { return this.abilities.flatMap((a) => a.thrown); }
  get(id: AbilityId): HandAbility | undefined { return this.abilities.find((a) => a.id === id); }

  /** Returns true when the hand starts something. */
  step(dt: number, t: Trigger, eye: Vec): boolean {
    for (const a of this.abilities) a.cool(dt);
    const pressed = this.busy ? undefined : this.abilities.findLast((a) => t[a.id]), started = !!pressed?.press();
    if (started) this.busy = { with: pressed!, time: 0 };
    if (this.busy) {
      const { with: ability, time: before } = this.busy, { release, time } = ability.numbers;
      this.busy.time += dt;
      if (before < release && this.busy.time >= release) this.release(ability, t, eye);
      if (this.busy.time >= time) this.busy = null;
    }
    for (const a of this.abilities) a.step(dt);
    return started;
  }

  private release(ability: HandAbility, t: Trigger, eye: Vec) {
    const { host } = this;
    // It leaves from the left hand, unless a wall is in the way.
    const hand = { x: eye.x - Math.cos(t.yaw) * 0.25, y: eye.y - 0.12, z: eye.z + Math.sin(t.yaw) * 0.25 };
    host.noise = host.playerChest();
    ability.release(canSee(eye, hand, host.walls) ? hand : { ...eye }, look(t), eye);
  }

  /** Back at a checkpoint: everything ready and nothing in the air. */
  refill() {
    if (this.busy && this.busy.time < this.busy.with.numbers.release) this.busy.with.lost();
    for (const a of this.abilities) a.reset();
    this.busy = null;
  }
}
