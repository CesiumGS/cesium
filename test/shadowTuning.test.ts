// The sun's shadows' development knobs (CS-166): the receiver offset each
// view writes into its `Shadows` uniform, the casters' depth bias the
// pipelines are made with, and the shader's choice of the normal a
// receiver is pushed along under a placement.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  createShadowCascades,
  SHADOWS_SIZE,
  SHADOWS_STRIDE,
  writeShadows,
} from "../packages/core/src/scene/shadows.ts";
import {
  casterBiasForPipelines,
  DEFAULT_SHADOW_CASTER_BIAS,
  DEFAULT_SHADOW_TUNING,
  MAX_NORMAL_OFFSET_TEXELS,
  SHADOW_OFFSET_NORMALS,
  shadowCasterBias,
  shadowTuneRow,
  shadowTuningOf,
} from "../packages/core/src/scene/shadowTuning.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import { NodeSlots } from "../packages/core/src/scene/containment.ts";
import {
  fakeDevice,
  installFakeNavigator,
  installGpuGlobals,
} from "./fakeGpu.ts";

const surface = readFileSync(
  fileURLToPath(
    new URL("../packages/core/src/shaders/surface.slang", import.meta.url),
  ),
  "utf8",
);

/** A stand-in view: the tuning is keyed on the object alone. */
/** A view as the tuning reads it: its slots, where the tuning lives. */
const aView = () => ({ slots: new NodeSlots() }) as unknown as View;

describe("a view's receiver offset", () => {
  it("is 2 texels along the interpolated normal until tuned", () => {
    expect(DEFAULT_SHADOW_TUNING).toEqual({
      normalOffsetTexels: 2,
      offsetNormal: "geometric",
      skirtCasters: true,
    });
    expect(shadowTuneRow(undefined)).toEqual([2, 0, 0]);
    expect(shadowTuneRow(aView())).toEqual([2, 0, 0]);
  });

  it("is the view's own object, and the row follows what is set on it", () => {
    const view = aView();
    const tuning = shadowTuningOf(view);
    expect(shadowTuningOf(view)).toBe(tuning);
    tuning.normalOffsetTexels = 4;
    tuning.offsetNormal = "geometric";
    expect(shadowTuneRow(view)).toEqual([4, 0, 0]);
    // Another view keeps the defaults.
    expect(shadowTuneRow(aView())).toEqual([2, 0, 0]);
  });

  it("clamps the offset to [0, 16] texels, and a value that isn't a number to 0", () => {
    const view = aView();
    const tuning = shadowTuningOf(view);
    tuning.normalOffsetTexels = 100;
    expect(shadowTuneRow(view)[0]).toBe(MAX_NORMAL_OFFSET_TEXELS);
    tuning.normalOffsetTexels = -1;
    expect(shadowTuneRow(view)[0]).toBe(0);
    tuning.normalOffsetTexels = Number.NaN;
    expect(shadowTuneRow(view)[0]).toBe(0);
  });

  it("says 1 only when the cascades leave skirts out, so a zeroed row is today's casters", () => {
    const view = aView();
    expect(shadowTuneRow(view)[2]).toBe(0);
    shadowTuningOf(view).skirtCasters = false;
    expect(shadowTuneRow(view)[2]).toBe(1);
  });

  it("reads a normal it doesn't know as the default", () => {
    const view = aView();
    (shadowTuningOf(view) as { offsetNormal: string }).offsetNormal = "smooth";
    expect(shadowTuneRow(view)[1]).toBe(
      SHADOW_OFFSET_NORMALS.indexOf(DEFAULT_SHADOW_TUNING.offsetNormal),
    );
  });

  it("numbers the normals as the shader reads them", () => {
    expect(SHADOW_OFFSET_NORMALS).toEqual(["geometric", "drawn"]);
    for (const [i, offsetNormal] of SHADOW_OFFSET_NORMALS.entries()) {
      const view = aView();
      shadowTuningOf(view).offsetNormal = offsetNormal;
      expect(shadowTuneRow(view)[1]).toBe(i);
    }
  });
});

