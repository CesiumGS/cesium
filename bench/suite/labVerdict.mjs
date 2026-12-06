// A verdict for every Lab parity suite (CS-983, from the owner's answer C to
// CS-979). A parity suite's page returns rows of numbers; this reads them and
// says `pass` for each row and for the suite, so `dyno lab` can exit nonzero.
//
// A row fails when any of these holds:
//   - the page marked it failed (`pass: false`, or a `status` that isn't "ok"):
//     an error row, or the page's own check;
//   - a value breaks an absolute limit that docs/design/parity.md states
//     (`limits`: each names where the design says it);
//   - a value is worse than the same row in the last accepted run on the same
//     renderer class, beyond the suite's tolerance (`regress`).
// A suite fails when any row does, when it returned no rows or only skipped
// ones, when it threw, or when the page lost its GPU device while it ran.
//
// "Accepted" means a run whose verdict for the suite was `pass`: a run that
// fails never becomes the baseline. A renderer class is the adapter's vendor
// and architecture (the same pair the results file's name carries); a result
// from another class is never compared. A suite with no accepted run on the
// class is judged on its absolute limits alone, and says so.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const PARITY_MD = "docs/design/parity.md";

const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

const num = (n) => (Number.isFinite(n) ? String(Number(n.toPrecision(4))) : String(n));

const lodKey = (r) => `${r.scenario} | ${r.policy}`;


/** L2 image: NVIDIA FLIP against 1.x (parity.md, the levels table). */
const FLIP_MEAN_MAX = 0.05;
const FLIP_P95_MAX = 0.2;
/** L1 selection: Jaccard of the selected tile IDs (parity.md, the levels table). */
const JACCARD_MIN = 0.99;

const l2 = (mean, p95) => [
  {
    path: mean,
    max: FLIP_MEAN_MAX,
    source: `${PARITY_MD}, L2: FLIP mean ≤ ${FLIP_MEAN_MAX}`,
  },
  {
    path: p95,
    max: FLIP_P95_MAX,
    source: `${PARITY_MD}, L2: FLIP p95 ≤ ${FLIP_P95_MAX}`,
  },
];

const l1 = (path = "jaccard") => ({
  path,
  min: JACCARD_MIN,
  source: `${PARITY_MD}, L1: Jaccard ≥ ${JACCARD_MIN}`,
});

/**
 * Translucent content is judged against 2.0's own exact reference, not 1.x's
 * order-independent blend (parity.md, the harness; plan r9), so the FLIP
 * limits against 1.x don't apply to a row the page marked translucent.
 */
const notTranslucent = (row) => !/translucent/i.test(String(row.status ?? ""));

const higherIsWorse = (path, abs, rel) => ({ path, worse: "higher", abs, rel });
const lowerIsWorse = (path, abs, rel) => ({ path, worse: "lower", abs, rel });

const comparison = (name) => [
  higherIsWorse(`${name}.max`, 0.001),
  higherIsWorse(`${name}.mean`, 0.0005),
  higherIsWorse(`${name}.over1cm`, 0),
  higherIsWorse(`${name}.onlyLegacy`, 0),
  higherIsWorse(`${name}.onlyNext`, 0),
];

/**
 * L1′: the budgeted policy at the same request cap is no worse than
 * stepwise on any metric (parity.md: "better than `Stepwise` on most metrics
 * and no worse on any"). Timing is noisy, so a metric is compared with a
 * slack. "Better on most" needs a count over a catalog of scenarios; it
 * isn't decided here (a follow-up of CS-983).
 */
const BUDGETED_VS_STEPWISE = [
  // [metric, absolute slack, relative slack]. The absolute part is a
  // tolerance, not a design decision: Stepwise can need 0 requests (or 0 MB)
  // in a scenario, and any request would then fail a purely relative bound.
  // It is one request, 0.05 MB, 100 ms of settle time and 0.01 of FLIP.
  ["requests", 1, 0.02],
  ["megabytes", 0.05, 0.02],
  ["settleMs", 100, 0.25],
  ["flipAverage", 0.01, 0],
];

