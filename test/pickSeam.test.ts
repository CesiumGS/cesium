import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { pickEncodes, pickReadbacks, pickResolvers } from "./pickSeam.ts";
import { featureProgram } from "./renderFeatureSeam.ts";

/**
 * The pick seam (CS-1607, docs/design/pick-query-service.md, section 1): no
 * code outside `scene/query/picks/` settles a pick, and no code outside the
 * renderer tier (`render/`) touches a pick's readback. It is scoped to pick
 * readbacks: rays (`scene/world/rays.ts`), patches (`scene/world/patches.ts`)
 * and render targets (`scene/renderTarget.ts`) read back in the scene tier.
 * A pick is encoded only behind `RenderDevice.encodePicks` (CS-1608): the
 * pick query service is the one caller of it, and the renderer's pick encoders
 * and pipelines are used only by the files that make up the device's tick.
 * Each finding names its line, as the other seam tests do.
 */

// A hang guard, not a budget: the scan builds a TypeScript program over the
// engine's sources, as test/gpuDestroySeam.test.ts does.
const HANG_GUARD_MS = 300_000;
vi.setConfig({ testTimeout: HANG_GUARD_MS, hookTimeout: HANG_GUARD_MS });

const repo = fileURLToPath(new URL("..", import.meta.url));
const src = join(repo, "packages", "core", "src");

/** Where a pick may be settled. */
const SERVICE = "packages/core/src/scene/query/picks/";
/** The renderer tier, where pick readbacks live. */
const RENDERER = "packages/core/src/render/";
/** The renderer's files that make up the device's tick: where its pick encoders are called. */
const TICK_FILES = new Set([
  "packages/core/src/render/webgpuDevice.ts",
  "packages/core/src/render/view/renderTick.ts",
  "packages/core/src/render/view/outputPasses.ts",
  "packages/core/src/render/view/picks.ts",
  "packages/core/src/render/view/pickDomain.ts",
]);

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === "generated" ? [] : files(path);
    }
    return name.endsWith(".ts") ? [path] : [];
  });
}

describe("the pick seam's detector flags bypasses", () => {
  it("a resolver called, or a promise of a pick made, under any name", () => {
    const path = join(src, "scene", "plantedPick.ts");
    const program = featureProgram([], {
      [path]: `import type { PickResult, PickPositionResult } from "./View.ts";
import type { CorePick } from "./pick.ts";
import type { PendingOperations } from "./pendingOperations.ts";
import type { PickOutcome } from "./query/picks/pickService.ts";
export function planted(
  waiting: { resolve?: (r: PickResult | undefined) => void },
  byName: Map<string, (p: CorePick | undefined) => void>,
  other: (n: number) => void,
  ops: PendingOperations<PickOutcome<unknown>>,
  loads: PendingOperations<number>,
): Promise<PickPositionResult | undefined> {
  waiting.resolve?.(undefined);
  const alias = byName.get("x")!;
  alias(undefined);
  other(1);
  void Promise.resolve<PickResult | undefined>(undefined);
  ops.settle(1, { value: undefined, reason: "failed", bound: undefined });
  loads.settle(1, 2);
  return new Promise<PickPositionResult | undefined>((r) => r(undefined));
}`,
    });
    expect(
      pickResolvers(program, program.getSourceFile(path)!).map(
        (f) => `${f.line} ${f.what}`,
      ),
    ).toEqual([
      "12 settles a pick (waiting.resolve)",
      "14 settles a pick (alias)",
      "16 makes a promise of a pick",
      "17 settles a pick (ops.settle)",
      "19 makes a promise of a pick",
      // The promise's own executor settles it: the same line.
      "19 settles a pick (r)",
    ]);
  });

  it("a pick's readback touched, under any name", () => {
    const path = join(src, "scene", "plantedReadback.ts");
    const program = featureProgram([], {
      [path]: `import type { Engine } from "./Engine.ts";
export function planted(engine: Engine): void {
  const pending = engine.raster.picks;
  void pending[0]?.readback.mapAsync(GPUMapMode.READ);
  engine.raster.pickReadback.length = 0;
  void engine.raster.meters;
}`,
    });
    expect(
      pickReadbacks(program, program.getSourceFile(path)!).map(
        (f) => `${f.line} ${f.what}`,
      ),
    ).toEqual([
      "3 touches a pick readback (engine.raster.picks)",
      "4 touches a pick readback (pending[0]?.readback)",
      "5 touches a pick readback (engine.raster.pickReadback)",
    ]);
  });
});

