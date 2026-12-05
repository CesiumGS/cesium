// The stroke kind on the kernel interface (vector/kernels.ts; CS-261, V2):
// its per-view cull as a `KindCull`, its style group, and the pipelines its
// stages share on the engine's device (strokeCull.slang, strokes.slang).
import strokeCullWgsl from "../shaders/generated/strokeCull.wgsl?raw";
import strokesWgsl from "../shaders/generated/strokes.wgsl?raw";
import { cssColor } from "../scene/styleExpression.ts";
import { ID_TARGET, type RenderContext } from "../scene/RenderContext.ts";
import { PICK_DEPTH_FORMAT, PICK_FORMATS } from "../render/layout.ts";
import {
  KIND_GROUPS,
  StyleGroup,
  kindPipelineLayout,
  type KindCull,
} from "./kernels.ts";

export type StrokeJoin = "miter" | "bevel" | "round";
export type StrokeCap = "butt" | "square" | "round";

/** How a stroke set draws: its color, width and its joins and caps. */
export interface StrokeStyle {
  /** A CSS color, or sRGB red, green and blue from 0 to 1 (default white). */
  color?: string | readonly [number, number, number];
  /**
   * 0 to 1 (default 1). Below 1 the draw is translucent: it blends once
   * per pixel through a layer (docs/design/vector-drawing.md, section 4.2).
   */
  opacity?: number;
  /** Default 2. Under a pixel, a width draws at one pixel, faded. */
  width?: number;
  /** The width's unit (default "pixels"). */
  widthUnit?: "pixels" | "meters";
  /** Default "miter". */
  join?: StrokeJoin;
  /** Default "butt". */
  cap?: StrokeCap;
  /** A miter longer than this many times the width is a bevel (default 4). */
  miterLimit?: number;
}

const JOINS: Record<StrokeJoin, number> = { miter: 0, bevel: 1, round: 2 };
const CAPS: Record<StrokeCap, number> = { butt: 0, square: 1, round: 2 };

/** Bytes of the style block (strokes.slang `StrokeStyle`). */
export const STROKE_STYLE_BYTES = 48;
/** Vertices a list entry draws (strokes.slang `ENTRY_VERTICES`). */
export const STROKE_ENTRY_VERTICES = 30;

const toLinear = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

/** A style's resolved values. */
export interface ResolvedStrokeStyle {
  /** Linear red, green and blue. */
  readonly rgb: readonly [number, number, number];
  readonly opacity: number;
  readonly width: number;
  readonly widthUnit: "pixels" | "meters";
  readonly join: StrokeJoin;
  readonly cap: StrokeCap;
  readonly miterLimit: number;
}

export function resolveStrokeStyle(style: StrokeStyle): ResolvedStrokeStyle {
  let srgb: readonly [number, number, number] = [1, 1, 1];
  if (typeof style.color === "string") {
    const rgba = cssColor(style.color);
    if (!rgba) {
      throw new Error(`StrokeStyle: "${style.color}" is not a CSS color`);
    }
    srgb = [rgba[0], rgba[1], rgba[2]];
  } else if (style.color) {
    srgb = style.color;
  }
  const width = style.width ?? 2;
  if (!(width >= 0) || !Number.isFinite(width)) {
    throw new RangeError(`StrokeStyle: a width of ${width}`);
  }
  const opacity = Math.min(1, Math.max(0, style.opacity ?? 1));
  return {
    rgb: [toLinear(srgb[0]), toLinear(srgb[1]), toLinear(srgb[2])],
    opacity,
    width,
    widthUnit: style.widthUnit ?? "pixels",
    join: style.join ?? "miter",
    cap: style.cap ?? "butt",
    miterLimit: Math.max(1, style.miterLimit ?? 4),
  };
}

/** The style block as strokes.slang reads it. */
export function packStrokeStyle(style: ResolvedStrokeStyle): ArrayBuffer {
  const data = new ArrayBuffer(STROKE_STYLE_BYTES);
  const f = new Float32Array(data);
  const u = new Uint32Array(data);
  f[0] = style.rgb[0];
  f[1] = style.rgb[1];
  f[2] = style.rgb[2];
  f[3] = style.opacity;
  f[4] = style.width;
  f[5] = style.miterLimit;
  u[6] = JOINS[style.join];
  u[7] = CAPS[style.cap];
  u[8] = style.widthUnit === "meters" ? 1 : 0;
  return data;
}

const ALL_STAGES = 7; // VERTEX | FRAGMENT | COMPUTE

