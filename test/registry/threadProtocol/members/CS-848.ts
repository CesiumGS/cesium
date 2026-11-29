import type { MemberFragment } from "../types.ts";

// Render features (CS-848): a module's renderer half runs on the engine's
// thread, as a source kind does, so the engine calls its code inside the tick
// (`callback`) and the context it hands the feature is the engine's object the
// feature calls, as `SourceHost` is a source's. `ids` and `rays` may hold
// functions the engine calls later (splat samples, a ray adapter): `callback`,
// never `snapshot` (CS-1049, rule 10). `World.contain`, `World.featureSlot`
// and `Engine.openSources` are `@internal`, so `cannot-cross`.
export default {
  ".": {
    Engine: {
      "cannot-cross": `
        openSources
      `,
    },
    World: {
      "cannot-cross": `
        contain featureSlot
      `,
    },
    RenderFeature: {
      snapshot: `
        declares id renderer
      `,
      callback: `
        create
      `,
    },
    RenderFeatureContext: {
      callback: `
        draws materials rays
      `,
    },
    RenderFeatureDeclarations: {
      snapshot: `
        shadows
      `,
      callback: `
        ids rays
      `,
    },
    RenderFeatureDraws: {
      callback: `
        addDraw addMesh hasDraw removeDraw removeMesh setColor setMaterial
        setShader setViewMask setVisible
      `,
    },
    RenderFeatureInstance: {
      callback: `
        dispose register sync
      `,
    },
    RenderFeatureMaterials: {
      callback: `
        add remove
      `,
    },
    RenderFeaturePassRegistrar: {
      callback: `
        add
      `,
    },
    RenderFeatureRayAdapter: {
      snapshot: `
        kind
      `,
      callback: `
        castRay
      `,
    },
    RenderFeatureRays: {
      callback: `
        castRays standing
      `,
    },
    RenderFeatureRegistration: {
      snapshot: `
        declares id
      `,
      command: `
        dispose refresh
      `,
    },
    RenderFeatureSplatIds: {
      snapshot: `
        kind
      `,
      callback: `
        samples
      `,
    },
    RenderFeatureStageHandle: {
      callback: `
        setEnabled setUniform
      `,
    },
  },
} satisfies MemberFragment;
