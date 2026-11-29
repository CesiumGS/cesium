import type { NameFragment } from "../types.ts";

// Render features (CS-848): a module's renderer half runs on the engine's
// thread, as a source kind does. Its plain shapes are `type`; the slot lists
// and the splat pick rule are `local`; the interfaces that hold callbacks the
// engine calls, and the functions that take the engine, are `engine`.
export default {
  ".": {
    type: `
      RenderFeatureDrawOptions RenderFeatureMaterialOptions RenderFeaturePass
      RenderFeaturePick RenderFeaturePixel RenderFeaturePostPass
      RenderFeaturePostSlot RenderFeatureQueryAnswer RenderFeatureRayAnswer
      RenderFeatureRayHit RenderFeatureRayQuery RenderFeatureRayTarget
      RenderFeatureScenePass RenderFeatureSceneSlot RenderFeatureSlot
      RenderFeatureStageOptions RenderFeatureStageUniform RenderFeatureTarget
      RenderFeatureViewInfo SplatPick SplatPickOptions SplatSample SplatShare
    `,
    local: `
      RENDER_FEATURE_POST_SLOTS RENDER_FEATURE_SCENE_SLOTS splatPick
    `,
    engine: `
      RenderFeature RenderFeatureContext RenderFeatureDeclarations
      RenderFeatureDraws RenderFeatureIds RenderFeatureInstance
      RenderFeatureMaterials RenderFeaturePassRegistrar RenderFeatureRayAdapter
      RenderFeatureRays RenderFeatureRegistration RenderFeatureSplatIds
      RenderFeatureStageHandle pickRenderFeatures registerRenderFeature
    `,
  },
} satisfies NameFragment;