/** What the stroke kind's stages share on a device: layouts and pipelines. */
export interface StrokePipelines {
  readonly styleLayout: GPUBindGroupLayout;
  /** Group 2 of the opaque draw: the draw's parameters. */
  readonly paramsLayout: GPUBindGroupLayout;
  /** Group 2 of the layer draw: its parameters, then the scene's depth. */
  readonly layerParamsLayout: GPUBindGroupLayout;
  cull?: GPUComputePipeline;
  args?: GPUComputePipeline;
  opaque?: GPURenderPipeline;
  layer?: GPURenderPipeline;
  composite?: GPURenderPipeline;
  /**
   * The pick window's (`vsStrokesPick`, `fsStrokesPick`), made with the
   * rest only on a context with the pick window's switch on
   * (scene/pickWindow.ts).
   */
  pick?: GPURenderPipeline;
  /** The composite's group 0: the layer. */
  readonly compositeLayout: GPUBindGroupLayout;
  /** Every pipeline is made. */
  ready: boolean;
  failed: boolean;
}

const made = new WeakMap<GPUDevice, StrokePipelines>();
const waiting = new WeakMap<GPUDevice, Set<() => void>>();

/**
 * The stroke kind's pipelines on `ctx`'s device, made once and in the
 * background: until `ready`, a stroke set culls and draws nothing. `onReady`
 * is called once they are (a render is due).
 */
