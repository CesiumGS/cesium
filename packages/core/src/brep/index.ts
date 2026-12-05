// B-reps (docs/design/breps-and-geometry-queries.md): the engine's render form as typed arrays,
// exact evaluation, the exact NURBS split, a builder and a validator, and the
// draft glTF extension BENTLEY_brep, and a small CPU tessellator. A draft before
// the API review.
//
// A page that has forms draws them: importing this installs the world's
// b-rep draw path (`World.addBrep`) in its seam (CS-1709). Workers import
// the modules they need directly, not this, and draw nothing.
import "../scene/world/brep.ts";
export {
  SurfaceKind,
  faceCount,
  edgeCount,
  vertexCount,
  surfaceCount,
  type BezierCurves,
  type BrepForm,
} from "./form.ts";
export {
  evaluateSurface,
  faceNormal,
  evaluateCurve2,
  evaluateCurve3,
  type SurfaceSample,
} from "./evaluate.ts";
export {
  nurbsSurfaceToPatches,
  nurbsCurveToSegments,
  type NurbsCurve,
  type NurbsSurface,
} from "./nurbs.ts";
export { BrepBuilder, type BrepUse, type SurfaceIdentity } from "./build.ts";
export {
  measureGaps,
  validateBrep,
  type BrepGaps,
  type BrepProblem,
} from "./validate.ts";
export {
  sectionBrep,
  SectionJob,
  type CapFace,
  type SectionOptions,
  type SectionPlaneInput,
  type SectionReport,
  type SectionResult,
} from "./section.ts";
export {
  runSection,
  type SectionMessage,
  type SectionOutcome,
  type SectionReply,
  type SectionRequest,
  type SectionRunner,
} from "./sectionHost.ts";
export {
  SectionClient,
  type SectionClientOptions,
  type SectionWorkerLike,
} from "./sectionClient.ts";
export { readBrepExtension, writeBrepExtension } from "./gltf.ts";
export {
  BrepSource,
  MAX_USD_PRIM_DEPTH,
  type FromUsdOptions,
  type UsdBrepRead,
  type UsdBrepRefusal,
  type UsdBrepResult,
  type UsdPrimLike,
} from "./usd.ts";
export {
  toleranceHealer,
  type BrepHealChange,
  type BrepHealContext,
  type BrepHealReport,
  type BrepHealResult,
  type BrepHealer,
  type ToleranceHealerOptions,
} from "./heal.ts";
export {
  tessellateBrep,
  faceTrim,
  type FaceTrim,
  type BrepMesh,
  type TessellateOptions,
} from "./tessellate.ts";
export {
  MAX_CELLS,
  MAX_GPU_DEGREE,
  NO_TRIM,
  SPAN_WORDS,
  TRIM_PENDING,
  diceCounts,
  diceDensity,
  diceSpan,
  evaluateSpan,
  packGpuPatches,
  prepareGpuPatches,
  spanError,
  type GpuFace,
  type GpuPatchData,
  type GpuPatches,
  type GpuSpan,
  type PrepareOptions,
} from "./gpuPatches.ts";
export {
  DISPLAY_TRIM_TOLERANCE,
  MAX_PIECES_PER_BAND,
  MAX_TRIM_BANDS,
  TRIM_BAND_WORDS,
  TRIM_HEADER_WORDS,
  TRIM_SEGMENT_WORDS,
  buildFaceTrim,
  trimCovers,
  trimCrossings,
  trimTolerance,
  type FaceTrimData,
  type TrimToleranceInput,
} from "./gpuTrims.ts";
