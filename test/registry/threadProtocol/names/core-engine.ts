import type { NameFragment } from "../types.ts";

export default {
  caps: {
    engine: `
      BrepCaps CapEngine CapScheduler MeshCaps
    `,
  },
  transforms: {
    engine: `
      LiveEdge blend liveEdge scaleAbout
    `,
  },
  brep: {
    engine: `
      SectionClient SectionRunner SectionWorkerLike
    `,
  },
  georeference: {
    engine: `
      heightOffset verticalExaggeration
    `,
  },
  ".": {
    engine: `
      Credential FetchProvider RequestProxy
      AssetResolver BudgetClient ContentItem ContentSinks ContentSource
      ContentWorld CustomSink Decoder EditLayer FeatureSink ModelSink PointSink
      RasterSink RowSink SourceContent SourceHost SourceJobs SourceKind
      SourceKinds SourceQueries SourceRuntime SourceWriter
      AccelerationStructures BudgetedSelection Camera CameraLayer
      CanvasTarget ChainIo Engine
      FrameResolver GlareIo Globe GlobeController GlobeImagery
      GlobeStepwiseSelection GlobeTerrain GraphStage
      GraphStageBuilder ImageryProvider InspectController
      ModelPlacement ModelPool ModelResource OffscreenTarget OrbitController
      PointSource PostStage QueryHost RayBackend RayTarget RenderTarget
      SceneClock SceneItem
      SliceScheduler SliceUser
      SpatialQueries StepwiseSelection TerrainProvider TerrainRayTarget
      TextureBinding Tile
      Tileset3D TransformNode VectorLayer View ViewLink World
      astrophotoCurveStage createPostStage createSpatialQueries
      defaultRig eyeLimitStage modelUsage
      tableResolver terrainQueries
    `,
  },
} satisfies NameFragment;