export function strokePipelines(
  ctx: RenderContext,
  onReady?: () => void,
): StrokePipelines {
  const { device, pipelines } = ctx;
  const existing = made.get(device);
  if (existing) {
    if (onReady && !existing.ready) {
      waiting.get(device)!.add(onReady);
    }
    return existing;
  }
  const vertex = GPUShaderStage.VERTEX;
  const fragment = GPUShaderStage.FRAGMENT;
  const styleLayout = StyleGroup.layoutOf(device, ALL_STAGES, "stroke.style");
  const paramsLayout = device.createBindGroupLayout({
    label: "stroke.params",
    entries: [{ binding: 0, visibility: vertex, buffer: { type: "uniform" } }],
  });
  const layerParamsLayout = device.createBindGroupLayout({
    label: "stroke.layerParams",
    entries: [
      { binding: 0, visibility: vertex, buffer: { type: "uniform" } },
      {
        binding: 1,
        visibility: fragment,
        texture: { sampleType: "unfilterable-float", multisampled: true },
      },
    ],
  });
  const compositeLayout = device.createBindGroupLayout({
    label: "stroke.composite",
    entries: [
      {
        binding: 1,
        visibility: fragment,
        texture: { sampleType: "unfilterable-float", multisampled: true },
      },
    ],
  });
  const own: StrokePipelines = {
    styleLayout,
    paramsLayout,
    layerParamsLayout,
    compositeLayout,
    ready: false,
    failed: false,
  };
  made.set(device, own);
  waiting.set(device, new Set(onReady ? [onReady] : []));

  const cullModule = device.createShaderModule({
    label: "strokeCull",
    code: strokeCullWgsl,
  });
  const drawModule = device.createShaderModule({
    label: "strokes",
    code: strokesWgsl,
  });
  const cullLayout = kindPipelineLayout(
    device,
    "stroke",
    "cull",
    [
      pipelines.viewLayout,
      pipelines.cullPointWorldLayout,
      pipelines.pointCullLayout,
      styleLayout,
    ],
    "style",
  );
  const drawLayout = kindPipelineLayout(
    device,
    "stroke",
    ["expand", "cover"],
    [
      pipelines.viewLayout,
      pipelines.drawWorldLayout,
      paramsLayout,
      styleLayout,
    ],
  );
  const layerLayout = kindPipelineLayout(
    device,
    "stroke",
    ["expand", "cover"],
    [
      pipelines.viewLayout,
      pipelines.drawWorldLayout,
      layerParamsLayout,
      styleLayout,
    ],
    "layer",
  );
  const compositeLayoutP = device.createPipelineLayout({
    label: "stroke.composite",
    bindGroupLayouts: [compositeLayout],
  });
  const { targets } = ctx;
  // The item a draw is for, one per draw (an instance of the arguments').
  const item: GPUVertexBufferLayout[] = [
    {
      arrayStride: 4,
      stepMode: "instance",
      attributes: [{ shaderLocation: 0, offset: 0, format: "uint32" }],
    },
  ];
  const over: GPUBlendComponent = {
    srcFactor: "one",
    dstFactor: "one-minus-src-alpha",
  };
  const largest: GPUBlendComponent = {
    operation: "max",
    srcFactor: "one",
    dstFactor: "one",
  };
  const layerFormat: GPUTextureFormat = "rgba16float";
  void Promise.all([
    device.createComputePipelineAsync({
      label: "strokes.cull",
      layout: cullLayout,
      compute: { module: cullModule, entryPoint: "cullStrokes" },
    }),
    device.createComputePipelineAsync({
      label: "strokes.args",
      layout: cullLayout,
      compute: { module: cullModule, entryPoint: "writeStrokeArgs" },
    }),
    device.createRenderPipelineAsync({
      label: "strokes.opaque",
      layout: drawLayout,
      vertex: { module: drawModule, entryPoint: "vsStrokes", buffers: item },
      fragment: {
        module: drawModule,
        entryPoint: "fsStrokes",
        // With the pick window's switch on, nothing to the ID target
        // (scene/pickWindow.ts): picks draw the window's own variant.
        targets: targets.colorFormats.map((format, i) =>
          i === ID_TARGET && ctx.pickWindow
            ? { format, writeMask: 0 }
            : { format },
        ),
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: {
        format: targets.depthFormat,
        depthWriteEnabled: true,
        depthCompare: "greater",
      },
      multisample: { count: targets.sampleCount },
    }),
    device.createRenderPipelineAsync({
      label: "strokes.layer",
      layout: layerLayout,
      vertex: { module: drawModule, entryPoint: "vsStrokes", buffers: item },
      fragment: {
        module: drawModule,
        entryPoint: "fsStrokeLayer",
        targets: [
          {
            format: layerFormat,
            blend: { color: largest, alpha: largest },
          },
        ],
      },
      primitive: { topology: "triangle-list", cullMode: "none" },
      // No depth attachment: a piece of the draw behind another of its own
      // would have a farther fringe rejected by the nearer piece's, so a
      // pixel inside the stroke could keep only the fringe's coverage (the
      // Lab's hairpin: a spread of 51 levels). `max` makes the pieces'
      // order immaterial, and each sample tests the scene's depth itself.
      multisample: { count: targets.sampleCount },
    }),
    device.createRenderPipelineAsync({
      label: "strokes.composite",
      layout: compositeLayoutP,
      vertex: { module: drawModule, entryPoint: "vsComposite" },
      fragment: {
        module: drawModule,
        entryPoint: "fsStrokeComposite",
        targets: [
          { format: "rgba16float", blend: { color: over, alpha: over } },
          {
            format: "rgba8unorm-srgb",
            blend: {
              color: over,
              alpha: { srcFactor: "zero", dstFactor: "one-minus-src-alpha" },
            },
          },
        ],
      },
      primitive: { topology: "triangle-list" },
    }),
    ctx.pickWindow
      ? device.createRenderPipelineAsync({
          label: "strokes.pick",
          layout: drawLayout,
          vertex: {
            module: drawModule,
            entryPoint: "vsStrokesPick",
            buffers: item,
          },
          fragment: {
            module: drawModule,
            entryPoint: "fsStrokesPick",
            targets: PICK_FORMATS.map((format) => ({ format })),
          },
          primitive: { topology: "triangle-list", cullMode: "none" },
          depthStencil: {
            format: PICK_DEPTH_FORMAT,
            depthWriteEnabled: true,
            depthCompare: "greater",
          },
        })
      : Promise.resolve(undefined),
  ]).then(
    ([cull, args, opaque, layer, composite, pick]) => {
      own.cull = cull;
      own.args = args;
      own.opaque = opaque;
      own.layer = layer;
      own.composite = composite;
      if (pick) {
        own.pick = pick;
      }
      own.ready = true;
      const callbacks = waiting.get(device)!;
      for (const call of [...callbacks]) {
        call();
      }
      callbacks.clear();
    },
    (error: unknown) => {
      own.failed = true;
      ctx.errors.report(
        "pipeline",
        `strokes: ${error instanceof Error ? error.message : String(error)}`,
      );
    },
  );
  return own;
}

/**
 * A stroke set's per-view cull: lists the segments in view and the caps
 * (strokeCull.slang), then writes the draw's arguments. Groups 0 to 2 are
 * set (`World.encodeCull`); its style group is group 3.
 */
export class StrokeCuller implements KindCull {
  readonly kind = "stroke" as const;
  private readonly style: StyleGroup;
  private readonly shared: StrokePipelines;
  private resolved: ResolvedStrokeStyle;
  private options: StrokeStyle;
  private destroyed = false;
  /** The group 2 of this set's layer draw, for the depth it was made with. */
  private layerGroup:
    | { params: GPUBuffer; depth: GPUTextureView; group: GPUBindGroup }
    | undefined;
  private paramsGroup: { params: GPUBuffer; group: GPUBindGroup } | undefined;

  constructor(
    private readonly ctx: RenderContext,
    style: StrokeStyle,
    onReady: () => void,
  ) {
    this.shared = strokePipelines(ctx, onReady);
    this.options = { ...style };
    this.resolved = resolveStrokeStyle(style);
    this.style = new StyleGroup(ctx.device, {
      bytes: STROKE_STYLE_BYTES,
      visibility: ALL_STAGES,
      label: "strokes.style",
      layout: this.shared.styleLayout,
    });
    this.style.write(new Uint8Array(packStrokeStyle(this.resolved)));
  }

  /** The style as resolved (linear color, defaults filled). */
  get current(): ResolvedStrokeStyle {
    return this.resolved;
  }

  /** Whether the draw is translucent: it goes through a layer. */
  get translucent(): boolean {
    return this.resolved.opacity < 1;
  }

  /** The pipelines are made and the draw can cull and draw. */
  get ready(): boolean {
    return this.shared.ready;
  }

  /** Changes the style (what is left out stays). */
  setStyle(change: StrokeStyle): void {
    this.options = { ...this.options, ...change };
    this.resolved = resolveStrokeStyle(this.options);
    this.style.write(new Uint8Array(packStrokeStyle(this.resolved)));
  }

  /** `World.encodeCull`: groups 0 to 2 set. */
  encode(pass: GPUComputePassEncoder, x: number, y: number): void {
    const { cull, args } = this.shared;
    if (!cull || !args) {
      return;
    }
    pass.setBindGroup(KIND_GROUPS.style, this.style.group);
    pass.setPipeline(cull);
    pass.dispatchWorkgroups(x, y);
    pass.setPipeline(args);
    pass.dispatchWorkgroups(1);
  }

  /**
   * Binds the draw's groups 2 and 3 in a render pass (groups 0 and 1, the
   * view and the slab's, are set) and sets its pipeline: the opaque one, or
   * the layer's with the scene's depth.
   */
  bindDraw(
    pass: GPURenderPassEncoder,
    params: GPUBuffer,
    sceneDepth?: GPUTextureView,
  ): boolean {
    const { opaque, layer } = this.shared;
    const pipeline = sceneDepth ? layer : opaque;
    if (!pipeline) {
      return false;
    }
    pass.setPipeline(pipeline);
    if (sceneDepth) {
      const known = this.layerGroup;
      if (!known || known.params !== params || known.depth !== sceneDepth) {
        this.layerGroup = {
          params,
          depth: sceneDepth,
          group: this.ctx.device.createBindGroup({
            label: "strokes.layerParams",
            layout: this.shared.layerParamsLayout,
            entries: [
              { binding: 0, resource: { buffer: params } },
              { binding: 1, resource: sceneDepth },
            ],
          }),
        };
      }
      pass.setBindGroup(KIND_GROUPS.lists, this.layerGroup!.group);
    } else {
      if (!this.paramsGroup || this.paramsGroup.params !== params) {
        this.paramsGroup = {
          params,
          group: this.ctx.device.createBindGroup({
            label: "strokes.params",
            layout: this.shared.paramsLayout,
            entries: [{ binding: 0, resource: { buffer: params } }],
          }),
        };
      }
      pass.setBindGroup(KIND_GROUPS.lists, this.paramsGroup.group);
    }
    pass.setBindGroup(KIND_GROUPS.style, this.style.group);
    return true;
  }

  /**
   * Binds the draw's groups 2 and 3 for the pick window (groups 0 and 1,
   * the window's view and the slab's, are set) and sets the window's
   * pipeline. False without one (a context without the pick window's
   * switch, or before it is made).
   */
  bindPick(pass: GPURenderPassEncoder, params: GPUBuffer): boolean {
    const { pick } = this.shared;
    if (!pick) {
      return false;
    }
    pass.setPipeline(pick);
    if (!this.paramsGroup || this.paramsGroup.params !== params) {
      this.paramsGroup = {
        params,
        group: this.ctx.device.createBindGroup({
          label: "strokes.params",
          layout: this.shared.paramsLayout,
          entries: [{ binding: 0, resource: { buffer: params } }],
        }),
      };
    }
    pass.setBindGroup(KIND_GROUPS.lists, this.paramsGroup.group);
    pass.setBindGroup(KIND_GROUPS.style, this.style.group);
    return true;
  }

  /** The composite's group 0 layout: the layer (render/view/strokePasses.ts). */
  static compositeLayoutOf(ctx: RenderContext): GPUBindGroupLayout {
    return strokePipelines(ctx).compositeLayout;
  }

  /** The composite's pipeline (render/view/strokePasses.ts). */
  get compositePipeline(): GPURenderPipeline | undefined {
    return this.shared.composite;
  }

  setUniform(): void {
    // A stroke's style is a block (`setStyle`), not named uniforms.
  }

  destroy(): void {
    this.destroyed = true;
    this.style.destroy();
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }
}
