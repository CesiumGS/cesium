// Checks that a globe-only Viewer pays for no precise reference frames (plan
// 5a, Task 13; the plan's call 32 and ruling 6): it builds a page entry that
// only calls `Viewer.create` with the defaults, with Vite, into a temporary
// directory, prints its main chunk's size, and exits 1 when that chunk, or a
// chunk it imports statically, holds the IAU 2006/2000A X and Y series
// (xy06Table's first coefficients), the CIO locator s series (s06Table's
// first coefficients) or the DAF reader (its file-record id). The precise
// providers load by dynamic `import()`, so they belong in chunks of their
// own, reached only through it.
//
// The same first build checks the WebGL 2 tier: it must be a chunk loaded
// on demand, with nothing of it in what the WebGPU path loads with the page.
//
// It also checks the styling runtime's WebAssembly package (CS-1324): its
// module and its job types are emitted as files of their own, byte for byte
// the pinned package's (cesium-runtime/wasm/), and no chunk holds the job
// types' code, since the pool's workers load them by URL.
//
// The first build also reports, file by file, the bytes of the streaming code
// (core's streaming/ and tiles/ and the glTF and tile parsers) that this page
// loads without any tileset: the baseline the content-source seam's work is
// checked against (CS-553, scripts/build/streamingCost.ts). It only reports.
//
// A second build, of an app that styles 3D Tiles (a Viewer and a
// `FeatureStyle`), checks the same of the Slang compiler's modules
// (src/scene/slang.ts and its worker): styling compiles to WGSL in
// TypeScript, and only `CustomShader.fromSlang` imports them, dynamically,
// so they must sit in a lazy chunk. The check reads each chunk's modules,
// so it needs no marker in the code.
//
// Two more pages guard the packages' `sideEffects` (the package map's call):
// a page that uses only `@cesium/time`, and one that uses only
// `@cesium/frames`, must load none of core's renderer (its render, gpu,
// shaders, streaming, globe and webgl2 modules, the engine, the world and
// the view) with the page.
//
// A last page uses core's GPU device, a model and a function map, and
// guards core's side-effect modules, which its `sideEffects` lists: in a
// production build, the dispose polyfill (core/disposeShim.js) must be in
// what loads with the page, found by two of its error messages, string
// literals a minifier keeps; and the IR passes' installer
// (transform/irPasses.js) must be in some chunk, found as a call whose
// argument is the passes object (its keys, which a minifier keeps).
// That marker covers only the lazy path, `loadIr()`'s `import()`. The one
// static `import "./irPasses.ts"`, in the aggregate transform/index.ts, is
// out of an application's reach: core's `exports` offer only `.` and
// `./internal`, and neither reaches that aggregate, so no page can import
// it, and a dropped static import there shows only in the tests that use it
// (test/packedChecks.test.ts lists every module with effects of its own).
//
// A last build, of an app that creates an Engine (CS-363), is the library
// re-bundled by an application's own Vite build, and the library's
// dist/assets holds what an application serves for its workers: the content
// worker under its release's name, the Draco and Basis wasm, and every file the
// modules there name relative to themselves (a chunk they import, a wasm they
// fetch) beside them.
//
// It last checks the umbrella's `browser` export condition (CS-1444): each
// entry point of `cesium` resolves, with the condition set, to its existing file
// of the browser build, and without it to `dist/`. A page built by Vite through
// that condition, from `cesium` by name (an Engine, and only `readBrepExtension`
// from `cesium/brep`), keeps the b-rep draw path's installer and the dispose
// polyfill with the page (the browser build's files are in `cesium`'s
// `sideEffects`), emits the content worker, and loads one copy of the engine:
// every module from the browser build, none from an `@cesium/*` package's dist/.
//
// Every page is built against the packages as they publish (CS-612): their
// `exports` without the `@cesium/source` condition, so the packages' dist/,
// which `npm run build` writes first. A wrong `sideEffects` shows here, as
// it would in an application.
//
//   node scripts/checkBundle.mjs [--keep]
//
// `--keep` leaves the build in the temporary directory and prints where.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { build, parseAst } from "vite";
import { basisTranscoderEsm } from "./build/basisTranscoderEsm.ts";
import { workerFile } from "./build/library.mjs";
import { skyPackGuard } from "./build/vitePluginSkyPack.ts";
import { occtGuard } from "./build/vitePluginOcct.ts";
import { streamingBaseline, streamingReport } from "./build/streamingCost.ts";
import { sp } from "../packages/frames/src/time/erfa/s06Table.ts";
import { xyp } from "../packages/frames/src/time/erfa/xy06Table.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const keep = process.argv.includes("--keep");

/**
 * Resolves each entry point of `cesium` by its own `exports`, with and
 * without the `browser` condition, and reports what isn't the browser
 * build's file (with) or `dist/`'s (without). Needs `npm run build` first.
 */
