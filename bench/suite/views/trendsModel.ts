import { lineChart } from "../charts.mjs";
import { CONDITION_METRICS, METRICS } from "../report.mjs";
import { ratio } from "../stats.mjs";
import { engineLabel, setupOf } from "../engines.mjs";
import {
  changesIn,
  type Facets,
  passesFacets,
  type Series,
  seriesOf,
  timingHealth,
} from "../series.mjs";
import {
  catalog,
  cellKey,
  cellTitle,
  geomean,
  short,
  type Note,
  type Summary,
  when,
} from "../data.ts";

/**
 * Trends' pure logic (no React): its sections, the points of a panel (per
 * configuration, or candidate over baseline), control bands with run
 * rules, annotations, budgets, and a panel's chart (charts.mjs HTML) with
 * the words the view shows above it.
 *
 * Devices stay apart (CS-738; series.mjs): a series is one device and one
 * configuration family. Ratios are dimensionless, so every series' ratio
 * shares one chart; an absolute value (milliseconds, bytes) has one panel,
 * with its own axis, per series. Nothing is averaged across devices.
 */

export interface SectionSpec {
  id: string;
  title: string;
  /** Metric keys, one panel each (per scene when split). */
  keys: string[];
  /** What the section's panels show, for its Help popover. */
  help: string;
}

/** The collapsible sections, in page order. */
export const SECTIONS: readonly SectionSpec[] = [
  {
    id: "headline",
    title: "Headline ratios",
    keys: ["cpuP50", "settleMs", "frameP95", "bytes", "heapBytes"],
    help: "The candidate divided by the baseline, per run: the geometric mean over scenes (or one scene), with its interval as a shaded area. Below 1× the candidate is faster or uses less. Red dotted lines are budgets.",
  },
  {
    id: "loading",
    title: "Loading",
    keys: ["firstContentMs", "settleMs", "resettleMs"],
    help: "How long each configuration takes to show the scene, to finish loading it, and to finish again after the camera moves. One line per configuration.",
  },
  {
    id: "rendering",
    title: "Rendering",
    keys: [
      "cpuP50",
      "gpuP50",
      "frameP50",
      "frameP95",
      "frameP999",
      "frameStdDev",
      "over100",
      "longFrames",
    ],
    help: "Frame intervals and hitches while the camera moves. One line per configuration.",
  },
  {
    id: "picking",
    title: "Picking",
    keys: ["pickMs", "pickMsP95"],
    help: "How long a pick takes from its request to its answer, over the pick scenes' idle, rendering and hovering picks (Dyno's pick tier). One line per configuration.",
  },
  {
    id: "network",
    title: "Network and memory",
    keys: ["requests", "bytes", "heapBytes", "bufferBytes"],
    help: "What each configuration downloads and how much JavaScript memory it holds at the end.",
  },
  {
    id: "conditions",
    title: "Machine conditions",
    keys: CONDITION_METRICS.map((m) => m[0]),
    help: "The machine's state during each configuration's runs. These should match between engines; when they don't, a difference in the other sections may come from the machine rather than the engine.",
  },
];

/** [key, name, unit, scale] of every metric, conditions included. */
export const INFO = new Map(
  [...METRICS, ...CONDITION_METRICS].map((m) => [m[0], m] as const),
);

/**
 * Each metric's panel title in plain words, and what a change measures
 * when "faster" or "slower" doesn't fit (`formatChange`'s noun).
 */
