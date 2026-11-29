import type { Breach } from "../types.ts";

export default {
  layer: "Frames module",
  leaks: { "packages/frames/src/placementQuery.ts": ["View"] },
  move: "`placementOf(world, draw, view, …)` takes a `View` to read the camera's render root and its anchor route: take the root and the route (see the `View.renderRoot` move) instead of the view.",
  breaks:
    "`placementOf` is exported by `@cesium/frames`; its callers are tests (`drawPlacement`, `tilesetFrame`) and the worker protocol's table; no example.",
} satisfies Breach;
