// A self-contained HTML report of one suite run (docs/design/benchmark-suite.md, "Interfaces: agents, scripts and people"), overview
// first and details on demand: verdict tiles (the geometric mean ratio
// across scenes and how many scenes were better or worse), a forest plot
// per headline metric (each scene's ratio with its interval), the hardware
// conditions over the whole run, then each scene's frame timelines,
// metrics and conditions, and the setup. A scene counts as better or worse
// only when the bootstrap intervals separate; gaps (scenes an engine can't
// draw yet) are shown, not hidden.
import { ratio, summarize } from "./stats.mjs";
import {
  comparableGpu,
  currentGpuTimer,
  GPU_METRICS,
  GPU_TIMER,
} from "./gpuTimer.mjs";
import { engineLabel, isRelease } from "./engines.mjs";
import { readSweep } from "./settings.mjs";
import { referenceCellValues } from "./reference.mjs";
import {
  CHART_CSS,
  CHART_SCRIPT,
  forestPlot,
  lineChart,
  statTile,
} from "./charts.mjs";
import {
  DIAGNOSE_CSS,
  filmstrip,
  motionStrip,
  PATH_METRICS,
  pathMap,
  pathOverlay,
  pathProfiles,
  percentileCurve,
  segmentTable,
  waterfall,
} from "./diagnose.mjs";
import {
  budgetsHtml,
  checkBudgets,
  scorecard,
  SCORECARD_CSS,
  scorecardHtml,
} from "./scorecard.mjs";

/** Metrics shown, with units and whether lower is better. */
const METRICS = [
  ["firstContentMs", "first content", "s", 1000],
  // A Dyno page's cold start (coldStart.mjs): its phases end to end.
  ["firstFrameMs", "first drawn frame, cold browser", "s", 1000],
  ["modulesMs", "modules loaded", "s", 1000],
  ["deviceMs", "WebGPU device ready", "s", 1000],
  ["engineMs", "engine and viewer host made", "s", 1000],
  ["contentMs", "content answered", "s", 1000],
  ["frameDataMs", "reference data answered", "s", 1000],
  ["moduleRequests", "module requests", "", 1],
  ["duplicateFetches", "requests for a URL already asked for", "", 1],
  ["devices", "WebGPU devices created", "", 1],
  ["pipelines", "pipelines made before the first frame", "", 1],
  ["settleMs", "settled", "s", 1000],
  // requestAnimationFrame to requestAnimationFrame, the same for both
  // engines; what it measures depends on the scenario (FRAME_TIMING.md).
  ["frameP50", "frame interval p50", "ms", 1],
  ["frameP95", "frame interval p95", "ms", 1],
  ["over33", "frames > 2 vsyncs", "", 1],
  ["over100", "hitches > 100 ms", "", 1],
  ["frameP999", "frame interval p99.9", "ms", 1],
  ["frameStdDev", "frame interval std. dev.", "ms", 1],
  ["cpuP50", "CPU / frame p50", "ms", 1],
  ["gpuP50", "GPU / frame p50", "ms", 1],
  ["gpuSamples", "GPU frames measured", "", 1],
  // GPU-paced: the frame call's return to the GPU done.
  ["gpuWaitP50", "GPU wait / frame p50, GPU-paced", "ms", 1],
  ["longFrames", "long frames", "", 1],
  // A pick's time from its request to its answer, over the pick scenario's
  // three sequences (pickPlan.ts; CS-1922).
  ["pickMs", "pick, request to answer p50", "ms", 1],
  ["pickMsP95", "pick, request to answer p95", "ms", 1],
  ["picks", "picks made", "", 1],
  ["pickHits", "picks that found a feature", "", 1],
  ["resettleMs", "re-settled after motion", "s", 1000],
  ["requests", "requests", "", 1],
  ["bytes", "bytes", "MB", 1e6],
  ["bytesLoad", "bytes until settled", "MB", 1e6],
  ["bytesMotion", "bytes in and after motion", "MB", 1e6],
  ["heapBytes", "JS heap", "MB", 1e6],
  ["bufferBytes", "buffers (ArrayBuffer and WebAssembly memory)", "MB", 1e6],
  // From the filmstrip: how differently the settled view after the orbit
  // looks from the baseline's (summaries, sweeps; not a per-run metric).
  ["flipEnd", "image difference from the baseline (FLIP)", "", 1],
  // Quality in motion: frames in motion against the same pose settled,
  // the engine's own (mean over the replay's frames).
  ["motionFlip", "quality in motion (FLIP, in motion vs settled)", "", 1],
  // A sweep point's settled view against its reference point's, same
  // engine (reference.mjs; ".<crop>" after the key for a scene's crop).
  ["pixelDiffShare", "pixels changed from the reference", "%", 0.01],
  ["pixelDiffMean", "mean luminance change from the reference", "", 1],
  ["flipRef", "image difference from the reference (FLIP)", "", 1],
  ["flipRefP95", "image difference from the reference (FLIP p95)", "", 1],
  // A dev server request's time to its whole answer (workApiRun.mjs).
  ["requestMs", "request", "ms", 1],
  // Example scenes (group D): the settle rule, and the development
  // metrics of docs/superpowers/plans/2026-11-13-dyno-dev-harness.md,
  // section 4 (RunMetrics.dev; per tileset, per host class and per pass
  // in DEV_FAMILIES).
  ["settled", "settled (share of repetitions)", "", 1],
  ["requestRateEnd", "requests per second, last 30 s", "", 1],
  ["triangles", "triangles drawn", "", 1],
  ["draws", "draws", "", 1],
  ["trianglesTerrainOnly", "triangles drawn, terrain only", "", 1],
  ["stretchedErrorMax", "largest stretched error", "px", 1],
  ["stretchedErrorP99", "stretched error p99", "px", 1],
  ["stretchedErrorOver", "tiles over the error threshold", "", 1],
  ["pageErrors", "page errors", "", 1],
  // A test suite's run (testSuite.mjs): Vitest's wall time, start to exit.
  ["suiteMs", "test suite wall time", "s", 1000],
  ["testFiles", "test files run", "", 1],
  ["testCount", "tests run", "", 1],
  ["testsFailed", "tests failed", "", 1],
];

/**
 * The development metrics named by a tileset, a host class or a pass
 * (`tiles.osm`, `bytes.imagery`, `gpuPass.opaque`): prefix, label, unit,
 * scale.
 */
const DEV_FAMILIES = [
  ["tiles.", "tiles drawn", "", 1],
  ["tilesKnown.", "tiles known", "", 1],
  ["requests.", "requests", "", 1],
  ["bytes.", "bytes", "MB", 1e6],
  ["gpuPass.", "GPU per pass, median", "ms", 1],
  ["gpuPassP90.", "GPU per pass, p90", "ms", 1],
  // The pick scenario's sequences (idle, rendering, hover).
  ["pickMs.", "pick time, p50", "ms", 1],
  ["pickMsP95.", "pick time, p95", "ms", 1],
  ["pixelDiffShare.", "pixels changed from the reference", "%", 0.01],
  ["pixelDiffMean.", "mean luminance change from the reference", "", 1],
  ["flipRefP95.", "image difference from the reference (FLIP p95)", "", 1],
  ["flipRef.", "image difference from the reference (FLIP)", "", 1],
];