function lodVersusStepwise(rows) {
  const out = [];
  const ok = (r) => /^ok\b/.test(String(r.status ?? ""));
  const scenarios = new Set(rows.map((r) => r.scenario));
  for (const scenario of scenarios) {
    const mine = rows.filter((r) => r.scenario === scenario && ok(r));
    const stepwise = mine.find((r) => String(r.policy).startsWith("Stepwise"));
    const budgeted = mine.find((r) => r.policy === "Budgeted, 18 requests");
    if (!stepwise || !budgeted) {
      continue;
    }
    for (const [metric, abs, rel] of BUDGETED_VS_STEPWISE) {
      const a = budgeted[metric];
      const b = stepwise[metric];
      if (!isNumber(a) || !isNumber(b)) {
        continue;
      }
      if (a > b + Math.max(abs, rel * Math.abs(b))) {
        out.push({
          key: lodKey(budgeted),
          reason: `${metric} ${num(a)} is worse than Stepwise's ${num(b)} at the same request cap (${PARITY_MD}, L1′: no worse on any metric)`,
        });
      }
    }
  }
  return out;
}

/**
 * Each parity suite's judgment, by the Lab suite's name.
 *   rows      the rows of the page's result (default: the result itself, an
 *             array). A page that returns an object names where they are;
 *             its own `pass: false` fails the suite
 *   key       a row's identity, the same in the last accepted run
 *   limits    absolute: `max` or `min`, and where the design says it. A value
 *             a row lacks fails it ("not measured"), unless `optional`;
 *             `unless(row)` true skips it
 *   regress   against the last accepted run: which direction is worse, and the
 *             tolerance (the larger of `abs` and `rel` of the old value)
 *   rowChecks extra checks of one row: its reasons, none when it passes
 *   suiteChecks checks across rows: `{ key, reason }` each
 */
export const PARITY_SPECS = {
  // Both variants against 1.x: the HDR baseline, and 1.x's own color.
  parity: {
    key: (r) => `${r.camera} | ${r.variant}`,
    limits: [...l2("flip.mean", "flip.p95")],
    regress: [
      higherIsWorse("flip.mean", 0.005),
      higherIsWorse("flip.p95", 0.02),
      higherIsWorse("metrics.meanDeltaE", 0.2),
    ],
  },
  models: {
    key: (r) => `${r.mode} | ${r.model}`,
    limits: l2("flipGamma", "flipGammaP95").map((l) => ({
      ...l,
      unless: (row) => !notTranslucent(row),
    })),
    regress: [
      higherIsWorse("flipGamma", 0.005),
      higherIsWorse("flipGammaP95", 0.02),
      higherIsWorse("flipSrgb", 0.005),
    ],
  },
  tileset: {
    key: (r) => `${r.mode} | ${r.source}`,
    limits: l2("flipGamma", "flipGammaP95").map((l) => ({
      ...l,
      unless: (row) => !notTranslucent(row),
    })),
    regress: [
      higherIsWorse("flipGamma", 0.005),
      higherIsWorse("flipGammaP95", 0.02),
      higherIsWorse("flipSrgb", 0.005),
    ],
  },
  selection: {
    key: (r) => `${r.tileset} | ${r.view}`,
    limits: [l1()],
    regress: [lowerIsWorse("jaccard", 0.005)],
  },
  // Terrain: selected tile IDs (L1) and the heights under them.
  globe: {
    key: (r) => r.view,
    limits: [l1()],
    regress: [
      lowerIsWorse("jaccard", 0.005),
      higherIsWorse("heightMax", 0.001),
      higherIsWorse("surfaceMax", 0.001),
    ],
  },
  imagery: {
    key: (r) => r.view,
    limits: l2("flipMean", "flipP95"),
    regress: [
      higherIsWorse("flipMean", 0.005),
      higherIsWorse("flipP95", 0.02),
      higherIsWorse("meanDeltaE", 0.2),
    ],
  },
  // The design states no threshold for heights: only the last accepted run.
  heights: {
    key: (r) => r.view,
    limits: [],
    regress: [
      ...comparison("sampleHeight"),
      ...comparison("getHeight"),
      ...comparison("mostDetailed"),
    ],
  },
  lod: {
    key: lodKey,
    limits: [],
    regress: [
      higherIsWorse("requests", 0, 0.1),
      higherIsWorse("megabytes", 0, 0.1),
      higherIsWorse("settleMs", 0, 0.5),
      higherIsWorse("flipAverage", 0.02),
      higherIsWorse("flipSettled", 0.01),
    ],
    suiteChecks: lodVersusStepwise,
  },
  // The pages below carry their own pass per row (their limits are in the page).
  translucency: {
    key: (r) => r.scene,
    limits: [],
    regress: [
      higherIsWorse("flipMean", 0.005),
      higherIsWorse("flipP95", 0.02),
      higherIsWorse("orderMax", 0.0005),
    ],
  },
  customShader: {
    key: (r) => r.case,
    limits: [],
    regress: [higherIsWorse("flipMean", 0.005)],
  },
  tracks: { key: (r) => r.case, limits: [], regress: [] },
  strokes: { key: (r) => r.scene, limits: [], regress: [] },
  // Every sampled pixel agrees with the pick pass, or its tie rule.
  // The page returns `{ pass, pixels, rows, failures, cracks, slots }`.
  rayIds: {
    rows: (result) => result?.rows,
    key: (r) => r.check,
    limits: [],
    regress: [lowerIsWorse("passed", 0)],
    rowChecks: (row) =>
      row.passed === row.pixels
        ? []
        : [`${row.passed} of ${row.pixels} sampled pixels agree`],
    suiteChecks: (rows) =>
      rows.some((r) => r.pixels > 0)
        ? []
        : [{ key: "(suite)", reason: "no pixel was sampled" }],
  },
  // The pick window against the ID target, pixel for pixel, per draw kind.
  // The page returns `{ pass, pixels, rows, failures }`; a row is one draw kind.
  pickWindow: {
    rows: (result) => result?.rows,
    key: (r) => r.kind,
    limits: [],
    regress: [lowerIsWorse("passed", 0)],
    rowChecks: (row) =>
      row.passed === row.pixels
        ? []
        : [`${row.passed} of ${row.pixels} sampled pixels agree`],
    suiteChecks: (rows) =>
      rows.some((r) => r.pixels > 0)
        ? []
        : [{ key: "(suite)", reason: "no pixel was sampled" }],
  },
};

