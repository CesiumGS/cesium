// CS-1782: the parity scene's 2.0 images (parity2.ts) on each host, and the
// comparison between two hosts.
//
//   node spikes/native-webgpu/parity2Run.mjs browser  --url <origin> --out <dir>
//   node spikes/native-webgpu/parity2Run.mjs electron --url <origin> --out <dir>
//   node spikes/native-webgpu/parity2Run.mjs dawn --out <dir>
//   node spikes/native-webgpu/parity2Run.mjs compare <a.json> <b.json>
//
// `browser` is the Lab's browser (Edge, with `dyno lab`'s flags), `electron`
// this folder's pinned Electron, both on parity2.html from a dev server of
// your own. `dawn` runs parity2.ts in Node on Dawn's `webgpu` package, through
// Vite's module runner. Deno runs a bundle of parity2.ts instead (Deno can't
// resolve Vite's query imports): denoBuild.mjs and denoRun.mjs. Each writes
// one JSON file of base64 RGBA8 images to --out, outside the repository, and
// `compare` reads any two of them.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { url: { type: "string" }, out: { type: "string" } },
});
const [mode, ...rest] = positionals;

// The Lab's browser flags (bench/suite/commands/lab.mjs).
const FLAGS = [
  "--enable-unsafe-webgpu",
  "--js-flags=--expose-gc",
  "--enable-webgpu-developer-features",
  "--force_high_performance_gpu",
];

async function viteRunner() {
  // Vite is the repository root's, not this folder's.
  // eslint-disable-next-line n/no-extraneous-import
  const { createServer, createServerModuleRunner } = await import("vite");
  const server = await createServer({
    root,
    configFile: join(root, "vite.config.ts"),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: "custom",
    logLevel: "error",
  });
  const runner = createServerModuleRunner(server.environments.ssr);
  return {
    runner,
    close: async () => {
      await runner.close();
      await server.close();
    },
  };
}

function save(host, images, extra = {}) {
  mkdirSync(values.out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = join(values.out, `parity2-${host}-${stamp}.json`);
  writeFileSync(
    file,
    `${JSON.stringify({ date: new Date().toISOString(), host, ...extra, images })}\n`,
  );
  console.log(`${images.length} images; wrote ${file}`);
}

function localBase() {
  const base = values.url?.replace(/\/$/, "");
  if (!base || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname)) {
    console.error("--url must be a local dev server of your own");
    process.exit(2);
  }
  return base;
}

/** Runs the page and returns its images, with the page's console errors. */
async function fromPage(page, base) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("crash", () => errors.push("the page crashed"));
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(`${base}/spikes/native-webgpu/parity2.html`);
      await page.waitForFunction(() => typeof globalThis.runParity2 === "function", null, {
        timeout: 60_000,
      });
      const images = await page.evaluate(() => globalThis.runParity2());
      const userAgent = await page.evaluate(() => navigator.userAgent);
      return { images, errors, userAgent };
    } catch (error) {
      // A dev server's first visit can reload the page once.
      if (attempt >= 2 || !/context was destroyed/.test(String(error))) {
        throw error;
      }
    }
  }
}

if (mode === "browser") {
  const base = localBase();
  // Playwright is the repository root's, not this folder's.
  // eslint-disable-next-line n/no-extraneous-import
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ channel: "msedge", args: FLAGS });
  try {
    const page = await browser.newPage();
    const { images, errors, userAgent } = await fromPage(page, base);
    save("browser", images, { userAgent, errors });
  } finally {
    await browser.close();
  }
} else if (mode === "electron") {
  const base = localBase();
  // This folder's pinned Electron: its package's main export is the binary.
  const executablePath =
    process.env.ELECTRON_PATH ?? createRequire(import.meta.url)("electron");
  // eslint-disable-next-line n/no-extraneous-import
  const { _electron } = await import("@playwright/test");
  const app = await _electron.launch({
    executablePath,
    args: [join(here, "electron/main.cjs")],
    env: { ...process.env, SPIKE_SHOW: "0" },
  });
  try {
    const page = await app.firstWindow();
    const { images, errors, userAgent } = await fromPage(page, base);
    save("electron", images, { userAgent, errors });
  } finally {
    await app.close();
  }
} else if (mode === "dawn") {
  // Dawn's Node binding (this folder's package.json).
  const { create, globals } = await import("webgpu");
  Object.assign(globalThis, globals);
  Object.defineProperty(globalThis.navigator, "gpu", {
    value: create([]),
    configurable: true,
  });
  const errors = [];
  process.on("unhandledRejection", (reason) => {
    errors.push(`unhandled rejection: ${String(reason).split("\n")[0]}`);
  });
  const { runner, close } = await viteRunner();
  try {
    // Node has no Web Worker, and the content workers start with the engine:
    // an idle stub (the test suite's). The parity scene loads no content.
    (await runner.import("/test/fakeGpu.ts")).installGpuGlobals();
    const core = await runner.import("/packages/core/src/index.ts");
    const { renderParity2, toBase64 } = await runner.import(
      "/spikes/native-webgpu/parity2.ts",
    );
    const images = (await renderParity2(core)).map((image) => ({
      camera: image.camera,
      variant: image.variant,
      rgba: toBase64(image.rgba),
    }));
    const adapter = await navigator.gpu.requestAdapter();
    save("dawn", images, {
      runtime: `Node ${process.versions.node}`,
      adapter: {
        vendor: adapter?.info.vendor,
        architecture: adapter?.info.architecture,
        description: adapter?.info.description,
      },
      errors,
    });
  } finally {
    await close();
  }
} else if (mode === "compare") {
  const load = (file) => JSON.parse(readFileSync(file, "utf8"));
  const a = load(rest[0]);
  const b = load(rest[1]);
  const { runner, close } = await viteRunner();
  try {
    const { compareHosts, fromBase64 } = await runner.import(
      "/spikes/native-webgpu/parity2.ts",
    );
    const decode = (run) =>
      run.images.map((i) => ({ ...i, rgba: fromBase64(i.rgba) }));
    const rows = compareHosts(decode(a), decode(b));
    console.log(`${a.host} against ${b.host}`);
    console.table(rows);
  } finally {
    await close();
  }
} else {
  console.error("usage: parity2Run.mjs browser|electron|dawn|compare …");
  process.exit(2);
}
