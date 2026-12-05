// A view's features whose kernels compile in the later round (CS-1720,
// scene/RenderContext.ts `KERNEL_FEATURES`): the one place a view's pass
// asks whether it may draw one.
import type {
  KernelFeature,
  RenderContext,
} from "../../scene/RenderContext.ts";
import type { ViewFrame } from "./viewFrameData.ts";

/**
 * Whether `feature`'s kernels are made, for a view's frame that would draw
 * it. Until they are, the view draws without it, never with a stand-in: its
 * frame is a gap (`ViewFrame.kernelGaps`, which `Engine.whenReady` waits
 * on), the kernels start compiling now if the later round hasn't reached
 * them, and every view is drawn again once they settle. Once one failed:
 * false for good, and no gap (the engine's errors have it, kind
 * "pipeline").
 */
export function featureReady(
  ctx: Pick<RenderContext, "pipelines" | "kernelsMade">,
  frame: Pick<ViewFrame, "kernelGaps">,
  feature: KernelFeature,
): boolean {
  const state = ctx.pipelines.featureState(feature, ctx.kernelsMade);
  if (state === "waiting") {
    frame.kernelGaps.add(feature);
  }
  return state === "made";
}

/**
 * Undefined if `feature`'s kernels are made; else a promise that resolves
 * once they are (they start compiling now if the later round hasn't reached
 * them), or rejects, naming the feature, once one failed (the engine's
 * errors have the failure, kind "pipeline"). For work that waits off the
 * tick: a ray cast.
 */
export function kernelsReady(
  pipelines: Pick<RenderContext["pipelines"], "featureState" | "kernelsMade">,
  feature: KernelFeature,
): Promise<void> | undefined {
  if (pipelines.kernelsMade(feature)) {
    return undefined;
  }
  return new Promise((resolve, reject) => {
    const check = (): void => {
      const state = pipelines.featureState(feature, check);
      if (state === "made") {
        resolve();
      } else if (state === "failed") {
        reject(
          new Error(
            `the ${feature} kernels failed to compile (the engine's errors have it, kind "pipeline")`,
          ),
        );
      }
    };
    check();
  });
}
