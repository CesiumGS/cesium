// Pages without a build step, in a real browser (CS-363, CS-1699): the
// umbrella's browser build (`npm run build`, packages/cesium/dist/browser/)
// loaded the way an application with no bundler of its own loads it, as ES
// modules. The build has no classic script and sets no page global.
//
//   node scripts/checkNoBuildPages.mjs --data <folder of glTF models> [--port 4117] [--only <page>]
//
// Needs a WebGPU browser (Playwright's Chromium, a visible window on macOS)
// and the models the standalone page loads: `--data` is the folder holding
// BoxVertexColorsDracoRGB/glTF-Draco and BoxTexturedKtx2Basis/glTF (CesiumJS's
// Specs/Data/Models/glTF-2.0). The Draco model decodes in a content worker
// through WebAssembly, the KTX2 one through the Basis transcoder.
//
// One server answers on `--port`, as two origins: `localhost` is the
// application's and `127.0.0.1` is "the CDN" (the same files, with CORS
// headers). Each page imports `cesium.mjs` and the other entries
// (`cesium-time.mjs`, `-frames`, `-crs`, `-measure`, `-ui` and `-ion`),
// loads both models and reports what it drew. Each also holds a stand-in for
// 1.x's `Cesium` global, and must leave it alone and add no global of its
// own:
//
//   module           <script type="module"> from the page's own origin
//   module-cdn       the same files from the other origin; the worker starts
//                    through a same-origin blob that imports the real one
//   strict-csp       the page's policy has no 'wasm-unsafe-eval' and no blob:
//                    (WebAssembly can't even compile on it); the library is
//                    the module from the CDN, and Engine.create's
//                    `workerUrl` names the worker, which the application
//                    serves itself with a policy of its own
//   strict-csp-default-worker
//                    the control: the same policy and no `workerUrl` must
//                    fail, or the page above proves nothing
//   rebundled        @cesium/core's published files (its dist/) built into an
//                    application by Vite, which serves core's dist/assets
//                    itself and names the worker in `workerUrl`
//
// Exits 1 when a page fails, or when the strict page's policy was violated
// by anything but the probe that checks it is on.
import {
  cpSync,
  createReadStream,
  readFileSync,
  existsSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import {
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";
import { basisTranscoderEsm } from "./build/basisTranscoderEsm.ts";
import { umbrellaVersion } from "./build/browser.mjs";
import { workerFile } from "./build/library.mjs";
import { skyPackGuard } from "./build/vitePluginSkyPack.ts";
import { occtGuard } from "./build/vitePluginOcct.ts";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lib = join(repo, "packages", "cesium", "dist", "browser");

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const port = Number(option("port", "4117"));
const data = option("data");
const only = option("only");
if (!data || !existsSync(data)) {
  console.error(
    "checkNoBuildPages: --data <folder of glTF models> (CesiumJS's Specs/Data/Models/glTF-2.0) is required",
  );
  process.exit(2);
}
if (!existsSync(join(lib, "cesium.mjs"))) {
  console.error(
    "checkNoBuildPages: no cesium.mjs; run `npm run build` first",
  );
  process.exit(2);
}

const APP = `http://localhost:${port}`;
const CDN = `http://127.0.0.1:${port}`;

/** The content worker's file in the browser build, named by the release (scripts/build/library.mjs). */
function contentWorker() {
  const file = workerFile(umbrellaVersion(), "worker", ".mjs").slice(
    "assets/".length,
  );
  if (!existsSync(join(lib, "assets", file))) {
    throw new Error(`no assets/${file} in the browser build`);
  }
  return file;
}

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".wasm": "application/wasm",
  ".ktx2": "image/ktx2",
};

/**
 * The page's code, shared by every page: loads both models and reports.
 * `cesium` is the module namespace of `cesium.mjs` (or @cesium/core's).
 */
const SCENE = `
async function run(cesium) {
  const { Engine, CanvasTarget, Ellipsoid, eastNorthUpToFixedFrame, fromDegrees, mat4, vec3 } = cesium;
  const engine = await Engine.create(globalThis.engineOptions ?? {});
  const world = engine.createWorld();
  const canvas = document.querySelector("#view");
  const view = engine.addView({ target: new CanvasTarget(canvas), world });
  void view;
  const center = Ellipsoid.WGS84.cartographicToCartesian(fromDegrees(-75.1652, 39.9526, 10), vec3.vec3());
  const frame = eastNorthUpToFixedFrame(center, Ellipsoid.WGS84, mat4.mat4());
  let draws = 0;
  for (const path of [
    "BoxVertexColorsDracoRGB/glTF-Draco/BoxVertexColorsDracoRGB.gltf",
    "BoxTexturedKtx2Basis/glTF/BoxTexturedKtx2Basis.gltf",
  ]) {
    const model = await engine.loadModel(world, new URL(path, ${JSON.stringify(`${CDN}/data/`)}));
    const placed = model.place({ modelMatrix: Float64Array.from(frame) });
    draws += placed.draws.length;
    model.release();
  }
  engine.start();
  return { draws };
}
`;

/** The other entries of the browser build, by the name a page gives them. */
const ENTRIES = {
  time: "cesium-time",
  frames: "cesium-frames",
  crs: "cesium-crs",
  measure: "cesium-measure",
  ui: "cesium-ui",
  ion: "cesium-ion",
};

/**
 * The page's script, a module: it holds a stand-in for 1.x's `Cesium` global,
 * imports the build from `origin`, runs the scene, and reports whether the
 * stand-in is untouched, which globals the page gained, and which entries
 * loaded.
 */
function pageScript(origin, { workerUrl = false, probes = false } = {}) {
  return `
import { run } from "/app/run.js";
window.violations = [];
document.addEventListener("securitypolicyviolation", (e) => window.violations.push(e.violatedDirective + " " + e.blockedURI));
${probes ? `
// The probe: with no 'wasm-unsafe-eval' the page can't compile WebAssembly.
let wasmOnPage = "compiled";
try { new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); } catch (e) { wasmOnPage = "blocked: " + e.name; }
let evalOnPage = "ran";
try { new Function("return 1"); } catch (e) { evalOnPage = "blocked: " + e.name; }
` : `const wasmOnPage = undefined, evalOnPage = undefined;`}
${workerUrl ? `globalThis.engineOptions = { workerUrl: "/app/assets/" + document.querySelector("meta[name=worker]").content };` : ""}
const entries = ${JSON.stringify(ENTRIES)};
// What 1.x's page global stands in for: this build must not touch it.
const oneX = {};
globalThis.Cesium = oneX;
const before = new Set([...Object.getOwnPropertyNames(globalThis), "result", "engineOptions"]);
window.result = (async () => {
  const cesium = await import(${JSON.stringify(`${origin}/lib/cesium.mjs`)});
  const loaded = [];
  for (const [name, file] of Object.entries(entries)) {
    const entry = await import(${JSON.stringify(`${origin}/lib/`)} + file + ".mjs");
    if (typeof entry === "object" && (name !== "ion" || typeof entry.resolveIonAsset === "function")) loaded.push(name);
  }
  const drawn = await run(cesium);
  return {
    ok: true,
    ...drawn,
    loaded,
    keptOneX: globalThis.Cesium === oneX,
    added: Object.getOwnPropertyNames(globalThis).filter((n) => !before.has(n)),
    wasmOnPage, evalOnPage, violations: window.violations,
  };
})().catch((e) => ({ ok: false, error: String(e), wasmOnPage, evalOnPage, violations: window.violations }));
`;
}

