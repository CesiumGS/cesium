import type { NameFragment } from "../types.ts";

export default {
  ".": {
    local: `
      AEROSOLS BREP_CAP_NAME
      BingImagery BrepBuilder CESIUM_MOON_TERRAIN CapacityError CustomShader
      DAYLIGHT_EXPOSURE DAYLIGHT_SUN_ILLUMINANCE DEFAULT_CAP_COLOR
      DEFAULT_CLIP_CAP_COLOR DEFAULT_IMAGERY_SLICES DEFAULT_SECTION_LINE_COLOR
      DEFAULT_SKY EARTH EYE Ellipsoid Emitter EngineErrors FeatureStyle
      FrameUnavailableError IonTmsImagery MARS MAX_ANCHORS
      MAX_CLIP_FRAGMENT_EDGES MAX_CLIP_POLYGON_VERTICES MAX_CLIP_SETS
      MAX_CLIP_SHAPES MAX_TERRAIN_CLIPS MAX_TERRAIN_CLIP_VERTICES
      MAX_WORLD_CLIPS MESH_CAP_LINE_NAME MESH_CAP_NAME MOON MOON_ALBEDO
      MaterialFlags NO_ACCELERATION PLACEMENT_MONOMIALS PLACEMENT_TERMS
      PostStageError REQUEST_PURPOSES STAGES SurfaceKind
      TICK_REASONS TerrainRegionError TilesetBodyError UNITLESS_EXPOSURE
      UNITLESS_SKY DEFAULT_TAXONOMY canonicalSource parseStableId stableIdOf stableIdToHex
      UNITLESS_SUN_ILLUMINANCE UrlTemplateImagery accuracyAlong
      projectionFromFrustum projectionFromIntrinsics projectionFromMatrix
      projectionFromOrthographic projectionWithPlanes
      bend brepGeometry bump cameraGlare cameraObserver
      capPlanes cartographic clipFilter clipSetDistance
      clipSetKeeps clipSetsOf collectFullDetailContents compileVectorStyle
      corridorUnroll createBillboard createBox createSurfacePatch
      eastNorthUpToFixedFrame edgeCount enuBasis ev100ToScale evaluateCurve2
      evaluateCurve3 evaluateSurface eyeGlare eyeObserver faceCount faceNormal
      faceTrim flatten fromDegrees fromFunction geocentricToGeographic
      geographicToGeocentric holdBrowserGestures ionDefaults isCapacityError
      lambertConformalConic lambertConformalConicToGeographic lattice
      lightReach loadIonMoonMap mat4 mat4.copy mat4.fromBasis mat4.fromScale
      mat4.identity mat4.invertAffine mat4.mat4 mat4.multiply
      mat4.perspectiveReverseZInfinite mat4.setTranslation
      mat4.transformDirection mat4.transformPoint mat4.transformVec4
      mat4.viewRotation maxDisplacement measureIn memorySlangCache
      meshGeometry nurbsCurveToSegments nurbsSurfaceToPatches
      observerPointSpread orbitBasis orbitPose placePosition pointIn
      radialDistortion readBrepExtension readWithProgress
      resamplable resolveITwinIModel resolveIonAsset runBulk
      scaleAboutEdge scaleAlongAxes scaleToEv100 sdfGeometry
      secondDerivativeBound sectionBrep slangPostShader
      summarizeContent surfaceCount taper tessellateBrep
      tileHeaderKey timeSlices transverseMercator
      transverseMercatorToGeographic twist utm
      utmToGeographic validateBrep vec3 vec3.add vec3.copy vec3.cross
      vec3.distance vec3.dot vec3.length vec3.mul vec3.negate vec3.normalize
      vec3.scale vec3.scaleAndAdd vec3.set vec3.sub vec3.vec3 velocityModel
      vertexCount webMercator webMercatorToGeographic wgslUnit
      writeBrepExtension DefaultProxy ForwardingProxy
      QuantizedMeshTerrain TilingScheme
      BudgetArbiter CHANGE_SET_FORMAT CHANGE_SET_VERSION READ_ONLY UrlResolver
      changeSetFromJson changeSetToJson checkChangeSet isReadOnly
    `,
  },
} satisfies NameFragment;
