import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { compare, measure, report, ROWS, rowHz, shade, BANDS, type Measured } from "../editor/measure.ts";
import { BANK, SOUND_IDS, ingredients, type SoundId } from "../src/sound/bank.ts";
import { render } from "../src/sound/synth.ts";

// `npm run sound -- tilida` prints what a sound is like and draws it into .sounds/tilida.png. A second name compares the two.
// `npm run sound` alone lists all of them. Recorded sounds are measured from their recipe, because only a browser can read the mp3.

const [name, other] = process.argv.slice(2);
if (!name) {
  for (const id of SOUND_IDS) console.log(`${id.padEnd(30)} ${BANK[id].group.padEnd(9)} ${BANK[id].recorded ? "recorded  " : "          "}${BANK[id].about}`);
} else {
  const sound = (id: string) => {
    if (!(id in BANK)) { console.error(`There is no sound "${id}". \`npm run sound\` lists them.`); process.exit(1); }
    return measure(render(...ingredients(id as SoundId, 0)));
  };
  const a = sound(name);
  console.log(report(name, a, BANK[name as SoundId].about));
  if (BANK[name as SoundId].recorded) console.log("\nThe game plays a recording here. This is the made sound behind it. The sound lab of the editor shows the recording.");
  mkdirSync(".sounds", { recursive: true });
  writeFileSync(`.sounds/${name}.png`, png(picture(a)));
  console.log(`\nPicture: .sounds/${name}.png`);
  if (other) console.log(`\nAgainst ${other}: ${compare(a, sound(other)).join(", ") || "nearly the same"}`);
}

interface Picture { width: number; height: number; data: Uint8Array }

/** Waveform, spectrogram and the bands over time, from top to bottom. The numbers at the left are kHz. */
function picture(m: Measured): Picture {
  const left = 34, wide = 1000, width = left + wide, tops = { wave: 0, spec: 170, bands: 570 }, height = 570 + BANDS.length * 34, data = new Uint8Array(width * height * 3).fill(255);
  const dot = (x: number, y: number, [r, g, b]: number[]) => { if (x >= 0 && x < width && y >= 0 && y < height) data.set([r, g, b], (y * width + x) * 3); };
  for (let x = 0; x < wide; x++) {
    const from = Math.floor((x / wide) * m.wave.length), to = Math.max(from + 1, Math.floor(((x + 1) / wide) * m.wave.length));
    let low = 0, high = 0;
    for (let i = from; i < to; i++) { low = Math.min(low, m.wave[i]); high = Math.max(high, m.wave[i]); }
    for (let y = Math.round(80 - high * 78); y <= 80 - low * 78; y++) dot(left + x, tops.wave + y, [31, 168, 112]);
    const t = Math.min(m.steps - 1, Math.floor((x / wide) * m.steps));
    for (let y = 0; y < 384; y++) dot(left + x, tops.spec + y, shade(m.spectrogram[t * ROWS + Math.floor(((383 - y) / 384) * ROWS)]));
    const most = Math.max(...m.bandsOver.map((b) => b.reduce((p, q) => Math.max(p, q), 1e-12)));
    m.bandsOver.forEach((b, i) => { const h = Math.max(0, 30 * (1 + Math.log10(b[t] / most + 1e-12) / 5)); for (let y = 0; y < h; y++) dot(left + x, tops.bands + i * 34 + 30 - y, [16, 74, 66]); });
  }
  // Marks at 100 Hz, 1 kHz and 10 kHz, with one, two and three ticks.
  [100, 1000, 10000].forEach((f, n) => {
    const row = Array.from({ length: ROWS }, (_, r) => r).find((r) => rowHz(r) >= f)!, y = tops.spec + 383 - Math.round((row / ROWS) * 384);
    for (let k = 0; k <= n; k++) for (let x = 0; x < 22; x++) dot(6 + x, y + k * 4, [12, 20, 19]);
  });
  return { width, height, data };
}

function png({ width, height, data }: Picture): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const v of b) c = table[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(4), tail = Buffer.alloc(4), named = Buffer.concat([Buffer.from(type), body]);
    head.writeUInt32BE(body.length);
    tail.writeUInt32BE(crc(named));
    return Buffer.concat([head, named, tail]);
  };
  const size = Buffer.alloc(13);
  size.writeUInt32BE(width, 0);
  size.writeUInt32BE(height, 4);
  size.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) rows.set(data.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", size), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