/**
 * A metric's row ([key, label, unit, scale]): METRICS', or a development
 * metric's by its family ("requests, osm"); undefined for neither.
 */
export function metricRow(key) {
  const row = METRICS.find((m) => m[0] === key);
  if (row) {
    return row;
  }
  const family = DEV_FAMILIES.find(([prefix]) => key.startsWith(prefix));
  return family
    ? [
        key,
        `${family[1]}, ${key.slice(family[0].length)}`,
        family[2],
        family[3],
      ]
    : undefined;
}

/**
 * One run's value of a metric: its own (`settleMs`), or a development
 * metric's (`metrics.dev`); `settled` as 1 or 0.
 */
export function metricValue(metrics, key) {
  if (key === "settled") {
    return metrics.settled === undefined ? undefined : metrics.settled ? 1 : 0;
  }
  return metrics[key] ?? metrics.dev?.[key];
}

/** Group D (example scenes): measured and shown, never in headline means, the Overview or budgets. */
export const isHeadlineGroup = (group) => group !== "D";

/**
 * A summary as the Overview reads it: its group D cells left out, so
 * example scenes never move its numbers. A summary of only group D runs
 * (`groups`) has nothing for it: `undefined`.
 */
export function headlineSummary(summary) {
  if (
    summary.groups?.length &&
    !summary.groups.some((g) => isHeadlineGroup(g))
  ) {
    return undefined;
  }
  return summary.scenes.some((c) => !isHeadlineGroup(c.group))
    ? {
        ...summary,
        scenes: summary.scenes.filter((c) => isHeadlineGroup(c.group)),
      }
    : summary;
}

const escape = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

function format(value, scale) {
  if (value === undefined) {
    return "–";
  }
  const v = value / scale;
  return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
}

/** A key-value table; values may be HTML. */
function table(rows) {
  return `<table class="kv">${rows
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `<tr><th>${escape(k)}</th><td>${v}</td></tr>`)
    .join("")}</table>`;
}

const list = (items) =>
  `<span class="list">${(items ?? []).map(escape).join(" ")}</span>`;

/** Hardware, software, browser and graphics setup, and idle conditions. */
function environmentSection(results) {
  const env = results.environment;
  const page = env.page ?? {};
  const gpu = page.webgpu;
  const gl = page.webgl2;
  const idle = env.idle ?? {};
  const fixed = (v, d = 0) => (v === undefined ? undefined : v.toFixed(d));
  const versions = page.userAgentData?.fullVersionList
    ?.map((b) => `${b.brand} ${b.version}`)
    .join(" · ");
  return `<details class="setup"><summary>Hardware, software and graphics</summary>
<div class="cols">
<div><h3>Hardware</h3>${table([
    ["GPU", escape(gpu?.info?.description ?? env.adapter?.description ?? "")],
    [
      "GPU vendor / architecture",
      escape(
        [gpu?.info?.vendor, gpu?.info?.architecture]
          .filter(Boolean)
          .join(" / "),
      ),
    ],
    ["GPU driver", escape(env.gpuDriver ?? "")],
    [
      "GPU max clocks (graphics / memory)",
      env.gpuMaxClockMHz
        ? `${env.gpuMaxClockMHz} / ${env.gpuMaxMemoryClockMHz} MHz`
        : undefined,
    ],
    [
      "GPU power limit",
      env.gpuPowerLimitW ? `${env.gpuPowerLimitW} W` : "not reported",
    ],
    [
      "GPU thermal limits",
      env.gpuTargetTemperatureC !== undefined
        ? `target ${env.gpuTargetTemperatureC} °C; slowdown at ${env.gpuSlowdownTLimitC ?? "?"} °C T.Limit`
        : undefined,
    ],
    ["CPU", escape(`${env.cpu} (${env.cores} logical processors)`)],
    ["Memory", `${env.memoryGiB} GiB`],
    [
      "Display",
      page.screen
        ? escape(
            `${page.screen}, ${page.refreshHz} Hz, device pixel ratio ${page.devicePixelRatio}`,
          )
        : undefined,
    ],
    [
      "Power source / plan",
      escape(`${env.power ?? "?"} / ${env.powerPlan ?? "?"}`),
    ],
  ])}</div>
<div><h3>Software</h3>${table([
    ["OS", escape(env.os ?? env.platform ?? "")],
    ["Browser", escape(env.browser ?? "")],
    ["Browser builds", versions ? escape(versions) : undefined],
    [
      "Platform (browser)",
      page.userAgentData
        ? escape(
            `${page.userAgentData.platform} ${page.userAgentData.platformVersion}, ${page.userAgentData.architecture} ${page.userAgentData.bitness}-bit`,
          )
        : undefined,
    ],
    ["User agent", `<code>${escape(page.userAgent ?? "")}</code>`],
    [
      "Browser mode and flags",
      `${escape(env.browserMode ?? "")} ${list(env.browserArgs)}`,
    ],
    ["Viewport", escape(env.viewport ?? "")],
    [
      "Render settings (both engines)",
      env.render
        ? escape(
            `pixel ratio ${env.render.pixelRatio}, ${env.render.msaaSamples}× MSAA, ${env.render.hdr ? "HDR" : "LDR"}, FXAA ${env.render.fxaa ? "on" : "off"}, fog ${env.render.fog ? "on" : "off"}`,
          )
        : "not recorded (before r33: 1.x LDR with fog, 2.0 HDR)",
    ],
    [
      "Engines",
      env.engines
        ? `${Object.entries(env.engines)
            .map(([id, what]) => `<b>${escape(id)}</b>: ${escape(what)}`)
            .join(
              "<br>",
            )}<br>2.0 commit ${escape(results.commit.slice(0, 12))}${results.dirty ? " + uncommitted changes" : ""}`
        : escape(
            `1.x ${page.cesium1xVersion ?? "?"} (this repository's build) · 2.0 commit ${results.commit.slice(0, 12)}${results.dirty ? " + uncommitted changes" : ""}`,
          ),
    ],
    [
      "1.x versions that ran",
      escape(
        [
          ...new Set(
            results.runs.map((r) => r.metrics.engineVersion).filter(Boolean),
          ),
        ].join(", "),
      ),
    ],
    [
      "Tools",
      escape(
        Object.entries(env.tools ?? {})
          .map(([k, v]) => `${k} ${v}`)
          .join(" · "),
      ),
    ],
  ])}</div>