function browserResolutionProblems() {
  const dir = join(root, "packages", "cesium");
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const subpaths = Object.keys(manifest.exports).filter(
    (key) => key !== "./package.json",
  );
  const script = `const out = {}; for (const k of ${JSON.stringify(subpaths)}) { out[k] = import.meta.resolve(k === "." ? "cesium" : "cesium/" + k.slice(2)); } console.log(JSON.stringify(out));`;
  // Only the flags given here set conditions: an inherited NODE_OPTIONS
  // (`--conditions=@cesium/source`, say) would move both resolutions.
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const resolveAll = (flags) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [...flags, "--input-type=module", "-e", script],
        { cwd: dir, encoding: "utf8", env },
      ),
    );
  const here = (path) => pathToFileURL(join(dir, path)).href;
  const problems = [];
  const withBrowser = resolveAll(["--conditions=browser"]);
  const without = resolveAll([]);
  for (const key of subpaths) {
    const name = key === "." ? "cesium" : `cesium-${key.slice(2)}`;
    const want = here(`dist/browser/${name}.mjs`);
    if (withBrowser[key] !== want || !existsSync(new URL(want))) {
      problems.push(
        `cesium${key === "." ? "" : key.slice(1)} with the browser condition resolves to ${withBrowser[key]}, not the existing file ${want}`,
      );
    }
    const target = pathToFileURL(join(dir, manifest.exports[key].default)).href;
    if (without[key] !== target) {
      problems.push(
        `cesium${key === "." ? "" : key.slice(1)} without it resolves to ${without[key]}, not ${target}`,
      );
    }
  }
  return problems;
}

/**
 * The built file a package's entry publishes (its `exports` `default`), as
 * an absolute path: what an application's bundler resolves the name to.
 * `file` names a module inside the package's dist/ instead of an entry.
 */