/** The Lab suites that have a verdict. */
export const PARITY_SUITES = Object.keys(PARITY_SPECS);

/** `a.b.c` read from a row; undefined where any step is missing. */
export function readPath(row, path) {
  let value = row;
  for (const step of path.split(".")) {
    if (value === null || typeof value !== "object") {
      return undefined;
    }
    value = value[step];
  }
  return value;
}

/** The rows of a suite's result, `undefined` where it has none. */
export function suiteRows(name, result) {
  const rows = PARITY_SPECS[name].rows ? PARITY_SPECS[name].rows(result) : result;
  return Array.isArray(rows) ? rows : undefined;
}

/** A class with an empty or unknown part can't tell results apart, so it can't be compared. */
export const classIsKnown = (cls) => !String(cls).split("/").includes("unknown");

/** The renderer class results are compared within: the adapter's vendor and architecture. */
export function rendererClass(adapter) {
  const part = (v) => String(v ?? "").trim().toLowerCase() || "unknown";
  return adapter ? `${part(adapter.vendor)}/${part(adapter.architecture)}` : "unknown";
}

/** What a page logs when its GPU device is lost. */
export const DEVICE_LOST = /device (was )?lost|GPUDevice.*lost|context lost/i;

/** Why one row of a suite fails, `[]` when it passes. */
function rowReasons(spec, row, old) {
  if (row === null || typeof row !== "object") {
    return ["the row is not an object"];
  }
  const reasons = [];
  if (row.pass === false) {
    reasons.push("the page's own check failed");
  }
  if (typeof row.status === "string" && !/^ok\b/.test(row.status)) {
    reasons.push(`status: ${row.status}`);
  }
  if (reasons.length === 0) {
    for (const limit of spec.limits) {
      if (limit.unless?.(row)) {
        continue;
      }
      const value = readPath(row, limit.path);
      if (!isNumber(value)) {
        if (!limit.optional) {
          reasons.push(`${limit.path} was not measured`);
        }
      } else if (limit.max !== undefined && value > limit.max) {
        reasons.push(
          `${limit.path} ${num(value)} is over ${num(limit.max)} (${limit.source})`,
        );
      } else if (limit.min !== undefined && value < limit.min) {
        reasons.push(
          `${limit.path} ${num(value)} is under ${num(limit.min)} (${limit.source})`,
        );
      }
    }
    reasons.push(...(spec.rowChecks?.(row) ?? []));
  }
  if (old && reasons.length === 0) {
    for (const rule of spec.regress) {
      const now = readPath(row, rule.path);
      const was = readPath(old, rule.path);
      if (!isNumber(now) || !isNumber(was)) {
        continue;
      }
      const slack = Math.max(rule.abs ?? 0, (rule.rel ?? 0) * Math.abs(was));
      const worse = rule.worse === "higher" ? now - was : was - now;
      if (worse > slack) {
        reasons.push(
          `${rule.path} ${num(now)} is worse than the last accepted run's ${num(was)} by more than ${num(slack)}`,
        );
      }
    }
  }
  return reasons;
}

