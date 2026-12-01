/**
 * @cesium/core/transforms: The function maps for a curvilinear frame: scaling, blends, bends, twists, lattices, corridors and live edges (docs/design/transform-graph.md). An entry of its own since CS-765.
 *
 * @packageDocumentation
 */
export {
  scaleAbout,
  scaleAboutEdge,
  blend,
  fromFunction,
  scaleAlongAxes,
  bump,
  bend,
  twist,
  taper,
  lattice,
  radialDistortion,
  corridorUnroll,
  velocityModel,
  liveEdge,
  LiveEdge,
  type BlendedCurvilinearMap,
  type ChangeableCurvilinearMap,
  type CorridorElement,
  type CorridorOptions,
  type Degree,
  type FromFunctionOptions,
  type FunctionCurvilinearMap,
  type LiveEdgeOptions,
  type PointFunction,
  type ScaleAbout,
  type ScaleAboutOptions,
} from "./transforms/index.ts";