function published(name, file) {
  const dir = join(root, "packages", name.replace(/^@cesium\//, ""));
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const target = file ? `./dist/${file}` : manifest.exports?.["."]?.default;
  const path = target && join(dir, target);
  if (!path || !existsSync(path)) {
    console.error(
      `checkBundle: no ${path ?? name}; run \`npm run build\` first (the pages build against the packages' dist/)`,
    );
    process.exit(2);
  }
  return path;
}

/**
 * What must not be in the main chunk. A series is found by its first two
 * coefficients as consecutive numbers, whatever the minifier wrote them as
 * (`-0.016617` may print as `-.016617`, `94.0e-6` as `94e-6`).
 */
const SERIES = [
  { what: "the X and Y series (xy06Table.ts)", first: [xyp[0], xyp[1]] },
  { what: "the CIO locator s series (s06Table.ts)", first: [sp[0], sp[1]] },
];
/** The DAF reader's file-record id (src/ephemeris/daf.ts). */
const DAF_ID = "DAF/SPK";

/** Every numeric literal in `code`, in order, with a minus sign read as part of it. */
function numbersIn(code) {
  const out = [];
  const pattern = /(-?)(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)/gi;
  for (const match of code.matchAll(pattern)) {
    // A digit run inside a name (`a1`) or a hex literal is not a number.
    const before = code[match.index - 1] ?? "";
    if (/[\w$.]/.test(before)) {
      continue;
    }
    out.push(Number(match[1] + match[2]));
  }
  return out;
}

/** Whether `values` appear consecutively in `numbers`. */
function hasRun(numbers, values) {
  for (let i = 0; i + values.length <= numbers.length; i++) {
    if (values.every((v, k) => numbers[i + k] === v)) {
      return true;
    }
  }
  return false;
}

/** The styling runtime's package (CS-1324), which core pins and ships as assets. */
const RUNTIME_PACKAGE = join(root, "cesium-runtime", "wasm");
/** Its files, as an application's build emits them: each once, byte for byte. */
const RUNTIME_FILES = [
  { source: "cesium_runtime.wasm", emitted: /^cesium_runtime-[\w-]+\.wasm$/ },
  {
    source: "cesium_runtime_jobs.js",
    emitted: /^cesium_runtime_jobs-[\w-]+\.js$/,
  },
];
/**
 * A string literal of the runtime's job types' module (a minifier keeps
 * it): no chunk may hold that module's code, which workers load by URL.
 */
const RUNTIME_JOBS_MARKER = "cesium-runtime:scale: `values` is a Float32Array";

/**
 * The problems with the styling runtime's files in a build at `outDir`
 * whose chunks are `chunks`: each file emitted once, as the package has it,
 * and none of the job types' code in a chunk.
 */
function runtimeProblems(outDir, chunks) {
  const problems = [];
  const assets = readdirSync(join(outDir, "assets"));
  for (const { source, emitted } of RUNTIME_FILES) {
    const files = assets.filter((f) => emitted.test(f));
    if (files.length !== 1) {
      problems.push(
        `the styling runtime's ${source} emitted ${files.length} times, not once as a file of its own`,
      );
    } else if (
      !readFileSync(join(outDir, "assets", files[0])).equals(
        readFileSync(join(RUNTIME_PACKAGE, source)),
      )
    ) {
      problems.push(
        `the styling runtime's ${source} emitted as ${files[0]}, not byte for byte the pinned package's`,
      );
    }
  }
  const holding = chunks.filter((c) => c.code.includes(RUNTIME_JOBS_MARKER));
  if (holding.length > 0) {
    problems.push(
      `the styling runtime's job types' code in ${holding.map((c) => c.fileName).join(", ")}, not only in their own file`,
    );
  }
  return problems;
}

/** naga-wasm's modules: the dev dependency CS-57 retired, which no build may include. */
const NAGA_MODULES = /[\\/]naga-wasm[\\/]/;


/** The shader module (CS-57): cesium-runtime's naga at one pinned version, in a file of its own. */
const SHADER_PACKAGE = join(root, "cesium-runtime", "wasm");
const SHADER_EMITTED = /^cesium_shader-[\w-]+\.wasm$/;
/** A string literal of the shader module's loader (a minifier keeps it). */
const SHADER_LOADER_MARKER = "cesium-shader: out of memory";
/** What naga's panic locations leave in a WebAssembly module's bytes. */
const NAGA_BYTES = Buffer.from("naga-");

/**
 * The problems with the shader module in one build (`build`: its `outDir`,
 * `eager` and `lazy` chunks). naga is in the shader module's own file and
 * nowhere else: no other emitted file holds it. A build that doesn't load
 * the shader module has no file of it and no chunk of its loader; one that
 * loads it lazily (`expected`) emits the file once, byte for byte the
 * package's, with the loader in a chunk loaded on demand and not in what
 * loads with the page.
 */
function shaderModuleProblems(label, build, expected) {
  const problems = [];
  const assets = readdirSync(join(build.outDir, "assets"));
  for (const file of assets.filter((f) => !SHADER_EMITTED.test(f))) {
    if (readFileSync(join(build.outDir, "assets", file)).includes(NAGA_BYTES)) {
      problems.push(`naga in ${file} of ${label}, outside the shader module's own file`);
    }
  }
  const files = assets.filter((f) => SHADER_EMITTED.test(f));
  const holding = (chunks) =>
    chunks.filter((c) => c.code.includes(SHADER_LOADER_MARKER));
  if (!expected) {
    if (files.length > 0 || holding([...build.eager, ...build.lazy]).length > 0) {
      problems.push(`the shader module in ${label}, which doesn't load it`);
    }
    return problems;
  }
  if (
    files.length !== 1 ||
    !readFileSync(join(build.outDir, "assets", files[0])).equals(
      readFileSync(join(SHADER_PACKAGE, "cesium_shader.wasm")),
    )
  ) {
    problems.push(
      `the shader module's cesium_shader.wasm emitted ${files.length} times in ${label}, not once and byte for byte the pinned package's`,
    );
  }
  if (holding(build.eager).length > 0) {
    problems.push(
      `the shader module's loader in what loads with ${label}, not only in a chunk loaded on demand`,
    );
  } else if (holding(build.lazy).length === 0) {
    problems.push(
      `no chunk of the shader module's loader in ${label}: this check can no longer tell where it is`,
    );
  }
  return problems;
}

/** The WebGL 2 tier's modules (core's webgl2/): loaded only by the engine's device choice. */
const WEBGL2_MODULES = /[\\/]core[\\/]dist[\\/]webgl2[\\/]/;

/** The Slang compiler's modules (a module id may carry a query). */
const SLANG_MODULES =
  /[\\/]core[\\/]dist[\\/]scene[\\/]slang(?:Worker)?\.js(?:\?|$)/;

/** Cesium IR's modules (core's ir/). */
const IR_MODULES = /[\\/]core[\\/]dist[\\/]ir[\\/]/;

/**
 * Core's renderer: what a time-only or frames-only page must not load. Its
 * folders, and the engine, the world and the view (scene/ also holds plain
 * definitions, such as Body, that frames reach).
 */
const RENDERER_MODULES =
  /[\\/]core[\\/]dist[\\/](?:(?:render|gpu|shaders|streaming|globe|webgl2)[\\/]|scene[\\/](?:Engine|World|View)\.js$)/;

/**
 * The dispose polyfill's markers (core's src/core/disposeShim.ts): string
 * literals in its code, which a minifier keeps.
 */
const DISPOSE_MARKERS = [
  "DisposableStack: already disposed",
  "An error was suppressed during disposal.",
];

/** The IR passes' module (core's src/transform/irPasses.ts), as dist/ has it. */
const IR_PASSES_MODULE = /[\\/]core[\\/]dist[\\/]transform[\\/]irPasses\.js$/;

/**
 * The IR passes' installer's marker: the `installIrPasses(passes)` call, as
 * a call whose argument is the passes object (its keys, which a minifier
 * keeps, in source order) or a name bound to it.
 */
function hasIrInstaller(code) {
  const object =
    /\{\s*compileRoute\b[^}]*\badJacobian\b[^}]*\bjacobian\b[^}]*\bparseTransform\b[^}]*\bTransformParseError\b[^}]*\}/;
  const bound = new RegExp(
    String.raw`(?:const|let|var)\s+([\w$]+)\s*=\s*` + object.source,
  ).exec(code);
  if (bound) {
    const name = bound[1].replace(/\$/g, "\\$");
    return new RegExp(String.raw`[\w$.]+\(\s*${name}\s*\)`).test(code);
  }
  return new RegExp(String.raw`[\w$.]+\(\s*` + object.source + String.raw`\s*\)`).test(code);
}

/**
 * The world's b-rep draw path's installer (core's src/scene/world/brep.ts,
 * CS-1709): the `installBrepDrawPath({ addBrep, removeBrep })` call, as a
 * call whose argument is an object with those keys, which a minifier keeps.
 */
const BREP_INSTALLER =
  /[\w$.]+\(\s*\{\s*addBrep\b[^}]*\bremoveBrep\b[^}]*\}\s*\)/;

/**
 * What the side-effect page is missing (an empty list when nothing): the
 * dispose polyfill in what loads with the page, the IR passes' installer
 * in a chunk of its own or with the page, and the b-rep draw path's
 * installer with the page, which imports the b-rep entry.
 */
