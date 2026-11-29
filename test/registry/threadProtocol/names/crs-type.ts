import type { NameFragment } from "../types.ts";

export default {
  crs: {
    type: `
      AlignmentDefinition AlignmentElement BetterCandidate DeclaredCrs
      DeclaredPlacement DesignPick DesignPoint DesignPointObtained
      EngineeringFrameDefinition EngineeringFrameFallback
      EngineeringFrameLoadOptions FallbackSigmaSource GeoidModel
      GeoreferenceSources GridEntry GridKey GridSource GridSourceOptions
      HorizontalElement ListOperationsOptions LoadGridsOptions LoadProjOptions
      OperationCandidate PJ ParamValue PickCamera PickView Pipeline
      PipelineGrid PipelineStep PjAxisInfo PjComparisonCriterion PjCoord
      PjDirection PjEllipsoidParameters PjFactors PjGridAvailabilityUse
      PjGridInfo PjGridUsed PjInfo PjLogLevel PjMethodInfo PjObjList
      PjOperationFactoryContext PjProjStringType PjType PjWktType ProfileGrade
      ProfileParabola ProfileSegment ProjApi ProjCoordinateRequest
      ProjRequestOptions ProjResolvedCoordinates RecordedOperation
      ReprojectionCurvilinearMapOptions ResolveOptions ServiceSnapRequest SiteTransform
      SnapCamera SnapKind SnapRequest SnapResult SnapService StationOffset
      TilesetGeoreference TilesetPlacement VerticalProfile
    `,
  },
} satisfies NameFragment;
