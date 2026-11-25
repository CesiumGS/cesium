// CS-577: the two routes' memory, measured the same way. Each conversion runs
// in a fresh Node process (no GPU, no browser) and reports the process's peak
// resident set; a baseline process does everything but the conversion (the
// cage, and for OpenSubdiv the loaded and instantiated module). The
// conversion's cost is the difference, the median of RUNS pairs. Also shown:
// the JavaScript heap the TypeScript route leaves committed, and the
// WebAssembly memory OpenSubdiv grew to (its linear memory only grows).
//
//   node spikes/subdivision/memory.mjs [OpenSubdiv -O3 build folder, default
//   $OPENSUBDIV_WASM_DIR/o3 or ~/.cache/cesium-spikes/opensubdiv/wasm/o3] [--work <folder>]
//
// Run it under the machine's quiet gate (heavy-job-gate.sh --quiet-only): a
// busy machine changes times, and resident sets with it.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { cpus, homedir, loadavg, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const workFlag = args.indexOf("--work");
const work =
  workFlag >= 0
    ? args.splice(workFlag, 2)[1]
    : mkdtempSync(join(tmpdir(), "subdivision-memory-"));
const folder =
  args[0] ??
  join(
    process.env.OPENSUBDIV_WASM_DIR ??
      join(homedir(), ".cache", "cesium-spikes", "opensubdiv", "wasm"),
    "o3",
  );
if (!existsSync(join(folder, "opensubdiv.wasm"))) {
  throw new Error(`no OpenSubdiv build in ${folder}`);
}

const RUNS = 3;
const CASES = [
  ["box:64", 2],
  ["box:64", 4],
  ["geodesic:4", 2],
  ["geodesic:4", 4],
  ["geodesic:16", 2],
  ["geodesic:16", 4],
];

await build({
  entryPoints: [join(here, "memoryChild.ts")],
  outfile: join(work, "memoryChild.mjs"),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node24",
  logLevel: "error",
});

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const run = (route, model, level, mode) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [join(work, "memoryChild.mjs"), route, model, String(level), mode, folder],
      { encoding: "utf8" },
    ),
  );

const load = [loadavg()[0]];
const rows = [];
for (const [model, level] of CASES) {
  for (const route of ["ts", "osd"]) {
    const pairs = [];
    for (let k = 0; k < RUNS; k++) {
      const base = run(route, model, level, "baseline");
      const full = run(route, model, level, "run");
      pairs.push({ base, full });
    }
    const last = pairs.at(-1).full;
    rows.push({
      model,
      level,
      route,
      patches: last.patches,
      conversionMs: median(pairs.map((p) => p.full.ms)),
      rssAboveBaselineMiB: median(
        pairs.map((p) => (p.full.maxRssBytes - p.base.maxRssBytes) / 1048576),
      ),
      rssMiB: median(pairs.map((p) => p.full.maxRssBytes / 1048576)),
      baselineRssMiB: median(pairs.map((p) => p.base.maxRssBytes / 1048576)),
      jsHeapCommittedAboveBaselineMiB: median(
        pairs.map(
          (p) => (p.full.jsHeapCommittedBytes - p.base.jsHeapCommittedBytes) / 1048576,
        ),
      ),
      wasmMemoryMiB: last.wasmMemoryBytes ? last.wasmMemoryBytes / 1048576 : null,
      typedArrayPeakMiB: last.typedArrayPeakBytes
        ? last.typedArrayPeakBytes / 1048576
        : null,
    });
  }
  load.push(loadavg()[0]);
}

const fixed = (x, n = 1) => (x === null ? "–" : x.toFixed(n));
console.log(
  `machine: ${cpus().length} cores, ${cpus()[0].model}; load average (1 min) at the start and after each cage: ${load.map((x) => x.toFixed(1)).join(", ")}`,
);
console.log(`node ${process.version}; ${RUNS} baseline and run pairs each, medians\n`);
console.log(
  "cage           level route  patches  conv ms  peak RSS above baseline, MiB  (RSS, baseline)  JS heap +, MiB  wasm memory, MiB  typed arrays, MiB",
);
for (const r of rows) {
  console.log(
    `${r.model.padEnd(14)} ${String(r.level).padStart(5)} ${r.route.padEnd(5)} ${String(r.patches).padStart(8)} ${fixed(r.conversionMs).padStart(8)}  ${fixed(r.rssAboveBaselineMiB).padStart(28)}  (${fixed(r.rssMiB, 0)}, ${fixed(r.baselineRssMiB, 0)})  ${fixed(r.jsHeapCommittedAboveBaselineMiB).padStart(14)}  ${fixed(r.wasmMemoryMiB).padStart(16)}  ${fixed(r.typedArrayPeakMiB).padStart(17)}`,
  );
}
console.log(`\n${JSON.stringify({ load, rows })}`);
