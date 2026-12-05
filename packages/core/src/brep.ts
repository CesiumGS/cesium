/**
 * @cesium/core/brep: B-reps: the render form, exact evaluation, a builder and a validator, sectioning, the glTF extension draft, USD's B-reps (`BrepSource.fromUsd`) and healing as a module (docs/design/breps-and-geometry-queries.md). An entry of its own since CS-765, so a page that draws no b-rep loads none of this.
 *
 * @packageDocumentation
 */
// B-reps (docs/design/breps-and-geometry-queries.md, a draft before the API review): the render form,
// exact evaluation, a builder and a validator, and the glTF extension draft.
//
// A page that imports this entry has forms to draw: this installs the world's
// b-rep draw path (`World.addBrep`) in its seam (CS-1709). The entry imports
// it itself, not only through `brep/index.ts`, because the library build
// folds that re-export module into this one and drops its bare imports; and
// it is in core's `sideEffects`, or an application's bundler would go past
// it to the modules it re-exports and drop this import too
// (scripts/checkBundle.mjs checks that the installer stays).
import "./scene/world/brep.ts";
export {
  BrepBuilder,
  validateBrep,
  nurbsSurfaceToPatches,
  nurbsCurveToSegments,
  evaluateSurface,
  faceNormal,
  evaluateCurve2,
  evaluateCurve3,
  faceCount,
  edgeCount,
  vertexCount,
  surfaceCount,
  readBrepExtension,
  writeBrepExtension,
  tessellateBrep,
  faceTrim,
  sectionBrep,
  SectionClient,
  BrepSource,
  toleranceHealer,
  type FromUsdOptions,
  type UsdBrepRead,
  type UsdBrepRefusal,
  type UsdBrepResult,
  type UsdPrimLike,
  type BrepHealer,
  type BrepHealContext,
  type BrepHealChange,
  type BrepHealReport,
  type BrepHealResult,
  type ToleranceHealerOptions,
  type SectionClientOptions,
  type SectionWorkerLike,
  type BrepMesh,
  type CapFace,
  type SectionOptions,
  type SectionMessage,
  type SectionOutcome,
  type SectionPlaneInput,
  type SectionReply,
  type SectionReport,
  type SectionRequest,
  type SectionResult,
  type SectionRunner,
  type FaceTrim,
  type TessellateOptions,
  type SurfaceKind,
  type BezierCurves,
  type BrepForm,
  type BrepUse,
  type SurfaceIdentity,
  type BrepProblem,
  type NurbsCurve,
  type NurbsSurface,
  type SurfaceSample,
} from "./brep/index.ts";
