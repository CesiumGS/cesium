// A render feature written as a module from outside the engine would be
// (CS-972): it knows the engine only by its context, and the seams' bypass
// tests scan it (test/seams.test.ts, "render features from outside the
// engine"). It draws a tinted square with its own shader.
import { CustomShader } from "../../packages/core/src/index.ts";
import type { RenderFeatureContext } from "../../packages/core/src/render/features/context.ts";

/** What the sample feature drew, and how to take it down. */
export interface SampleFeature {
  readonly draws: number;
  /** Moves its tint toward `color` (linear RGBA). */
  tint(color: readonly number[]): void;
  destroy(): void;
}

export function sampleFeature(context: RenderFeatureContext): SampleFeature {
  const { draws, materials } = context;
  const mesh = draws.addMesh({
    positions: new Float32Array([
      -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
    ]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
  const material = materials.add({ baseColor: [0.2, 0.6, 1, 1] });
  const shader = new CustomShader({
    label: "sample feature",
    fragment: `fn fragmentMain(fsInput: FragmentInput, material: ptr<function, MaterialOutput>) {
  (*material).baseColor = vec4f((*material).baseColor.rgb * 0.5, 1.0);
}`,
  });
  const draw = draws.addDraw({
    mesh,
    material,
    shader,
    origin: new Float64Array([0, 0, 0]),
    name: "sample feature",
  });
  return {
    draws: 1,
    tint(color) {
      draws.setColor(draw, color);
    },
    destroy() {
      draws.removeDraw(draw);
      draws.removeMesh(mesh);
      materials.remove(material);
    },
  };
}