/**
 * One suite's verdict. `rows` is what the page returned; `baseline` the last
 * accepted run's rows for this suite and renderer class (`{ rows, file,
 * date, commit }`), or null; `problem` says the suite threw or lost its
 * device. Never returns a pass for no rows.
 */
export function suiteVerdict(name, rows, { baseline = null, problem = null } = {}) {
  const spec = PARITY_SPECS[name];
  const reasons = [];
  if (problem) {
    reasons.push(problem);
  }
  const found = suiteRows(name, rows);
  const list = found ?? [];
  if (!problem && list.length === 0) {
    reasons.push(
      found ? "returned no rows, so nothing was checked" : "returned no rows",
    );
  }
  if (!Array.isArray(rows) && rows?.pass === false) {
    reasons.push("the page's own check of the suite failed");
  }
  const old = new Map();
  for (const r of Array.isArray(baseline?.rows) ? baseline.rows : []) {
    if (r && typeof r === "object") {
      old.set(spec.key(r), r);
    }
  }
  const keys = new Set();
  const verdicts = list.map((row, i) => {
    const key = row && typeof row === "object" ? spec.key(row) : `row ${i}`;
    keys.add(key);
    if (row?.pass === "skipped") {
      return { key, pass: "skipped", reasons: [] };
    }
    const why = rowReasons(spec, row, old.get(key));
    return { key, pass: why.length === 0, reasons: why };
  });
  for (const { key, reason } of spec.suiteChecks?.(list) ?? []) {
    const row = verdicts.find((v) => v.key === key);
    if (row) {
      row.pass = false;
      row.reasons.push(reason);
    } else {
      reasons.push(reason);
    }
  }
  if (!problem && list.length > 0 && verdicts.every((v) => v.pass === "skipped")) {
    reasons.push("every row was skipped, so nothing was checked");
  }
  // A row the last accepted run had and this one lacks is a failure, not a pass.
  for (const key of old.keys()) {
    if (!keys.has(key)) {
      reasons.push(`the row "${key}" is in the last accepted run and is missing now`);
    }
  }
  const failed = verdicts.filter((v) => v.pass === false);
  return {
    pass: reasons.length === 0 && failed.length === 0,
    rows: verdicts.length,
    failed: failed.length,
    skipped: verdicts.filter((v) => v.pass === "skipped").length,
    reasons,
    baseline: baseline
      ? {
          file: baseline.file,
          date: baseline.date ?? null,
          commit: baseline.commit ?? null,
          dirty: baseline.dirty ?? null,
        }
      : null,
    verdicts,
  };
}

/** The rows of an accepted, clean run of `suite`, or undefined. */
function acceptedRows(run, suite) {
  if (
    run?.verdicts?.[suite]?.pass !== true ||
    run.build?.dirty !== false ||
    typeof run.build.commit !== "string" ||
    run.build.commit === "" ||
    !run.build.renderer?.class
  ) {
    return undefined;
  }
  return suiteRows(suite, run.results?.[suite]);
}

