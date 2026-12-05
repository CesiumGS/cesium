/**
 * @cesium/core/internal: the names @cesium/core's lockstep siblings import that its
 * entry point doesn't publish (CS-883). Outside the stable API: not for
 * applications, and it may change in any release.
 *
 * @packageDocumentation
 */
export {
  NonAffineRouteError,
  curvilinearForward,
  curvilinearInverse,
  curvilinearScaleOf,
  curvilinearValuesOf,
  routeForward,
  routeInverse,
  routeIsAffine,
} from "./camera/route.ts";
export type {
  CurvilinearFrameSpec,
  CurvilinearMap,
  CurvilinearScale,
  Route,
  RouteStep,
} from "./camera/route.ts";
export { sha256Hex } from "./io/sha256.ts";
export { displayUrl } from "./io/displayUrl.ts";
// The request path (CS-1626): the Viewer's bridge makes its content's
// scope, and its two scope-less requests; crs shows a URL. ion's module
// (CS-269) makes its imagery's scope, sends its tile map under it, and
// sends its endpoint requests scope-less.
export {
  RequestScope,
  childResource,
  engineFetch,
  fetchResource,
  rootResource,
} from "./io/requestPath.ts";
export type { ResourceRef } from "./io/requestPath.ts";
/**
 * A request's failure as data (CS-145): ion's module sends its HTTP failures
 * as `httpError`s, and the Viewer reads their status with `failureOf` for its
 * content warning (CS-1704).
 */
export { failureOf, httpError } from "./io/fetchFailure.ts";
/** The Moon map's loader by URL, for ion's module (`loadIonMoonMap`, CS-269). */
export { loadMoonMapFromUrl } from "./io/moonMapLoad.ts";
/** `defineResolver` for the reserved IDs, for ion's module (`ionResolver`, CS-269). */
export { defineReservedResolver } from "./source/resolvers.ts";
export {
  checkedDataProvider,
  dataErrorReason,
  dataProviderOf,
  errorNameOf,
  errorStatusOf,
  dataSourceKey,
  ownedBytes,
} from "./io/dataResources.ts";
export {
  C,
  EARTH_ROTATION_RATE,
  GM_EARTH,
  GM_MOON,
  GM_SUN,
  L_C,
} from "./math/constants.ts";
export {
  copy,
  identity,
  invertAffine,
  mat4,
  multiply,
  transformPoint,
} from "./math/mat4.ts";
export type { Mat4 } from "./math/mat4.ts";
export {
  eastNorthUpToFixedFrame,
  isOnPolarAxis,
  rigidMatrixError,
} from "./math/transforms.ts";
export { vec3 } from "./math/vec3.ts";
export type { Vec3 } from "./math/vec3.ts";
export { projectToPixel } from "./scene/Camera.ts";
/**
 * @internal Tagged where they're declared: library declarations strip them,
 * and this re-export with them (crs uses them in code only).
 */
export { projectThroughMatrix } from "./scene/Camera.ts";
export {
  lensDepth,
  lensOf,
  lensProject,
  lensStart,
  pixelSizeAt,
} from "./scene/projection.ts";
export type { CameraLens } from "./scene/projection.ts";
export { routeMap } from "./scene/curvilinearBounds.ts";
export type {
  CurvilinearTerm,
  CurvilinearTerms,
  TermWeight,
} from "./scene/curvilinearTerms.ts";
/** The imagery slice pool, for the inspector's memory rows (`SlicePool.usage`). */
export { SlicePool } from "./globe/SlicePool.ts";
export { TilesetBodyError, tilesetBody } from "./streaming/tilesetBody.ts";
export {
  obbDistanceSquaredTo,
  sphereDistance,
  volumeObb,
} from "./streaming/volumes.ts";
export type { TileVolume } from "./streaming/volumes.ts";
export { congruence } from "./transform/accuracy.ts";
export type { EdgeAccuracy } from "./transform/accuracy.ts";
export {
  TransformGraph,
  TransformNode,
  affine,
  curvilinear,
  switchEdge,
} from "./transform/graph.ts";
export type {
  CurvilinearSpec,
  Edge,
  PlainEdge,
  ViewId,
} from "./transform/graph.ts";
// The Viewer's recorder waits for a drawn image as engine state (CS-1775).
export { captureWanted } from "./scene/revisions.ts";
