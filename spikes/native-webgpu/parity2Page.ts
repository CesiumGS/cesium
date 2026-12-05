// CS-1782: runs parity2.ts on a page (the browser and Electron), and hands
// the images out as base64 for parity2Run.mjs.

import * as core from "../../packages/core/src/index.ts";
import { renderParity2, toBase64 } from "./parity2.ts";

declare global {
  // The driver's entry point.
  var runParity2: () => Promise<
    Array<{ camera: string; variant: string; rgba: string }>
  >;
}

globalThis.runParity2 = async () =>
  (await renderParity2(core)).map((image) => ({
    camera: image.camera,
    variant: image.variant,
    rgba: toBase64(image.rgba),
  }));
