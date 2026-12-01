/**
 * @cesium/core/caps: Clip caps: exact b-rep caps and mesh caps, rebuilt within a per-tick budget (docs/design/geometry-through-placement-review.md, increment 8b). An entry of its own since CS-765: it loads the b-rep sectioning code.
 *
 * @packageDocumentation
 */
// Caps for clips (docs/design/geometry-through-placement-review.md, increment 8b): exact b-rep caps and mesh caps,
// rebuilt within a per-frame budget.
export {
  BREP_CAP_NAME,
  BrepCaps,
  CapScheduler,
  DEFAULT_CAP_COLOR,
  DEFAULT_SECTION_LINE_COLOR,
  MESH_CAP_LINE_NAME,
  MESH_CAP_NAME,
  MeshCaps,
  type BrepCapsOptions,
  type BrepCapsReport,
  type CapBias,
  type CapColor,
  type CapDrawOptions,
  type CapDraws,
  type CapEngine,
  type CapPlacement,
  type CapSchedulerOptions,
  type CapStyle,
  type CapStyleInput,
  type CapTick,
  type MeshCapSurface,
  type MeshCapSurfaceHit,
  type MeshCapsOptions,
  type MeshCapsReport,
} from "./scene/world/caps.ts";
export {
  DEFAULT_CLIP_CAP_COLOR,
  type CapHatch,
  type CapRgba,
  type ClipCaps,
} from "./scene/world/capFaces.ts";
export {
  type ElementCap,
  type MeshCapHit,
  type MeshCapRegion,
  type MeshCapReport,
  type MeshCapTile,
  type TileSection,
} from "./scene/world/meshCaps.ts";
