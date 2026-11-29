import type { ApiRow } from "../apiMap.ts";

export default [
  // ---------------------------------------------------- Events and lifecycle
  {
    group: "events",
    old: [
      "Event",
      "Cesium3DTileset.tileLoad",
      "Cesium3DTileset.tileFailed",
      "Scene.renderError",
    ],
    next: ["TilesetEvents", "EngineError", "EngineErrors"],
    supporting: [
      "EngineErrorKind",
      "EngineErrorListener",
      "EngineErrorLog",
      "Notice",
    ],
    status: "changed",
    note: "`events.on` replaces `addEventListener`, and errors come through `engine.errors.on(kind, …)` (`engine.onError` hears every kind). Tilesets report a request starting, and have no event for a tile loading or failing yet.",
    snippet: "events",
  },
  {
    group: "events",
    old: [
      "Cesium3DTileset.allTilesLoaded",
      "Cesium3DTileset.initialTilesLoaded",
    ],
    nextLabel: "`engine.whenReady(view)`, a promise",
    status: "changed",
    note: "A promise instead of events, and it asks the view, not a tileset: it resolves after the first frame in which no draw used a stand-in, with an optional `signal` and `timeoutMs`. It is provisional.",
    snippet: "ready",
  },
  {
    group: "events",
    old: ["ScreenSpaceEventHandler", "ScreenSpaceEventType"],
    nextLabel: "The DOM's own events",
    status: "absent",
    gap: "design",
    note: "Use the DOM's own events on the canvas. The core touches no DOM, so it has no input handler to wrap them.",
    source: "The design note docs/design/architecture.md",
    snippet: "pick",
  },
  {
    group: "events",
    old: ["Cesium3DTileset.fromIonAssetId", "Cesium3DTileset.fromUrl"],
    next: ["Engine"],
    status: "changed",
    note: "Creation is asynchronous everywhere and nothing has a ready flag; objects register with their world rather than being added to `primitives`.",
    source: "The design note docs/design/architecture.md",
    snippet: "tileset",
  },
  {
    group: "events",
    old: [
      "FeatureDetection",
      "TaskProcessor",
      "wrapFunction",
      "buildModuleUrl",
      "getImagePixels",
      "GoogleMaps",
    ],
    status: "absent",
    gap: "unknown",
    note: "These helpers aren't part of 2.0's public surface, and no plan covers them. `gpuOf(engine).caps`, from the GPU entry, reports what a device can do.",
  },
] satisfies readonly ApiRow[];
