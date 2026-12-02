import { execSync } from "node:child_process";
import {
  createReadStream,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import {
  extname,
  join,
  normalize,
  resolve as resolvePath,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { defaultClientConditions, defaultServerConditions } from "vite";
import { configDefaults, defineConfig, type Plugin } from "vitest/config";
import { basisTranscoderEsm } from "./scripts/build/basisTranscoderEsm.ts";
import { slangShaders } from "./scripts/vitePluginSlang.ts";
import { dataStatus } from "./scripts/vitePluginDataStatus.ts";
import { recordEndpoint } from "./scripts/vitePluginRecord.ts";
import { workApi } from "./scripts/vitePluginWork.ts";
import { docsPage } from "./scripts/vitePluginDocs.ts";
import { scopeCss } from "./scripts/build/postcssScopeCss.mjs";
import { keepEnvSecretsOut } from "./scripts/vitePluginEnvSecrets.ts";
import {
  skyPackDevRoute,
  skyPackGuard,
} from "./scripts/build/vitePluginSkyPack.ts";
import { occtGuard } from "./scripts/build/vitePluginOcct.ts";
import { isRunFile } from "./bench/suite/identity.mjs";
import { findRunAsset, findRunFile } from "./bench/suite/storage/runs.mjs";
import {
  postTriage,
  readTriage,
  saveReview,
} from "./bench/suite/storage/judgments.mjs";
import {
  imageRunIndex,
  runIndex,
  storeMiddleware,
} from "./bench/suite/storage/serve.mjs";
import { storeExclusion } from "./bench/suite/storage/paths.mjs";
import { pinned1x } from "./bench/suite/pinned1x.mjs";
import { evaluationToken } from "./bench/suite/evaluationToken.mjs";
import { studiesEndpoint } from "./bench/suite/studiesEndpoint.mjs";
import { releasesDirectory } from "./bench/suite/release.mjs";
import { ionTokenStore } from "./bench/suite/ionTokenStore.mjs";
import { framesDataDirectory } from "./scripts/frameData.mjs";
import { framesDataExclusion, projGridsPlugin } from "./scripts/projGrids.mjs";
import { slangWasmDirectory, slangWasmStatus } from "./scripts/slangTools.mjs";
import { smlibDirectory } from "./scripts/smlibTools.mjs";
import { occtDirectory } from "./scripts/occtTools.mjs";
import { stepSamplesDirectory } from "./scripts/stepSamples.mjs";
import { QUARANTINED_FILES, quarantineMode } from "./test/quarantine.ts";
import { testProjects } from "./test/projects.ts";

// CesiumJS 1.x, pinned: the workspace root's cesium-1x dev dependency
// (bench/suite/pinned1x.mjs). Its unminified build is the parity harness's
// 1.x at /cesium1x/, and its core and engine modules are test oracles for
// parity checks (`cesium-oracle`, `cesium-engine-oracle`), resolved from
// its own dependencies.
const pinned = pinned1x();
const cesium1x = pinned.build;

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".tif": "image/tiff",
};

/**
 * Serves a local directory at `prefix` without copying it into the package:
 * the 1.x build for the parity harness, and optionally the Slang WASM build
 * (set SLANG_WASM_DIR) for the Slang spike. A path inside `root` that
 * `exclude` refuses (given as an absolute path) is a 404, as is a URL that
 * doesn't decode.
 */
function serveDirectory(
  prefix: string,
  root: string | (() => string | undefined),
  { exclude }: { exclude?: (path: string) => boolean } = {},
): Plugin {
  return {
    name: `serve-directory${prefix}`,
    configureServer(server) {
      server.middlewares.use(prefix, (req, res, next) => {
        // A function is asked per request: a store keyed by its inputs (SMLib's
        // build) moves when they change, without restarting the server.
        const folder = typeof root === "string" ? root : root();
        if (!folder) {
          res.statusCode = 404;
          res.end();
          return;
        }
        // Absolute, without a trailing separator, so `base + sep` is the prefix of
        // everything inside it and of nothing beside it (`/a/frames-old`).
        const base = resolvePath(folder);
        let decoded: string;
        try {
          decoded = decodeURIComponent((req.url ?? "/").split("?")[0]!);
        } catch {
          res.statusCode = 404;
          res.end();
          return;
        }
        const path = normalize(join(base, decoded));
        if (exclude && path.startsWith(base + sep) && exclude(path)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        if (
          !(path === base || path.startsWith(base + sep)) ||
          !existsSync(path) ||
          statSync(path).isDirectory()
        ) {
          next();
          return;
        }
        res.setHeader(
          "Content-Type",
          contentTypes[extname(path)] ?? "application/octet-stream",
        );
        // The size, so a page can show a fetch's progress against its total
        // (the frames explorer's R9 bars), as a static host would.
        res.setHeader("Content-Length", statSync(path).size);
        createReadStream(path).pipe(res);
      });
    },
  };
}

/**
 * Released CesiumJS builds at `prefix/<version>/…` from the store outside
 * the repo (bench/suite/release.mjs): a version not there yet is fetched
 * from npm (`npm pack`, checked against the registry's integrity hash) the
 * first time a page asks for it, so a fresh machine needs no setup step for
 * Dyno's 1.x engines. `npm run setup` fetches the catalog's ahead of time.
 */
function serveReleases(prefix: string, root: string): Plugin {
  const fetched = new Set<string>();
  const serve = serveDirectory(prefix, root);
  // npm's recent stable releases, asked at most once an hour.
  let recent: { at: number; versions: string[] } | undefined;
  const recentReleases = async (): Promise<string[]> => {
    if (recent && Date.now() - recent.at < 3600_000) {
      return recent.versions;
    }
    const { execFile } = await import("node:child_process");
    const versions = await new Promise<string[]>((resolve) => {
      execFile(
        process.platform === "win32" ? "npm.cmd" : "npm",
        ["view", "cesium", "versions", "--json"],
        { timeout: 15_000, shell: process.platform === "win32" },
        (error, stdout) => {
          if (error) {
            resolve([]);
            return;
          }
          try {
            const all = JSON.parse(stdout) as string[];
            resolve(
              all
                .filter((v) => /^1\.\d+\.\d+$/.test(v))
                .slice(-RECENT_RELEASES),
            );
          } catch {
            resolve([]);
          }
        },
      );
    });
    recent = { at: Date.now(), versions };
    return versions;
  };
  return {
    name: "serve-releases",
    configureServer(server) {
      // The releases Dyno can offer: in the store, and npm's latest few
      // (fetched from npm on first use, below).
      server.middlewares.use(`${prefix}/index.json`, (_req, res) => {
        const installed = existsSync(root)
          ? readdirSync(root).filter(
              (v) =>
                /^\d+\.\d+\.\d+$/.test(v) &&
                existsSync(join(root, v, "release.json")),
            )
          : [];
        void recentReleases().then((versions) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ installed, recent: versions }));
        });
      });
      server.middlewares.use(prefix, (req, _res, next) => {
        const version = /^\/(\d+\.\d+\.\d+)\//.exec(req.url ?? "")?.[1];
        // Only a page loading the release fetches it: probes (HEAD, as the
        // first-run check sends) don't.
        if (
          req.method !== "GET" ||
          !version ||
          fetched.has(version) ||
          existsSync(join(root, version, "release.json"))
        ) {
          next();
          return;
        }
        fetched.add(version);
        import("./bench/suite/release.mjs")
          .then(({ ensureRelease }) =>
            ensureRelease(version, (line: string) =>
              server.config.logger.info(`[dyno] ${line}`),
            ),
          )
          .catch((error: unknown) =>
            server.config.logger.error(
              `[dyno] cesium@${version}: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
          .finally(() => next());
      });
      (serve.configureServer as (server: unknown) => void)(server);
    },
  };
}

/**
 * Benchmark suite results (outside the repo: they carry machine details),
 * for the results page: `index.json` lists the runs, newest first. Runs
 * are read from the legacy folder and the store beside it, and judgments
 * written as the store's events on an enrolled device
 * (bench/suite/storage/, CS-734).
 */
function serveBenchResults(prefix: string, root: string): Plugin {
  return {
    name: "serve-bench-results",
    configureServer(server) {
      server.middlewares.use(`${prefix}/index.json`, (_req, res) => {
        const { runs, summaries, store } = runIndex(root);
        res.setHeader("Content-Type", "application/json");
        // The working tree's branch names its engines ("2.0@<branch>").
        let branch: string | undefined;
        try {
          branch = execSync("git rev-parse --abbrev-ref HEAD", {
            encoding: "utf8",
          }).trim();
        } catch {
          // Not a git checkout.
        }
        res.end(
          JSON.stringify({ directory: root, store, runs, summaries, branch }),
        );
      });
      // Image checks (bench/suite/images.mjs): runs, and review decisions
      // from Dyno's Images tab (approve copies the image into baselines).
      server.middlewares.use(`${prefix}/images/index.json`, (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(imageRunIndex(root)));
      });
      server.middlewares.use(`${prefix}/images/review`, (req, res, next) => {
        if (req.method !== "POST") {
          next();
          return;
        }
        let body = "";
        req.on("data", (chunk: Buffer) => {
          body += chunk;
        });
        req.on("end", () => {
          void (async () => {
            try {
              const { run, key, decision, note } = JSON.parse(body) as Record<
                string,
                string
              >;
              if (!isRunFile(run ?? "")) {
                throw new Error("bad run");
              }
              const file = findRunFile(root, run!, { images: true });
              if (!file) {
                throw new Error("no such run");
              }
              const data = JSON.parse(readFileSync(file, "utf8"));
              const row = data.checks.find(
                (r: { key: string }) => r.key === key,
              );
              if (!row) {
                throw new Error("no such check");
              }
              const by = (() => {
                try {
                  return execSync("git config user.name", {
                    encoding: "utf8",
                  }).trim();
                } catch {
                  return "dyno";
                }
              })();
              const at = new Date().toISOString();
              if (decision === "approve") {
                const { approve } = await import("./bench/suite/images.mjs");
                const image = findRunAsset(
                  root,
                  run!.replace(/\.json$/, ""),
                  row.image,
                  { images: true },
                );
                if (!image) {
                  throw new Error("no such image");
                }
                approve(
                  join(root, "baselines", data.rendererClass),
                  key!,
                  image.path,
                  {
                    approvedBy: by,
                    commit: data.commit,
                    reason: note || "approved in Dyno",
                  },
                );
              }
              const review = { decision, note: note ?? "", by, at };
              // An enrolled device records the review as an event; the
              // run's file is never rewritten. Elsewhere, as before.
              if (!saveReview(root, { run: run!, key: key!, review })) {
                if (decision === "approve") {
                  row.approved = true;
                }
                row.review = review;
                writeFileSync(file, JSON.stringify(data, null, 1));
              }
              res.statusCode = 204;
              res.end();
            } catch (e) {
              res.statusCode = 400;
              res.end(String(e));
            }
          })();
        });
      });
      // Alert triage (status, owner, note per alert), saved from Dyno: the
      // legacy file folded with every device's triage events.
      server.middlewares.use(`${prefix}/triage.json`, (req, res) => {
        if (req.method !== "POST") {
          // Nothing triaged yet reads as no triage, not a missing file.
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(readTriage(root)));
          return;
        }
        let body = "";
        req.on("data", (chunk: Buffer) => {
          body += chunk;
          if (body.length > 4 << 20) {
            req.destroy();
          }
        });
        req.on("end", () => {
          try {
            const triage = JSON.parse(body) as unknown;
            if (
              !triage ||
              typeof triage !== "object" ||
              Array.isArray(triage)
            ) {
              throw new Error("triage must be an object");
            }
            // A patch of the alerts the view changed: one event per entry
            // on an enrolled device, merged into the legacy file elsewhere.
            // An alert the post leaves out is never cleared, and an entry
            // older than the stored one is skipped and named in the reply,
            // so the view says what wasn't saved (storage/judgments.mjs).
            const reply = postTriage(root, triage);
            res.statusCode = reply.status;
            if (reply.body) {
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify(reply.body));
            } else {
              res.end();
            }
          } catch (e) {
            res.statusCode = 400;
            res.end(String(e));
          }
        });
      });
      // The store's runs, their assets from blobs, image runs with their
      // reviews, and annotations; legacy files fall through to the static
      // handler.
      server.middlewares.use(storeMiddleware(prefix, root));
    },
  };
}
const benchResults =
  process.env.BENCH_RESULTS ?? join(homedir(), ".cesium-bench", "results");
// Released CesiumJS builds fetched by the suite (bench/suite/release.mjs).
/** npm's latest stable CesiumJS releases Dyno offers beside its own. */
const RECENT_RELEASES = 6;
const cesiumReleases = releasesDirectory();

// The Slang WebAssembly build (runtime Slang): SLANG_WASM_DIR, or the store
// `npm run setup` fills (scripts/slangTools.mjs).
const slangWasm =
  existsSync(join(slangWasmDirectory(), "slang-wasm.js")) &&
  slangWasmStatus().state !== "outOfDate"
    ? slangWasmDirectory()
    : undefined;
// SMLib in WebAssembly (the b-rep examples' kernel): SMLIB_DIR, or the build
// `npm run setup` makes in its store (scripts/smlibTools.mjs), looked up per
// request, since editing the bindings moves the build.
// Open CASCADE in WebAssembly (the CSG sample's second kernel, LGPL 2.1):
// OCCT_DIR, or the build `npm run setup` fetches (scripts/occtTools.mjs).
// Served, never bundled.
const occt = occtDirectory();
// NIST's STEP test models (the b-rep example's "STEP file" scene): the store
// `npm run setup` fills, or STEP_SAMPLES_DIR (scripts/stepSamples.mjs), looked
// up per request. Public domain, served at /step-samples/.
// 1.x's sample models and tilesets that 2.0 uses, moved from its Specs/Data
// (CS-611), served at /specs-data/ for parity tests, Dyno and the examples.
const specsData = fileURLToPath(new URL("test/fixtures/1x", import.meta.url));

// The frames data `npm run setup` fills (scripts/frameData.mjs), served at
// /frames-data/. The data-store tests (test/data) read it, so they only run
// when FRAMES_DATA is set (`npm run test:data`).
const framesData = existsSync(join(framesDataDirectory(), "manifest.json"))
  ? framesDataDirectory()
  : undefined;

// PROJ-data's catalog and grids in the store, served (and fetched from
// cdn.proj.org on first request, verified) only at /proj-grids/
// (scripts/projGrids.mjs); /frames-data/ doesn't serve them.
const projGrids = existsSync(
  join(framesDataDirectory(), "grids", "files.geojson"),
)
  ? join(framesDataDirectory(), "grids")
  : undefined;

// DEV_HTTPS=1 serves the dev server over HTTPS with a self-signed
// certificate made at startup, so a phone on the same network gets a secure
// context, which WebGPU needs (http to a LAN address isn't one). Accept the
// browser's warning once per address. Pair it with `--host 0.0.0.0`.
const devHttps = !["", "0"].includes(process.env.DEV_HTTPS ?? "");

const framesDataTests = !["", "0"].includes(process.env.FRAMES_DATA ?? "");

// The quarantine (test/quarantine.ts, AGENTS.md): left out of `npm test`;
// TEST_QUARANTINE=only runs it alone, and =with runs it in the whole suite.
// Read only when Vitest loads the config, so the dev server and the build
// ignore it.
const quarantineOf = (testing: boolean) =>
  testing ? quarantineMode(process.env.TEST_QUARANTINE) : "without";

export default defineConfig(({ mode }) => {
  // Vitest's CLI sets VITEST; a program that starts it (an IDE's runner,
  // `createVitest`) doesn't, but loads the config in mode "test".
  const testing = Boolean(process.env.VITEST) || mode === "test";
  const quarantine = quarantineOf(testing);
  // Which file is in which project (test/projects.ts): walks over the test
  // files, done only when Vitest loads this config, not when a dev server
  // does.
  const projectFiles = testing
    ? testProjects(fileURLToPath(new URL(".", import.meta.url)))
    : { unit: [], isolated: [], integration: [] };
  return {
    server: {
      host: "127.0.0.1",
      port: 5190,
      strictPort: true,
      // The handbook is Dyno's Docs page now (CS-1145), so its sources reload
      // like any other; its generated figures and its export don't, or every
      // regeneration would reload the pages open on this one, mid-example.
      // Dyno's checkouts of other commits (its .bench/) aren't this tree's
      // sources (CS-919).
      watch: {
        ignored: [
          "**/handbook/generated/**",
          "**/handbook/dist/**",
          `${fileURLToPath(new URL("./.bench/", import.meta.url))}**`,
        ],
      },
    },
    // Every bare import, bundled at startup: a dependency discovered later
    // (say Dyno's React) re-bundles them all under a new hash, and a content
    // worker that already loaded keeps importing the old one (a 504 from the
    // dev server, so 2.0 never loads a tile until the page reloads).
    optimizeDeps: {
      include: [
        "meshoptimizer/decoder",
        "draco3d/draco_decoder_nodejs.js",
        "ktx-parse",
        "react",
        "react/jsx-runtime",
        "react-dom/client",
        "@tanstack/react-router",
        "@mui/material",
        "@stratakit/mui",
        "@stratakit/structures",
        // The Docs page's code blocks (handbook/src/highlight.ts).
        "@codemirror/legacy-modes/mode/shell",
        "@codemirror/legacy-modes/mode/javascript",
        // The Slang playground's editor (examples/slang-playground).
        "codemirror",
        "@codemirror/state",
        "@codemirror/view",
        "@codemirror/language",
        "@codemirror/legacy-modes/mode/clike",
        "@codemirror/lint",
        "@codemirror/autocomplete",
        "@codemirror/commands",
        "@codemirror/theme-one-dark",
        "@lezer/highlight",
      ],
    },
    // The handbook's styles were written for a page of their own: on the Docs
    // page they sit under `.docs-root` (CS-1145), so they can't reach Dyno's.
    css: {
      postcss: {
        plugins: [
          scopeCss({ scope: ".docs-root", include: /\/handbook\/src\// }),
        ],
      },
    },
    // Lower syntax Safari doesn't parse yet (`using` declarations), in dev
    // as in the build, so Dyno and the examples run on an iPhone too.
    oxc: { target: "es2023" },
    plugins: [
      ...(devHttps ? [basicSsl()] : []),
      basisTranscoderEsm(),
      slangShaders(),
      // The ion token in .env.local is the dev server's only (ionToken.ts).
      keepEnvSecretsOut(),
      // CesiumJS's public evaluation token, read from the pinned 1.x as a
      // virtual module the dependency optimizer can't pre-bundle (CS-1701).
      evaluationToken(pinned.engine.dir),
      // Sky data never ships uncleared (docs/decisions/2026-11-08-owners-calls-for-later-plans.md); the dev server offers the store's pack.
      skyPackGuard(),
      occtGuard(),
      skyPackDevRoute(),
      // Stores built in an older format: a notice, Dyno's list, skipped data tests.
      dataStatus({
        notify:
          !process.env.VITEST ||
          framesDataTests ||
          process.env.SKY_DATA === "1",
      }),
      // The inspector's recorder posts its rows here (dev server only).
      recordEndpoint(),
      // The ion token pasted in Dyno, saved on this machine for headless runs
      // (bench/suite/ionTokenStore.mjs; dev server only, this machine only).
      ionTokenStore(),
      // The tracker's read API for Dyno's Work board (scripts/workBoard.mjs, over hitld's).
      workApi(),
      // The Docs page: the handbook's figures, and its export (CS-1145).
      ...(testing
        ? []
        : [docsPage(fileURLToPath(new URL(".", import.meta.url)))]),
      serveDirectory("/cesium1x", cesium1x),
      serveDirectory("/specs-data", specsData),
      // Studies (CS-404): read and validated writes, into this worktree's
      // work/studies/ (bench/suite/studiesEndpoint.mjs).
      studiesEndpoint({
        prefix: "/bench-results/studies",
        root: fileURLToPath(new URL("./", import.meta.url)),
        results: benchResults,
      }),
      serveBenchResults("/bench-results", benchResults),
      // The store inside BENCH_RESULTS is served only by the store's own
      // middleware, never raw (CS-734).
      serveDirectory("/bench-results", benchResults, {
        exclude: storeExclusion(benchResults),
      }),
      serveReleases("/cesium-release", cesiumReleases),
      ...(framesData
        ? [
            serveDirectory("/frames-data", framesData, {
              exclude: framesDataExclusion(framesData),
            }),
          ]
        : []),
      ...(projGrids ? [projGridsPlugin("/proj-grids", projGrids)] : []),
      ...(slangWasm ? [serveDirectory("/slang-wasm", slangWasm)] : []),
      serveDirectory("/smlib", smlibDirectory),
      ...(occt ? [serveDirectory("/occt", occt)] : []),
      serveDirectory("/step-samples", stepSamplesDirectory),
      // CS-577's OpenSubdiv build (spikes/subdivision/osd/build.sh), outside
      // the repository; dev only, when OPENSUBDIV_WASM_DIR names it.
      ...(process.env.OPENSUBDIV_WASM_DIR
        ? [serveDirectory("/opensubdiv-wasm", process.env.OPENSUBDIV_WASM_DIR)]
        : []),
    ],
    // Worker bundles take their own plugins (the Basis glue is decoded there).
    worker: {
      plugins: () => [basisTranscoderEsm(), skyPackGuard(), occtGuard()],
    },
    build: {
      // StrataKit icons are SVG sprites referenced by URL (#icon), never inlined.
      assetsInlineLimit: (file: string) =>
        file.endsWith(".svg") ? false : undefined,
      outDir: "dist",
      emptyOutDir: true,
      target: "es2023",
      rollupOptions: {
        input: {
          dyno: "index.html",
          demo: "demo/index.html",
          parity: "parity/index.html",
          models: "parity/models.html",
          tileset: "parity/tileset.html",
          selection: "parity/selection.html",
          globe: "parity/globe.html",
          heights: "parity/heights.html",
          imagery: "parity/imagery.html",
          lod: "parity/lod.html",
          precision: "spikes/precision.html",
          atmosphere: "spikes/atmosphere.html",
          ibl: "spikes/ibl.html",
          sky: "spikes/sky.html",
          worker: "spikes/worker.html",
          indirect: "spikes/indirect.html",
          alloc: "bench/alloc.html",
          baseline: "bench/baseline.html",
          hitch: "bench/hitch.html",
          instances: "bench/instances.html",
          suite: "bench/suite/suite.html",
          flip: "bench/suite/flip.html",
        },
      },
    },
    // 2.0's packages resolve to their sources (the @cesium/source export
    // condition, which a release strips), so nothing needs a build first.
    resolve: {
      conditions: ["@cesium/source", ...defaultClientConditions],
      alias: {
        "cesium-oracle": pinned.core.dir,
        // 1.x scene code (tile bounding volumes), also only for parity tests.
        "cesium-engine-oracle": pinned.engine.dir,
      },
    },
    ssr: {
      resolve: { conditions: ["@cesium/source", ...defaultServerConditions] },
    },
    test: {
      // The projects (test/projects.ts): `unit` without per-file isolation,
      // `unit-isolated` and `integration` with it; `npm test` runs all three.
      // The quarantine is a fourth, only when TEST_QUARANTINE asks for it.
      // Projects inherit the rest of this block.
      projects: [
        ...(quarantine === "only"
          ? []
          : [
              {
                extends: true,
                test: {
                  name: "unit",
                  // The files the other projects don't take, by list, so a test
                  // file in a folder nobody thought of is listed too.
                  include: projectFiles.unit,
                  exclude: [...configDefaults.exclude, ...QUARANTINED_FILES],
                  // One worker and module graph across files, which saves a
                  // worker's start per file. test/unitSetup.ts puts the
                  // globals back after each file; `unit-isolated` keeps
                  // isolation for the files that need it.
                  isolate: false,
                  setupFiles: ["test/unitSetup.ts"],
                },
              },
              {
                extends: true,
                test: {
                  name: "unit-isolated",
                  include: projectFiles.isolated,
                  exclude: [...QUARANTINED_FILES],
                },
              },
              {
                extends: true,
                test: {
                  name: "integration",
                  include: [
                    "test/data/**/*.test.ts",
                    ...projectFiles.integration,
                  ],
                  // test/data reads the store: FRAMES_DATA=1 (`npm run
                  // test:data`) runs it; SKY_DATA=1 alone runs only the sky
                  // pack's data test.
                  exclude: [
                    ...configDefaults.exclude,
                    ...(framesDataTests
                      ? []
                      : [
                          process.env.SKY_DATA === "1"
                            ? "test/data/!(skyPack).test.ts"
                            : "test/data/**",
                        ]),
                    ...QUARANTINED_FILES,
                  ],
                },
              },
            ]),
        ...(quarantine === "without"
          ? []
          : [
              {
                extends: true,
                test: { name: "quarantine", include: [...QUARANTINED_FILES] },
              },
            ]),
      ],
      environment: "node",
      // A folder for what the run computes once and its files share
      // (test/runCache.ts), removed when the run ends.
      globalSetup: ["test/runCache.ts"],
      // Tests and hooks that spawn git or build a TypeScript program run several
      // seconds when the whole suite shares the machine, and longer on Windows,
      // where process starts and file access are slower than on macOS/Linux.
      testTimeout: 30_000,
      hookTimeout: 60_000,
      // StrataKit's icons import their .svg files: inlined, Vite turns those
      // into URLs, so the frames explorer's panel parts render in Node
      // (test/framesExplorerMemoReads.test.ts).
      server: { deps: { inline: [/@stratakit\//] } },
    },
  };
});
