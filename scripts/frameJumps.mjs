// The jump statistic: how much a recording's rendered image changes from one
// tick to the next.
//
//   node scripts/frameJumps.mjs <recording folder> [--threshold 0.1]
//     [--out <csv file>] [--step-share 0.01]
//
// The folder is what the recorder saves beside its CSV when the page runs with
// `frames=every:1` (`packages/ui/src/recorder.ts`, written by
// `scripts/vitePluginRecord.ts`): one PNG per tick, named `frame-<tick>.png`.
// Files with other names are ignored. The images are read in tick order, by
// the number in the name and never by the directory listing, so tick 10 comes
// after tick 9.
//
// For each pair of consecutive images the script counts the pixels whose
// luminance changed by more than the threshold. Luminance is linear: each
// 8-bit sRGB channel is decoded to light, then weighted by the Rec. 709
// primaries (0.2126, 0.7152, 0.0722), giving 0 for black and 1 for white. The
// default threshold, 0.1, is about 25 levels in sRGB mid-grays. The alpha
// channel is ignored. All images must have one size.
//
// Output, one row per step: `tick` (the later image's tick), `share` (changed
// pixels over all pixels, 0 to 1) and `maxChange` (the largest luminance
// change in that step). The CSV goes to `--out`, by default
// `<folder>/frame-jumps.csv`. The script prints the peak share, the tick it
// falls on, and the count of steps whose share is above 1% (`--step-share`).
//
// A pop shows as a spike of the share in one step; a transition spreads the
// same change over its ticks, so the peak share falls. With a still camera,
// every changed pixel is a level change.
//
// This is an analysis step, not a measurement. A Dyno run that records with
// `frames=every:1` would call it on the recording folder once the run ends and
// keep the CSV and the summary with the run's results. That wiring doesn't
// exist yet: today a person runs the script on a recording by hand.
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

/** The luminance change above which a pixel counts as changed. */
export const DEFAULT_THRESHOLD = 0.1;
/** A step whose share is above this counts in the summary: 1%. */
export const DEFAULT_STEP_SHARE = 0.01;
/** The recorder's file name for a tick's image. */
const IMAGE_NAME = /^frame-(\d{1,10})\.png$/;

/** Rec. 709 weights of the linear red, green and blue channels. */
const WEIGHT_R = 0.2126;
const WEIGHT_G = 0.7152;
const WEIGHT_B = 0.0722;

/** Light (0 to 1) for each 8-bit sRGB channel value: the IEC 61966-2-1 curve. */
const SRGB_TO_LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/**
 * The linear luminance (0 to 1) of an 8-bit sRGB color.
 * @param {number} r Red, 0 to 255.
 * @param {number} g Green, 0 to 255.
 * @param {number} b Blue, 0 to 255.
 * @returns {number}
 */
export function linearLuminance(r, g, b) {
  return (
    WEIGHT_R * SRGB_TO_LINEAR[r] +
    WEIGHT_G * SRGB_TO_LINEAR[g] +
    WEIGHT_B * SRGB_TO_LINEAR[b]
  );
}

/**
 * The linear luminance of every pixel of an image.
 * @param {Uint8Array} rgb Packed 8-bit sRGB, three bytes per pixel.
 * @returns {Float64Array}
 */
export function luminanceOf(rgb) {
  const count = Math.floor(rgb.length / 3);
  const out = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = linearLuminance(rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2]);
  }
  return out;
}

/**
 * How two images of one size differ.
 * @param {Float64Array} before Luminance of the earlier image.
 * @param {Float64Array} after Luminance of the later image.
 * @param {number} threshold A pixel counts when its change is more than this.
 * @returns {{ share: number, maxChange: number }} The share of pixels that
 *   changed by more than the threshold, and the largest change of any pixel.
 */
export function compareLuminance(before, after, threshold) {
  if (before.length !== after.length) {
    throw new Error("The two images have different sizes.");
  }
  let changed = 0;
  let maxChange = 0;
  for (let i = 0; i < before.length; i++) {
    const change = Math.abs(after[i] - before[i]);
    if (change > threshold) {
      changed++;
    }
    if (change > maxChange) {
      maxChange = change;
    }
  }
  return {
    share: before.length === 0 ? 0 : changed / before.length,
    maxChange,
  };
}

/**
 * The recorder's images in a folder, in tick order.
 * @param {string} folder
 * @returns {{ tick: number, path: string }[]}
 */
export function listImages(folder) {
  const found = [];
  for (const name of readdirSync(folder)) {
    const match = IMAGE_NAME.exec(name);
    if (match) {
      found.push({ tick: Number(match[1]), path: join(folder, name) });
    }
  }
  return found.sort((a, b) => a.tick - b.tick);
}

/**
 * Decodes a PNG to its linear luminance. The alpha channel is dropped.
 * @param {string} path
 * @returns {Promise<{ width: number, height: number, luminance: Float64Array }>}
 */
