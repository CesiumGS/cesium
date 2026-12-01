import type { Viewer } from "cesium/ui";
declare const world: import("cesium").World;
declare const viewer: Viewer;
declare const catalog: import("cesium/frames").FrameCatalog;
declare const resolver: import("cesium/frames").FramesResolver;
declare const geographicNode: import("cesium/frames").Frame;
// ---
import { liveEdge } from "cesium/transforms";
import { utmToGeographic } from "cesium/georeference";
import { curvilinearFrame } from "cesium/frames";

// A tileset authored in a projected CRS (here UTM 48S, EPSG:32748) is placed
// by that CRS's node, not by a mode. Its node's edge is the projection,
// run from the grid to geographic; the node above it takes geographic to
// body-fixed meters.
const utm48s = curvilinearFrame(
  "UTM 48S (grid E, N, height)",
  geographicNode,
  liveEdge(utmToGeographic({ zone: 48, hemisphere: "south" }), {
    description: "transverse Mercator, central meridian 105°E, scale 0.9996",
  }),
);
catalog.add(utm48s);

// Hang the tileset under it: an anchor bound to the node, and the root
// transform left out. The tiles' coordinates are then the CRS's own, and
// every vertex goes through the projection, exact at any distance.
const anchor = world.addAnchor("Port, UTM 48S");
resolver.bindAnchor(anchor, utm48s);
export const port = viewer.addTileset("https://example.com/port/tileset.json", {
  anchor,
  rootTransform: "none",
});
// --- end