<div><h3>Idle conditions (before the runs)</h3>${table([
    [
      "GPU clock mean / min",
      idle.gpuClockMeanMHz
        ? `${fixed(idle.gpuClockMeanMHz)} / ${idle.gpuClockMinMHz} MHz`
        : undefined,
    ],
    [
      "GPU memory clock",
      idle.gpuMemoryClockMeanMHz
        ? `${fixed(idle.gpuMemoryClockMeanMHz)} MHz`
        : undefined,
    ],
    [
      "GPU temperature",
      idle.gpuTemperatureMaxC !== undefined
        ? `${idle.gpuTemperatureMaxC} °C${idle.gpuHeadroomMinC !== undefined ? ` (${idle.gpuHeadroomMinC} °C below the throttle limit)` : ""}`
        : undefined,
    ],
    [
      "GPU power / utilization",
      idle.gpuPowerMeanW !== undefined
        ? `${fixed(idle.gpuPowerMeanW, 1)} W / ${fixed(idle.gpuUtilizationMean)}%`
        : undefined,
    ],
    [
      "GPU slowdown reasons (share of samples)",
      idle.gpuSlowedFraction !== undefined
        ? `${escape((idle.gpuSlowdownReasons ?? []).join(", ") || "none")} (${fixed(idle.gpuSlowedFraction, 2)})`
        : undefined,
    ],
    [
      "CPU speed (% of nominal)",
      idle.cpuPerformanceMean !== undefined
        ? `${fixed(idle.cpuPerformanceMean)} (min ${fixed(idle.cpuPerformanceMin)})`
        : undefined,
    ],
    [
      "CPU utility",
      idle.cpuUtilityMean !== undefined
        ? `${fixed(idle.cpuUtilityMean)}%`
        : undefined,
    ],
    [
      "Cooldown rule",
      `each run starts within ${env.cooldownMarginC ?? "?"} °C of idle GPU temperature (60 s at most)`,
    ],
    ["Quiet rule", escape(env.quietRule ?? "")],
    ["Wake lock", escape(env.wakeLock ?? "")],
  ])}</div>
