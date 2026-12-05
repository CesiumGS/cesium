// CS-1782: bundles denoEntry.ts (the engine's source and the parity scene)
// into one ES module for Deno, with the library build's plugins and worker
// settings (scripts/build/library.mjs): the WGSL inlined, and the workers and
// WebAssembly emitted as files beside it, found through `import.meta.url`.
// The output goes outside the repository.
//
//   node spikes/native-webgpu/denoBuild.mjs --out <dir>

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
// Vite is the repository root's, not this folder's.
// eslint-disable-next-line n/no-extraneous-import
import { build } from "vite";
import { basisTranscoderEsm } from "../../scripts/build/basisTranscoderEsm.ts";
import { skyPackGuard } from "../../scripts/build/vitePluginSkyPack.ts";
import { occtGuard } from "../../scripts/build/vitePluginOcct.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const { values } = parseArgs({ options: { out: { type: "string" } } });
if (!values.out) {
  console.error("usage: denoBuild.mjs --out <dir outside the repository>");
  process.exit(2);
}
const ASSETS = {
  entryFileNames: "assets/[name]-[hash].js",
  chunkFileNames: "assets/[name]-[hash].js",
  assetFileNames: "assets/[name]-[hash][extname]",
};
await build({
  configFile: false,
  root,
  base: "./",
  publicDir: false,
  mode: "production",
  logLevel: "warn",
  // The workspace's packages from their source, as the dev server reads them.
  resolve: { conditions: ["@cesium/source"] },
  plugins: [basisTranscoderEsm(), skyPackGuard(), occtGuard()],
  build: {
    outDir: values.out,
    emptyOutDir: true,
    target: "es2023",
    minify: false,
    assetsInlineLimit: 0,
    modulePreload: false,
    reportCompressedSize: false,
    rolldownOptions: {
      input: { denoEntry: join(here, "denoEntry.ts") },
      preserveEntrySignatures: "strict",
      output: { format: "es", ...ASSETS, entryFileNames: "[name].js" },
    },
  },
  worker: {
    format: "es",
    plugins: () => [basisTranscoderEsm(), skyPackGuard(), occtGuard()],
    rolldownOptions: { output: ASSETS },
  },
});
console.log(`wrote ${join(values.out, "denoEntry.js")}`);
