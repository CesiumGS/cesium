// The umbrella's classic-script build (CS-363): 2.0 for a page that loads it
// with a plain `<script src>` and no module support of its own, or that
// wants a global.
//
//   packages/cesium/dist/browser/cesium-next.js   one IIFE file: the global `CesiumNext`
//
// It is written beside the module build (scripts/build/browser.mjs), which
// has to run first: they share `assets/`, where the content worker, the Draco
// and Basis wasm and the Slang worker are, as files named by their content
// (a file both builds emit is the same file). The page script is one file:
// every lazy chunk (the WebGL 2 tier, the precise frame providers, the Slang
// compiler's loader, Cesium IR) is inlined into it, since a classic script
// can't import another. The workers stay module workers, which a classic page
// starts as well as a module page does, and each is found from the script's
// own URL (`document.currentScript`), not from the page's.
//
// A page:
//
//   <script src="https://host/cesium-next/cesium-next.js"></script>
//   <script>
//     CesiumNext.Engine.create().then((engine) => { ... });
//   </script>
//
// The script's URL decides where the workers load from, so it has to be
// loaded by a `<script>` element that is still running (not through
// `eval`, and not a copy of the file served from elsewhere). From another
// origin the same rules as the module build hold (CORS for the worker's
// import, WorkerPool's blob).
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import { build, defaultClientConditions, parseAst } from "vite";
import { basisTranscoderEsm } from "./basisTranscoderEsm.ts";
import { umbrellaVersion } from "./browser.mjs";
import { workerFile } from "./library.mjs";
import { skyPackGuard } from "./vitePluginSkyPack.ts";
import { occtGuard } from "./vitePluginOcct.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..");
const umbrella = join(repo, "packages", "cesium");

/** The script's own URL, or undefined when it can't be told (`classicIntro`). */
const SCRIPT_URL = "__cesiumNextScriptUrl";
/** What the files the script emits are named against: its URL, or a scheme that loads nothing. */
const ASSET_BASE = "__cesiumNextAssetBase";
/** Returns the script's URL, or throws `NO_SCRIPT_URL`: where a module reads `import.meta.url`. */
const READ_SCRIPT_URL = "__cesiumNextReadScriptUrl";
/** The base the files are named against when the script's URL is unknown. */
const UNKNOWN_BASE = "cesium-next-unknown-script:/";

/** The error a worker start throws when the script can't tell its own URL. */
export const NO_SCRIPT_URL =
  "CesiumNext can't tell the URL it was loaded from (document.currentScript wasn't its <script> element), so it can't find its workers. Load cesium-next.js with a plain <script src>, or name the content worker yourself: Engine.create({ workerUrl }).";

/**
 * The code the script runs first, inside its function (`intro`): it reads
 * the script's own URL once, since `document.currentScript` is set only while
 * the script's first run is on the stack and the library's lazy modules run
 * later.
 *
 * Only a real `<script>` element counts. `document` lets a named element
 * shadow its properties (DOM clobbering): HTML alone, such as
 * `<img name="currentScript" src="https://elsewhere/x">` or a form named
 * `currentScript` holding an input named `src`, would otherwise move the
 * library's workers to another origin, where WorkerPool's same-origin blob
 * would run them with the page's origin. So anything that isn't an
 * `HTMLScriptElement` with a `src` leaves the URL unknown (as does a script
 * that no element runs, such as an `eval`, or one in a shadow root). Then
 * the files are named against a scheme that loads nothing, and the first
 * start of a worker the library finds itself throws `NO_SCRIPT_URL`;
 * `workerUrl` still works. There is no
 * fallback to the page's base URL, which an injected `<base>` would move.
 */
export function classicIntro() {
  return [
    `const ${SCRIPT_URL} = (() => {`,
    `  if (typeof document === "undefined" || typeof HTMLScriptElement === "undefined") return undefined;`,
    `  const script = document.currentScript;`,
    `  return script instanceof HTMLScriptElement && typeof script.src === "string" && script.src !== "" ? script.src : undefined;`,
    `})();`,
    `const ${ASSET_BASE} = ${SCRIPT_URL} ?? ${JSON.stringify(UNKNOWN_BASE)};`,
    `const ${READ_SCRIPT_URL} = () => {`,
    `  if (${SCRIPT_URL} === undefined) throw new Error(${JSON.stringify(NO_SCRIPT_URL)});`,
    `  return ${SCRIPT_URL};`,
    `};`,
  ].join("\n");
}

/**
 * `import.meta.url` in the script's own code (a module's `new URL(file,
 * import.meta.url)`), as code: read from the parsed module, so a string or a
 * comment that spells it is left alone. A worker's start (`new URL(x,
 * import.meta.url)` where `x` is a `?worker` import, or the URL Vite writes
 * for `new Worker(new URL("./w.ts", import.meta.url))`) reads
 * `READ_SCRIPT_URL()`, which throws when the script's URL is unknown; every
 * other read (an image, named when its module loads) is the asset base,
 * which never throws and, unknown, loads nothing.
 */
function scriptUrlForImportMetaUrl() {
  return {
    name: "classic-import-meta-url",
    enforce: "post",
    transform(code) {
      if (!code.includes("import.meta")) {
        return null;
      }
      const spans = importMetaUrls(parseAst(code));
      if (spans.length === 0) {
        return null;
      }
      let out = "";
      let at = 0;
      for (const { start, end, worker } of spans) {
        out += code.slice(at, start);
        out += worker ? `${READ_SCRIPT_URL}()` : ASSET_BASE;
        at = end;
      }
      return { code: out + code.slice(at), map: null };
    },
  };
}

