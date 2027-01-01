import { Behaviour, type Sight } from "./behaviour.ts";
import { Shield } from "./shield.ts";
import { Pulse } from "./pulse.ts";
import { SideGuns } from "./sideGuns.ts";
import { Teleport } from "./teleport.ts";

export interface StandData {
  /** What it does without its head: bolts at the last noise it heard, then a rest. */
  spray?: { spacing: number; duration: number; rest: number; speed: number; damage: number };
}

/** Stays where it was placed: never walks or falls. It only gets elsewhere with `teleport`. */
export class Stand extends Behaviour<StandData> {
  private shots = 0;

  override takes(dt: number, s: Sight) {
    this.hold(dt, s);
    return true;
  }

  private hold(dt: number, s: Sight) {
    const { e } = this, { game, target, to } = s, { spray } = this.d;
    switch (e.state) {
      case "arrive":
        e.comeIn(dt, s);
        if (e.arrived) e.enter("move");
        return;
      case "leave":
        e.find(Teleport)?.redirect(s);
        return e.vanish(game);
      case "stunned":
        if (e.time < (e.molted ? 0.5 : e.find(Shield)?.d.stagger ?? 0)) return;
        this.shots = 0;
        return e.enter(e.molted && spray ? "spray" : "move");
      case "spray": {
        // Without eyes it fires at the last thing it heard.
        const heard = game.noise ?? target, muzzle = e.muzzle(this.shots);
        e.turnTo(Math.atan2(heard.x - e.pos.x, heard.z - e.pos.z), dt);
        if (e.time >= this.shots * spray!.spacing) {
          e.kick(this.shots++, 0.7);
          e.fireBolt(game, muzzle, heard, { ...spray!, spread: 0.16, splash: 0, homing: 0, weapon: e.def.attack!.weapon });
        }
        if (e.time >= spray!.duration) e.enter("rest");
        return;
      }
      case "rest":
        this.shots = 0;
        if (e.time >= spray!.rest) e.enter("spray");
        return;
    }
    e.turnTo(Math.atan2(to.x, to.z), dt);
    // The guns wait while it gathers its wave.
    if (e.find(Pulse)?.gather(dt, s)) return e.find(SideGuns)?.stop();
    e.beside(dt, s);
    e.fight(dt, s);
  }
}
