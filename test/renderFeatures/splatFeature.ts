// A Gaussian splat render feature as a module from outside the engine
// would write it (CS-848, CS-832): it declares splat IDs, so the engine
// picks it by the 0.5 opacity rule from the splats it reports at a pixel.
// Rays skip it until an acceleration structure over its ellipsoids exists
// (CS-535), and it says so. Its splats here are the test's, by pixel.
import type {
  RenderFeaturePixel,
  RenderFeature,
  SplatSample,
} from "../../packages/core/src/index.ts";

export function splatFeature(
  at: (pixel: RenderFeaturePixel) => readonly SplatSample[],
  id = "test:splats",
): RenderFeature {
  return {
    id,
    renderer: "webgpu",
    declares: {
      ids: { kind: "splats", samples: (pixel) => at(pixel) },
      rays: "skipped",
      shadows: "none",
    },
    create() {
      return {
        register() {},
        dispose() {},
      };
    },
  };
}