describe("the Shadows uniform", () => {
  it("is as large as surface.slang's struct: four matrices, then five vectors", () => {
    const struct = /struct Shadows \{([^}]*)\};/.exec(surface)![1]!;
    const matrices = [...struct.matchAll(/float4x4 \w+\[(\d+)\];/g)].reduce(
      (n, m) => n + Number(m[1]),
      0,
    );
    const vectors = [...struct.matchAll(/^\s*float4 (\w+);/gm)].map(
      (m) => m[1],
    );
    expect(vectors).toEqual(["splits", "texels", "forward", "fade", "tune"]);
    expect(SHADOWS_SIZE).toBe(matrices * 64 + vectors.length * 16);
    expect(SHADOWS_SIZE).toBeLessThanOrEqual(SHADOWS_STRIDE);
  });

  it("carries the receiver offset in its last vector", () => {
    const out = new Float32Array(SHADOWS_STRIDE / 4).fill(-9);
    const cascades = createShadowCascades();
    writeShadows(out, 0, cascades, [0, 0, 1], true, false, false, [5, 0, 0]);
    expect([...out.subarray(80, 84)]).toEqual([5, 0, 0, 0]);
    writeShadows(out, 0, cascades, [0, 0, 1], true, false, false, [3, 1, 1]);
    expect([...out.subarray(80, 84)]).toEqual([3, 1, 1, 0]);
    // Without a tuning: the defaults.
    writeShadows(out, 0, cascades, [0, 0, 1], true, false);
    expect([...out.subarray(80, 84)]).toEqual([2, 0, 0, 0]);
    // Nothing past the struct.
    expect(out[SHADOWS_SIZE / 4]).toBe(-9);
  });
});

describe("the shader", () => {
  /** A function's body in surface.slang, by its signature's start. */
  const body = (signature: string) => {
    const at = surface.indexOf(signature);
    expect(at, signature).toBeGreaterThanOrEqual(0);
    return surface.slice(at, surface.indexOf("\n}\n", at));
  };

  it("pushes a receiver by the tuned texels", () => {
    expect(body("float cascadeLight(")).toContain(
      "n * (shadows.texels[c] * shadows.tune.x)",
    );
  });

  it("pushes a placed draw along its drawn triangle, and the rest along the interpolated normal", () => {
    const receiver = body("float3 receiverNormal(");
    // Only placed draws that draw on their surface, and only when tuned so.
    expect(receiver).toContain(
      "shadows.tune.y < 0.5 || r.placement == NO_PLACEMENT || (r.flags & 24u) != 0u",
    );
    expect(receiver).toContain("cross(dPdx, dPdy)");
    // On the side the interpolated normal faces.
    expect(receiver).toContain("dot(facet, geometric) < 0.0 ? -facet : facet");
    // The sun's and the Moon's shadows both take it.
    const shade = body("Surface shadeSurface(");
    expect(shade).toContain(
      "float3 shadowNormal = receiverNormal(r, geometric, dPdx, dPdy);",
    );
    expect(shade.match(/sunShadow\(drawn, shadowNormal\)/g)).toHaveLength(2);
    expect(shade).not.toMatch(/sunShadow\(drawn, geometric\)/);
  });
});

describe("skirts in the cascades", () => {
  it("discard only a skirt fragment of a record with skirts, in a cascade's view, when set (a zeroed row draws them)", () => {
    const at = surface.indexOf("bool skirtCastsNone(");
    const body = surface.slice(at, surface.indexOf("\n}\n", at));
    expect(body).toContain(
      "view.time.z > 0.5 && shadows.tune.z > 0.5 && r.skirtStart != 0xffffffffu",
    );
    expect(body).toContain("(in.ids.z & SKIRT_BIT) != 0u");
    // Both caster entries without a patch take it: the masked one through cutOut.
    const cut = surface.slice(surface.indexOf("void cutOut("));
    expect(cut.slice(0, cut.indexOf("\n}\n"))).toContain(
      "if (skirtCastsNone(r, in)) {",
    );
    const placeholder = surface.slice(
      surface.indexOf("void shadowPlaceholderFs("),
    );
    expect(placeholder.slice(0, placeholder.indexOf("\n}\n"))).toContain(
      "skirtCastsNone(r, in) || clippedAway(r, in)",
    );
  });
});

