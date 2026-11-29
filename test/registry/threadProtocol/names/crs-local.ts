import type { NameFragment } from "../types.ts";

export default {
  crs: {
    local: `
      ALIGNMENTS_EXTENSION Alignment DESIGN_NOT_INVERTED
      ENGINEERING_FRAME_EXTENSION EngineeringFrame GEOMETRY_NOT_RETAINED
      GeoreferenceError GridCatalog MOON_GEOGRAPHIC_CRS RigidPlacement
      SNAP_SERVER_ALWAYS_OUT_OF_SIGHT SNAP_SERVER_FAILED SNAP_SERVER_REFUSED
      SNAP_UPDATE_FAILED WKT2_CRS_KEYWORDS alignmentsExtension
      checkRigidTransform crsDefinition crsUnits designPoint
      engineeringPlacement formatPipeline fresnel gridFactors gridSource
      listOperations loadGrids loadProj loadedGrids parsePipeline
      pipelineGrids placeHosted placeReprojected placeRigid
      projCoordinateService projTokenProblem readGeoreference reprojectionCurvilinearMap
      resolveOperation strictWkt2 wkt2Problem
    `,
  },
} satisfies NameFragment;