</div>
${
  gpu
    ? `<details><summary>WebGPU (2.0): ${gpu.features.length} features, ${Object.keys(gpu.limits).length} limits, ${gpu.wgslLanguageFeatures.length} WGSL language features</summary>
${table([
  ["Adapter info", `<code>${escape(JSON.stringify(gpu.info))}</code>`],
  ["Preferred canvas format", escape(gpu.preferredCanvasFormat)],
  ["Features", list(gpu.features)],
  ["WGSL language features", list(gpu.wgslLanguageFeatures)],
  ...Object.entries(gpu.limits).map(([k, v]) => [k, escape(String(v))]),
])}</details>`
    : ""
}
${
  gl
    ? `<details><summary>WebGL 2 (1.x): ${escape(gl.renderer)}, ${gl.extensions.length} extensions</summary>
${table([
  ["Version", escape(gl.version)],
  ["Shading language", escape(gl.shadingLanguage)],
  ["Vendor / renderer", escape(`${gl.vendor} / ${gl.renderer}`)],
  ["Max texture size / samples", `${gl.maxTextureSize} / ${gl.maxSamples}`],
  [
    "GPU timer queries",
    gl.timerQuery ? "available" : "not exposed (1.x GPU time unavailable)",
  ],
  ["Extensions", list(gl.extensions)],
])}</details>`
    : ""
}
</details>`;
}

/**
 * Lineage (docs/design/benchmark-analysis-and-experience.md, Trust): what produced the run, enough to reproduce
 * it: the command, commit and working-tree state, catalog and dataset
 * checksums, engine builds with their integrity hashes, the plan.
 */
function lineageSection(results) {
  const env = results.environment ?? {};
  const datasets = results.datasets ?? [];
  const rows = [
    [
      "Command",
      results.command
        ? `<code>${escape(results.command.join(" "))}</code>`
        : "not recorded (before r33)",
    ],
    [
      "Commit",
      `<code>${escape(results.commit)}</code> on ${escape(results.branch ?? "?")}${results.subject ? ` · ${escape(results.subject)}` : ""}`,
    ],
    [
      "Working tree",
      results.dirty
        ? `uncommitted changes (diff sha256 <code>${escape((results.diffSha256 ?? "not recorded").slice(0, 16))}</code>)`
        : "clean",
    ],
    [
      "Served",
      results.served === "build"
        ? `production build of <code>${escape((results.frozen ?? results.commit).slice(0, 12))}</code> (the working tree frozen)`
        : results.served === "dev"
          ? "the live working tree (Vite dev server)"
          : "the live working tree (before r39)",
    ],
    ["Reused", reusedSummary(results.runs)],
    [
      "Catalog",
      `${escape(results.catalog ?? "public")}${results.catalogSha256 ? ` · sha256 <code>${escape(results.catalogSha256.slice(0, 16))}</code>` : ""}`,
    ],
    [
      "Engines",
      env.engines
        ? Object.entries(env.engines)
            .map(([id, what]) => `<b>${escape(id)}</b>: ${escape(what)}`)
            .join("<br>")
        : undefined,
    ],
    [
      "Plan",
      results.plan
        ? escape(
            `primary ${results.plan.primary}; guardrails ${results.plan.guardrails.join(", ")}; tolerance ${Math.round(results.plan.tolerance * 100)}%${results.plan.hypothesis ? `; hypothesis: ${results.plan.hypothesis}` : ""}`,
          )
        : undefined,
    ],
    [
      "Render settings",
      env.render
        ? `<code>${escape(JSON.stringify(env.render))}</code>`
        : undefined,
    ],
    [
      "Datasets",
      datasets.length
        ? datasets
            .map(
              (d) =>
                `${escape(d.id)}: ${escape(d.status)}${d.sha256 ? ` <code>${escape(d.sha256.slice(0, 16))}</code>` : ""}`,
            )
            .join("<br>")
        : undefined,
    ],
  ];
  return `<details class="setup"><summary>Lineage: reproduce this run</summary>${table(rows)}</details>`;
}

/** Hardware conditions shown per configuration (medians over runs). */
const CONDITIONS = [
  ["gpuClockMeanMHz", "GPU clock (MHz; follows load)"],
  ["gpuMemoryClockMeanMHz", "GPU memory clock (MHz)"],
  ["gpuTemperatureStartC", "GPU temperature at start (°C)"],
  ["gpuTemperatureMaxC", "GPU temperature max (°C)"],
  ["gpuHeadroomMinC", "GPU thermal headroom min (°C below throttle)"],
  ["gpuPowerMeanW", "GPU power (W)"],
  ["gpuUtilizationMean", "GPU utilization (%)"],
  ["gpuSlowedFraction", "GPU slowed, any reason (share)"],
  ["gpuThermalFraction", "GPU thermal slowdown (share)"],
  ["cpuPerformanceMean", "CPU speed (% of nominal)"],
  ["cpuUtilityMean", "CPU utility during run (%)"],
  ["backgroundCpuUtility", "CPU utility before run (%)"],
  ["cooldownMs", "cooldown before run (ms)"],
  ["quietMs", "wait for a quiet machine (ms)"],
];

/**
 * Condition rows, and a note when a configuration ran under different
 * conditions than the baseline. Only true conditions count: the GPU's
 * temperature at the start (more than 3 °C apart), its share of thermal
 * slowdowns (more than 0.2 apart), CPU speed (more than 10% apart) and
 * how busy the machine was before the run (more than 10 points apart).
 * GPU clock and power are shown but not compared: on power-managed GPUs
 * they follow each engine's own load.
 */
function conditionRows(configs, baseline, telemetry, notes) {
  const med = (c, key) =>
    summarize((telemetry.get(c) ?? []).map((t) => t[key]))?.median;
  if (configs.every((c) => !(telemetry.get(c) ?? []).length)) {
    return "";
  }
  const rows = CONDITIONS.map(([key, label]) => {
    const cells = configs.map((c) => {
      const v = med(c, key);
      return `<td class="cond">${v === undefined ? "–" : key === "gpuSlowedFraction" ? v.toFixed(2) : v.toFixed(0)}</td>`;
    });
    return `<tr><th class="cond">${label}</th>${cells.join("")}</tr>`;
  }).join("");
  for (const c of configs) {
    if (c === baseline) {
      continue;
    }
    const differs = [];
    const check = (key, label, limit, relative = false) => {
      const a = med(baseline, key);
      const b = med(c, key);
      if (a === undefined || b === undefined) {
        return;
      }
      const gap = relative
        ? Math.abs(b - a) / Math.max(Math.abs(a), 1e-9)
        : Math.abs(b - a);
      if (gap > limit) {
        differs.push(
          `${label} ${a.toFixed(key.endsWith("Fraction") ? 2 : 0)} vs ${b.toFixed(key.endsWith("Fraction") ? 2 : 0)}`,
        );
      }
    };
    check("gpuTemperatureStartC", "GPU temperature at start (°C)", 3);
    check("gpuThermalFraction", "GPU thermal slowdown share", 0.2);
    check("cpuPerformanceMean", "CPU speed (%)", 0.1, true);
    check("backgroundCpuUtility", "CPU utility before the run (%)", 10);
    if (differs.length) {
      notes.push(
        `conditions differ, ${engineLabel(baseline)} vs ${engineLabel(c)}: ${differs.join(", ")}`,
      );
    }
  }
  return `<tr><th colspan="${configs.length + 1}" class="section">Conditions</th></tr>${rows}`;
}

/** The headline metrics: tiles and per-scene comparisons, in this order. */
const HEADLINES = [
  ["settleMs", "Time to settle", "loading the view until nothing is pending"],
  ["cpuP50", "CPU per frame", "main-thread time in the engine, median frame"],
  [
    "gpuP50",
    "GPU per frame",
    "each engine's own GPU timer, median measured frame; a ratio only between runs of one timer (1.x's and 2.0's compare in the GPU-paced orbit)",
  ],
  [
    "frameP95",
    "Frame interval p95",
    "between animation frames while orbiting: with vsync, whole refreshes; uncapped, how often the page submits, not a frame's cost; GPU-paced, a frame's whole cost",
  ],
  ["bytes", "Bytes downloaded", "content from servers, whole run"],
  ["heapBytes", "JS heap", "after the run and a full GC, with workers"],
];

/** Configuration colors: categorical slots in catalog order. */
function configColor(configs, config) {
  return `var(--series-${Math.min(4, configs.indexOf(config) + 1)})`;
}

const BADGES = {
  valid: ["✓", "valid"],
  warning: ["!", "valid with warnings"],
  invalid: ["✕", "invalid"],
  "not run": ["–", "not run"],
};

/** A validity badge: icon and label, never color alone. */
function validityBadge(verdict) {
  const [icon, label] = BADGES[verdict] ?? BADGES["not run"];
  return `<span class="badge ${verdict.replace(" ", "-")}">${icon} ${label}</span>`;
}

/**
 * The run's validity before any number (docs/design/benchmark-analysis-and-experience.md, Trust): how many
 * scenes were valid, valid with warnings, invalid or not run, and why.
 */
function validitySummary(scenes) {
  if (!scenes.length) {
    return "";
  }
  const count = (v) => scenes.filter((s) => s.verdict === v).length;
  const measured = scenes.filter((s) => s.verdict !== "not run");
  const overall =
    !measured.length || count("valid") + count("warning") === 0
      ? "invalid"
      : count("warning") || count("invalid")
        ? "warning"
        : "valid";
  const flagged = scenes.filter(
    (s) => s.verdict === "warning" || s.verdict === "invalid",
  );
  return `<div class="validity">${validityBadge(overall)} <b>${count("valid")}</b> valid, <b>${count("warning")}</b> with warnings, <b>${count("invalid")}</b> invalid, <b>${count("not run")}</b> not run (of ${scenes.length} scenes)${
    flagged.length
      ? `<details><summary>Why</summary><ul>${flagged
          .map(
            (s) =>
              `<li><b>${escape(s.title)}</b>: ${s.reasons.map(escape).join("; ") || "a run failed"}</li>`,
          )
          .join("")}</ul></details>`
      : ""
  }</div>`;
}

/** A run measured under loosened quiet bars says so (busyMachine.mjs, CS-1410). */
export function busyMachineSummary(text) {
  return text
    ? `<div class="validity"><span class="badge warning">! busy machine</span> ${escape(text)}</div>`
    : "";
}

/** Scenarios the catalog skipped in this run, each with its reason (CS-1174). */
export function skippedSummary(skipped) {
  if (!skipped?.length) {
    return "";
  }
  return `<div class="validity"><b>${skipped.length}</b> scenario${skipped.length === 1 ? "" : "s"} skipped by the catalog<ul>${skipped
    .map(
      (s) =>
        `<li><b>${escape(s.sceneTitle)}</b> · ${escape(s.scenario)}: ${escape(s.reason)}</li>`,
    )
    .join("")}</ul></div>`;
}

const geomean = (values) =>
  values.length
    ? Math.exp(values.reduce((s, v) => s + Math.log(v), 0) / values.length)
    : undefined;

export function renderReport(results, options = {}) {
  results = currentGpuTimer(results);
  const configs = [...new Set(results.runs.map((r) => r.config))];
  const baseline =
    results.baseline && configs.includes(results.baseline)
      ? results.baseline
      : (configs.find(isRelease) ?? configs[0]);
  const candidate =
    results.candidate && configs.includes(results.candidate)
      ? results.candidate
      : (configs.find((c) => c !== baseline) ?? baseline);
  const others = configs.filter((c) => c !== baseline && c !== candidate);
  const groups = new Map();
  for (const run of results.runs) {
    const key = `${run.scene}|${run.scenario}`;
    if (!groups.has(key)) {
      groups.set(key, {
        run,
        byConfig: new Map(),
        telemetry: new Map(),
        runs: [],
      });
    }
    const group = groups.get(key);
    group.runs.push(run);
    const list = group.byConfig.get(run.config) ?? [];
    list.push(run.metrics);
    group.byConfig.set(run.config, list);
    if (run.telemetry && run.metrics.status === "ok") {
      const t = group.telemetry.get(run.config) ?? [];
      t.push(run.telemetry);
      group.telemetry.set(run.config, t);
    }
  }
  const okValues = (group, config, key) =>
    (group.byConfig.get(config) ?? [])
      .filter((m) => m.status === "ok")
      .map((m) => metricValue(m, key));
  // A GPU metric's ratio only between runs of one timer (comparableGpu):
  // 1.x's and 2.0's GPU times aren't measured alike (FRAME_TIMING.md).
  const timerOf = (group, config) =>
    (group.byConfig.get(config) ?? []).find(
      (m) => m.status === "ok" && m.gpuP50 !== undefined,
    )?.gpuTimer;
  const pairValues = (group, a, b, key) =>
    key in GPU_METRICS && !comparableGpu(timerOf(group, a), timerOf(group, b))
      ? [[], []]
      : [okValues(group, a, key), okValues(group, b, key)];
  // The headlines' scenes: group D's are shown below, not averaged.
  const headlineGroups = [...groups.values()].filter((g) =>
    isHeadlineGroup(g.run.group),
  );
  const gapOf = (group) => {
    for (const [config, list] of group.byConfig) {
      const bad = list.find((m) => m.status !== "ok");
      if (bad) {
        return `${config}: ${bad.status}${bad.message ? ` (${bad.message})` : ""}`;
      }
    }
    return undefined;
  };

  const scenarioCount = new Set(results.runs.map((r) => r.scenario)).size;
  // ------------------------------------------------ overview: tiles and forests
  const tiles = [];
  const forests = [];
  for (const [key, label, subtitle] of HEADLINES) {
    const rows = [];
    const ratios = [];
    let better = 0;
    let worse = 0;
    for (const group of headlineGroups) {
      const r = ratio(...pairValues(group, baseline, candidate, key));
      if (r?.value !== undefined) {
        ratios.push(r.value);
        if (r.separated && r.value < 1) {
          better++;
        } else if (r.separated) {
          worse++;
        }
      }
      rows.push({
        label:
          scenarioCount > 1
            ? `${group.run.sceneTitle} · ${group.run.scenario}`
            : group.run.sceneTitle,
        ratio: r?.value !== undefined ? r : undefined,
        note: gapOf(group),
      });
    }
    const g = geomean(ratios);
    if (g === undefined) {
      continue;
    }
    const same = ratios.length - better - worse;
    tiles.push(
      statTile({
        label,
        value: `×${g.toFixed(2)}`,
        delta: `${candidate} vs ${baseline}: better in ${better}, worse in ${worse}, no clear difference in ${same} of ${ratios.length} scenes`,
        status:
          better > worse ? "better" : worse > better ? "worse" : undefined,
      }),
    );
    forests.push(
      forestPlot({
        title: `${label}: ${candidate} relative to ${baseline}`,
        subtitle: `${subtitle}. Dot: ratio of medians; line: 95% interval; left of 1 is better.`,
        rows,
        baseline,
        candidate,
      }),
    );
  }

  // Secondary configurations (e.g. this repository's 1.x build against the
  // release): tiles only, against the same baseline.
  const otherTiles = others.map((config) => {
    const row = HEADLINES.map(([key, label]) => {
      const ratios = [];
      let better = 0;
      let worse = 0;
      for (const group of headlineGroups) {
        const r = ratio(...pairValues(group, baseline, config, key));
        if (r?.value !== undefined) {
          ratios.push(r.value);
          if (r.separated && r.value < 1) {
            better++;
          } else if (r.separated) {
            worse++;
          }
        }
      }
      const g = geomean(ratios);
      return g === undefined
        ? ""
        : statTile({
            label,
            value: `×${g.toFixed(2)}`,
            delta: `better in ${better}, worse in ${worse} of ${ratios.length} scenes`,
            status:
              better > worse ? "better" : worse > better ? "worse" : undefined,
          });
    }).join("");
    return `<h2>${escape(engineLabel(config))} relative to ${escape(engineLabel(baseline))}</h2><div class="tiles">${row}</div>`;
  });

  // ------------------------------------------------ conditions over the run
  const timeline = results.timeline;
  let conditions = "";
  if (timeline?.gpu?.length || timeline?.cpu?.length) {
    const bands = results.runs
      .filter((r) => r.span && r.metrics.status !== "unsupported")
      .map((r) => ({
        x0: r.span[0],
        x1: r.span[1],
        color: configColor(configs, r.config),
        label: `${r.sceneTitle} · ${engineLabel(r.config)} #${r.rep + 1}`,
      }));
    const bandLegend = configs.map((c) => ({
      label: `${engineLabel(c)} running`,
      color: configColor(configs, c),
    }));
    const chart = (title, unit, rows, index) =>
      lineChart({
        title,
        xLabel: "s",
        unit,
        series: [
          {
            label: title,
            color: "var(--ink-2)",
            points: rows.map((r) => [r[0], r[index]]),
          },
        ],
        bands,
        bandLegend,
        height: 130,
      });
    const gpu = timeline.gpu ?? [];
    const cpu = timeline.cpu ?? [];
    conditions = `<h2>Conditions over the run</h2>
<p class="lede">Hardware state for the whole run, with each scene's runs shaded by engine. Both engines should see the same clocks and temperatures; the per-scene tables flag where they did not.</p>
${gpu.length ? chart("GPU clock", "MHz", gpu, 1) + chart("GPU temperature", "°C", gpu, 3) + chart("GPU power", "W", gpu, 4) + chart("GPU utilization", "%", gpu, 5) : ""}
${cpu.length ? chart("CPU speed (% of nominal)", "%", cpu, 1) + chart("CPU utility (whole machine)", "%", cpu, 2) : ""}`;
  }

  // ------------------------------------------------ per scene, on demand
  const sections = [];
  const sceneValidity = [];
  for (const group of groups.values()) {
    const { run, telemetry } = group;
    const notes = [];
    const gap = gapOf(group);
    if (gap) {
      notes.push(gap);
    }
    const condition = conditionRows(configs, baseline, telemetry, notes);
    // Render settings each engine actually used (apples to apples).
    const renderOf = (c) =>
      group.runs.find((r) => r.config === c && r.metrics.render)?.metrics
        .render;
    const describeRender = (r) =>
      r
        ? `${r.width}×${r.height} · ${r.msaaSamples}× MSAA · ${r.hdr ? "HDR" : "LDR"}${r.fxaa ? " · FXAA" : ""}${r.fog ? " · fog" : ""}${r.outlines ? " · outlines" : ""}`
        : "–";
    const baseRender = renderOf(baseline);
    for (const c of configs) {
      const r = renderOf(c);
      if (c === baseline || !r || !baseRender) {
        continue;
      }
      // HDR is chosen per scene to match 2.0's color pipeline (catalog
      // render settings), so it is shown, not compared.
      const diff = [
        "width",
        "height",
        "msaaSamples",
        "fxaa",
        "fog",
        "outlines",
      ].filter((k) => r[k] !== baseRender[k]);
      if (diff.length) {
        notes.push(
          `render settings differ, ${engineLabel(baseline)} vs ${engineLabel(c)}: ${diff.map((k) => `${k} ${baseRender[k]} vs ${r[k]}`).join(", ")}`,
        );
      }
    }
    const renderRow = configs.some(renderOf)
      ? `<tr><th>rendered at</th>${configs.map((c) => `<td class="cond">${escape(describeRender(renderOf(c)))}</td>`).join("")}</tr>`
      : "";
    // Validity: every run's verdict, and comparable conditions.
    // Runs recorded before validity existed: from their status alone.
    const verdicts = group.runs
      .map(
        (r) =>
          r.validity ??
          (r.metrics.status === "ok"
            ? { verdict: "valid", reasons: [] }
            : r.metrics.status === "unsupported"
              ? { verdict: "not run", reasons: [] }
              : {
                  verdict: "invalid",
                  reasons: [`${r.metrics.status}: ${r.metrics.message ?? ""}`],
                }),
      )
      .filter((v) => v.verdict !== "not run");
    const warnings = [
      ...new Set(
        verdicts.flatMap((v) => (v.verdict === "valid" ? [] : v.reasons)),
      ),
    ];
    const invalid = verdicts.some((v) => v.verdict === "invalid");
    const differs = (n) =>
      n.startsWith("conditions differ") ||
      n.startsWith("render settings differ");
    const comparable = !notes.some(differs);
    // A scene some configuration could not draw is not a comparison.
    const sceneVerdict =
      !verdicts.length ||
      group.runs.some((r) => r.metrics.status === "unsupported")
        ? "not run"
        : invalid
          ? "invalid"
          : warnings.length || !comparable
            ? "warning"
            : "valid";
    sceneValidity.push({
      title: `${run.sceneTitle} · ${run.scenario}`,
      verdict: sceneVerdict,
      reasons: [...warnings, ...notes.filter(differs)],
    });
    // Diagnosis along the camera path: the frame interval when GPU-paced
    // (a frame's whole cost), else CPU per frame (with vsync the interval
    // is vsync-bound; uncapped, it is how often the page submits, since
    // requestAnimationFrame doesn't wait for the GPU: FRAME_TIMING.md).
    const color = (c) => configColor(configs, c);
    const pathMetric = run.pace === "gpu" ? "frame" : "cpu";
    const profiles = pathProfiles(
      group.runs,
      configs,
      PATH_METRICS[pathMetric][0],
    );
    const path = group.runs.find((r) => r.metrics.path?.length)?.metrics.path;
    const diagnosis = profiles.size
      ? `${pathOverlay({ profiles, configs, baseline, candidate, color, metric: pathMetric })}
<div class="diag">${segmentTable({ profiles, configs, baseline, color, metric: pathMetric })}${pathMap({ path, profiles, configs, color, metric: pathMetric, title: "Faster along the camera path" })}</div>`
      : "";
    const explore = `/#/scenes/${encodeURIComponent(run.scene)}?left=${encodeURIComponent(baseline)}&amp;right=${encodeURIComponent(candidate)}`;
    const strip = filmstrip({
      explore,
      // Older runs' entries have no scenario (and mixed scenarios).
      entries: (results.filmstrips ?? []).filter(
        (e) =>
          e.scene === run.scene &&
          (e.scenario ?? run.scenario) === run.scenario,
      ),
      assets: results.assets,
      configs,
      baseline,
    });
    const motionFrames = motionStrip({
      entries: (results.motionQuality ?? []).filter(
        (e) => e.scene === run.scene && e.scenario === run.scenario,
      ),
      assets: results.assets,
      configs,
      color,
    });
    // The catalog's metrics, then any development metric by family.
    const devKeys = [
      ...new Set(group.runs.flatMap((r) => Object.keys(r.metrics.dev ?? {}))),
    ]
      .filter((k) => !METRICS.some((m) => m[0] === k))
      .sort();
    const rows = [...METRICS, ...devKeys.map(metricRow).filter(Boolean)]
      .map(([key, label, unit, scale]) => {
        const values = new Map(
          configs.map((c) => [c, okValues(group, c, key)]),
        );
        if (configs.every((c) => !values.get(c).some(Number.isFinite))) {
          return "";
        }
        const cells = configs.map((c) => {
          const s = summarize(values.get(c));
          const cell = s
            ? `${format(s.median, scale)}<span class="ci">${format(s.low, scale)}–${format(s.high, scale)}</span>`
            : "–";
          let vs = "";
          if (c !== baseline) {
            const r = ratio(...pairValues(group, baseline, c, key));
            if (r?.value !== undefined) {
              const cls = r.separated
                ? r.value < 1
                  ? "better"
                  : "worse"
                : "same";
              const icon =
                cls === "better" ? "▼ " : cls === "worse" ? "▲ " : "";
              vs = `<span class="ratio ${cls}">${icon}×${r.value.toFixed(2)}</span>`;
            }
          }
          return `<td>${cell}${vs}</td>`;
        });
        return `<tr><th>${label}${unit ? ` (${unit})` : ""}</th>${cells.join("")}</tr>`;
      })
      .join("");
    // Frames: every repetition's line, colored by engine.
    const frameSeries = (phase, index) =>
      group.runs
        .filter((r) => r.metrics.series?.[phase]?.length)
        .map((r) => ({
          label: `${engineLabel(r.config)} #${r.rep + 1}`,
          group: r.config,
          color: configColor(configs, r.config),
          opacity: 0.8,
          points: r.metrics.series[phase].map((p) => [p[0], p[index]]),
        }));
    const charts = [
      lineChart({
        title: "Frame interval while orbiting",
        subtitle: "Each line is one repetition; 16.7 ms is 60 Hz.",
        xLabel: "s into the orbit",
        unit: "ms",
        series: frameSeries("motion", 1),
      }),
      lineChart({
        title: "Frame interval while loading",
        subtitle:
          "From the start of the load until the view settled; spikes are hitches.",
        xLabel: "s since load start",
        unit: "ms",
        series: frameSeries("load", 1),
      }),
    ].join("");
    // The first scene opens, so its diagnostics are in view.
    sections.push(`<details class="scene"${sections.length === 0 ? " open" : ""}><summary>${validityBadge(sceneVerdict)} ${escape(run.sceneTitle)} <span class="tag">${run.group}</span> <span class="tag">${escape(run.scenario)}</span>${notes.length ? ` <span class="flag">${notes.length} note${notes.length > 1 ? "s" : ""}</span>` : ""}</summary>
  ${notes.length || warnings.length ? `<p class="note">${[...warnings, ...notes].map(escape).join("<br>")}</p>` : ""}
  <p class="explore-link"><a target="_top" href="${explore}">Look at this scene live</a> (both engines side by side, in Dyno; needs the dev server). Click a point on a path chart to open it there.</p>
  <div data-explore="${explore}">${diagnosis}</div>
  ${strip}
  ${motionFrames}
  ${charts}
  ${percentileCurve({ runs: group.runs, configs, color })}
  ${waterfall({ runs: group.runs, configs, color })}
  <table class="metrics"><tr><th></th>${configs.map((c) => `<th>${escape(engineLabel(c))}</th>`).join("")}</tr>${rows}${renderRow}${condition}</table>
</details>`);
  }

  const env = results.environment;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Benchmark Report</title>