describe("the pick seam's detector flags encodes outside encodePicks", () => {
  it("a call of the seam, of a renderer pick encoder, or a pick pipeline, under any name", () => {
    const path = join(src, "scene", "plantedEncode.ts");
    const program = featureProgram([], {
      [path]: `import type { RenderDevice } from "./renderSeam.ts";
import type { RenderContext } from "./RenderContext.ts";
import { encodePick as encode } from "../render/view/picks.ts";
import { resolvePicks } from "../render/view/picks.ts";
import type { View } from "./View.ts";
export function planted(
  device: RenderDevice,
  view: View,
  ctx: RenderContext,
): void {
  device.encodePicks(view, []);
  encode(undefined as never, undefined as never, undefined as never, undefined as never);
  resolvePicks(undefined as never, []);
  void ctx.pipelines.pick;
  void ctx.pipelines.pickGather;
  void ctx.pipelines.opaque;
}`,
    });
    expect(
      pickEncodes(program, program.getSourceFile(path)!).map(
        (f) => `${f.line} ${f.what}`,
      ),
    ).toEqual([
      "11 calls the encode seam (device.encodePicks)",
      "12 encodes a pick outside encodePicks (encode)",
      "13 encodes a pick outside encodePicks (resolvePicks)",
      "14 uses a pick pipeline (ctx.pipelines.pick)",
      "15 uses a pick pipeline (ctx.pipelines.pickGather)",
    ]);
  });
});

describe("the pick seam", () => {
  let scanned: string[];
  let program: ReturnType<typeof featureProgram>;
  beforeAll(() => {
    scanned = files(src);
    program = featureProgram(scanned);
  });

  it("settles picks only in the pick query service", () => {
    const violations: string[] = [];
    let inService = 0;
    for (const path of scanned) {
      const where = relative(repo, path).replaceAll("\\", "/");
      const found = pickResolvers(program, program.getSourceFile(path)!);
      if (where.startsWith(SERVICE)) {
        inService += found.length;
        continue;
      }
      for (const f of found) {
        violations.push(`${where}:${f.line} ${f.what}`);
      }
    }
    expect(violations).toEqual([]);
    // The service itself is scanned, and settles there: the scan isn't empty by mistake.
    expect(inService).toBeGreaterThan(0);
    expect(scanned.length).toBeGreaterThan(300);
  });

  it("touches pick readbacks only in the renderer tier", () => {
    const violations: string[] = [];
    let inRenderer = 0;
    for (const path of scanned) {
      const where = relative(repo, path).replaceAll("\\", "/");
      const found = pickReadbacks(program, program.getSourceFile(path)!);
      if (where.startsWith(RENDERER)) {
        inRenderer += found.length;
        continue;
      }
      for (const f of found) {
        violations.push(`${where}:${f.line} ${f.what}`);
      }
    }
    expect(violations).toEqual([]);
    expect(inRenderer).toBeGreaterThan(0);
  });

  it("encodes picks only behind encodePicks", () => {
    const violations: string[] = [];
    let called = 0;
    let used = 0;
    for (const path of scanned) {
      const where = relative(repo, path).replaceAll("\\", "/");
      for (const f of pickEncodes(program, program.getSourceFile(path)!)) {
        // The service calls the seam; the tick's own files call their encoders.
        const allowed = f.what.startsWith("calls the encode seam")
          ? where.startsWith(SERVICE)
          : TICK_FILES.has(where);
        if (allowed) {
          if (f.what.startsWith("calls")) {
            called++;
          } else {
            used++;
          }
        } else {
          violations.push(`${where}:${f.line} ${f.what}`);
        }
      }
    }
    expect(violations).toEqual([]);
    // The scan sees the seam call and the tick's encoders: it isn't empty by mistake.
    expect(called).toBeGreaterThan(0);
    expect(used).toBeGreaterThan(0);
  });
});