const PLAIN: Record<string, readonly [string, string?]> = {
  firstContentMs: ["Time to first content"],
  settleMs: ["Time to finish loading"],
  resettleMs: ["Time to finish loading after the camera moves"],
  frameP50: ["Frame interval, median"],
  frameP95: ["Frame interval, 95th percentile"],
  frameP999: ["Frame interval, 99.9th percentile"],
  frameStdDev: ["Frame interval variation (standard deviation)"],
  cpuP50: ["CPU time per frame, median"],
  gpuP50: ["GPU time per frame, median"],
  over33: ["Frames longer than two vsyncs", "slow frames"],
  over100: ["Hitches longer than 100 ms", "hitches"],
  longFrames: ["Long frames", "long frames"],
  pickMs: ["Pick time, median"],
  pickMsP95: ["Pick time, 95th percentile"],
  requests: ["Network requests", "requests"],
  bytes: ["Data downloaded", "data"],
  heapBytes: ["JavaScript heap at the end", "memory"],
  bufferBytes: ["Buffers at the end", "memory"],
  gpuTemperatureStartC: ["GPU temperature at the start"],
  gpuThermalFraction: ["Share of time the GPU slowed down for heat"],
  gpuClockMeanMHz: ["GPU clock speed (follows load)"],
  cpuPerformanceMean: ["CPU speed"],
  backgroundCpuUtility: ["CPU use before the run"],
};

/** A metric's title in plain words. */
export const titleOf = (key: string) =>
  PLAIN[key]?.[0] ?? INFO.get(key)?.[1] ?? key;
/** What a change in the metric measures ("data", "memory"), if not time. */
export const nounOf = (key: string) => PLAIN[key]?.[1];

const BUDGETS = catalog.budgets ?? [];
/** Budgets that apply to a panel's metric, configuration and scene. */
export const budgetsFor = (metric: string, config: string, scene: string) =>
  BUDGETS.filter(
    (b) =>
      b.metric === metric &&
      b.setup === setupOf(config) &&
      (scene === "*" ||
        ((!b.scenes || b.scenes.includes(scene.split("|")[0]!)) &&
          (!b.scenario ||
            b.scenario === (scene.split("|")[1] ?? "cold-orbit")))),
  );

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Every configuration the runs measured, without sweep variants. */
export const configsOf = (summaries: Summary[]) =>
  // Sweep variants ("2.0[param=value]") belong to Analysis (sweeps).
  [...new Set(summaries.flatMap((s) => s.configs))].filter(
    (c) => !c.includes("["),
  );

/** Every scene key the runs measured, with its title. */
export function scenesOf(summaries: Summary[]): Map<string, string> {
  const scenes = new Map<string, string>();
  for (const s of summaries) {
    for (const c of s.scenes) {
      scenes.set(cellKey(c), cellTitle(c));
    }
  }
  return scenes;
}