/** The page that runs its module script. */
function html(body, head = "") {
  return `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>checkNoBuildPages</title>
<canvas id="view" width="320" height="200"></canvas>
${head}
${body}`;
}

/**
 * The pages by name: the document, and the policy it is served with.
 * `window.result` is what the page reports.
 */
const PAGES = {
  module: {
    html: () => html(`<script type="module" src="/app/module.js"></script>`),
  },
  "module-cdn": {
    html: () => html(`<script type="module" src="/app/module-cdn.js"></script>`),
  },
  "strict-csp": {
    html: () => html(`<script type="module" src="/app/strict.js"></script>`),
    // No inline script, no eval, no WebAssembly, no blob: on the page. The
    // CDN holds the library's modules, the application serves the worker.
    policy: `default-src 'none'; script-src 'self' ${CDN}; worker-src 'self'; connect-src 'self' ${CDN}; img-src 'self' ${CDN} data:; style-src 'self' 'unsafe-inline'; report-uri /csp-report`,
  },
  // The control: the same policy, and no `workerUrl`. The library's own
  // worker is on the CDN's origin, so it starts through a blob the policy
  // doesn't allow: the page must fail, or the page above proves nothing.
  "strict-csp-default-worker": {
    expectFailure: true,
    html: () =>
      html(`<script type="module" src="/app/strict-default.js"></script>`),
    policy: `default-src 'none'; script-src 'self' ${CDN}; worker-src 'self'; connect-src 'self' ${CDN}; img-src 'self' ${CDN} data:; style-src 'self' 'unsafe-inline'; report-uri /csp-report`,
  },
  rebundled: {
    html: () => html(`<script type="module" src="/rebundled/assets/rebundled.js"></script>`),
    rebundled: true,
  },
};

/**
 * An application's Vite build of @cesium/core as it publishes (its `exports`:
 * dist/), the way an application with a bundler of its own uses the library:
 * the app's files into a folder with core's dist/assets copied beside it, the
 * folder it serves the workers from. Returns the folder.
 */
