// The patch shaders' layout agrees with the CPU's (src/brep/gpuPatches.ts):
// the span record's word offsets, the dice's uniform, the record flag, the
// chunk's packing and the vertex entries' boundary.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  NO_TRIM,
  SPAN,
  SPAN_NEEDS_TRIM,
  SPAN_REVERSED,
  SPAN_WORDS,
  TRIM_PENDING,
} from "../packages/core/src/brep/gpuPatches.ts";
import {
  TRIM_BAND_WORDS,
  TRIM_HEADER_WORDS,
  TRIM_SEGMENT_WORDS,
} from "../packages/core/src/brep/gpuTrims.ts";
import {
  PATCH_CHUNK_CELLS,
  PATCH_ISO_SHIFT,
  RecordFlags,
} from "../packages/core/src/render/layout.ts";
import { patchChunkIndices } from "../packages/core/src/render/drawArguments.ts";
import {
  CHUNK_BYTES,
  PATCH_DICE_BYTES,
} from "../packages/core/src/scene/world/patches.ts";
import { SURFACE_VERTEX_BOUNDARY } from "../packages/core/src/shaders/link/index.ts";

const source = (path: string) =>
  readFileSync(new URL(`../packages/core/${path}`, import.meta.url), "utf8");

/** `public static const uint NAME = n;` of a Slang module, by name. */
function constants(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of text.matchAll(
    /(?:public\s+)?static\s+const\s+uint\s+(\w+)\s*=\s*(\d+)u\s*;/g,
  )) {
    out.set(m[1]!, Number(m[2]));
  }
  return out;
}

describe("patch.slang", () => {
  const patch = constants(source("src/shaders/patch.slang"));

  it("reads the span record where gpuPatches.ts writes it", () => {
    expect(patch.get("SPAN_WORDS")).toBe(SPAN_WORDS);
    const names: Record<string, number> = {
      SPAN_KIND: SPAN.kind,
      SPAN_DEGREES: SPAN.degrees,
      SPAN_FACE: SPAN.face,
      SPAN_CONTROLS: SPAN.controls,
      SPAN_ORIGIN: SPAN.origin,
      SPAN_AXIS_X: SPAN.axisX,
      SPAN_AXIS_Y: SPAN.axisY,
      SPAN_PARAMS: SPAN.params,
      SPAN_DOMAIN: SPAN.domain,
      SPAN_RECT: SPAN.rect,
      SPAN_CORNER: SPAN.corner,
      SPAN_SPHERE: SPAN.sphere,
      SPAN_FACE_SPHERE: SPAN.faceSphere,
      SPAN_DENSITY: SPAN.density,
      SPAN_SPEED: SPAN.speed,
      SPAN_TRIM: SPAN.trim,
      SPAN_FACE_EXTENT: SPAN.faceExtent,
    };
    for (const [name, word] of Object.entries(names)) {
      expect(patch.get(name), name).toBe(word);
    }
    expect(patch.get("SPAN_REVERSED_BIT")).toBe(SPAN_REVERSED);
    expect(patch.get("SPAN_NEEDS_TRIM_BIT")).toBe(SPAN_NEEDS_TRIM);
  });

  it("agrees with the surface kinds, in the order form.ts numbers them", () => {
    expect([
      patch.get("KIND_PLANE"),
      patch.get("KIND_CYLINDER"),
      patch.get("KIND_CONE"),
      patch.get("KIND_SPHERE"),
      patch.get("KIND_TORUS"),
    ]).toEqual([0, 1, 2, 3, 4]);
    // The vertex stage's Bézier branch is the kind after them.
    expect(source("src/shaders/surface.slang")).toMatch(/s\.kind == 5u/);
  });

  it("makes chunks of 4 × 4 cells of at most 64 a side, drawn indexed", () => {
    expect(patch.get("CHUNK_CELLS")).toBe(4);
    expect(PATCH_CHUNK_CELLS).toBe(patch.get("CHUNK_CELLS"));
    expect(patch.get("MAX_CELLS")).toBe(64);
    // The chunk's packing holds the counts and origins in a byte each.
    expect(patch.get("MAX_CELLS")!).toBeLessThan(256);
    // The chunk's vertices are a (n + 1)² grid of 16-bit indices, row by row.
    const side = PATCH_CHUNK_CELLS + 1;
    expect(side * side).toBeLessThan(65536);
    const indices = patchChunkIndices();
    expect(indices).toHaveLength(6 * PATCH_CHUNK_CELLS * PATCH_CHUNK_CELLS);
    expect(Math.max(...indices)).toBe(side * side - 1);
    // Every vertex is used, and each cell's two triangles share its diagonal.
    expect(new Set(indices).size).toBe(side * side);
    expect([...indices.slice(0, 6)]).toEqual([
      0,
      1,
      side + 1,
      0,
      side + 1,
      side,
    ]);
  });
});

