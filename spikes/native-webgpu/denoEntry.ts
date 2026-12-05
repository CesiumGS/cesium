// CS-1782: what Deno runs. Deno can't resolve Vite's query imports (`?raw`,
// `?url`, `?worker&url`), so denoBuild.mjs bundles this entry with the
// engine's source and the parity scene, and denoRun.mjs imports the bundle.

export * as core from "../../packages/core/src/index.ts";
export { renderParity2, toBase64, WIDTH, HEIGHT } from "./parity2.ts";
