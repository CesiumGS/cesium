import type { NameFragment } from "../types.ts";

export default {
  caps: {
    local: `
      BREP_CAP_NAME DEFAULT_CAP_COLOR DEFAULT_CLIP_CAP_COLOR DEFAULT_SECTION_LINE_COLOR MESH_CAP_LINE_NAME MESH_CAP_NAME
    `,
  },
  brep: {
    local: `
      BrepBuilder SurfaceKind edgeCount evaluateCurve2 evaluateCurve3 evaluateSurface faceCount faceNormal faceTrim nurbsCurveToSegments nurbsSurfaceToPatches readBrepExtension sectionBrep surfaceCount tessellateBrep validateBrep vertexCount writeBrepExtension
    `,
  },
  transforms: {
    local: `
      bend bump corridorUnroll fromFunction lattice radialDistortion scaleAboutEdge scaleAlongAxes taper twist velocityModel
    `,
  },
  geometry: {
    local: `
      brepGeometry meshGeometry sdfGeometry
    `,
  },
  georeference: {
    local: `
      flatten geocentricToGeographic geographicToGeocentric lambertConformalConic lambertConformalConicToGeographic transverseMercator transverseMercatorToGeographic utm utmToGeographic webMercator webMercatorToGeographic
    `,
  },
  ".": {
    local: `
      AEROSOLS CapacityError CustomShader DAYLIGHT_EXPOSURE DAYLIGHT_SUN_ILLUMINANCE DEFAULT_IMAGERY_SLICES DEFAULT_SKY EARTH EYE Ellipsoid Emitter EngineErrors FeatureStyle FrameUnavailableError MARS MAX_ANCHORS MAX_CLIP_FRAGMENT_EDGES MAX_CLIP_POLYGON_VERTICES MAX_CLIP_SETS MAX_CLIP_SHAPES MAX_TERRAIN_CLIPS MAX_TERRAIN_CLIP_VERTICES MAX_WORLD_CLIPS MOON MOON_ALBEDO MaterialFlags NO_ACCELERATION PLACEMENT_MONOMIALS PLACEMENT_TERMS PostStageError REQUEST_PURPOSES STAGES TICK_REASONS TerrainRegionError TilesetBodyError UNITLESS_EXPOSURE UNITLESS_SKY DEFAULT_TAXONOMY canonicalSource parseStableId stableIdOf stableIdToHex UNITLESS_SUN_ILLUMINANCE UrlTemplateImagery accuracyAlong projectionFromFrustum projectionFromIntrinsics projectionFromMatrix projectionFromOrthographic projectionWithPlanes cameraGlare cameraObserver capPlanes cartographic clipFilter clipSetDistance clipSetKeeps clipSetsOf collectFullDetailContents compileVectorStyle createBillboard createBox createSurfacePatch eastNorthUpToFixedFrame enuBasis ev100ToScale eyeGlare eyeObserver fromDegrees holdBrowserGestures isCapacityError lightReach mat4 mat4.copy mat4.fromBasis mat4.fromScale mat4.identity mat4.invertAffine mat4.mat4 mat4.multiply mat4.perspectiveReverseZInfinite mat4.setTranslation mat4.transformDirection mat4.transformPoint mat4.transformVec4 mat4.viewRotation maxDisplacement measureIn memorySlangCache observerPointSpread orbitBasis orbitPose placePosition pointIn readWithProgress resamplable resolveITwinIModel runBulk scaleToEv100 secondDerivativeBound slangPostShader summarizeContent tileHeaderKey timeSlices vec3 vec3.add vec3.copy vec3.cross vec3.distance vec3.dot vec3.length vec3.mul vec3.negate vec3.normalize vec3.scale vec3.scaleAndAdd vec3.set vec3.sub vec3.vec3 wgslUnit DefaultProxy ForwardingProxy QuantizedMeshTerrain TilingScheme BudgetArbiter CHANGE_SET_FORMAT CHANGE_SET_VERSION READ_ONLY UrlResolver changeSetFromJson changeSetToJson checkChangeSet isReadOnly
    `,
  },
} satisfies NameFragment;