/** @cesium/core's version, which names its workers. */
function coreVersion() {
  return JSON.parse(
    readFileSync(join(repo, "packages", "core", "package.json"), "utf8"),
  ).version;
}

async function buildRebundled(work) {
  const core = join(repo, "packages", "core");
  if (!existsSync(join(core, "dist", "index.js"))) {
    throw new Error("no packages/core/dist; run `npm run build` first");
  }
  const entry = join(work, "rebundled.js");
  writeFileSync(
    entry,
    `import * as core from ${JSON.stringify(join(core, "dist", "index.js"))};\n` +
      `${SCENE}\n` +
      `globalThis.engineOptions = { workerUrl: ${JSON.stringify(`/rebundled/cesium/${workerFile(coreVersion())}`)} };\n` +
      `window.result = run(core).then((r) => ({ ok: true, ...r }), (e) => ({ ok: false, error: String(e) }));\n`,
  );
  const out = join(work, "rebundled");
  await build({
    configFile: false,
    mode: "production",
    root: repo,
    base: "/rebundled/",
    publicDir: false,
    logLevel: "error",
    plugins: [basisTranscoderEsm(), skyPackGuard(), occtGuard()],
    build: {
      outDir: out,
      emptyOutDir: true,
      target: "es2023",
      assetsInlineLimit: 0,
      reportCompressedSize: false,
      rolldownOptions: {
        input: { rebundled: entry },
        output: { entryFileNames: "assets/[name].js" },
      },
    },
    worker: { format: "es", plugins: () => [basisTranscoderEsm()] },
  });
  // The application serves core's workers itself (its own `public/` folder,
  // a copy step of its build): the folder, as the library built it.
  cpSync(join(core, "dist", "assets"), join(out, "cesium", "assets"), {
    recursive: true,
  });
  return out;
}

const APP_FILES = {
  "run.js": `export ${SCENE}`,
  "module.js": pageScript(APP),
  "module-cdn.js": pageScript(CDN),
  "strict-default.js": pageScript(CDN, { probes: false }),
  "strict.js": pageScript(CDN, { workerUrl: true, probes: true }),
};

/** The re-bundled app's folder, when that page runs. */
let rebundledDir;

/** Headers for `path` on `origin` ("app" or "cdn"). */
function respond(origin, request, response) {
  const url = new URL(request.url, "http://x");
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400).end("bad path");
    return;
  }
  const send = (file, extra = {}) => {
    response.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      // The CDN sends CORS headers, as npm CDNs do; the application's
      // origin is the page's, where none are needed.
      ...(origin === "cdn" ? { "access-control-allow-origin": "*" } : {}),
      "cache-control": "no-store",
      ...extra,
    });
    createReadStream(file).pipe(response);
  };
  // A file under `root` only: no NUL, no `..` segment, and the resolved path
  // is still inside (this server answers on the loopback address alone).
  const inside = (root, rest) => {
    if (rest.includes("\0") || rest.split(/[\\/]/).includes("..")) {
      return undefined;
    }
    const file = resolve(root, rest);
    const within = relative(root, file);
    return within !== "" &&
      !within.startsWith("..") &&
      !isAbsolute(within) &&
      existsSync(file) &&
      statSync(file).isFile()
      ? file
      : undefined;
  };
  if (path === "/csp-report") {
    response.writeHead(204).end();
    return;
  }
  if (path.startsWith("/rebundled/") && rebundledDir) {
    const file = inside(rebundledDir, path.slice(11));
    return file
      ? send(
          file,
          // The workers' own policy, as for the first page's copy.
          file.includes(`${sep}cesium${sep}assets${sep}`)
            ? {
                "content-security-policy": `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' ${CDN}`,
              }
            : {},
        )
      : notFound(response);
  }
  if (path.startsWith("/lib/")) {
    const file = inside(lib, path.slice(5));
    return file ? send(file) : notFound(response);
  }
  if (path.startsWith("/data/")) {
    const file = inside(resolve(data), path.slice(6));
    return file ? send(file) : notFound(response);
  }
  // The application's own copy of the worker and what it loads: served
  // with a policy that lets WebAssembly compile there and nowhere else.
  if (path.startsWith("/app/assets/")) {
    const file = inside(join(lib, "assets"), path.slice(12));
    return file
      ? send(file, {
          "content-security-policy": `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' ${CDN}`,
        })
      : notFound(response);
  }
  if (path.startsWith("/app/") && APP_FILES[path.slice(5)] !== undefined) {
    response.writeHead(200, { "content-type": "text/javascript" });
    response.end(APP_FILES[path.slice(5)]);
    return;
  }
  const page = PAGES[path.slice(1)];
  if (page && origin === "app") {
    const worker = contentWorker();
    response.writeHead(200, {
      "content-type": "text/html",
      "cache-control": "no-store",
      ...(page.policy ? { "content-security-policy": page.policy } : {}),
    });
    response.end(
      page
        .html()
        .replace("<canvas", `<meta name="worker" content="${worker}"><canvas`),
    );
    return;
  }
  notFound(response);
}

