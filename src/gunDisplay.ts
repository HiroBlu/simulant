import { bar, Hologram, lilac, trace } from "./hologram.ts";

/** The two displays of a gun: the magazine over the hood at its back, facing you, and the reserve on its side. */
export class GunDisplay {
  /** One unit wide, to be scaled to the hood. */
  readonly magazine = new Hologram(400, 250, 1);
  readonly reserve = new Hologram(640, 200, 1);
  /** The reserve is drawn this much wider, because you see the side of a gun at a flat angle. Very wide ones leave out the icon. */
  stretch = 1.7;
  private last = 0;

  restart() {
    this.magazine.restart();
    this.reserve.restart();
  }

  /** `daze` is how badly you are stunned, from 0 to 1. */
  tick(dt: number, daze: number) {
    this.magazine.glitch(daze, dt);
    this.reserve.glitch(daze, dt);
    this.magazine.tick(dt);
    this.reserve.tick(dt);
  }

  /** `full` is the reserve you start with, and `loading` is how far a reload has got, from 0 to 1. */
  show(magazine: number, size: number, reserve: number, full: number, loading: number | null = null) {
    if (magazine < this.last) this.magazine.shake(0.2);
    this.last = magazine;
    const low = loading === null && magazine <= size / 4;
    // Low ammo blinks slowly.
    const dim = (low && performance.now() % 900 > 600) || loading !== null, fill = loading ?? magazine / size;
    this.magazine.draw(`${magazine} ${Math.round(fill * 80)} ${dim}`, (c, w, h) => {
      const light = c.fillStyle = lilac(c, w, h);
      c.textAlign = "center";
      c.globalAlpha = dim ? 0.45 : 1;
      c.font = '700 160px "Inter", sans-serif';
      c.fillText(String(magazine), w / 2, 162, 280);
      bar(c, [90, 188, 220, 18], fill, light);
    });
    this.reserve.draw(`${reserve} ${full} ${this.stretch}`, (c, w, h) => {
      const light = c.fillStyle = lilac(c, w, h);
      c.save();
      c.scale(this.stretch, 1);
      // Three rounds stand for the reserve.
      if (this.stretch < 2) for (const i of [0, 1, 2]) {
        trace(c, [[0, 26], [7, 8], [12, 0], [17, 8], [24, 26], [24, 96], [0, 96]], 6 + i * 32, 36);
        c.fill();
      }
      c.textAlign = "right";
      c.font = '700 150px "Inter", sans-serif';
      c.fillText(String(reserve), w / this.stretch - 4, 134, 250);
      c.restore();
      bar(c, [10, 164, w - 20, 24], Math.min(1, reserve / full), light);
    });
  }
}
