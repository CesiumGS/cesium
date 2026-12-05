// The umbrella's browser build (CS-363's shape, CS-612): 2.0 as files a
// page can load with no build step of its own, from its server or another
// origin. Every package is bundled in, from source.
//
//   packages/cesium/dist/browser/cesium.mjs       the core's ES module (shaders inlined)
//   packages/cesium/dist/browser/cesium-{time,frames,crs,measure,ui,gpu,brep,caps,georeference,geometry,transforms,ion}.mjs
//                                                  the other entry points (`cesium/time`, ...)
//   packages/cesium/dist/browser/assets/           the content worker (worker-<version>.mjs), its chunks, and the
//                                                  Draco and Basis wasm, each found relative to
//                                                  the module that loads it (import.meta.url)
//   packages/cesium/dist/browser/LICENSE.md        the license and third-party notices
//
// A page imports it as a module:
//
//   <script type="module">
//     import { Engine } from "https://host/cesium/cesium.mjs";
//   </script>
//
// The build sets no page global (CS-1699): 2.0 is ES modules only, so a
// page that also loads 1.x's `Cesium` global can load both. A page with no
// module support has no 2.0 build.
//
// Served from another origin, the files need CORS headers (npm CDNs send
// them); the worker starts through a same-origin blob (WorkerPool). Nothing
// generates code at runtime: a Content Security Policy needs only
// 'wasm-unsafe-eval', and only for the worker (basisTranscoderEsm.ts).
//
// All eight entry points are one build, so what they share is one module in
// one chunk: the request path, credentials and the fetch provider (CS-1626)
// are in exactly one file. That matters most for `cesium-ion.mjs`
// (CS-1696): an ion asset's headers are a `Credential`'s, which the engine
// finds by identity in its own copy of the credential code, so an ion entry
// built apart (its own copy of core) would hand the engine headers that never
// renew. A host that loads this build imports ion from `cesium-ion.mjs`
// and never from a second build of the engine (docs/hosts/ion.md). The
// build fails (scripts/build/oneCopy.ts, which `npm run build` runs) and so
// does test/browserIonEntry.test.ts when any entry carries its own copy.
//
// It has no declarations of its own: an application with a compiler uses
// the packages, whose declarations are in each package's dist/types.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, defaultClientConditions } from "vite";
import { basisTranscoderEsm } from "./basisTranscoderEsm.ts";
import { workerFile } from "./library.mjs";
import { skyPackGuard } from "./vitePluginSkyPack.ts";
import { occtGuard } from "./vitePluginOcct.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..");
const umbrella = join(repo, "packages", "cesium");

/** The repository's license and third-party notices, beside the library. */
function licenses() {
  return {
    name: "library-licenses",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "LICENSE.md",
        source: readFileSync(join(repo, "LICENSE.md"), "utf8"),
      });
    },
  };
}

/** The umbrella's version, which names the workers' files (`workerFile`). */
export function umbrellaVersion() {
  return JSON.parse(readFileSync(join(umbrella, "package.json"), "utf8"))
    .version;
}

/** Output names for chunks, workers and assets. */
const ASSETS = {
  chunkFileNames: "assets/[name]-[hash].mjs",
  assetFileNames: "assets/[name]-[hash][extname]",
};

/**
 * The thirteen entry points, by output name; what they share goes into chunks
 * under assets/, so a page loads only what its imports reach.
 */
export const BROWSER_ENTRIES = {
  "cesium": join(umbrella, "src/index.ts"),
  "cesium-time": join(umbrella, "src/time.ts"),
  // Not frames' index itself: see the file.
  "cesium-frames": join(here, "browserFrames.ts"),
  "cesium-crs": join(umbrella, "src/crs.ts"),
  "cesium-measure": join(umbrella, "src/measure.ts"),
  "cesium-ui": join(umbrella, "src/ui.ts"),
  "cesium-gpu": join(umbrella, "src/gpu.ts"),
  // The core's optional subsystems, each an entry of its own (CS-765).
  "cesium-brep": join(umbrella, "src/brep.ts"),
  "cesium-caps": join(umbrella, "src/caps.ts"),
  "cesium-georeference": join(umbrella, "src/georeference.ts"),
  "cesium-geometry": join(umbrella, "src/geometry.ts"),
  "cesium-transforms": join(umbrella, "src/transforms.ts"),
  // `cesium/ion`, in this build so that it shares core's chunks (CS-1696).
  "cesium-ion": join(umbrella, "src/ion.ts"),
};

/**
 * Builds the browser bundle into `outDir` (packages/cesium/dist/browser by
 * default), emptying it first.
 * @param {{ outDir?: string, logLevel?: "info" | "warn" | "error" | "silent" }} [options]
 */
export async function buildBrowser(options = {}) {
  return build({
    configFile: false,
    root: umbrella,
    // Asset URLs relative to the module that references them, not the page.
    base: "./",
    publicDir: false,
    mode: "production",
    logLevel: options.logLevel ?? "warn",
    // The build and version, which core's copy check names (engineCopy.ts).
    define: {
      __CESIUM_BUILD__: JSON.stringify(
        `cesium ${umbrellaVersion()} (browser build)`,
      ),
    },
    // 2.0's packages resolve to their sources (the @cesium/source export
    // condition, which a release strips), so nothing needs a build first.
    resolve: { conditions: ["@cesium/source", ...defaultClientConditions] },
    plugins: [basisTranscoderEsm(), skyPackGuard(), occtGuard(), licenses()],
    build: {
      outDir: options.outDir ?? join(umbrella, "dist", "browser"),
      emptyOutDir: true,
      target: "es2023",
      // Wasm and images as files, not data: URLs in the bundle.
      assetsInlineLimit: 0,
      reportCompressedSize: false,
      rolldownOptions: {
        input: BROWSER_ENTRIES,
        // Keep the entries' exports (a library, not an app).
        preserveEntrySignatures: "strict",
        output: { entryFileNames: "[name].mjs", ...ASSETS },
      },
    },
    worker: {
      format: "es",
      // Worker bundles take their own plugins (the Basis glue is decoded there).
      plugins: () => [basisTranscoderEsm(), skyPackGuard(), occtGuard()],
      rolldownOptions: {
        // Named by the version, as the packages' (`workerFile`).
        output: {
          entryFileNames: workerFile(umbrellaVersion(), "[name]", ".mjs"),
          ...ASSETS,
        },
      },
    },
  });
}