/**
 * The renderer classes (other than `own`) that have an accepted run of
 * `suite` in `dir`, the nearest first: the same vendor, then the newest.
 */
export function classesWithBaselines(dir, suite, own) {
  let names;
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".json")).sort().reverse();
  } catch {
    return [];
  }
  const found = [];
  for (const name of names) {
    let run;
    try {
      run = JSON.parse(readFileSync(join(dir, name), "utf8"));
    } catch {
      continue;
    }
    const cls = run?.build?.renderer?.class;
    if (cls && cls !== own && !found.includes(cls) && acceptedRows(run, suite)) {
      found.push(cls);
    }
  }
  const vendor = String(own).split("/")[0];
  return found.sort(
    (a, b) => Number(b.split("/")[0] === vendor) - Number(a.split("/")[0] === vendor),
  );
}

/**
 * The newest file in `dir` that holds an accepted run of `suite` on
 * `rendererClassName`: its verdict for the suite was `pass`, it was built
 * from a clean tree (`build.dirty` is false) and it names its commit. Files
 * that can't be read or parsed are skipped. `exclude` names files to leave out.
 */
export function findBaseline(dir, suite, rendererClassName, { exclude = [] } = {}) {
  let names;
  try {
    names = readdirSync(dir)
      .filter((n) => n.endsWith(".json") && !exclude.includes(n))
      .sort()
      .reverse();
  } catch {
    return null;
  }
  for (const name of names) {
    let run;
    try {
      run = JSON.parse(readFileSync(join(dir, name), "utf8"));
    } catch {
      continue;
    }
    const rows = acceptedRows(run, suite);
    if (rows && run.build.renderer.class === rendererClassName) {
      return {
        file: name,
        date: run.date,
        commit: run.build.commit,
        dirty: run.build.dirty,
        rows,
      };
    }
  }
  return null;
}

/**
 * What a run's results say about its parity suites: a verdict per suite, the
 * lines to print, and the exit code (1 when any suite fails). `problems` maps
 * a suite to why it can't be trusted (it threw, or lost its device).
 */
export function runVerdicts(results, { adapter, dir, problems = {}, exclude = [] } = {}) {
  const renderer = rendererClass(adapter);
  const verdicts = {};
  const lines = [];
  for (const name of PARITY_SUITES) {
    if (!Object.hasOwn(results, name)) {
      continue;
    }
    const known = classIsKnown(renderer);
    const baseline =
      dir && known ? findBaseline(dir, name, renderer, { exclude }) : null;
    const verdict = suiteVerdict(name, results[name], {
      baseline,
      problem:
        problems[name] ??
        (known
          ? null
          : `the renderer class "${renderer}" has an empty or unknown part, so no run can be compared with it`),
    });
    verdicts[name] = verdict;
    let against = `no accepted run on ${renderer} to compare, absolute limits only`;
    if (baseline) {
      against = `against ${baseline.file} (commit ${String(baseline.commit).slice(0, 10)}, dirty ${baseline.dirty})`;
    } else if (dir && known) {
      const near = classesWithBaselines(dir, name, renderer)[0];
      if (near) {
        against += `; the nearest class with an accepted run is ${near}`;
      }
    }
    lines.push(
      `${name}: ${verdict.pass ? "pass" : "FAIL"} (${verdict.rows - verdict.failed - verdict.skipped} of ${verdict.rows} rows pass${verdict.skipped ? `, ${verdict.skipped} skipped` : ""}; ${against})`,
    );
    for (const reason of verdict.reasons) {
      lines.push(`  FAIL ${name}: ${reason}`);
    }
    const bad = verdict.verdicts.filter((v) => v.pass === false);
    for (const row of bad.slice(0, 20)) {
      lines.push(`  FAIL ${name} ${row.key}: ${row.reasons.join("; ")}`);
    }
    if (bad.length > 20) {
      lines.push(`  … and ${bad.length - 20} more failing rows`);
    }
  }
  const failed = Object.values(verdicts).some((v) => !v.pass);
  return { exitCode: failed ? 1 : 0, lines, verdicts };
}
