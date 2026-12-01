/**
 * @cesium/core/geometry: Geometry queries per object: meshes, b-reps and distance fields (docs/design/breps-and-geometry-queries.md). An entry of its own since CS-765.
 *
 * @packageDocumentation
 */
// Geometry queries per object (docs/design/breps-and-geometry-queries.md, a draft before the API review):
// meshes, b-reps and distance fields.
export {
  brepGeometry,
  meshGeometry,
  sdfGeometry,
  type BrepGeometry,
  type BrepGeometryOptions,
  type ClosestPoint,
  type ClosestPointOptions,
  type DisplayMesh,
  type DistanceField,
  type EntityInfo,
  type EntityKind,
  type EntityRef,
  type GeometryAccuracy,
  type GeometryBounds,
  type GeometryHit,
  type GeometryKind,
  type GeometryQueries,
  type GeometryRayAnswer,
  type MeshGeometryOptions,
  type MeshSource,
  type PickHint,
  type RayHitOptions,
  type RefinedPick,
  type SdfGeometryOptions,
  type SegmentDistance,
} from "./geometry/index.ts";