<style>
${CHART_CSS}
${DIAGNOSE_CSS}
${SCORECARD_CSS}
.badge { display: inline-block; font-size: 11px; font-weight: 600; border-radius: 4px; padding: 0 6px; border: 1px solid currentColor; }
.badge.valid { color: var(--good-text); } .badge.warning { color: var(--ink-2); } .badge.invalid { color: var(--critical); } .badge.not-run { color: var(--muted); }
.validity { background: var(--surface); border: 1px solid var(--grid); border-radius: 8px; padding: 10px 14px; margin: 10px 0; }
.validity ul { margin: 6px 0 0; padding-left: 18px; color: var(--ink-2); }
body { margin: 0; background: var(--page, #f9f9f7); }
.viz { color: var(--ink); font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; padding: 20px 24px 40px; max-width: 1080px; margin: 0 auto; }
@media (prefers-color-scheme: dark) { body { background: #0d0d0d; } }
h1 { font-size: 20px; margin: 0 0 4px; } h2 { font-size: 16px; margin: 28px 0 6px; }
.meta, .lede { color: var(--ink-2); max-width: 900px; margin: 4px 0 10px; }
.note { color: var(--critical); } .flag { font-size: 11px; color: var(--critical); font-weight: normal; }
.tag { font-size: 11px; color: var(--muted); border: 1px solid var(--grid); border-radius: 4px; padding: 0 5px; font-weight: normal; }
details.scene { background: var(--surface); border: 1px solid var(--grid); border-radius: 8px; padding: 8px 14px; margin: 8px 0; }
details.scene > summary { cursor: pointer; font-weight: 600; padding: 4px 0; }
details.scene[open] > summary { margin-bottom: 8px; }
table.metrics { border-collapse: collapse; font-variant-numeric: tabular-nums; margin: 8px 0; }
table.metrics th, table.metrics td { padding: 4px 10px; border-bottom: 1px solid var(--grid); text-align: right; white-space: nowrap; }
table.metrics th:first-child { text-align: left; font-weight: normal; color: var(--ink-2); }
.ci { display: block; font-size: 11px; color: var(--muted); }
.ratio { display: block; font-size: 11px; color: var(--ink-2); } .better .icon, .ratio.better { color: var(--good-text); } .ratio.worse { color: var(--critical); } .ratio.same { color: var(--muted); }
.cond { color: var(--muted); } th.section { text-align: left; padding-top: 10px; font-weight: 600; color: var(--ink); }
details { margin: 8px 0; } summary { cursor: pointer; } h3 { font-size: 13px; margin: 10px 0 4px; }
details.setup > summary { font-weight: 600; }
.cols { display: flex; gap: 24px; flex-wrap: wrap; align-items: flex-start; }
table.kv { border-collapse: collapse; }
table.kv th { text-align: left; font-weight: normal; color: var(--ink-2); vertical-align: top; padding: 3px 10px 3px 0; border-bottom: 1px solid var(--grid); }
table.kv td { text-align: left; white-space: normal; max-width: 640px; padding: 3px 0; border-bottom: 1px solid var(--grid); }
.list { font-family: ui-monospace, monospace; font-size: 11px; word-break: break-word; } code { font-size: 11px; word-break: break-all; }
</style></head><body><div class="viz">
<h1>${escape(engineLabel(candidate))} vs ${escape(engineLabel(baseline))}</h1>
<p class="meta">${escape(new Date(results.date).toLocaleString())} · commit ${escape(results.commit.slice(0, 12))}${results.dirty ? " (uncommitted changes)" : ""}${results.note ? ` · ${escape(results.note)}` : ""}${results.tags?.length ? ` · ${results.tags.map(escape).join(", ")}` : ""}<br>
${escape(env.adapter?.description ?? "unknown GPU")} · ${escape(env.cpu)} · ${escape(env.os ?? env.platform)} · ${escape(env.browser)} · ${groups.size} scenes × ${configs.length} configurations × ${Math.max(...results.runs.map((r) => r.rep + 1))} repetitions</p>
${validitySummary(sceneValidity)}
${busyMachineSummary(results.busyMachine)}
${skippedSummary(results.skipped)}
${scorecardHtml(scorecard(results, { baseline, candidate }))}
${budgetsHtml(checkBudgets(results, results.budgets ?? options.budgets))}
<p class="lede">Ratios are ${escape(engineLabel(candidate))} over ${escape(engineLabel(baseline))} (lower is better for every metric), the geometric mean across scenes on the tiles. A scene counts as better or worse only when the 95% bootstrap intervals separate.</p>
<div class="tiles">${tiles.join("")}</div>
<h2>By scene</h2>
${forests.join("")}
${otherTiles.join("")}
${conditions}
<h2>Scenes in detail</h2>
<p class="lede">Per scene: validity; cost along the camera path, by path segment and on a map of the path (where each engine gains or loses); the filmstrip with image parity; frame timelines and percentiles; the request waterfall; every metric with its interval; and the hardware conditions per engine.</p>
${sections.join("\n")}
<h2>Setup</h2>
${environmentSection(results)}
${lineageSection(results)}
</div><script>${CHART_SCRIPT}
// Path charts: a click opens the scene live at that point of the path.
document.addEventListener("chart-click", (e) => {
  const host = e.target.closest("[data-explore]");
  if (host && e.detail.x >= 0 && e.detail.x <= 100) {
    window.top.location.href = host.dataset.explore + "&t=" + (e.detail.x / 100).toFixed(3);
  }
});
</script></body></html>
`;
}

/** Conditions summarized per scene and configuration (workspace panels). */
const CONDITION_METRICS = [
  ["gpuTemperatureStartC", "GPU temperature at start", "°C", 1],
  ["gpuThermalFraction", "GPU thermal slowdown share", "", 1],
  ["gpuClockMeanMHz", "GPU clock (follows load)", "MHz", 1],
  ["cpuPerformanceMean", "CPU speed", "% of nominal", 1],
  ["backgroundCpuUtility", "CPU utility before the run", "%", 1],
];

/**
 * A compact summary of a run for the experiment log and the workspace:
 * run metadata, the hardware class, and per scene × scenario ×
 * configuration each metric's and condition's median and interval, and
 * how many of its runs were valid (no per-frame series or timeline).
 */
/**
 * What a run was for: "baseline" or "dev" (identity.mjs). Runs written
 * before runs recorded a purpose are the history, so they are baselines.
 */
export const runPurpose = (results) => results?.purpose ?? "baseline";

export function summarizeRun(results) {
  // GPU numbers only of the current timer; the cell records it.
  results = currentGpuTimer(results);
  const env = results.environment ?? {};
  const cells = {};
  for (const run of results.runs) {
    if (run.metrics.status !== "ok") {
      continue;
    }
    const key = `${run.scene}|${run.scenario}|${run.config}`;
    cells[key] ??= {
      scene: run.scene,
      scenario: run.scenario,
      title: run.sceneTitle,
      ...(run.group ? { group: run.group } : {}),
      config: run.config,
      values: {},
      verdicts: [],
    };
    cells[key].verdicts.push(run.validity?.verdict ?? "valid");
    // The timer behind its gpuP50 (2.0's or 1.x's; gpuTimer.mjs).
    if (run.metrics.gpuP50 !== undefined) {
      cells[key].gpuTimer ??= run.metrics.gpuTimer;
    }
    // How its motion started (gpuTimer.mjs): stored summaries keep it.
    if (run.metrics.motionStart !== undefined) {
      cells[key].motionStart ??= run.metrics.motionStart;
    }
    // The catalog's metrics, then the development metrics (example
    // scenes: per tileset, host class and pass, by key).
    const keys = new Set([
      ...METRICS.map(([metric]) => metric),
      ...Object.keys(run.metrics.dev ?? {}),
    ]);
    for (const metric of keys) {
      const v = metricValue(run.metrics, metric);
      if (Number.isFinite(v)) {
        (cells[key].values[metric] ??= []).push(v);
      }
    }
    for (const [metric] of CONDITION_METRICS) {
      const v = run.telemetry?.[metric];
      if (Number.isFinite(v)) {
        (cells[key].values[metric] ??= []).push(v);
      }
    }
  }
  // Image difference from the baseline (filmstrips, first repetition).
  for (const strip of results.filmstrips ?? []) {
    if (strip.moment !== "end") {
      continue;
    }
    for (const [config, flip] of Object.entries(strip.flip ?? {})) {
      const cell =
        cells[`${strip.scene}|${strip.scenario ?? "cold-orbit"}|${config}`];
      if (cell) {
        cell.values.flipEnd = [flip.mean];
      }
    }
  }
  // Pixel difference from a sweep's reference point (first repetition).
  for (const [key, values] of Object.entries(
    referenceCellValues(results.reference),
  )) {
    const cell = cells[key];
    if (cell) {
      for (const [metric, v] of Object.entries(values)) {
        cell.values[metric] = [v];
      }
    }
  }
  for (const entry of results.motionQuality ?? []) {
    const cell = cells[`${entry.scene}|${entry.scenario}|${entry.config}`];
    if (cell) {
      cell.values.motionFlip = [entry.mean];
    }
  }
  const scenes = Object.values(cells).map((c) => ({
    scene: c.scene,
    scenario: c.scenario,
    title: c.title,
    ...(c.group ? { group: c.group } : {}),
    config: c.config,
    warnings: c.verdicts.filter((v) => v !== "valid").length,
    ...(c.values.gpuP50 ? { gpuTimer: c.gpuTimer ?? GPU_TIMER } : {}),
    ...(c.motionStart !== undefined ? { motionStart: c.motionStart } : {}),
    metrics: Object.fromEntries(
      Object.entries(c.values).map(([k, v]) => [
        k,
        { ...summarize(v), values: v },
      ]),
    ),
  }));
  const verdicts = results.runs.map((r) => r.validity?.verdict).filter(Boolean);
  return {
    date: results.date,
    // Identity (identity.mjs); runs from before it have only a purpose.
    ...(results.id ? { id: results.id } : {}),
    purpose: runPurpose(results),
    // The label the run was made with (storage/classification.mjs); a legacy
    // run has none and reads with the store's default.
    ...(results.classification
      ? {
          classification: results.classification,
          ...(results.destination ? { destination: results.destination } : {}),
        }
      : {}),
    ...(results.item ? { item: results.item } : {}),
    ...(results.study ? { study: results.study } : {}),
    ...(results.worktree ? { worktree: results.worktree } : {}),
    ...(results.base ? { base: results.base } : {}),
    ...(results.skipped?.length ? { skipped: results.skipped } : {}),
    ...(results.machine ? { machine: results.machine } : {}),
    ...(results.servedFrom ? { servedFrom: results.servedFrom } : {}),
    // The device (alias, class, id, hardware key) and the configuration's keys
    // (CS-733), with what Trends marks and facets by (CS-738): the versions
    // and settings, never the hardware itself, which stays in the full result.
    ...(results.device
      ? {
          device: {
            ...(results.device.id ? { id: results.device.id } : {}),
            alias: results.device.alias,
            class: results.device.class,
            ...(results.device.hardwareKey
              ? { hardwareKey: results.device.hardwareKey }
              : {}),
            ...(results.device.hardwareChanged?.fields
              ? { hardwareChanged: results.device.hardwareChanged.fields }
              : {}),
          },
        }
      : {}),
    ...(results.configuration
      ? {
          configKey: results.configuration.configKey,
          seriesKey: results.configuration.seriesKey,
          configuration: pickDefined(results.configuration, [
            "os",
            "browser",
            "browserMode",
            "browserArgs",
            "gpuDriver",
            "powerPlan",
          ]),
        }
      : {}),
    ...(results.state?.before?.power
      ? { power: results.state.before.power }
      : {}),
    // The state before the run, for the timing health bar.
    ...(results.state?.before
      ? {
          state: pickDefined(results.state.before, [
            "power",
            "battery",
            "loadAverage",
            "thermal",
          ]),
        }
      : {}),
    commit: results.commit,
    subject: results.subject,
    baseline: results.baseline,
    candidate: results.candidate,
    // Either form of the record, as axes and points (settings.mjs).
    ...(readSweep(results.sweep) ? { sweep: readSweep(results.sweep) } : {}),
    render: env.render ?? null,
    validity: {
      valid: verdicts.filter((v) => v === "valid").length,
      warning: verdicts.filter((v) => v === "warning").length,
      invalid: verdicts.filter((v) => v === "invalid").length,
    },
    scorecard: scorecard(results),
    // The quiet bars it ran under and, when any was loosened, the words
    // for its verdict (busyMachine.mjs, CS-1410).
    ...(results.quietBars ? { quietBars: results.quietBars } : {}),
    ...(results.busyMachine ? { busyMachine: results.busyMachine } : {}),
    ...(results.coldStart?.budgetCheck?.over?.length
      ? { budgetCheck: results.coldStart.budgetCheck }
      : {}),
    branch: results.branch,
    dirty: results.dirty,
    note: results.note,
    tags: results.tags ?? [],
    catalog: results.catalog,
    hardware: env.adapter?.description ?? "unknown GPU",
    cpu: env.cpu,
    browser: env.browser,
    configs: [...new Set(results.runs.map((r) => r.config))],
    // Every run's catalog group, failed ones too (headlineSummary).
    groups: [...new Set(results.runs.map((r) => r.group).filter(Boolean))],
    repetitions: Math.max(0, ...results.runs.map((r) => r.rep + 1)),
    reused: results.runs.filter((r) => r.reused).length,
    scenes,
  };
}

/** The listed fields of `object` that it has. */
function pickDefined(object, fields) {
  return Object.fromEntries(
    fields.filter((f) => object[f] !== undefined).map((f) => [f, object[f]]),
  );
}

/** Which runs came from earlier sessions (reuse.mjs), per engine. */
function reusedSummary(runs) {
  const by = new Map();
  for (const r of runs.filter((x) => x.reused)) {
    const e = by.get(r.config) ?? { count: 0, from: new Set() };
    e.count++;
    e.from.add(r.reused);
    by.set(r.config, e);
  }
  return by.size
    ? [...by]
        .map(
          ([config, e]) =>
            `<b>${escape(config)}</b>: ${e.count} repetition${e.count === 1 ? "" : "s"} from ${[...e.from].map(escape).join(", ")} (after a calibration repetition in this run)`,
        )
        .join("<br>")
    : "none: every repetition ran in this session";
}

export { CONDITION_METRICS, DEV_FAMILIES, METRICS };