function sideEffectsMissing(page) {
  const missing = [];
  const eagerCode = page.eager.map((c) => c.code).join("\n");
  const absent = DISPOSE_MARKERS.filter((m) => !eagerCode.includes(m));
  if (absent.length > 0) {
    missing.push(
      `no dispose polyfill (core's core/disposeShim.js: ${absent.map((m) => JSON.stringify(m)).join(", ")} missing) in what loads with the side-effect page`,
    );
  }
  const holders = [...page.eager, ...page.lazy].filter((c) =>
    Object.keys(c.modules).some((id) => IR_PASSES_MODULE.test(id)),
  );
  if (!BREP_INSTALLER.test(eagerCode)) {
    missing.push(
      "no b-rep draw path installer (core's scene/world/brep.js, installBrepDrawPath({ addBrep, removeBrep })) in what loads with the side-effect page, which imports the b-rep entry and the world",
    );
  }
  if (!holders.some((c) => hasIrInstaller(c.code))) {
    missing.push(
      `no IR passes' installer (core's transform/irPasses.js, installIrPasses(passes)) in ${holders.length > 0 ? holders.map((c) => c.fileName).join(", ") : "any chunk"} of the side-effect page`,
    );
  }
  if (missing.length === 0) {
    console.log(
      `checkBundle: the side-effect page keeps the dispose polyfill and the b-rep draw path's installer with the page, and the IR passes' installer in ${holders.map((c) => c.fileName).join(", ")}`,
    );
  }
  return missing;
}

/**
 * Builds a page that runs `code` as its only entry (`name`) and returns
 * what loads with it (`eager`: the main chunk and the chunks it imports
 * statically, transitively) and what loads on demand (`lazy`).
 */
async function buildPage(work, name, code, logLevel = "error") {
  const entry = join(work, `${name}.js`);
  writeFileSync(entry, code);
  const outDir = join(work, `dist-${name}`);
  const result = await build({
    configFile: false,
    mode: "production",
    root,
    base: "./",
    publicDir: false,
    logLevel,
    // The packages as they publish: no @cesium/source condition, so each
    // name resolves to its dist/ (Vite's default conditions).
    plugins: [basisTranscoderEsm(), skyPackGuard(), occtGuard()],
    build: {
      outDir,
      emptyOutDir: true,
      target: "es2023",
      assetsInlineLimit: 0,
      reportCompressedSize: false,
      rollupOptions: { input: { [name]: entry } },
    },
    worker: { format: "es", plugins: () => [basisTranscoderEsm()] },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(
    (r) => r.output,
  );
  const main = outputs.find(
    (o) => o.type === "chunk" && o.isEntry && o.name === name,
  );
  if (!main) {
    throw new Error("checkBundle: the build has no main chunk");
  }
  const chunks = new Map(
    outputs.filter((o) => o.type === "chunk").map((c) => [c.fileName, c]),
  );
  const eager = [];
  for (const queue = [main.fileName]; queue.length > 0;) {
    const chunk = chunks.get(queue.pop());
    if (chunk && !eager.includes(chunk)) {
      eager.push(chunk);
      queue.push(...chunk.imports);
    }
  }
  const lazy = [];
  for (
    const queue = [...eager.flatMap((c) => c.dynamicImports)];
    queue.length > 0;
  ) {
    const chunk = chunks.get(queue.pop());
    if (chunk && !eager.includes(chunk) && !lazy.includes(chunk)) {
      lazy.push(chunk);
      queue.push(...chunk.imports, ...chunk.dynamicImports);
    }
  }
  const assets = outputs.filter((o) => o.type === "asset").map((o) => o.fileName);
  return { main, eager, lazy, outDir, assets, chunks: [...chunks.keys()] };
}

/**
 * What a module names relative to itself, in code: the string literal in
 * `new URL("x", import.meta.url)`, and each `./` or `../` source of an
 * import, an export-from or an `import()`.
 */
function relativeReferences(ast) {
  const names = [];
  const isMetaUrl = (n) =>
    n?.type === "MemberExpression" &&
    n.object?.type === "MetaProperty" &&
    n.property?.name === "url";
  const literal = (n) =>
    n?.type === "Literal" && typeof n.value === "string" ? n.value : undefined;
  const walk = (node) => {
    if (!node || typeof node.type !== "string") {
      return;
    }
    if (
      node.type === "NewExpression" &&
      node.callee?.name === "URL" &&
      isMetaUrl(node.arguments?.[1]) &&
      literal(node.arguments[0]) !== undefined
    ) {
      names.push(literal(node.arguments[0]));
    }
    const source =
      node.type === "ImportDeclaration" ||
      node.type === "ExportNamedDeclaration" ||
      node.type === "ExportAllDeclaration" ||
      node.type === "ImportExpression"
        ? literal(node.source)
        : undefined;
    if (source !== undefined && /^\.{1,2}\//.test(source)) {
      names.push(source);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        value.forEach(walk);
      } else if (value && typeof value === "object") {
        walk(value);
      }
    }
  };
  walk(ast);
  return names;
}

/**
 * The files an emitted module names relative to itself that aren't in the
 * output: `new URL("x", import.meta.url)` (a wasm, a worker, an image) and
 * a static or dynamic import of a sibling chunk. A bundler that follows the
 * first pattern into a library's file but doesn't read that file's own
 * references leaves such a name dangling.
 * @returns {string[]} "<file> names <target>", for each
 */
function dangling(outDir) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (/\.m?js$/.test(entry.name)) {
        // Read from the parsed module, so a comment or a string that
        // looks like an import names nothing.
        const names = relativeReferences(parseAst(readFileSync(path, "utf8")));
        for (const name of names) {
          if (!existsSync(resolve(dirname(path), name))) {
            found.push(`${path.slice(outDir.length + 1)} names ${name}`);
          }
        }
      }
    }
  };
  walk(outDir);
  return found;
}

