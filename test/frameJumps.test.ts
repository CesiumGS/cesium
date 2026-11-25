// The jump statistic (scripts/frameJumps.mjs): the share of pixels whose linear
// luminance changes by more than a threshold between consecutive rendered
// images of a recording. Every test writes its own small PNGs into a temporary
// folder that is removed afterward.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  compareLuminance,
  formatCsv,
  frameJumps,
  linearLuminance,
  listImages,
  luminanceOf,
  parseArgs,
} from "../scripts/frameJumps.mjs";

const SIZE = 16;
const SCRIPT = new URL("../scripts/frameJumps.mjs", import.meta.url).pathname;

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "frame-jumps-"));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** One gray level, or a function of the pixel, as an RGB image of SIZE × SIZE. */
type Paint = number | ((x: number, y: number) => number);

/** Writes the recorder's `frame-<tick>.png`: gray levels, 8-bit sRGB. */
async function writeImage(
  tick: number,
  paint: Paint,
  size = SIZE,
  alpha = 255,
): Promise<void> {
  const data = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const level = typeof paint === "number" ? paint : paint(x, y);
      data.set([level, level, level, alpha], 4 * (y * size + x));
    }
  }
  await sharp(data, { raw: { width: size, height: size, channels: 4 } })
    .png()
    .toFile(join(folder, `frame-${tick}.png`));
}

/** A square block of `side` × `side` pixels at the corner, at one level. */
const block =
  (side: number, level: number, base = 0): Paint =>
  (x, y) =>
    x < side && y < side ? level : base;

describe("linear luminance", () => {
  it("is 0 for black and 1 for white", () => {
    expect(linearLuminance(0, 0, 0)).toBe(0);
    expect(linearLuminance(255, 255, 255)).toBeCloseTo(1, 12);
  });

  it("decodes sRGB: mid-gray 128 is 0.2158, not 0.5", () => {
    expect(linearLuminance(128, 128, 128)).toBeCloseTo(0.21586, 4);
  });

  it("weights the primaries by Rec. 709", () => {
    expect(linearLuminance(255, 0, 0)).toBeCloseTo(0.2126, 12);
    expect(linearLuminance(0, 255, 0)).toBeCloseTo(0.7152, 12);
    expect(linearLuminance(0, 0, 255)).toBeCloseTo(0.0722, 12);
  });

  it("reads packed RGB pixel by pixel", () => {
    const y = luminanceOf(Uint8Array.of(0, 0, 0, 255, 255, 255, 0, 255, 0));
    expect(Array.from(y)).toHaveLength(3);
    expect(y[0]).toBe(0);
    expect(y[1]).toBeCloseTo(1, 12);
    expect(y[2]).toBeCloseTo(0.7152, 12);
  });
});

describe("the share of one step", () => {
  it("is 0 for a still pair", async () => {
    await writeImage(0, block(6, 200, 30));
    await writeImage(1, block(6, 200, 30));
    const result = await frameJumps(folder);
    expect(result.rows).toEqual([{ tick: 1, share: 0, maxChange: 0 }]);
    expect(result.peakShare).toBe(0);
    expect(result.stepsAbove).toBe(0);
  });

  it("is the exact share for a known changed block", async () => {
    await writeImage(0, 0);
    await writeImage(1, block(4, 255)); // 16 of 256 pixels, black to white
    const { rows } = await frameJumps(folder);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.share).toBe(16 / 256);
    expect(rows[0]?.maxChange).toBeCloseTo(1, 12);
  });

  it("reports the largest change, not the largest share", async () => {
    await writeImage(0, 0);
    await writeImage(1, (x) => (x === 0 ? 255 : x === 1 ? 128 : 0));
    const { rows } = await frameJumps(folder);
    expect(rows[0]?.share).toBe(2 / SIZE); // two columns of sixteen changed
    expect(rows[0]?.maxChange).toBeCloseTo(1, 12);
    expect(
      compareLuminance(Float64Array.of(0, 0), Float64Array.of(0.3, 0.2), 0.1),
    ).toEqual({
      share: 1,
      maxChange: 0.3,
    });
  });

  it("counts a change in either direction", async () => {
    await writeImage(0, block(4, 255));
    await writeImage(1, 0);
    const { rows } = await frameJumps(folder);
    expect(rows[0]?.share).toBe(16 / 256);
  });

  it("ignores the alpha channel", async () => {
    await writeImage(0, 100, SIZE, 255);
    await writeImage(1, 100, SIZE, 10);
    const { rows } = await frameJumps(folder);
    expect(rows[0]).toEqual({ tick: 1, share: 0, maxChange: 0 });
  });
});

