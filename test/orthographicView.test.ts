// An orthographic view on the GPU (CS-218): a camera with
// `setOrthographic` writes the view block a given orthographic matrix at
// the view's aspect writes, whose shader forms (rays from their origins,
// depth through the matrix, no stars or glare for parallel rays) are
// CS-1117's and CS-1297's; and a change of its height or planes wakes the
// engine's on-demand loop.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import { OffscreenTarget } from "../packages/core/src/scene/renderTarget.ts";
import { projectionFromOrthographicHeight } from "../packages/core/src/scene/projection.ts";
import { VIEW_STRIDE } from "../packages/core/src/render/layout.ts";
import { ViewLayout } from "../packages/core/src/render/generated/layouts.ts";
import { fakeEngine } from "./fakeGpu.ts";

let engine: Engine;
const created: View[] = [];

beforeAll(async () => {
  engine = await fakeEngine();
});

afterEach(() => {
  for (const view of created.splice(0)) {
    engine.removeView(view);
  }
});

function view(width: number, height: number): View {
  const world = engine.createWorld({
    maxDraws: 4,
    vertexBytes: 1 << 12,
    indexBytes: 1 << 12,
  });
  const v = engine.addView({
    target: new OffscreenTarget(width, height),
    world,
  });
  created.push(v);
  v.camera.position.set([6_378_137 + 300, 10, -20]);
  v.camera.direction.set([-1, 0, 0]);
  v.camera.orient(Float64Array.of(0, 0, 1));
  return v;
}

/** The view's block as last written to the staging buffer. */
function written(v: View): Float32Array {
  const slot = engine.raster.viewFrames.get(v)!.slot;
  const words = ViewLayout.size / 4;
  const stride = VIEW_STRIDE / 4;
  return engine.raster.viewData.slice(slot * stride, slot * stride + words);
}

/** Renders once; the view's block as written to the staging buffer. */
function block(v: View): Float32Array {
  engine.renderFrame();
  return written(v);
}

/**
 * Two views' blocks from one render (so the clock's lane agrees), without
 * the view's own bit, which differs by view.
 */
function blocks(a: View, b: View): [number[], number[]] {
  engine.renderFrame();
  const own = ViewLayout.viewBit / 4;
  const strip = (words: Float32Array) =>
    Array.from(words).filter((_, i) => i !== own);
  return [strip(written(a)), strip(written(b))];
}

interface Internals {
  viewChanged(view: View): boolean;
}

describe("an orthographic view", () => {
  it("writes the view block of the orthographic matrix made for its aspect", () => {
    const ortho = view(64, 32);
    ortho.camera.setOrthographic({ height: 200, near: -50, far: 700 });
    const given = view(64, 32);
    given.camera.setProjection(
      projectionFromOrthographicHeight(200, 2, -50, 700),
    );
    const [a, b] = blocks(ortho, given);
    expect(a).toEqual(b);
    expect(a.every(Number.isFinite)).toBe(true);
  });

  it("follows its view's aspect when the view is another size", () => {
    const tall = view(32, 64);
    tall.camera.setOrthographic({ height: 200, near: -50, far: 700 });
    const given = view(32, 64);
    given.camera.setProjection(
      projectionFromOrthographicHeight(200, 0.5, -50, 700),
    );
    const [a, b] = blocks(tall, given);
    expect(a).toEqual(b);
  });

  it("wakes the on-demand loop when its height or planes change, and not otherwise", () => {
    const v = view(64, 32);
    v.camera.setOrthographic({ height: 200, near: -50, far: 700 });
    const internals = engine as unknown as Internals;
    block(v);
    internals.viewChanged(v);
    expect(internals.viewChanged(v)).toBe(false);
    // Written without a version bump: only the fingerprint sees it.
    (v.camera as unknown as { ortho_: object }).ortho_ = Object.freeze({
      height: 201,
      near: -50,
      far: 700,
    });
    expect(internals.viewChanged(v)).toBe(true);
    expect(internals.viewChanged(v)).toBe(false);
    v.camera.near = -60;
    expect(internals.viewChanged(v)).toBe(true);
  });
});