const work = mkdtempSync(join(tmpdir(), "cesium-next-bundle-"));
try {
  // What an app that shows the globe writes: a Viewer with the defaults.
  const { main, eager, lazy, outDir } = await buildPage(
    work,
    "globeOnlyViewer",
    `import { Viewer } from ${JSON.stringify(published("@cesium/ui"))};\n` +
      `void Viewer.create(document.body);\n`,
  );
  const kb = (code) => (Buffer.byteLength(code) / 1024).toFixed(1);
  const code = eager.map((c) => c.code).join("\n");
  console.log(
    `main chunk ${main.fileName}: ${kb(main.code)} KB (${(gzipSync(main.code).length / 1024).toFixed(1)} KB gzipped)`,
  );
  for (const chunk of eager.slice(1)) {
    console.log(`  imported with it: ${chunk.fileName}: ${kb(chunk.code)} KB`);
  }
  for (const chunk of lazy) {
    console.log(`  lazy chunk ${chunk.fileName}: ${kb(chunk.code)} KB`);
  }
  // The baseline CS-553 records (docs/design/streaming-cost-baseline.md): the
  // streaming code this page loads although it has no tileset. A report only;
  // it adds nothing to `found`.
  for (const line of streamingReport(streamingBaseline(eager))) {
    console.log(line);
  }
  const numbers = numbersIn(code);
  const found = SERIES.filter(({ first }) => hasRun(numbers, first)).map(
    ({ what }) => what,
  );
  if (code.includes(DAF_ID)) {
    found.push(`the DAF reader ("${DAF_ID}", src/ephemeris/daf.ts)`);
  }
  if (keep) {
    console.log(`build kept in ${outDir}`);
  }
  // The styling runtime's WebAssembly package (CS-1324): the engine's worker
  // pool reaches it, so its module and its job types ship with every app as
  // files of their own, byte for byte the pinned package's, and the workers
  // load them by URL on the first job. No chunk holds the job types' code.
  const runtime = runtimeProblems(outDir, [...eager, ...lazy]);
  if (runtime.length > 0) {
    found.push(...runtime);
  } else {
    console.log(
      "checkBundle: the styling runtime's WebAssembly module and job types are files of their own, as the pinned package has them, and in no chunk of a globe-only Viewer",
    );
  }
  // An app that styles 3D Tiles and could compile Slang shaders at run
  // time: the compiler must be a chunk of its own, loaded on demand.
  const styled = await buildPage(
    work,
    "styledViewer",
    `import { Viewer } from ${JSON.stringify(published("@cesium/ui"))};\n` +
      `import { CustomShader, FeatureStyle } from ${JSON.stringify(published("@cesium/core"))};\n` +
      `const style = new FeatureStyle({ show: "\${name} !== 'Main St'", color: "color('red')" });\n` +
      `void Viewer.create(document.body);\n` +
      `void CustomShader.fromSlang("", { label: String(style.properties) });\n`,
  );
  const slangIn = (chunks) =>
    chunks.filter((c) =>
      Object.keys(c.modules).some((id) => SLANG_MODULES.test(id)),
    );
  const slangEager = slangIn(styled.eager);
  const slangLazy = slangIn(styled.lazy);
  if (slangEager.length > 0) {
    found.push(
      `the Slang compiler (core's scene/slang.js) in ${slangEager.map((c) => c.fileName).join(", ")}, in what an app that styles 3D Tiles loads with the page`,
    );
  } else if (slangLazy.length === 0) {
    found.push(
      "no Slang compiler in any chunk of the styled build: this check can no longer tell where it is",
    );
  } else {
    console.log(
      `checkBundle: the Slang compiler is in ${slangLazy.map((c) => `${c.fileName} (${kb(c.code)} KB)`).join(", ")}, loaded on demand; not in the main chunk or its static imports of an app that styles 3D Tiles`,
    );
  }
  // Cesium IR (src/ir) and the transform passes built on it load when the first
  // curvilinear route or function map needs them (CS-794): a Viewer page has them
  // in a chunk of their own, not in what loads with the page.
  const irIn = (chunks) =>
    chunks.filter((c) =>
      Object.keys(c.modules).some((id) => IR_MODULES.test(id)),
    );
  const irEager = irIn(eager);
  const irLazy = irIn(lazy);
  if (irEager.length > 0) {
    found.push(
      `Cesium IR (src/ir) in ${irEager.map((c) => c.fileName).join(", ")}, in what a Viewer page loads with the page`,
    );
  } else if (irLazy.length === 0) {
    found.push(
      "no Cesium IR in any chunk of the Viewer build: this check can no longer tell where it is",
    );
  } else {
    console.log(
      `checkBundle: Cesium IR is in ${irLazy.map((c) => `${c.fileName} (${kb(c.code)} KB)`).join(", ")}, loaded on demand; not in the main chunk or its static imports of a Viewer page`,
    );
  }
  // A third build: a page that imports a synthetic sky pack that isn't
  // cleared must fail with the guard's message (scripts/vitePluginSkyPack.ts),
  // and the same page without it must build.
  const packDir = join(work, "synthetic-pack");
  mkdirSync(packDir);
  const magic = Buffer.alloc(64);
  magic.write("CSKYPTS1");
  writeFileSync(join(packDir, "points.bin"), magic);
  writeFileSync(
    join(packDir, "manifest.json"),
    JSON.stringify({
      format: 1,
      name: "synthetic",
      distributable: false,
      points: { file: "points.bin", count: 0, floatsPerStar: 8 },
      background: { file: "background.bin", size: 1, levels: 1 },
    }),
  );
  await buildPage(work, "noPackPage", "console.log(1);\n");
  let refused = "";
  try {
    await buildPage(
      work,
      "packPage",
      `import m from ${JSON.stringify(join(packDir, "manifest.json?url"))};\n` +
        `import p from ${JSON.stringify(join(packDir, "points.bin?url"))};\n` +
        `console.log(m, p);\n`,
      // This build is expected to fail: its error is checked below, so
      // vite's own "Build failed" line would only mislead.
      "silent",
    );
  } catch (error) {
    refused = String(error?.message ?? error);
  }
  if (refused.includes("sky pack") && refused.includes("not cleared")) {
    console.log(
      "checkBundle: a page importing an uncleared sky pack fails to build, and the same page without it builds",
    );
  } else {
    found.push(
      `no refusal of an uncleared sky pack (the build ${refused ? `failed with: ${refused.slice(0, 200)}` : "succeeded"})`,
    );
  }
  // Cesium IR's core (src/ir): a page that builds and evaluates a program
  // carries it in its main chunk, and the chunk holds nothing from outside
  // src/ir/ (the core has no dependency, not even a package).
  const ir = await buildPage(
    work,
    "irCore",
    // Not an entry of the package (src/ir/index.ts isn't built): its two
    // modules, as dist/ has them.
    `import { Builder } from ${JSON.stringify(published("@cesium/core", "ir/builder.js"))};\n` +
      `import { evaluate } from ${JSON.stringify(published("@cesium/core", "ir/evaluate.js"))};\n` +
      `const b = new Builder();\n` +
      `const x = b.input("x", "float", "feature");\n` +
      `document.title = String(evaluate(b.program({ y: b.op("math/sin", [x]) }), { x: 1 }).y);\n`,
  );
  const irModules = Object.keys(ir.main.modules).filter(
    (id) => !id.includes("\0"),
  );
  const irHere = irModules.filter((id) => IR_MODULES.test(id));
  // The page's own entry file sits in the work directory.
  const irOutside = irModules.filter(
    (id) => !IR_MODULES.test(id) && !id.endsWith("irCore.js"),
  );
  if (irHere.length === 0) {
    found.push("no Cesium IR core (src/ir) in the main chunk of its page");
  } else if (
    irOutside.length > 0 ||
    ir.eager.length > 1 ||
    ir.lazy.length > 0
  ) {
    found.push(
      `Cesium IR's core with a dependency (${irOutside.join(", ") || "another chunk"})`,
    );
  } else {
    console.log(
      `checkBundle: Cesium IR's core is in the main chunk (${irHere.length} modules, ${kb(ir.main.code)} KB), with no dependency`,
    );
  }
  // naga-wasm was a devDependency (the WGSL emitter's test validated with it,
  // CS-580) until the shader module's pinned naga replaced it (CS-57): no
  // chunk of any of these builds, eager or lazy, may hold a module from it.
  const nagaIn = [
    { label: "the globe-only Viewer", chunks: [...eager, ...lazy] },
    { label: "the styled Viewer", chunks: [...styled.eager, ...styled.lazy] },
    { label: "the IR core page", chunks: [...ir.eager, ...ir.lazy] },
  ].filter(({ chunks }) =>
    chunks.some((c) =>
      Object.keys(c.modules).some((id) => NAGA_MODULES.test(id)),
    ),
  );
  if (nagaIn.length > 0) {
    found.push(
      `naga-wasm (a dev dependency) in ${nagaIn.map(({ label }) => label).join(", ")}`,
    );
  } else {
    console.log(
      "checkBundle: no naga-wasm module in any chunk of these builds",
    );
  }
  // The WebGL 2 tier (src/webgl2/): the engine's device choice loads it by
  // dynamic import(), only where WebGPU is missing or WebGL 2 is asked for,
  // so it is a chunk of its own and nothing of it is in what the WebGPU
  // path loads with the page.
  const webgl2In = (chunks) =>
    chunks.filter((c) =>
      Object.keys(c.modules).some((id) => WEBGL2_MODULES.test(id)),
    );
  const webgl2Eager = webgl2In(eager);
  const webgl2Lazy = webgl2In(lazy);
  if (webgl2Eager.length > 0) {
    found.push(
      `the WebGL 2 tier (src/webgl2/) in ${webgl2Eager.map((c) => c.fileName).join(", ")}, in what the WebGPU path loads with the page`,
    );
  } else if (webgl2Lazy.length === 0) {
    found.push(
      "no WebGL 2 tier in any chunk of the globe build: this check can no longer tell where it is",
    );
  } else {
    console.log(
      `checkBundle: the WebGL 2 tier is in ${webgl2Lazy.map((c) => `${c.fileName} (${kb(c.code)} KB)`).join(", ")}, loaded on demand; not in the main chunk or its static imports`,
    );
  }
  // A page that uses only @cesium/time, and one that uses only
  // @cesium/frames: both reach core (time and frames depend on it), and an
  // accurate `sideEffects` is what keeps its renderer out of the page.
  for (const [name, code] of [
    [
      "timeOnly",
      `import { Clock, Instant, sunPosition } from ${JSON.stringify(published("@cesium/time"))};\n` +
        `const clock = new Clock({ mode: "paused" });\n` +
        `console.log(clock, Instant, sunPosition);\n`,
    ],
    [
      "framesOnly",
      `import { createFrameCatalog } from ${JSON.stringify(published("@cesium/frames"))};\n` +
        `console.log(createFrameCatalog());\n`,
    ],
  ]) {
    const page = await buildPage(work, name, code);
    const renderer = page.eager.flatMap((c) =>
      Object.keys(c.modules).filter((id) => RENDERER_MODULES.test(id)),
    );
    if (renderer.length > 0) {
      found.push(
        `core's renderer in the ${name} page (${renderer
          .slice(0, 5)
          .map((id) => id.replace(/^.*[\\/]core[\\/]dist[\\/]/, "core/"))
          .join(", ")}${renderer.length > 5 ? `, and ${renderer.length - 5} more` : ""})`,
      );
    } else {
      const loads = page.eager.reduce(
        (n, c) => n + Buffer.byteLength(c.code),
        0,
      );
      console.log(
        `checkBundle: the ${name} page loads ${(loads / 1024).toFixed(1)} KB with it and none of core's renderer`,
      );
    }
  }
  // Core's side-effect modules (its `sideEffects` list): an application that
  // uses the GPU device, a model and a function map must keep the dispose
  // polyfill in what loads with the page, since the classes' `[Symbol.dispose]`
  // keys need it first, and the IR passes' installer in some chunk, since
  // `loadIr()` imports it only for what it installs. A page that imports the
  // b-rep entry and has a world must keep the draw path's installer with it,
  // since `World.addBrep` reaches the draw path only through it (CS-1709).
  // (A page with no world drops it rightly: nothing reads what it installs.)
  const effects = await buildPage(
    work,
    "sideEffectModules",
    `import { GpuDevice } from ${JSON.stringify(published("@cesium/core", "gpu.js"))};\n` +
      `import { ModelResource, World } from ${JSON.stringify(published("@cesium/core"))};\n` +
      `import { fromFunction } from ${JSON.stringify(published("@cesium/core", "transforms.js"))};\n` +
      `import { BrepBuilder } from ${JSON.stringify(published("@cesium/core", "brep.js"))};\n` +
      `console.log(GpuDevice, ModelResource, World, fromFunction, BrepBuilder);\n`,
  );
  found.push(...sideEffectsMissing(effects));
  // The library as an application re-bundles it (CS-363). Its Vite build
  // follows `new URL(file, import.meta.url)` into the content worker and
  // copies that file as it is: the worker's own wasm, which only it names,
  // isn't emitted. So an application serves core's `dist/assets/` itself and
  // starts the workers from it (`Engine.create`'s `workerUrl`), and these
  // checks hold that folder to what it needs: the worker under a name that
  // doesn't change, the Draco and Basis wasm beside it, and nothing any file
  // there names beside itself missing. scripts/checkNoBuildPages.mjs runs the
  // result in a browser.
  const rebundled = await buildPage(
    work,
    "rebundledEngine",
    `import { Engine } from ${JSON.stringify(published("@cesium/core"))};\n` +
      `void Engine.create();\n`,
  );
  if (!rebundled.assets.some((a) => /^assets\/worker-.+\.js$/.test(a))) {
    found.push(
      `the re-bundled app's output has no content worker (${rebundled.assets.join(", ")})`,
    );
  }
  const coreAssets = join(published("@cesium/core"), "..", "assets");
  const coreVersion = JSON.parse(
    readFileSync(join(coreAssets, "..", "..", "package.json"), "utf8"),
  ).version;
  // The name `workerUrl` takes: the release's (scripts/build/library.mjs).
  const workerName = workerFile(coreVersion).slice("assets/".length);
  const stable = join(coreAssets, workerName);
  const wasmIn = existsSync(coreAssets)
    ? readdirSync(coreAssets).filter((f) => f.endsWith(".wasm"))
    : [];
  if (!existsSync(stable)) {
    found.push(
      `core's dist/assets has no ${workerName}, the content worker under the name \`workerUrl\` takes`,
    );
  }
  for (const [what, pattern] of [
    ["Draco's wasm", /^draco/i],
    ["Basis's wasm", /^basis/i],
  ]) {
    if (!wasmIn.some((f) => pattern.test(f))) {
      found.push(`${what} is not in core's dist/assets (${wasmIn.join(", ") || "no wasm at all"})`);
    }
  }
  // The shader module (CS-57) and naga are never in core's own dist.
  for (const name of existsSync(coreAssets) ? readdirSync(coreAssets) : []) {
    if (
      /^cesium_shader/.test(name) ||
      (/\.wasm$/.test(name) &&
        /naga-\d+\.\d+\.\d+\/src/.test(
          readFileSync(join(coreAssets, name), "latin1"),
        ))
    ) {
      found.push(
        `core's dist/assets has ${name}: the shader module and naga are in no file of core's dist`,
      );
    }
  }
  const missingFiles = dangling(join(coreAssets, ".."));
  if (missingFiles.length > 0) {
    found.push(
      `core's dist names files it doesn't have: ${missingFiles.slice(0, 6).join("; ")}${missingFiles.length > 6 ? `; and ${missingFiles.length - 6} more` : ""}`,
    );
  } else if (existsSync(stable) && wasmIn.length >= 2) {
    console.log(
      `checkBundle: core's dist/assets has ${workerName} and ${wasmIn.join(", ")}, and every file the modules there name beside themselves exists; an app's own build emits the worker (${rebundled.assets.filter((a) => /worker/.test(a)).join(", ")}) but not its wasm, so it serves that folder itself`,
    );
  }
  // The shader module (CS-57): naga at one pinned version, built from
  // cesium-runtime as a WebAssembly file of its own that an engine fetches
  // lazily. No build above loads it, so none holds a file or loader of it, and
  // naga is in no other emitted file; a page that loads it on demand emits it
  // once, as the package has it, with its loader in a lazy chunk.
  const shaderPage = await buildPage(
    work,
    "shaderModule",
    `import wasmUrl from ${JSON.stringify(join(SHADER_PACKAGE, "cesium_shader.wasm?url"))};\n` +
      `import(${JSON.stringify(join(SHADER_PACKAGE, "cesium_shader.js"))}).then(async (m) => {\n` +
      `  (await m.loadShaderModule(fetch(wasmUrl))).validate("fn f() {}");\n` +
      `});\n`,
  );
  const shaderProblems = [
    ...[
      ["the globe-only Viewer", { outDir, eager, lazy }],
      ["the styled Viewer", styled],
      ["the IR core page", ir],
      ["the side-effect page", effects],
      ["the re-bundled engine", rebundled],
    ].flatMap(([label, b]) => shaderModuleProblems(label, b, false)),
    ...shaderModuleProblems("the shader module's page", shaderPage, true),
  ];
  if (shaderProblems.length > 0) {
    found.push(...shaderProblems);
  } else {
    console.log(
      "checkBundle: naga is in the shader module's own file only, which a page loads on demand (its loader in a lazy chunk) and no other build here loads",
    );
  }
  // The browser build as a host's bundler takes it (CS-1444): `cesium` by
  // name, through Vite's default client conditions, which set `browser`. The
  // page uses no binding of the chunk that installs the b-rep draw path (only
  // `cesium-brep.mjs` and `cesium-caps.mjs` import it, for other names), so
  // only `cesium`'s `sideEffects` keeps that installer; without it,
  // `World.addBrep` throws "the b-rep draw path isn't loaded".
  const hostModules = join(work, "node_modules");
  mkdirSync(hostModules, { recursive: true });
  symlinkSync(
    join(root, "packages", "cesium"),
    join(hostModules, "cesium"),
    "junction",
  );
  const browserPage = await buildPage(
    work,
    "browserCondition",
    `import { Engine } from "cesium";\n` +
      `import { readBrepExtension } from "cesium/brep";\n` +
      `console.log(readBrepExtension);\n` +
      `void Engine.create();\n`,
  );
  const browserIds = [...browserPage.eager, ...browserPage.lazy].flatMap((c) =>
    Object.keys(c.modules),
  );
  const fromBrowserBuild = /[\\/]packages[\\/]cesium[\\/]dist[\\/]browser[\\/]/;
  const otherCopies = browserIds.filter(
    (id) => /[\\/]packages[\\/]/.test(id) && !fromBrowserBuild.test(id),
  );
  const browserEager = browserPage.eager.map((c) => c.code).join("\n");
  const browserProblems = [];
  if (!browserIds.some((id) => fromBrowserBuild.test(id))) {
    browserProblems.push(
      "the browser-condition page has no module from cesium's dist/browser: the bundler didn't take the `browser` condition",
    );
  }
  if (otherCopies.length > 0) {
    browserProblems.push(
      `a second copy of the engine in the browser-condition page (${otherCopies
        .slice(0, 3)
        .map((id) => id.replace(/^.*[\\/]packages[\\/]/, "packages/"))
        .join(", ")}${otherCopies.length > 3 ? `, and ${otherCopies.length - 3} more` : ""})`,
    );
  }
  if (!BREP_INSTALLER.test(browserEager)) {
    browserProblems.push(
      "no b-rep draw path installer (installBrepDrawPath({ addBrep, removeBrep }), in the browser build's section chunk) in what loads with the browser-condition page, which imports readBrepExtension from cesium/brep: cesium's `sideEffects` must cover dist/browser",
    );
  }
  const noShim = DISPOSE_MARKERS.filter((m) => !browserEager.includes(m));
  if (noShim.length > 0) {
    browserProblems.push(
      `no dispose polyfill (${noShim.map((m) => JSON.stringify(m)).join(", ")} missing) in what loads with the browser-condition page`,
    );
  }
  const browserWorkers = browserPage.assets.filter((a) =>
    /^assets\/worker-.+\.m?js$/.test(a),
  );
  if (browserWorkers.length === 0) {
    browserProblems.push(
      `the browser-condition page's output has no content worker (${browserPage.assets.join(", ")})`,
    );
  }
  if (browserProblems.length > 0) {
    found.push(...browserProblems);
  } else {
    console.log(
      `checkBundle: a page built through the browser condition loads one copy of the engine (cesium's dist/browser), keeps the b-rep draw path's installer and the dispose polyfill with the page, and emits the content worker (${browserWorkers.join(", ")})`,
    );
  }
  // The umbrella's `browser` export condition (CS-1444): with it set, as a
  // bundler building for browsers sets it, every entry point of `cesium`
  // resolves to its file of the browser build, an existing file that names no
  // package; without it, to `dist/`. Node resolves `cesium` from inside the
  // package, by its own `exports`, as a bundler does.
  found.push(...browserResolutionProblems());
  if (found.length > 0) {
    console.error(
      `checkBundle: ${found.length} problem(s), each in the named page's build (the precise providers, the Slang compiler, Cesium IR and the WebGL 2 tier load by dynamic import(); core's side-effect modules stay in its \`sideEffects\`):\n  - ${found.join("\n  - ")}`,
    );
    process.exitCode = 1;
  } else {
    console.log(
      "checkBundle: no X, Y or s series and no DAF reader in the main chunk or its static imports",
    );
  }
} finally {
  if (!keep) {
    rmSync(work, { recursive: true, force: true });
  }
}
