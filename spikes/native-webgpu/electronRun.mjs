// CS-1782: 2.0's engine in Electron, through its own Chromium, driven by
// Playwright's Electron support. Electron is this folder's dependency only
// (package.json, `pnpm install --ignore-workspace` here); ELECTRON_PATH names
// another binary instead. Pages come from a dev server of your own
// (`dyno serve start dyno`).
//
//   node spikes/native-webgpu/electronRun.mjs gallery --url <origin> --out <dir> [--path <page>]
//   node spikes/native-webgpu/electronRun.mjs lab --url <origin> --out <dir> <suite> …
//   node spikes/native-webgpu/electronRun.mjs compare <browser.json> <electron.json>
//
// `gallery` shows a window on a gallery example, probes the page's host
// services (hostProbe.mjs) and saves a screenshot. `lab` runs Lab harnesses
// that need no ion token, the way `dyno lab` runs them (the same pages and
// entry points, from labSuites), and writes their results. `compare` sets a
// browser run's results (`dyno lab`'s file) beside an Electron run's.
//
// Results carry measured values: they go to --out (outside the repository),
// never into a commit.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string" },
    out: { type: "string" },
    path: { type: "string", default: "/#/examples/translucency" },
    settle: { type: "string", default: "8000" },
  },
});
const [mode, ...rest] = positionals;

if (mode === "compare") {
  compare(rest[0], rest[1]);
} else if (mode === "gallery" || mode === "lab") {
  await run(mode, rest);
} else {
  console.error("usage: electronRun.mjs gallery|lab|compare …");
  process.exit(2);
}