/** The most common value over the runs (the default baseline, candidate). */
export function most(
  summaries: Summary[],
  pick: (s: Summary) => string | undefined,
  fallback: string,
): string {
  const counts = new Map<string, number>();
  for (const s of summaries) {
    const v = pick(s);
    if (v) {
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
}

export type Verdict = "" | "valid" | "warning" | "invalid";
export const verdictOf = (s: Summary): Verdict =>
  !s.validity
    ? ""
    : s.validity.invalid
      ? "invalid"
      : s.validity.warning
        ? "warning"
        : "valid";

export interface RunFilter {
  /** Device, hardware class and configuration facets (series.mjs). */
  facets: Partial<Facets>;
  /** `deviceKeys` of every run. */
  keys: Map<Summary, string>;
  hideInvalid: boolean;
  /** Hide runs whose state before the run fails the timing health bar. */
  hideUnhealthy: boolean;
  showSweeps: boolean;
}
/**
 * Whether a run passes the sidebar's filters (device, hardware class and
 * configuration facets; validity; timing health; sweeps).
 */
export const passes = (s: Summary, f: RunFilter) =>
  passesFacets(s, f.facets, f.keys) &&
  (!f.hideInvalid || verdictOf(s) !== "invalid") &&
  (!f.hideUnhealthy || timingHealth(s).ok) &&
  (f.showSweeps || !s.sweep);

/** The text the run search matches (lowercase). */
export const searchText = (s: Summary) =>
  `${s.note ?? ""} ${s.subject ?? ""} ${s.tags.join(" ")} ${s.commit} ${s.branch ?? ""} ${s.device?.alias ?? s.machine ?? ""}`.toLowerCase();

export type Point = [number, number, number];

/** A metric's value (and interval) for one run, configuration, scene. */
export function point(
  s: Summary,
  config: string,
  key: string,
  scene: string,
): Point | undefined {
  const m = s.scenes
    .filter(
      (c) => c.config === config && (scene === "*" || cellKey(c) === scene),
    )
    .map((c) => c.metrics[key])
    .filter((v) => v !== undefined && Number.isFinite(v.median))
    .map((v) => v!);
  if (!m.length) {
    return undefined;
  }
  if (scene !== "*") {
    return [m[0]!.median, m[0]!.low, m[0]!.high];
  }
  // All scenes: the geometric mean over scenes with positive values.
  const pos = m.filter((v) => v.median > 0 && v.low > 0);
  if (!pos.length) {
    return [mean(m.map((v) => v.median)), NaN, NaN];
  }
  return [
    geomean(pos.map((v) => v.median))!,
    geomean(pos.map((v) => v.low))!,
    geomean(pos.map((v) => v.high))!,
  ];
}

// The bootstrap behind a ratio is the costly part of a panel: remembered
// per run, so showing or hiding a run doesn't redo the others.
const ratioCache = new WeakMap<Summary, Map<string, Point | undefined>>();

/** Candidate over baseline for one run: per scene ratios, then geomean. */
export function ratioPoint(
  s: Summary,
  key: string,
  scene: string,
  base: string,
  cand: string,
): Point | undefined {
  let cache = ratioCache.get(s);
  if (!cache) {
    cache = new Map();
    ratioCache.set(s, cache);
  }
  const id = `${key}\0${scene}\0${base}\0${cand}`;
  if (cache.has(id)) {
    return cache.get(id);
  }
  const values: Point[] = [];
  for (const c of s.scenes) {
    if (c.config !== cand || (scene !== "*" && cellKey(c) !== scene)) {
      continue;
    }
    const b = s.scenes.find(
      (x) => x.config === base && cellKey(x) === cellKey(c),
    );
    const r =
      b && ratio(b.metrics[key]?.values ?? [], c.metrics[key]?.values ?? []);
    if (r?.value && r.low > 0) {
      values.push([r.value, r.low, r.high]);
    }
  }
  const result: Point | undefined = values.length
    ? [
        geomean(values.map((v) => v[0]))!,
        geomean(values.map((v) => v[1]))!,
        geomean(values.map((v) => v[2]))!,
      ]
    : undefined;
  cache.set(id, result);
  return result;
}

export interface Mark {
  x: number;
  label: string;
  short: string;
}
/**
 * Annotations on one series' runs (oldest first; x is the index here):
 * where a configuration first appears, the render settings change, and the
 * dated notes (`notes`) at the first run on or after their date, on their
 * metrics' charts. A note that names a device (`note.device`) is drawn only
 * on that device's series. Version and hardware changes are `seriesMarks`.
 */
export function annotations(
  runs: Summary[],
  notes: Note[] = [],
  metric?: string,
): Mark[] {
  const marks: Mark[] = [];
  const devices = new Set(runs.map((s) => s.device?.alias ?? s.machine));
  for (const note of notes) {
    if (metric && note.metrics && !note.metrics.includes(metric)) {
      continue;
    }
    if (note.device && !devices.has(note.device)) {
      continue;
    }
    const x = runs.findIndex((s) => s.date >= note.date);
    // Before the first run shown, a note marks nothing on these charts.
    if (x > 0) {
      marks.push({
        x,
        label: `${note.kind}: ${note.text}`,
        short: note.short ?? note.text,
      });
    }
  }
  const seen = new Set<string>();
  const render = (r: Summary) => JSON.stringify(r.render ?? null);
  runs.forEach((s, i) => {
    const fresh = s.configs.filter((c) => !seen.has(c));
    if (i > 0 && fresh.length) {
      marks.push({
        x: i,
        label: `first run of ${fresh.map((c) => engineLabel(c)).join(", ")}`,
        short: fresh.join(", "),
      });
    }
    for (const c of s.configs) {
      seen.add(c);
    }
    if (i > 0 && render(s) !== render(runs[i - 1]!)) {
      marks.push({
        x: i,
        label: "render settings changed",
        short: "render settings",
      });
    }
  });
  return marks;
}

/**
 * Every mark of one series: its annotations, and the version and hardware
 * changes on its line ("browser 142 → 143", "hardware changed (memoryGiB)").
 * `place` turns an index in the series' runs into the chart's x; `named`
 * puts the series' label first, for a chart that draws several series.
 */
export function seriesMarks(
  series: Series<Summary>,
  place: (run: Summary) => number | undefined,
  notes: Note[] = [],
  metric?: string,
  named = false,
): Mark[] {
  const prefix = named ? `${series.label}: ` : "";
  const own = [
    ...annotations(series.runs, notes, metric),
    ...changesIn(series.runs).map((c) => ({
      x: c.index,
      label: c.label,
      short: c.kind === "hardware" ? "hardware" : "version",
    })),
  ];
  return own.flatMap((m) => {
    const x = place(series.runs[m.x]!);
    return x === undefined ? [] : [{ ...m, x, label: `${prefix}${m.label}` }];
  });
}

/**
 * Control band for a line: mean ± 3σ of the earlier points (all but the
 * last), once there are six; flags points outside it and runs of seven
 * on one side of the mean (Western Electric rules 1 and 4).
 */
export function control(points: Array<[number, number | null]>) {
  const ys = points.filter((p): p is [number, number] => p[1] !== null);
  if (ys.length < 6) {
    return undefined;
  }
  const window = ys.slice(0, -1).map((p) => p[1]);
  const m = mean(window);
  const sd = Math.sqrt(mean(window.map((v) => (v - m) ** 2)));
  const flags: number[] = [];
  const reasons: string[] = [];
  for (const [x, y] of ys) {
    if (Math.abs(y - m) > 3 * sd && sd > 0) {
      flags.push(x);
    }
  }
  if (flags.length) {
    reasons.push(
      `${flags.length} ${flags.length === 1 ? "run" : "runs"} outside the control band`,
    );
  }
  let run = 0;
  let side = 0;
  for (const [x, y] of ys) {
    const s = Math.sign(y - m);
    run = s === side ? run + 1 : 1;
    side = s;
    if (run === 7) {
      flags.push(x);
      reasons.push("7 runs in a row on one side of the average");
    }
  }
  return { y0: m - 3 * sd, y1: m + 3 * sd, flags, reasons };
}

/** What every panel of the view shares. */
export interface PanelContext {
  /** The runs shown, oldest first (a point's x is its index here). */
  runs: Summary[];
  /** `deviceKeys` of every run (series.mjs). */
  keys: Map<Summary, string>;
  /** Dated annotations (data.ts `Note`). */
  notes?: Note[];
  /** Every configuration, in series color order. */
  configs: string[];
  base: string;
  cand: string;
  /** The pinned run's name, or "". */
  pin: string;
}

/** The series of the runs a view shows: one per device and configuration family. */
export const seriesIn = (ctx: PanelContext) => seriesOf(ctx.runs, ctx.keys);

export interface PanelSpec {
  key: string;
  /** A scene key, or "*" for the geometric mean over scenes. */
  scene: string;
  headline: boolean;
  /**
   * An absolute panel's series (series.mjs `Series.id`), when the runs shown
   * hold more than one: each has a panel and an axis of its own. Absent when
   * they hold one. A headline panel draws every series on one axis.
   */
  series?: string;
}

/** A panel: its chart and the words the view shows above it. */
export interface Panel {
  spec: PanelSpec;
  /** charts.mjs HTML (its own caption is hidden; the view titles it). */
  html: string;
  /** The runs the chart draws, oldest first (a point's x is its index here). */
  runs: Summary[];
  /** The metric in plain words. */
  title: string;
  /** The scene's title when the panel shows one scene of a split. */
  scene?: string;
  /** The series' label (device, and family) when the view holds several. */
  series?: string;
  unit: string;
  /** Headline panels with one series: the latest run's ratio [value, low, high]. */
  ratio?: Point;
  /** Headline panels with several: each series' latest ratio, never combined. */
  ratios?: Array<{ label: string; ratio: Point }>;
  /** Other panels: the focus configuration and its latest value. */
  focus?: string;
  latest?: string;
  /** Whether a control band is drawn (it needs six runs). */
  band: boolean;
  /** Whether the pinned run is drawn as dashed reference lines. */
  pinned: boolean;
  /** Run-rule alerts on the focus line, in words. */
  alerts: string[];
}

const colorOf = (configs: string[], config: string) =>
  `var(--series-${Math.min(4, configs.indexOf(config) + 1)})`;

/** A value with no more digits than the noise allows. */
export const formatValue = (v: number, unit: string) => {
  const digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  const text = v.toLocaleString(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  });
  return unit ? `${text} ${unit}` : text;
};

/** The last point of a series that has a value. */
const lastOf = <T>(values: Array<T | undefined | null>) => {
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    if (v !== undefined && v !== null) {
      return v;
    }
  }
  return undefined;
};

