import type { NameFragment } from "../types.ts";

export default {
  ".": {
    engine: `
      Credential FetchProvider RequestProxy
      AssetResolver BudgetClient ContentItem ContentSinks ContentSource
      ContentWorld CustomSink Decoder EditLayer FeatureSink ModelSink PointSink
      RasterSink RowSink SourceContent SourceHost SourceJobs SourceKind
      SourceKinds SourceQueries SourceRuntime SourceWriter
      AccelerationStructures BrepCaps BudgetedSelection Camera CameraLayer
      CanvasTarget CapEngine CapScheduler ChainIo Engine
      FrameResolver GlareIo Globe GlobeController GlobeImagery
      GlobeStepwiseSelection GlobeTerrain GraphStage
      GraphStageBuilder ImageryProvider InspectController LiveEdge MeshCaps
      ModelPlacement ModelPool ModelResource OffscreenTarget OrbitController
      PointSource PostStage QueryHost RayBackend RayTarget RenderTarget
      SceneClock SceneItem SectionClient SectionRunner SectionWorkerLike
      SliceScheduler SliceUser
      SpatialQueries StepwiseSelection TerrainProvider TerrainRayTarget
      TextureBinding Tile
      Tileset3D TransformNode VectorLayer View ViewLink World
      astrophotoCurveStage blend createPostStage createSpatialQueries
      defaultRig eyeLimitStage heightOffset liveEdge modelUsage scaleAbout
      tableResolver terrainQueries verticalExaggeration
    `,
  },
} satisfies NameFragment;
