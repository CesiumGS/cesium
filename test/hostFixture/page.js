// The host's page: a canvas, the engine, one tileset. Built under each
// bundler by test/hostFixture.test.ts; a browser run of it is the smoke
// test of CS-1471 (create, load a tileset, pick, destroy).
/* global document, URL, location, window */
import { CanvasTarget } from "cesium";
import { createHost } from "./main.js";

const canvas = document.getElementById("view");
const host = await createHost({
  url: new URL("tileset.json", location.href).href,
  target: new CanvasTarget(canvas),
  identity: { scope: "global", property: "PartKey" },
});
window.__host = host;
