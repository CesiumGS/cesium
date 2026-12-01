/**
 * @cesium/core/georeference: The geo transforms for a curvilinear frame: height offsets, vertical exaggeration, flattening and the map projections (docs/design/transform-graph.md). An entry of its own since CS-765.
 *
 * @packageDocumentation
 */
export type {
  Georeference,
  PlacementMode,
} from "./georeference/georeference.ts";
// The live helpers for a curvilinear frame (docs/design/transform-graph.md; `curvilinearFrame` is in
// `cesium/frames`): geo transforms (`georeference`) and generic ones
// (`transforms`). Each returns a spec to place over the content it deforms.
// The built-ins below return a graph edge (`CurvilinearEdge`); `liveEdge` makes the
// spec for `curvilinearFrame` of one, with its parameters changeable and a slider.
export {
  verticalExaggeration,
  heightOffset,
  flatten,
  geographicToGeocentric,
  geocentricToGeographic,
  transverseMercator,
  transverseMercatorToGeographic,
  utm,
  utmToGeographic,
  lambertConformalConic,
  lambertConformalConicToGeographic,
  webMercator,
  webMercatorToGeographic,
  type HeightOffset,
  type HeightOffsetOptions,
  type ReferenceSurface,
  type VerticalExaggeration,
  type VerticalExaggerationOptions,
} from "./georeference/index.ts";