describe("pop and spread", () => {
  /** The first `count` pixels in raster order are white, the rest black. */
  const first =
    (count: number): Paint =>
    (x, y) =>
      y * SIZE + x < count ? 255 : 0;

  it("a pop spikes in one step, and a spread change's peak falls", async () => {
    // 20 pixels turn from black to white. Popped, all 20 change in one step.
    // Spread, the same 20 change over four steps, five at a time.
    await writeImage(0, 0);
    await writeImage(1, first(20));
    await writeImage(2, first(20));
    const pop = await frameJumps(folder);

    rmSync(folder, { recursive: true, force: true });
    folder = mkdtempSync(join(tmpdir(), "frame-jumps-"));
    await writeImage(0, 0);
    for (let step = 1; step <= 4; step++) {
      await writeImage(step, first(5 * step));
    }
    const spread = await frameJumps(folder);

    expect(pop.peakShare).toBe(20 / 256);
    expect(pop.peakTick).toBe(1);
    expect(spread.rows.map((row) => row.share)).toEqual([
      5 / 256,
      5 / 256,
      5 / 256,
      5 / 256,
    ]);
    expect(spread.peakShare).toBe(5 / 256);
    expect(spread.peakShare).toBeLessThan(pop.peakShare);
    // The same change in all, either way.
    const total = (rows: { share: number }[]) =>
      rows.reduce((sum, row) => sum + row.share, 0);
    expect(total(spread.rows)).toBeCloseTo(total(pop.rows), 12);
  });

  it("counts the steps above the step share, and finds the peak's tick", async () => {
    // 256 pixels: one pixel is 0.39%, so 2 changed pixels stay under 1%
    // and 4 pass it.
    await writeImage(0, 0);
    await writeImage(1, (x, y) => (y === 0 && x < 2 ? 255 : 0)); // 2 pixels
    await writeImage(2, (x, y) => (y === 0 && x < 2 ? 255 : 0)); // still
    await writeImage(3, (x, y) => (y === 0 && x < 6 ? 255 : 0)); // 4 more
    await writeImage(4, 0); // 6 back
    const result = await frameJumps(folder);
    expect(result.rows.map((row) => row.share)).toEqual([
      2 / 256,
      0,
      4 / 256,
      6 / 256,
    ]);
    expect(result.stepsAbove).toBe(2);
    expect(result.peakShare).toBe(6 / 256);
    expect(result.peakTick).toBe(4);
    const strict = await frameJumps(folder, { stepShare: 0.02 });
    expect(strict.stepsAbove).toBe(1);
  });
});

describe("the threshold and the linear luminance", () => {
  const share = async (from: number, to: number, threshold?: number) => {
    await writeImage(0, from);
    await writeImage(1, to);
    const { rows } = await frameJumps(
      folder,
      threshold === undefined ? {} : { threshold },
    );
    return rows[0]?.share;
  };

  it("defaults to 0.1: black to sRGB 89 stays under it, to 90 passes it", async () => {
    // Linear luminance of 89 is 0.0998 and of 90 is 0.1022.
    expect(linearLuminance(89, 89, 89)).toBeLessThan(0.1);
    expect(linearLuminance(90, 90, 90)).toBeGreaterThan(0.1);
    expect(await share(0, 89)).toBe(0);
    expect(await share(0, 90)).toBe(1);
  });

  it("takes another threshold", async () => {
    // Black to 128 changes the luminance by 0.2158; black to 160, by 0.3515.
    expect(await share(0, 128, 0.3)).toBe(0);
    expect(await share(0, 160, 0.3)).toBe(1);
    expect(await share(0, 128, 0.2)).toBe(1);
  });

  it("is more than the threshold, so a change equal to it doesn't count", () => {
    const share = (change: number) =>
      compareLuminance(
        Float64Array.of(0.5),
        Float64Array.of(0.5 + change),
        0.25,
      ).share;
    expect(share(0.25)).toBe(0);
    expect(share(0.2500001)).toBe(1);
  });

  it("measures light, not sRGB levels: the same level step counts more in the bright end", async () => {
    // 230 to 255 is 25 levels, 0.098 of the encoded range, but 0.209 of the light.
    expect(await share(230, 255)).toBe(1);
    // 0 to 25 is 25 levels too, but only 0.0097 of the light.
    expect(await share(0, 25)).toBe(0);
  });
});

