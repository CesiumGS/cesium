// The classic-script build's entry (scripts/build/classic.mjs): what a page
// gets as the global `CesiumNext` from `<script src="cesium-next.js">`.
//
// The core's names are on the global itself (`CesiumNext.Engine`). The other
// entry points are namespaces on it, named as their import paths:
// `CesiumNext.time`, `.frames`, `.crs`, `.measure` and `.ui`. (As a module,
// each is an entry of its own: `@cesium/next/time`.)
export * from "../../packages/cesium/src/index.ts";
export * as time from "../../packages/cesium/src/time.ts";
// Behind scripts/build/browserFrames.ts for the same reason as the module
// build's entry: it exports exactly the frames entry's names.
export * as frames from "./browserFrames.ts";
export * as crs from "../../packages/cesium/src/crs.ts";
export * as measure from "../../packages/cesium/src/measure.ts";
export * as ui from "../../packages/cesium/src/ui.ts";