describe("the trim test", () => {
  const coverage = source("src/shaders/coverage.slang");
  const words = constants(coverage);
  const surface = source("src/shaders/surface.slang");
  const patch = constants(source("src/shaders/patch.slang"));

  it("reads the trim data where gpuTrims.ts writes it", () => {
    expect(words.get("COVERAGE_HEADER")).toBe(TRIM_HEADER_WORDS);
    expect(words.get("COVERAGE_BAND_WORDS")).toBe(TRIM_BAND_WORDS);
    expect(words.get("COVERAGE_PIECE_WORDS")).toBe(TRIM_SEGMENT_WORDS);
    // A piece: x0 y0 x1 y1 x2 y2, the reach, the sign.
    for (const [offset, word] of [
      ["s + 6u", "the reach"],
      ["s + 1u", "y0"],
      ["s + 5u", "y2"],
      ["s + 3u", "y1"],
      ["s + 2u", "x1"],
      ["s + 4u", "x2"],
      ["s + 7u", "the sign"],
    ] as const) {
      expect(coverage, word).toContain(`words[${offset}]`);
    }
    // A band: the list's offset, its count, its winding.
    expect(coverage).toContain("words[record + 1u]");
    expect(coverage).toContain("words[record + 2u]");
  });

  it("agrees with the span's trim words", () => {
    expect(patch.get("NO_TRIM")).toBe(NO_TRIM);
    expect(patch.get("TRIM_PENDING")).toBe(TRIM_PENDING);
  });

  it("carries the trim data's offset in the instance varying, one more than it, and reads it in the trimmed fragments", () => {
    expect(surface).toMatch(/s\.trim >= TRIM_PENDING \? 0u : s\.trim \+ 1u/);
    expect(surface).toMatch(/out\.ids\.z = patchData\.trim;/);
    expect(surface).toMatch(
      /covers\(vertices, r\.positionOffset \+ at - 1u, in\.uv, reach\)/,
    );
    // The derivative before any branch, in uniform control flow.
    expect(surface).toMatch(
      /bool trimCovered\(SurfaceVaryings in\) \{\s*float2 reach = 0\.5 \* fwidth\(in\.uv\);/,
    );
  });

  it("has fragment entries the trimmed pipelines name", () => {
    const context = source("src/scene/RenderContext.ts");
    for (const name of ["fsTrimmed", "shadowTrimmedFs", "prepassTrimmedFs"]) {
      expect(surface).toMatch(new RegExp(`\\b${name}\\(`));
      expect(context).toContain(`"${name}"`);
    }
  });
});

describe("the dice and the vertex stage", () => {
  const dice = source("src/shaders/dice.slang");
  const surface = source("src/shaders/surface.slang");

  it("take the parameters the world writes: 8 words", () => {
    const block = /struct PatchDice \{([^}]*)\}/.exec(dice)![1]!;
    const fields = [...block.matchAll(/\b(?:uint|float)\s+\w+\s*;/g)];
    expect(fields).toHaveLength(8);
    expect(PATCH_DICE_BYTES).toBe(32);
    expect(CHUNK_BYTES).toBe(16);
    expect(dice).toContain("chunks[first + c] = uint4(");
  });

  it("agree on a chunk's packing: origin and counts a byte each", () => {
    expect(dice).toContain("i0 | (j0 << 8u) | (nu << 16u) | (nv << 24u)");
    expect(surface).toContain("(packed >> 16u) & 255u");
    expect(surface).toContain("(packed >> 24u) & 255u");
    expect(surface).toContain("(packed & 255u)");
    expect(surface).toContain("((packed >> 8u) & 255u)");
  });

  it("agree on the record flag", () => {
    expect(RecordFlags.patches).toBe(128);
    expect(surface).toMatch(/bool patched = \(r\.flags & 128u\) != 0u;/);
  });

  it("agree on the display flags and where the iso lines' divisions are", () => {
    const words = constants(surface);
    expect(words.get("PATCH_WIRE_BIT")).toBe(RecordFlags.patchWire);
    expect(words.get("PATCH_ISO_BIT")).toBe(RecordFlags.patchIso);
    expect(words.get("PATCH_FLAT_BIT")).toBe(RecordFlags.patchFlat);
    expect(words.get("PATCH_LINES_ONLY_BIT")).toBe(RecordFlags.patchLinesOnly);
    expect(words.get("PATCH_ISO_SHIFT")).toBe(PATCH_ISO_SHIFT);
    // The divisions' byte, bits 16 to 23, holds no flag, and no two flags
    // share a bit: writing one changes neither another nor the divisions.
    const divisions = (255 << PATCH_ISO_SHIFT) >>> 0;
    const flags = Object.entries(RecordFlags);
    for (const [name, flag] of flags) {
      expect(Number.isInteger(flag), name).toBe(true);
      expect(flag > 0 && flag <= 0xffffffff, name).toBe(true);
      expect((flag & divisions) >>> 0, name).toBe(0);
    }
    for (let i = 0; i < flags.length; i++) {
      for (let j = i + 1; j < flags.length; j++) {
        const [a, x] = flags[i]!;
        const [b, y] = flags[j]!;
        expect((x & y) >>> 0, `${a} and ${b}`).toBe(0);
      }
    }
  });

  it("carry the dice grid's coordinates and the face's extent in the tangent slot of a patch draw", () => {
    expect(surface).toMatch(
      /out\.tangent = float4\(patchData\.grid, patchData\.extent\);/,
    );
    // Only the fragment stage's lines read them, in uniform control flow.
    expect(surface).toMatch(
      /PatchWidths patchWidths\(SurfaceVaryings in\) \{[^}]*fwidth\(in\.tangent\.x\)/,
    );
  });

  it("evaluate a draw once: through the common vertex function", () => {
    expect(surface.match(/placeVertex\(/g)!.length).toBe(1);
    expect(surface).toMatch(
      /surfacePatchVertex\(uint vertexIndex, uint4 chunk\) \{\s*patchChunk = chunk;\s*return vertexOut\(vertexIndex, chunk\.x, true\);/,
    );
  });

  it("have vertex entries the boundary requires, and the wrapper provides", () => {
    const wgsl = source("src/shaders/surfaceVertex.wgsl");
    for (const name of ["vsPatch", "vsPatchDepth", "vsPatchPick"]) {
      expect(wgsl).toMatch(
        new RegExp(
          `fn ${name}\\(@builtin\\(vertex_index\\) vertexIndex: u32, @location\\(0\\) chunk: vec4u\\)`,
        ),
      );
      expect(SURFACE_VERTEX_BOUNDARY.provides).toContain(name);
    }
    // The pass's, the depth's and the pick variant's.
    expect(
      SURFACE_VERTEX_BOUNDARY.requires.filter(
        (r) => r.params[1] === "vec4<u32>",
      ),
    ).toHaveLength(3);
  });
});