function notFound(response) {
  response.writeHead(404).end("not found");
}

const work = mkdtempSync(join(tmpdir(), "cesium-pages-"));
if (!only || only === "rebundled") {
  rebundledDir = await buildRebundled(work);
}

const server = createServer((request, response) => {
  const host = (request.headers.host ?? "").split(":")[0];
  respond(host === "127.0.0.1" ? "cdn" : "app", request, response);
});
await new Promise((resolveListen, reject) => {
  server.once("error", reject);
  server.listen(port, "127.0.0.1", resolveListen);
});

const failures = [];
const browser = await chromium.launch({
  headless: false,
  args: ["--enable-unsafe-webgpu"],
});
try {
  for (const name of Object.keys(PAGES)) {
    if (only && only !== name) {
      continue;
    }
    const page = await browser.newPage();
    const problems = [];
    page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error") {
        problems.push(`console error: ${m.text()}`);
      }
    });
    await page.goto(`${APP}/${name}`);
    const result = await page
      .evaluate(
        (ms) =>
          Promise.race([
            Promise.resolve(window.result).then(
              (r) => r ?? { ok: false, error: "the page set no result" },
            ),
            new Promise((resolve) =>
              setTimeout(() => resolve({ ok: false, error: `no result in ${ms} ms` }), ms),
            ),
          ]),
        30_000,
      )
      .catch((e) => ({ ok: false, error: String(e) }));
    const violations = await page
      .evaluate(() => window.violations ?? [])
      .catch(() => []);
    await page.close();
    if (PAGES[name].expectFailure) {
      // A control: it passes by failing, for a reason the policy gave.
      const violated = violations.length > 0;
      const good = !result.ok && violated;
      console.log(
        `checkNoBuildPages: ${name}: ${good ? `ok (it fails as it should: ${result.error}; ${violations[0]})` : `FAILED: expected a failure with a policy violation, got ${JSON.stringify(result)}`}`,
      );
      if (!good) {
        failures.push(name);
      }
      continue;
    }
    const bad = [];
    if (!result.ok) {
      bad.push(`failed: ${result.error}`);
    } else if (!(result.draws > 0)) {
      bad.push(`drew ${result.draws} draws`);
    }
    if (name !== "rebundled" && result.ok) {
      // The build's other entries load, and 1.x's global is left alone: 2.0
      // sets no page global, so the two can share a page.
      if (JSON.stringify(result.loaded) !== JSON.stringify(Object.keys(ENTRIES))) {
        bad.push(`entries loaded: ${JSON.stringify(result.loaded)}`);
      }
      if (!result.keptOneX) {
        bad.push("the page's stand-in for 1.x's Cesium global was replaced");
      }
      if (result.added.length > 0) {
        bad.push(`globals added to the page: ${result.added.join(", ")}`);
      }
    }
    if (name === "strict-csp") {
      if (!String(result.wasmOnPage).startsWith("blocked")) {
        bad.push(`WebAssembly ${result.wasmOnPage} on the strict page`);
      }
      if (!String(result.evalOnPage).startsWith("blocked")) {
        bad.push(`eval ${result.evalOnPage} on the strict page`);
      }
      // The probes above are the only violations the policy may report.
      const unexpected = (result.violations ?? []).filter(
        (v) => !/^script-src.*\b(eval|wasm-eval)\b/.test(v) &&
          !/^script-src (eval|wasm-eval)/.test(v),
      );
      if (unexpected.length > 0) {
        bad.push(`policy violations: ${unexpected.join("; ")}`);
      }
    }
    bad.push(...problems.filter((p) => !/Content Security Policy/.test(p) || name !== "strict-csp"));
    console.log(
      `checkNoBuildPages: ${name}: ${bad.length === 0 ? `ok (${result.draws} draws${name === "strict-csp" ? `; page WebAssembly ${result.wasmOnPage}, eval ${result.evalOnPage}` : ""})` : `FAILED: ${bad.join("; ")}`}`,
    );
    if (bad.length > 0) {
      failures.push(name);
    }
  }
} finally {
  await browser.close();
  server.close();
  rmSync(work, { recursive: true, force: true });
}
if (failures.length > 0) {
  console.error(`checkNoBuildPages: ${failures.length} page(s) failed: ${failures.join(", ")}`);
  process.exit(1);
}