async function readLuminance(path) {
  const { data, info } = await sharp(path)
    .removeAlpha()
    .toColorspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 3) {
    throw new Error(`${path}: expected three color channels.`);
  }
  return {
    width: info.width,
    height: info.height,
    luminance: luminanceOf(data),
  };
}

/**
 * Walks a recording's images in tick order and compares each with the one
 * before. Only two images are in memory at once.
 * @param {string} folder The recording folder.
 * @param {{ threshold?: number, stepShare?: number }} [options]
 * @returns {Promise<{
 *   rows: { tick: number, share: number, maxChange: number }[],
 *   peakShare: number,
 *   peakTick: number,
 *   stepsAbove: number,
 * }>}
 */
export async function frameJumps(folder, options = {}) {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  const stepShare = options.stepShare ?? DEFAULT_STEP_SHARE;
  const images = listImages(folder);
  if (images.length < 2) {
    throw new Error(
      `${folder} holds ${images.length} rendered image${images.length === 1 ? "" : "s"} named frame-<tick>.png; at least two are needed.`,
    );
  }
  const rows = [];
  let previous = await readLuminance(images[0].path);
  for (const image of images.slice(1)) {
    const current = await readLuminance(image.path);
    if (current.width !== previous.width || current.height !== previous.height) {
      throw new Error(
        `The image of tick ${image.tick} is ${current.width}×${current.height}, but the one before it is ${previous.width}×${previous.height}.`,
      );
    }
    const { share, maxChange } = compareLuminance(
      previous.luminance,
      current.luminance,
      threshold,
    );
    rows.push({ tick: image.tick, share, maxChange });
    previous = current;
  }
  let peak = rows[0];
  for (const row of rows) {
    if (row.share > peak.share) {
      peak = row;
    }
  }
  return {
    rows,
    peakShare: peak.share,
    peakTick: peak.tick,
    stepsAbove: rows.filter((row) => row.share > stepShare).length,
  };
}

/**
 * The CSV text of a result's rows.
 * @param {{ tick: number, share: number, maxChange: number }[]} rows
 * @returns {string}
 */
export function formatCsv(rows) {
  const lines = ["tick,share,maxChange"];
  for (const row of rows) {
    lines.push(`${row.tick},${row.share},${row.maxChange}`);
  }
  return `${lines.join("\n")}\n`;
}

const USAGE = `Usage: node scripts/frameJumps.mjs <recording folder> [options]

Reads the recorder's images (frame-<tick>.png, saved with frames=every:1) in
tick order and compares each rendered image with the one before it.

Options:
  --threshold <n>   A pixel changed when its linear luminance moved by more
                    than n (0 to 1). Default ${DEFAULT_THRESHOLD}.
  --step-share <n>  A step counts in the summary when its share is above n.
                    Default ${DEFAULT_STEP_SHARE} (1%).
  --out <file>      Where the CSV goes. Default <folder>/frame-jumps.csv.
  --help            This text.

The CSV has one row per step: tick (the later image's), share (changed pixels
over all pixels, 0 to 1) and maxChange (the largest luminance change). The
script prints the peak share and the count of steps above the step share.

This is an analysis step, not a measurement. A Dyno run that records with
frames=every:1 would call it on the recording folder after the run and keep the
CSV and the summary with the run's results; that wiring isn't built yet.`;

/**
 * @param {string[]} argv Arguments after the script name.
 * @returns {{ folder?: string, threshold: number, stepShare: number, out?: string, help: boolean }}
 */
export function parseArgs(argv) {
  const result = {
    threshold: DEFAULT_THRESHOLD,
    stepShare: DEFAULT_STEP_SHARE,
    help: false,
  };
  const number = (name, text) => {
    const value = Number(text);
    if (text === undefined || text === "" || !Number.isFinite(value)) {
      throw new Error(`${name} needs a number.`);
    }
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      result.help = true;
    } else if (arg === "--threshold") {
      result.threshold = number(arg, argv[++i]);
    } else if (arg === "--step-share") {
      result.stepShare = number(arg, argv[++i]);
    } else if (arg === "--out") {
      result.out = argv[++i];
      if (!result.out) {
        throw new Error("--out needs a file name.");
      }
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option ${arg}.`);
    } else if (result.folder === undefined) {
      result.folder = arg;
    } else {
      throw new Error("Give one recording folder.");
    }
  }
  return result;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  if (args.help || args.folder === undefined) {
    console.log(USAGE);
    process.exitCode = args.help ? 0 : 2;
    return;
  }
  try {
    const result = await frameJumps(args.folder, args);
    const out = args.out ?? join(args.folder, "frame-jumps.csv");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, formatCsv(result.rows));
    const percent = (share) => `${(100 * share).toFixed(3)}%`;
    console.log(
      `${result.rows.length} steps, threshold ${args.threshold} in linear luminance.`,
    );
    console.log(
      `Peak share ${percent(result.peakShare)} (${result.peakShare}) at tick ${result.peakTick}.`,
    );
    console.log(
      `Steps above ${percent(args.stepShare)}: ${result.stepsAbove}.`,
    );
    console.log(`CSV: ${out}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
