// A stand-in for the "3d-tiles" kind (test/ionModule.test.ts): claims an
// asset its resolver calls 3D Tiles and opens the in-memory sample source
// over it, so a resolver's output can be opened with no network.
import type { SourceKind } from "../../../packages/core/src/source/types.ts";
import { SampleSource } from "./sampleKind.ts";

const kind: SourceKind = {
  id: "3d-tiles",
  accepts: (asset) => asset.kind === "3d-tiles",
  open: (asset, host) => new SampleSource(asset, host),
};
export default kind;