describe("the casters' depth bias", () => {
  afterEach(() => {
    Object.assign(shadowCasterBias, DEFAULT_SHADOW_CASTER_BIAS);
  });

  /** The depth-stencil state of each pipeline an engine makes, by label. */
  async function pipelineBiases(): Promise<
    Map<string, GPUDepthStencilState | undefined>
  > {
    installGpuGlobals();
    const device = fakeDevice({}) as unknown as Record<string, unknown>;
    const made = new Map<string, GPUDepthStencilState | undefined>();
    const original = device.createRenderPipelineAsync as (
      d: GPURenderPipelineDescriptor,
    ) => Promise<unknown>;
    device.createRenderPipelineAsync = (d: GPURenderPipelineDescriptor) => {
      made.set(d.label ?? "", d.depthStencil);
      return original(d);
    };
    installFakeNavigator(device as unknown as GPUDevice);
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    await Engine.create({ limits: "adapter" });
    return made;
  }

  it("is -2 and -1.5 by default, and what the knob holds when the engine is made", async () => {
    expect(DEFAULT_SHADOW_CASTER_BIAS).toEqual({
      depthBias: -2,
      slopeBias: -1.5,
    });
    const defaults = await pipelineBiases();
    expect(defaults.get("shadow")).toMatchObject({
      depthBias: -2,
      depthBiasSlopeScale: -1.5,
    });
    Object.assign(shadowCasterBias, { depthBias: -7, slopeBias: -3 });
    const tuned = await pipelineBiases();
    for (const label of ["shadow", "shadow.doubleSided", "shadow.masked"]) {
      expect(tuned.get(label), label).toMatchObject({
        depthBias: -7,
        depthBiasSlopeScale: -3,
      });
    }
    // Out of range, or not a number, where it reaches the pipelines.
    Object.assign(shadowCasterBias, { depthBias: -1e6, slopeBias: Number.NaN });
    expect(casterBiasForPipelines()).toEqual({
      depthBias: -64,
      slopeBias: -1.5,
    });
    Object.assign(shadowCasterBias, { depthBias: Number.NaN, slopeBias: 99 });
    expect(casterBiasForPipelines()).toEqual({ depthBias: -2, slopeBias: 16 });
    Object.assign(shadowCasterBias, { depthBias: -2.6, slopeBias: -3 });
    expect(casterBiasForPipelines()).toEqual({ depthBias: -3, slopeBias: -3 });
    // Height captures take no bias, tuned or not.
    expect(tuned.get("height")).toMatchObject({
      depthBias: 0,
      depthBiasSlopeScale: 0,
    });
  });
});

describe("each view's cascades read its own Shadows block", () => {
  it("copies the view's block before its casters draw, with two views tuned apart", async () => {
    installGpuGlobals();
    const device = fakeDevice({}) as unknown as Record<string, unknown>;
    const log: Array<
      | { copy: true; src: unknown; offset: number; dst: unknown }
      | { pass: string }
    > = [];
    const encoder = device.createCommandEncoder as (
      d?: GPUCommandEncoderDescriptor,
    ) => Record<string, unknown>;
    device.createCommandEncoder = (d?: GPUCommandEncoderDescriptor) => {
      const enc = encoder(d);
      return new Proxy(enc, {
        get(target, key) {
          if (key === "copyBufferToBuffer") {
            return (src: unknown, offset: number, dst: unknown) => {
              log.push({ copy: true, src, offset, dst });
            };
          }
          if (key === "beginRenderPass") {
            return (p: GPURenderPassDescriptor) => {
              log.push({ pass: p.label ?? "" });
              return (target.beginRenderPass as (p: unknown) => unknown)(p);
            };
          }
          return target[key as string];
        },
      });
    };
    installFakeNavigator(device as unknown as GPUDevice);
    const { Engine } = await import("../packages/core/src/scene/Engine.ts");
    const { OffscreenTarget } =
      await import("../packages/core/src/scene/renderTarget.ts");
    const v3 = await import("../packages/core/src/math/vec3.ts");
    const engine = await Engine.create({ limits: "adapter" });
    const R = 6378137;
    const views = [0, 1].map(() => {
      const view = engine.addView({
        target: new OffscreenTarget(64, 48),
        world: engine.createWorld({ maxDraws: 16 }),
        shadows: true,
      });
      view.camera.position.set([R + 2, 0, 0]);
      view.camera.direction.set([0, 0, 1]);
      view.camera.orient(Float64Array.of(1, 0, 0));
      view.camera.version++;
      return view;
    });
    engine.sunDirection = v3.normalize(v3.vec3(), v3.vec3(1, 0, -1));
    shadowTuningOf(views[1]!).skirtCasters = false;
    engine.renderFrame();
    const current = engine.ctx.currentShadowsBuffer;
    const staging = engine.raster.shadowStaging;
    const data = engine.raster.shadowData;
    // Before each cascade's pass, the last copy into the current block.
    const read: number[] = [];
    let source: number | undefined;
    for (const entry of log) {
      if ("copy" in entry) {
        if (entry.dst === current && entry.src === staging) {
          source = entry.offset;
        }
      } else if (entry.pass === "shadow") {
        read.push(source!);
      }
    }
    const slots = views.map(
      (v) => engine.raster.viewFrames.get(v)!.slot * SHADOWS_STRIDE,
    );
    expect(slots[0]).not.toBe(slots[1]);
    expect(read).toEqual(slots.flatMap((slot) => [slot, slot, slot, slot]));
    // What each view's cascades read: view 0 draws skirts, view 1 leaves them out.
    expect(slots.map((offset) => data[offset / 4 + 82])).toEqual([0, 1]);
    engine.stop();
  });
});