/** A run as its x name: when, commit and note, and its device when several are drawn. */
const runName = (s: Summary, named: boolean) =>
  `${named ? `${s.device?.alias ?? s.machine ?? s.hardware} · ` : ""}${when(s)} · ${short(s)}${s.note || s.subject ? ` · ${s.note || s.subject}` : ""}`;

/** A panel (chart and words), or undefined when it has no data. */
export function panelOf(
  ctx: PanelContext,
  spec: PanelSpec,
  sceneTitle?: string,
  size = { width: 520, height: 180 },
): Panel | undefined {
  const { key, scene, headline } = spec;
  const info = INFO.get(key);
  if (!info) {
    return undefined;
  }
  const { configs: allConfigs, base, cand } = ctx;
  const [, , unit, scale] = info;
  const title = titleOf(key);
  const label = sceneTitle ? `${title}, ${sceneTitle}` : title;
  const all = seriesIn(ctx);
  const several = all.length > 1;
  if (headline) {
    // Every series on one axis: a ratio has no unit, so they share it.
    const xs = new Map(ctx.runs.map((s, i) => [s, i] as const));
    const lines = all.map((one, i) => {
      const pts = one.runs.map(
        (s) => [s, ratioPoint(s, key, scene, base, cand)] as const,
      );
      return {
        one,
        pts,
        color: several
          ? `var(--series-${(i % 4) + 1})`
          : colorOf(allConfigs, cand),
      };
    });
    if (!lines.some((l) => l.pts.some((p) => p[1]))) {
      return undefined;
    }
    const series = lines.map(({ one, pts, color }) => ({
      label: `${engineLabel(cand)} ÷ ${engineLabel(base)}${several ? ` · ${one.label}` : ""}`,
      color,
      points: pts.flatMap(([s, p]) => [[xs.get(s)!, p ? p[0] : null]]) as Array<
        [number, number | null]
      >,
      band: pts.flatMap(([s, p]) => (p ? [[xs.get(s)!, p[1], p[2]]] : [])),
    }));
    const marks = all
      .flatMap((one) =>
        seriesMarks(one, (r) => xs.get(r), ctx.notes, key, several),
      )
      .sort((a, b) => a.x - b.x);
    const html = lineChart({
      title: `${label}: ${cand} ÷ ${base}`,
      xLabel: "run",
      unit: "×",
      xNames: ctx.runs.map((s) => runName(s, several)),
      series,
      refs: [
        { y: 1, label: "1×" },
        ...budgetsFor(key, cand, scene)
          .filter((b) => b.maxRatio !== undefined)
          .map((b) => ({
            y: b.maxRatio!,
            label: `budget ${b.maxRatio!.toFixed(2)}×`,
            color: "var(--critical)",
            dash: "2 3",
          })),
      ],
      marks,
      yMin: Infinity,
      ...size,
    });
    const latest = lines.map(({ one, pts }) => ({
      label: one.label,
      ratio: lastOf(pts.map((p) => p[1])),
    }));
    return {
      spec,
      html,
      runs: ctx.runs,
      title,
      scene: sceneTitle,
      unit: "×",
      ...(several
        ? {
            ratios: latest.flatMap((l) =>
              l.ratio ? [{ label: l.label, ratio: l.ratio }] : [],
            ),
          }
        : { ratio: latest[0]?.ratio }),
      band: false,
      pinned: false,
      alerts: [],
    };
  }
  // An absolute value has an axis of its own: one series' panel.
  const own = several ? all.find((one) => one.id === spec.series) : all[0];
  if (!own) {
    return undefined;
  }
  const runs = own.runs;
  const xNames = runs.map((s) => runName(s, false));
  const marks = seriesMarks(own, (r) => runs.indexOf(r), ctx.notes, key);
  const pinned = runs.findIndex((s) => s.name === ctx.pin);
  const configs = allConfigs.filter((c) =>
    runs.some((s) => s.scenes.some((x) => x.config === c && x.metrics[key])),
  );
  const series = configs.map((config) => {
    const pts = runs.map((s) => point(s, config, key, scene));
    return {
      label: engineLabel(config),
      color: colorOf(allConfigs, config),
      points: pts.map((p, i) => [i, p ? p[0] / scale : null]) as Array<
        [number, number | null]
      >,
      band: pts.flatMap((p, i) =>
        p && Number.isFinite(p[1]) ? [[i, p[1] / scale, p[2] / scale]] : [],
      ),
      flags: [] as number[],
    };
  });
  if (!series.some((s) => s.points.some((p) => p[1] !== null))) {
    return undefined;
  }
  const focus = series.find((s) => s.label === cand) ?? series[0]!;
  const band = control(focus.points);
  if (band) {
    focus.flags = band.flags;
  }
  const budgetRefs = budgetsFor(key, cand, scene)
    .filter((b) => b.max !== undefined)
    .map((b) => ({
      y: b.max! / scale,
      label: `budget ${formatValue(b.max! / scale, unit)}`,
      color: "var(--critical)",
      dash: "2 3",
    }));
  const refs = [
    ...budgetRefs,
    ...(pinned >= 0
      ? series.flatMap((s) => {
          const y = s.points[pinned]?.[1];
          return y === null || y === undefined
            ? []
            : [{ y, color: s.color, dash: "6 4", label: "" }];
        })
      : []),
  ];
  const html = lineChart({
    title: several ? `${label}, ${own.label}` : label,
    xLabel: "run",
    unit,
    xNames,
    series,
    hbands: band
      ? [
          {
            y0: band.y0,
            y1: band.y1,
            color: focus.color,
            label: `control band of ${focus.label}: mean ± 3σ of the earlier runs`,
          },
        ]
      : [],
    refs,
    marks,
    ...size,
  });
  const latest = lastOf(focus.points.map((p) => p[1]));
  return {
    spec,
    html,
    runs,
    title,
    scene: sceneTitle,
    ...(several ? { series: own.label } : {}),
    unit,
    focus: focus.label,
    latest: latest === undefined ? undefined : formatValue(latest, unit),
    band: !!band,
    pinned: pinned >= 0,
    alerts: band ? [...new Set(band.reasons)] : [],
  };
}

/**
 * A saved view: everything but the run search ("dyno.views" by name).
 * `hardware` is from before devices (a GPU's text) and no longer applies.
 */
export interface SavedView {
  scene?: string;
  split?: boolean;
  base?: string;
  cand?: string;
  pin?: string;
  hardware?: string;
  facets?: Partial<Facets>;
  hideInvalid?: boolean;
  hideUnhealthy?: boolean;
  showSweeps?: boolean;
}
