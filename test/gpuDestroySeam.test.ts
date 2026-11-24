import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { gpuDestroys } from "./gpuDestroySeam.ts";
import { featureProgram } from "./renderFeatureSeam.ts";

/**
 * The GPU-destroy seam (CS-972): anywhere in packages/core/src, a GPU
 * buffer, texture or query set is destroyed only through `destroyGpu`
 * (gpu/deferredDestroys.ts), so one
 * freed while a tick's command buffers are recorded is destroyed after the
 * tick's submit, which binds it, and one freed outside a tick at once.
 * Code a host runs inside a tick (a post stage's `perView`) may revoke a
 * render feature, remove a view or a world, remove a draw or add a mesh
 * that grows a slab; none of them can make WebGPU refuse that submit.
 */

const repo = fileURLToPath(new URL("..", import.meta.url));
const src = join(repo, "packages", "core", "src");

/**
 * Direct destroys allowed, "<file>:<receiver>" with the reason. Empty: every
 * one goes through the list, engine teardown and async image loads too,
 * since outside a tick the list destroys at once.
 */
const ALLOWED: Readonly<Record<string, string>> = {};

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === "generated" ? [] : files(path);
    }
    return name.endsWith(".ts") ? [path] : [];
  });
}

describe("the GPU-destroy seam's detector flags bypasses", () => {
  it("a destroy of a buffer, a texture or a query set, under any name", () => {
    const path = join(src, "scene", "plantedDestroy.ts");
    const program = featureProgram([], {
      [path]: `export function planted(
  b: GPUBuffer,
  t: GPUTexture | undefined,
  byName: Map<string, GPUBuffer>,
  q: GPUQuerySet,
  other: { destroy(): void },
): void {
  b.destroy();
  t?.destroy();
  byName.get("x")?.destroy();
  const alias = b;
  alias.destroy();
  q.destroy();
  other.destroy();
  [b].forEach((x) => x.destroy());
}`,
    });
    expect(
      gpuDestroys(program, program.getSourceFile(path)!).map(
        (d) => `${d.line} ${d.receiver}`,
      ),
    ).toEqual(["8 b", "9 t", '10 byName.get("x")', "12 alias", "13 q", "15 x"]);
  });
});

describe("the GPU-destroy seam", () => {
  let scanned: string[];
  let program: ReturnType<typeof featureProgram>;
  beforeAll(() => {
    scanned = files(src);
    program = featureProgram(scanned);
  }, 120_000);

  it("destroys GPU buffers and textures in the engine only through destroyGpu", () => {
    const violations: string[] = [];
    const allowed = new Set<string>();
    for (const path of scanned) {
      const where = relative(repo, path).replaceAll("\\", "/");
      for (const d of gpuDestroys(program, program.getSourceFile(path)!)) {
        const key = `${where}:${d.receiver}`;
        if (key in ALLOWED) {
          allowed.add(key);
        } else {
          violations.push(
            `${where}:${d.line} destroys ${d.receiver} at once (use destroyGpu)`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
    // Each allowance still holds: a stale one would let a destroy in unseen.
    expect([...allowed].sort()).toEqual(Object.keys(ALLOWED).sort());
    // The scan reads the folders: it isn't empty by mistake.
    expect(scanned.length).toBeGreaterThan(300);
  }, 120_000);
});
