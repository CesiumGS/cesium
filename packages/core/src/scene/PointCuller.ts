// The point cull's kernels (pointCull.slang); the style is appended, the
// runtime boundary that module declares.
import {
  KIND_GROUPS,
  StyleGroup,
  kindPipelineLayout,
  type KindCull,
} from "../vector/kernels.ts";
import pointCullWgsl from "../shaders/generated/pointCull.wgsl?raw";
import {
  POINT_STYLE_BOUNDARY,
  linkChecked,
  wgslUnit,
} from "../shaders/link/index.ts";
import type { RenderContext } from "./RenderContext.ts";
import type { UniformDeclaration } from "./uniforms.ts";

/**
 * A point draw's cull with a style's functions (pointCull.slang; a vector
 * style's layer: `styleShow`, `styleSize`, `styleColor`, `styleShapeAt`,
 * `styleOffset`,
 * reading `uniforms.<name>` at group 3): in each view it lists the points
 * whose symbols draw as quads and splats those up to the draw's `tiny`
 * pixels (`World.setPointCuller`). Until its pipelines compile it culls as
 * the generic cull does (every point a quad).
 */
export class PointCuller implements KindCull {
  readonly kind = "point" as const;
  private pipelines?: {
    cull: GPUComputePipeline;
    splat: GPUComputePipeline;
    args: GPUComputePipeline;
  };
  private readonly style: StyleGroup;
  private destroyed = false;

  constructor(
    private readonly ctx: RenderContext,
    options: {
      /** WGSL defining the five style functions. */
      code: string;
      /** The style's parameters (`uniforms.<name>`). */
      uniforms: Record<string, UniformDeclaration>;
      label?: string;
    },
  ) {
    const { device, pipelines } = ctx;
    // The kind's style group, group 3 of every stage's layout.
    this.style = new StyleGroup(device, {
      uniforms: options.uniforms,
      visibility: GPUShaderStage.COMPUTE,
      label: `${options.label ?? "pointCuller"}.style`,
    });
    // The style after the kernels, across their boundary (pointCull.slang:
    // the functions it calls and exports by name).
    const linked = linkChecked({
      label: options.label ?? "pointCuller",
      units: [
        wgslUnit("pointCull.slang", pointCullWgsl),
        wgslUnit(
          "style uniforms",
          `${this.style.struct}\n@group(${KIND_GROUPS.style}) @binding(0) var<uniform> uniforms: Uniforms;`,
        ),
        wgslUnit("style", options.code),
      ],
      boundaries: [POINT_STYLE_BOUNDARY],
    });
    const module = device.createShaderModule({
      label: linked.label,
      code: linked.code,
    });
    const layout = kindPipelineLayout(
      device,
      "point",
      "cull",
      [
        pipelines.viewLayout,
        pipelines.cullPointWorldLayout,
        pipelines.pointCullLayout,
        this.style.layout,
      ],
      "style",
    );
    const make = (entryPoint: string) =>
      device.createComputePipelineAsync({
        label: `${options.label ?? "pointCuller"}.${entryPoint}`,
        layout,
        compute: { module, entryPoint },
      });
    void Promise.all([
      make("cullPoints"),
      make("splatPoints"),
      make("writePointArgs"),
    ]).then(
      ([cull, splat, args]) => {
        if (!this.destroyed) {
          this.pipelines = { cull, splat, args };
        }
      },
      (error: unknown) =>
        console.error(
          `[cesium/next] ${options.label ?? "pointCuller"}:`,
          error,
        ),
    );
  }

  /** In a view's cull pass, groups 0–2 set (`World.encodeCull`). */
  encode(pass: GPUComputePassEncoder, x: number, y: number): void {
    const own = this.pipelines;
    if (!own) {
      // The generic kernels stand in until the style's are made; until
      // those are (CS-1720), nothing: the set waits, drawn in no pass.
      if (!this.ctx.pipelines.kernelsMade("points")) {
        return;
      }
      pass.setPipeline(this.ctx.pipelines.cullPoints);
      pass.dispatchWorkgroups(x, y);
      pass.setPipeline(this.ctx.pipelines.writePointArgs);
      pass.dispatchWorkgroups(1);
      return;
    }
    pass.setBindGroup(KIND_GROUPS.style, this.style.group);
    pass.setPipeline(own.cull);
    pass.dispatchWorkgroups(x, y);
    pass.setPipeline(own.splat);
    pass.dispatchWorkgroups(x, y);
    pass.setPipeline(own.args);
    pass.dispatchWorkgroups(1);
  }

  /** Changes a style parameter (its uniform's name). */
  setUniform(name: string, value: number | ArrayLike<number>): void {
    this.style.set(name, value);
  }

  destroy(): void {
    this.destroyed = true;
    this.style.destroy();
  }
}
