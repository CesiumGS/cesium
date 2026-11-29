import type { NameFragment } from "../types.ts";

export default {
  frames: {
    type: `
      AccuracyFigure AreaOfInterest AttachSkyOptions Axis CatalogFrameName
      Confidence CoordinateOperation CoordinateRequest CoordinateService
      CrsRef CrsUnits DrawPlacementInfo DrawnThrough DrawnCurvilinearMap
      EarthOrientationSigma EopSample FrameAccuracy FrameCatalog
      FrameCatalogOptions FrameData FrameDataLoadOptions FrameDataRole
      FrameDataWarning FrameGraph FrameInUse FrameLoadProgress FrameOptions
      FramePiece FramePoint FrameStandInWarning FrameUser FramedPoint Frames
      FramesPickInterpreterOptions FramesResolver FramesResolverOptions
      GridFactors OemSegment PathSamples PickInOptions PickTarget PickedIn
      PiecewiseOptions PointAccuracy PointAccuracyOptions PointAccuracyTerm
      Precision ResolvedCoordinates RigPreset RigPresetName RigPresetOptions
      Route RouteTerm SharedSource SkyInputs SkyState StateSegment
      SwitchChoice SwitchFrameOptions TrajectoryAccuracy TruePick TruthHow
      TwoVectorDefinition VectorDefinition CurvilinearMap CurvilinearScale
    `,
  },
} satisfies NameFragment;
