// Watertight seams' shader side (CS-1734): a skirt comes off only on the
// vertex stage's exact path. The CPU takes an edge's skirt away once its
// stitch is built (streaming/tileSeams.ts); it can't tell whether the cull
// kernel accepted the draw's transform and placement. Off the exact path the
// tile and its stitch round apart, so the skirt has to stay.
//
// The intent is checked on the Slang sources; `npm run shaders:check` ties
// the generated WGSL to them, so the WGSL check below only asks that each
// exact offset is written under its test, whatever slangc names things.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  RecordFlags,
  SKIRTS_OFF_SHIFT,
} from "../packages/core/src/render/layout.ts";

const read = (path: string) =>
  readFileSync(
    new URL(`../packages/core/src/shaders/${path}`, import.meta.url),
    "utf8",
  );

/** Source text with every run of white space made one space. */
const flat = (text: string) => text.replace(/\s+/g, " ");

describe("watertight seams' skirts in the shaders (CS-1734)", () => {
  it("raise a skirt only on the exact path (surface.slang)", () => {
    const surface = flat(read("surface.slang"));
    const exact = surface.indexOf("bool seamExact = p.drawn.w > 0.5;");
    const raise = surface.search(
      /if \(seamExact && [^{]*skirtOff\(r, vertexIndex\)\) \{/,
    );
    expect(exact).toBeGreaterThan(0);
    expect(
      raise,
      "the skirt's rise guarded by seamExact first",
    ).toBeGreaterThan(exact);
  });

  it("write the exact offset only when seamDrawn gives one, keeping a refused transform's placed translation (cull.slang)", () => {
    const cull = flat(read("cull.slang"));
    const placed = cull.indexOf("items[i] = drawItem(m, drawn,");
    const guarded = cull.search(
      /float4 exact = seamDrawn\(r, t\); if \(exact\.w > 0\.5\) \{ items\[i\]\.drawn = exact; \}/,
    );
    expect(placed).toBeGreaterThan(0);
    expect(guarded, "the exact write, under its test").toBeGreaterThan(placed);
    // No unguarded write of seamDrawn's result.
    expect(cull).not.toMatch(/\.drawn = seamDrawn\(/);
  });

  it("guard each of the generated kernels' exact writes (cull.wgsl)", () => {
    const cull = flat(read("generated/cull.wgsl"));
    const calls = [...cull.matchAll(/= seamDrawn_\d+\(/g)];
    // Both kernels (cullRecords, cullRecordsOccluded).
    expect(calls.length).toBe(2);
    for (const call of calls) {
      const after = cull.slice(call.index, call.index + 200);
      expect(after, "a w > 0.5 test right after the call").toMatch(
        /\.w\) > 0\.5f\)/,
      );
    }
  });

  it("share the exact flag and the skirts' bits with layout.ts", () => {
    const common = read("common.slang");
    expect(common).toContain(
      `public static const uint SEAM_EXACT_FLAG = ${RecordFlags.seamExact}u;`,
    );
    expect(common).toContain(
      `public static const uint SKIRTS_OFF_SHIFT = ${SKIRTS_OFF_SHIFT}u;`,
    );
    // Four bits, one per edge, from the shift.
    expect(RecordFlags.skirtsOff).toBe((0xf << SKIRTS_OFF_SHIFT) >>> 0);
  });
});
