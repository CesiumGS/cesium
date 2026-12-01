import type { NameFragment } from "../types.ts";

export default {
  brep: {
    type: `
      BezierCurves BrepForm BrepMesh BrepProblem BrepUse CapFace FaceTrim NurbsCurve NurbsSurface SectionClientOptions SectionMessage SectionOptions SectionOutcome SectionPlaneInput SectionReply SectionReport SectionRequest SectionResult SurfaceIdentity SurfaceSample TessellateOptions
    `,
  },
  transforms: {
    type: `
      BlendedCurvilinearMap ChangeableCurvilinearMap CorridorElement CorridorOptions Degree FromFunctionOptions FunctionCurvilinearMap LiveEdgeOptions PointFunction ScaleAbout ScaleAboutOptions
    `,
  },
  caps: {
    type: `
      BrepCapsOptions BrepCapsReport CapBias CapColor CapDrawOptions CapDraws CapHatch CapPlacement CapRgba CapSchedulerOptions CapStyle CapStyleInput CapTick ClipCaps ElementCap MeshCapHit MeshCapRegion MeshCapReport MeshCapSurface MeshCapSurfaceHit MeshCapTile MeshCapsOptions MeshCapsReport TileSection
    `,
  },
  geometry: {
    type: `
      BrepGeometry BrepGeometryOptions ClosestPoint ClosestPointOptions DisplayMesh DistanceField EntityInfo EntityKind EntityRef GeometryAccuracy GeometryBounds GeometryHit GeometryKind GeometryQueries GeometryRayAnswer MeshGeometryOptions MeshSource PickHint RayHitOptions RefinedPick SdfGeometryOptions SegmentDistance
    `,
  },
  georeference: {
    type: `
      Georeference HeightOffset HeightOffsetOptions PlacementMode ReferenceSurface VerticalExaggeration VerticalExaggerationOptions
    `,
  },
  ".": {
    type: `
      AccuracyOptions AccuracyPart AerosolType AffinePlacement AnchorHandle Attribution Body BudgetedOptions BulkOptions BulkProgress CameraDistortion CameraDistortionModel CameraExposure CameraIntrinsics CameraPose CameraProjection CameraRecord CameraRecordPose ProjectionExtents EmbeddingSpace EmbeddingTable Embeddings Identified Identity IdentityDeclaration Labels PickBasis StableId StableKey TaxonomyDeclaration CapPlane Cartographic CastOptions CastRay Clamp ClampOptions ClipEffect ClipFilter ClipSet ClipShape ClipsOption ClockChange CompiledSlangEntry CompiledStyle ContentSummary ContentTotals CorePick CustomShaderOptions DebugLegend DebugLegendEntry DebugView DrawHandle DrawOptions DualPosition EffectiveFeature EffectiveSettings EngineError EngineErrorKind EngineErrorListener EngineErrorLog EngineOptions Exposure EyeExposure FeatureStyleOptions FeatureTable FeatureValue FittedOperation FrameKey FrameMotion FrameStats GlareKernelHandle GlarePupil GlareSettings GlareTier GlobeImageryOptions GlobeOptions GltfAsset HdrImage HeightReference ITwinOptions Importance InspectControllerOptions InstanceOptions LightHandle LightOptions LimitsOption CredentialOptions CredentialValue FetchProviderOptions FetchTransport IncomingResponse OriginRule OutgoingRequest ProviderRequestInit RequestKind AssetRef BudgetOptions ChangeOp ChangeSet ChangeSetLimits CommitResult Conflict ContentItemOptions ContentKey Credit CreditList CustomRows DecoderContext DecoderRef DecoderResult FeatureBatch FeatureData FeatureId FeaturePatch FeatureRef FeatureSchema FeatureVersion GeometryData InstanceId InvalidateChange KindRef ModelBatch ModuleRef OpenOptions Override PlainData PlainValue PointBatch PropertyColumn RasterImage ResolvedAsset RowIdentity SampleBatch SourceCapabilities SourceChange SourceClock SourceExtent SourceGrant SourceJobSpec SourceTick SourceView Want WantClass WriteCapabilities LoadProgress LodTransitions MaterialOptions MeasureIn MeasureInOptions MeshData MeshHandle ModelGeometry ModelInstances ModelResourceOptions ModelUsage MoonMap NamedType NodePoint Notice ObserverReadout ObserverSettings ObserverStage OrbitBasis OrbitFrame OutputEncoding Params PickCamera PickDomain PickInterpreter PickPoint PickPositionResult PickResult Placement PlacementBlend PlacementOptions PlacementParameter PointIn PointInOptions PointProperty PointPropertyType PointSourceOptions PointSpread PostStageFormat PostStageImage PostStageKind PostStageLevel PostStageOptions PostStagePass PostStageRead PostStageSlot PostStageTarget PostStageViewInfo PostStageViewValues PurposeStats QueryAnswer QueryRay RayAnswer RayQuery RayTargetName RayVerdict Reason RendererOption RequestPurpose ResolveView Rig RigOrientation RigPosition Route RouteAccuracy RouteStep SceneItemOptions SelectionView ShaderControl ShaderOverrides ShaderUnit SigmaIn SkyOptions SkyPackManifest SlangCache SlangPostLayout SlangPostShader CurvilinearEdge CurvilinearFrameSpec Stage StageInfo StageStats Step SupportReport StandingQuery StyleExpression StyleField StyleLayer StyleParameter StyleScale SubmissionMode SurfacePatch ImageryTile TerrainFormat TerrainTile TileBounds TileMatrix TileProjection TerrainQueryOptions TerrainRayPatch TerrainRayTile TerrainRegion TerrainRegionOptions TerrainRegionPosition TerrainRegionRectangle TerrainRegionShape TextureHandle TextureSetOptions TextureSource TextureUniform TileContent TileGeometry TilesetEvents TilesetOptions TilesetStats ToneMapping TransformFrameKey TransformHandle TranslucencyMethod UniformDeclaration UniformType UnknownReason UnknownSpan Usage ValueUniform VectorLayerOptions VectorStyleDocument ViewBackground ViewLighting ViewLinkMode ViewLinkOptions Viewport CurvilinearMap CurvilinearScale CurvilinearStats WorldClip WorldMemory mat4.Mat4 vec3.Vec3
    `,
  },
} satisfies NameFragment;