async function launch(show) {
  // This folder's pinned Electron: its package's main export is the binary.
  const executablePath =
    process.env.ELECTRON_PATH ?? createRequire(import.meta.url)("electron");
  if (!values.url || !values.out) {
    console.error("--url and --out are required");
    process.exit(2);
  }
  // Playwright is the repository root's, not this folder's.
  // eslint-disable-next-line n/no-extraneous-import
  const { _electron } = await import("@playwright/test");
  const app = await _electron.launch({
    executablePath,
    args: [join(here, "electron/main.cjs")],
    env: { ...process.env, SPIKE_SHOW: show ? "1" : "0" },
  });
  const page = await app.firstWindow();
  const errors = [];
  // Electron's own log (the main process's crash listeners, main.cjs). The
  // filter is broad on purpose: it keeps every line that names a GPU, WebGPU
  // or a gone process, so some lines kept are unrelated noise, not errors.
  app.process().stderr?.on("data", (chunk) => {
    for (const line of String(chunk).split("\n")) {
      if (/process-gone|GPU|gpu|WebGPU/.test(line)) {
        errors.push(`electron: ${line.trim()}`);
        console.error(`electron: ${line.trim()}`);
      }
    }
  });
  page.on("crash", () => {
    errors.push("the page crashed");
    console.error("the page crashed");
  });
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource")
    ) {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("response", (response) => {
    if (response.status() >= 400 && !response.url().endsWith("/favicon.ico")) {
      errors.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`);
    }
  });
  const versions = await app.evaluate(() => ({
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  }));
  return { app, page, errors, versions };
}

async function probe(page, base) {
  // A dev server's first visit can reload the page once (Vite optimizes a
  // dependency it hadn't seen): try again after a reload.
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(`${base}/spikes/native-webgpu/probe.html`);
      await page.waitForLoadState("load");
      return await page.evaluate(() =>
        import("/spikes/native-webgpu/hostProbe.mjs").then((m) =>
          m.probeHost(),
        ),
      );
    } catch (error) {
      if (attempt >= 2 || !/context was destroyed/.test(String(error))) {
        throw error;
      }
    }
  }
}

async function run(which, suites) {
  const base = values.url.replace(/\/$/, "");
  const urlHost = new URL(base).hostname;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(urlHost)) {
    console.error(`--url must be a local dev server (localhost, 127.0.0.1 or [::1]), not ${urlHost}.`);
    process.exit(2);
  }
  mkdirSync(values.out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const { app, page, errors, versions } = await launch(which === "gallery");
  try {
    const host = await probe(page, base);
    console.log(`Electron ${versions.electron} (Chromium ${versions.chrome})`);
    console.log(`adapter: ${JSON.stringify(host.adapter)}`);
    if (which === "gallery") {
      await page.goto(`${base}${values.path}`);
      await page.waitForSelector("canvas", { timeout: 60_000 });
      // Let the example's first images land; a picture, not a timing.
      await page.waitForTimeout(Number(values.settle));
      const shot = join(values.out, `electron-gallery-${stamp}.png`);
      await page.screenshot({ path: shot });
      const canvases = await page.evaluate(() =>
        [...document.querySelectorAll("canvas")].map((c) => ({
          width: c.width,
          height: c.height,
        })),
      );
      const record = { versions, host, path: values.path, canvases, errors, shot };
      const file = join(values.out, `electron-gallery-${stamp}.json`);
      writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
      console.log(`canvases: ${JSON.stringify(canvases)}`);
      console.log(`${errors.length} console errors; wrote ${file}`);
      return;
    }
    const { labSuites, labNeedsToken } = await import(
      "../../bench/suite/commands/lab.mjs"
    );
    const table = labSuites({});
    const results = {};
    const file = join(values.out, `electron-lab-${stamp}.json`);
    // Written after each suite, so a crash keeps what finished before it.
    const save = () =>
      writeFileSync(
        file,
        `${JSON.stringify({ date: new Date().toISOString(), environment: { ...versions, adapter: host.adapter }, host, errors, results }, null, 2)}\n`,
      );
    for (const name of suites) {
      if (!table[name]) {
        throw new Error(`unknown suite ${name}`);
      }
      if (labNeedsToken(name, {})) {
        results[name] = { skipped: "needs the ion token" };
        continue;
      }
      const [path, fn] = table[name];
      process.stdout.write(`${name}… `);
      try {
        await page.goto(`${base}${path}`);
        await page.waitForFunction(
          (f) => typeof globalThis[f] === "function",
          fn,
          { timeout: 60_000 },
        );
        results[name] = await page.evaluate((f) => globalThis[f](), fn);
        console.log("done");
      } catch (error) {
        results[name] = { failed: String(error).split("\n")[0] };
        console.log(`failed: ${results[name].failed}`);
        save();
        throw error;
      }
      save();
    }
    console.log(`${errors.length} console errors; wrote ${file}`);
  } finally {
    await app.close();
  }
}

/** Every numeric leaf both files share, with the largest differences first. */
function compare(aFile, bFile) {
  const a = JSON.parse(readFileSync(aFile, "utf8")).results;
  const b = JSON.parse(readFileSync(bFile, "utf8")).results;
  const rows = [];
  const flags = [];
  const walk = (x, y, at) => {
    if (typeof x === "number" && typeof y === "number") {
      const scale = Math.max(Math.abs(x), Math.abs(y));
      rows.push({ at, a: x, b: y, abs: Math.abs(x - y), rel: scale ? Math.abs(x - y) / scale : 0 });
    } else if (typeof x === "boolean" || typeof y === "boolean") {
      if (x !== y) {flags.push({ at, a: x, b: y });}
    } else if (x && y && typeof x === "object" && typeof y === "object") {
      for (const key of Object.keys(x)) {
        if (key in y) {walk(x[key], y[key], at ? `${at}.${key}` : key);}
      }
    }
  };
  for (const suite of Object.keys(b)) {
    if (suite in a) {walk(a[suite], b[suite], suite);}
  }
  rows.sort((p, q) => q.rel - p.rel);
  const same = rows.filter((r) => r.abs === 0).length;
  console.log(
    JSON.stringify(
      { leaves: rows.length, identical: same, booleansThatDiffer: flags, largest: rows.slice(0, 25) },
      null,
      2,
    ),
  );
}