/**
 * Every `import.meta.url` in `ast`, in source order, with whether it is the
 * base a worker starts from: the second argument of a `new URL` whose first
 * is a name imported from a `?worker` module, or Vite's worker marker
 * (`"__VITE_WORKER_ASSET__…"`).
 * @returns {{ start: number, end: number, worker: boolean }[]}
 */
export function importMetaUrls(ast) {
  const isMetaUrl = (node) =>
    node?.type === "MemberExpression" &&
    node.object?.type === "MetaProperty" &&
    node.object.meta?.name === "import" &&
    node.object.property?.name === "meta" &&
    !node.computed &&
    node.property?.name === "url";
  const children = (node) =>
    Object.values(node).flatMap((value) =>
      Array.isArray(value)
        ? value
        : value && typeof value === "object"
          ? [value]
          : [],
    );
  // The names bound to `?worker` imports (an import whose source ends in a `?worker` query).
  const workerNames = new Set();
  for (const node of ast.body ?? []) {
    if (
      node.type === "ImportDeclaration" &&
      typeof node.source?.value === "string" &&
      /\?(?:.*&)?worker\b/.test(node.source.value)
    ) {
      for (const specifier of node.specifiers ?? []) {
        workerNames.add(specifier.local?.name);
      }
    }
  }
  const startsWorker = (first) =>
    (first?.type === "Identifier" && workerNames.has(first.name)) ||
    (first?.type === "Literal" &&
      typeof first.value === "string" &&
      first.value.startsWith("__VITE_WORKER_ASSET__"));
  const found = [];
  const walk = (node, worker) => {
    if (!node || typeof node.type !== "string") {
      return;
    }
    if (isMetaUrl(node)) {
      found.push({ start: node.start, end: node.end, worker });
      return;
    }
    if (
      node.type === "NewExpression" &&
      node.callee?.type === "Identifier" &&
      node.callee.name === "URL" &&
      node.arguments?.length === 2 &&
      startsWorker(node.arguments[0])
    ) {
      walk(node.arguments[0], worker);
      walk(node.arguments[1], true);
      return;
    }
    for (const child of children(node)) {
      walk(child, worker);
    }
  };
  walk(ast, false);
  return found.sort((x, y) => x.start - y.start);
}

/** The workers both browser builds write (their source files' names). */
const WORKERS = ["worker", "slangWorker", "moonMapWorker", "sectionWorker"];

/** The global the script defines. */
export const CLASSIC_GLOBAL = "CesiumNext";

/**
 * Builds the classic script into `outDir` (packages/cesium/dist/browser by
 * default), without emptying it.
 * @param {{ outDir?: string, logLevel?: "info" | "warn" | "error" | "silent" }} [options]
 */
export async function buildClassic(options = {}) {
  const outDir = options.outDir ?? join(umbrella, "dist", "browser");
  // The module build wrote the workers under the same names: this build's
  // must be the same files, or one build's script would meet the other's
  // worker.
  const before = new Map(
    WORKERS.map((name) => {
      const file = join(outDir, workerFile(umbrellaVersion(), name, ".mjs"));
      return [file, existsSync(file) ? readFileSync(file, "utf8") : undefined];
    }),
  );
  const result = await build({
    configFile: false,
    root: umbrella,
    base: "./",
    publicDir: false,
    mode: "production",
    logLevel: options.logLevel ?? "warn",
    // In a classic script `import.meta` has no meaning: the files the build
    // emits (the workers, the wasm, the images) are named from the script's
    // own URL, read when it first runs. The workers are bundles of their own
    // (ES modules, under assets/): the files they name stay as the module
    // build has them, found from the worker's own URL.
    experimental: {
      renderBuiltUrl: (filename, { hostId }) =>
        hostId.includes("/")
          ? undefined
          : {
              runtime: `new URL(${JSON.stringify(filename)}, ${ASSET_BASE}).href`,
            },
    },
    resolve: { conditions: ["@cesium/source", ...defaultClientConditions] },
    plugins: [basisTranscoderEsm(), skyPackGuard(), occtGuard(), scriptUrlForImportMetaUrl()],
    build: {
      outDir,
      emptyOutDir: false,
      target: "es2023",
      assetsInlineLimit: 0,
      reportCompressedSize: false,
      rolldownOptions: {
        input: { "cesium-next": join(here, "classicEntry.ts") },
        preserveEntrySignatures: "strict",
        // The few `import.meta.url` left are the preload helper's base for
        // dynamic imports it inlines: never read, and it has no meaning here.
        onLog(level, log, handler) {
          if (log.code !== "EMPTY_IMPORT_META") {
            handler(level, log);
          }
        },
        output: {
          format: "iife",
          name: CLASSIC_GLOBAL,
          intro: classicIntro(),
          entryFileNames: "[name].js",
          assetFileNames: "assets/[name]-[hash][extname]",
          // One file: a classic script imports nothing.
          codeSplitting: false,
        },
      },
    },
    worker: {
      format: "es",
      plugins: () => [basisTranscoderEsm(), skyPackGuard(), occtGuard()],
      rolldownOptions: {
        output: {
          entryFileNames: workerFile(umbrellaVersion(), "[name]", ".mjs"),
          chunkFileNames: "assets/[name]-[hash].mjs",
          assetFileNames: "assets/[name]-[hash][extname]",
        },
      },
    },
  });
  for (const [file, text] of before) {
    if (text !== undefined && readFileSync(file, "utf8") !== text) {
      throw new Error(
        `classic build: ${file} differs from the module build's worker of the same name`,
      );
    }
  }
  return result;
}