describe("tick order", () => {
  it("follows the recorder's numbers, not the directory listing", async () => {
    // Sorted as text the ticks would run 10, 100, 2, 9.
    await writeImage(2, 0);
    await writeImage(9, 0);
    await writeImage(10, 255);
    await writeImage(100, 255);
    expect(listImages(folder).map((image) => image.tick)).toEqual([
      2, 9, 10, 100,
    ]);
    const { rows } = await frameJumps(folder);
    expect(rows.map((row) => [row.tick, row.share])).toEqual([
      [9, 0],
      [10, 1],
      [100, 0],
    ]);
  });

  it("leaves out files that aren't the recorder's images", async () => {
    await writeImage(0, 0);
    await writeImage(1, 255);
    writeFileSync(join(folder, "frame-jumps.csv"), "tick,share,maxChange\n");
    writeFileSync(join(folder, "frame-5.png.tmp"), "x");
    writeFileSync(join(folder, "notes.png"), "x");
    expect(listImages(folder).map((image) => image.tick)).toEqual([0, 1]);
    expect((await frameJumps(folder)).rows).toHaveLength(1);
  });
});

describe("a recording that can't be read", () => {
  it("needs at least two images", async () => {
    await expect(frameJumps(folder)).rejects.toThrow(/holds 0 rendered images/);
    await writeImage(0, 0);
    await expect(frameJumps(folder)).rejects.toThrow(/holds 1 rendered image /);
  });

  it("refuses images of two sizes, naming the tick", async () => {
    await writeImage(0, 0);
    await writeImage(1, 0, 8);
    await expect(frameJumps(folder)).rejects.toThrow(/tick 1 is 8×8.*16×16/);
  });
});

describe("the CSV and the command line", () => {
  it("writes the header and one row per step", () => {
    expect(
      formatCsv([
        { tick: 3, share: 0.25, maxChange: 0.5 },
        { tick: 4, share: 0, maxChange: 0 },
      ]),
    ).toBe("tick,share,maxChange\n3,0.25,0.5\n4,0,0\n");
  });

  it("parses the options and refuses the unknown", () => {
    expect(
      parseArgs([
        "rec",
        "--threshold",
        "0.2",
        "--step-share",
        "0.05",
        "--out",
        "x.csv",
      ]),
    ).toEqual({
      folder: "rec",
      threshold: 0.2,
      stepShare: 0.05,
      out: "x.csv",
      help: false,
    });
    expect(parseArgs(["rec"])).toMatchObject({
      threshold: 0.1,
      stepShare: 0.01,
    });
    expect(() => parseArgs(["--threshold"])).toThrow(/needs a number/);
    expect(() => parseArgs(["--threshold", "high"])).toThrow(/needs a number/);
    expect(() => parseArgs(["--nope"])).toThrow(/Unknown option/);
    expect(() => parseArgs(["a", "b"])).toThrow(/one recording folder/);
  });

  it("prints the peak share and the count above 1%, and writes the CSV", async () => {
    await writeImage(0, 0);
    await writeImage(1, block(4, 255));
    await writeImage(2, block(4, 255));
    const text = execFileSync(process.execPath, [SCRIPT, folder], {
      encoding: "utf8",
    });
    expect(text).toContain("2 steps");
    expect(text).toContain("Peak share 6.250%");
    expect(text).toContain("at tick 1");
    expect(text).toContain("Steps above 1.000%: 1.");
    expect(readFileSync(join(folder, "frame-jumps.csv"), "utf8")).toBe(
      "tick,share,maxChange\n1,0.0625,0.9999999999999999\n2,0,0\n".replace(
        "0.9999999999999999",
        String(linearLuminance(255, 255, 255)),
      ),
    );
  });

  it("says in its help that a Dyno run would call it, and uses no bare 'frame'", () => {
    const help = execFileSync(process.execPath, [SCRIPT, "--help"], {
      encoding: "utf8",
    });
    expect(help).toMatch(/Dyno run/);
    expect(help).toMatch(/tick/);
    // "frame" appears only inside the recorder's names and option.
    const bare = help.replace(
      /frame-<tick>\.png|frames=every:1|frame-jumps\.csv/g,
      "",
    );
    expect(bare).not.toMatch(/\bframes?\b/i);
  });

  it("exits 1 with a message on a folder with too few images", () => {
    expect(() =>
      execFileSync(process.execPath, [SCRIPT, folder], {
        encoding: "utf8",
        stdio: "pipe",
      }),
    ).toThrow(/at least two are needed/);
  });
});
