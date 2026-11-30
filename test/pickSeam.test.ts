import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { pickReadbacks, pickResolvers } from "./pickSeam.ts";
import { featureProgram } from "./renderFeatureSeam.ts";

/**
 * The pick seam (CS-1607, docs/design/pick-query-service.md, section 1): no
 * code outside `scene/query/picks/` settles a pick, and no code outside the
 * renderer tier (`render/`) touches a pick's readback. It is scoped to pick
 * readbacks: rays (`scene/world/rays.ts`), patches (`scene/world/patches.ts`)
 * and render targets (`scene/renderTarget.ts`) read back in the scene tier.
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
});
