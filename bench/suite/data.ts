import { METRICS, runPurpose, summarizeRun } from "./report.mjs";
import { currentGpuTimerSummary } from "./gpuTimer.mjs";
import publicCatalog from "./catalog/public.json";
import methodNotes from "./annotations.json";
import type {
  Budget,
  Dataset,
  EngineConfig,
  RunIdentity,
  Scene,
  StudyRow,
  StudyView,
} from "./schema.ts";

/**
 * Dyno's data (docs/design/benchmark-suite.md, "Interfaces: agents, scripts and people", docs/design/benchmark-analysis-and-experience.md): the results directory through the dev
 * server, compact run summaries (from `*.summary.json` when present, else
 * summarized here), full results on demand, and small helpers every view
 * shares. Loaded once per page.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- results are JSON */
export type Json = any;

export interface Cell {
  scene: string;
  scenario?: string;
  title: string;
  config: string;
  warnings?: number;
  /** The GPU timer its gpuP50 is from (gpuTimer.mjs); absent: none, or 1. */
  gpuTimer?: number;
  /** How its runs' motion started (gpuTimer.mjs `MOTION_START`); absent: behind queued frames. */
  motionStart?: number;
  metrics: Record<
    string,
    { median: number; low: number; high: number; values: number[] }
  >;
}

export interface Summary extends Partial<
  Omit<RunIdentity, "device" | "configuration" | "state">
> {
  /**
   * The device's alias, class, ID and hardware key (never its hardware
   * itself); CS-733. `hardwareChanged` names the fields that differ from
   * enrollment, when they do.
   */
  device?: {
    id?: string;
    alias: string;
    class: string;
    hardwareKey?: string;
    hardwareChanged?: string[];
  };
  /** The configuration's keys, and the power source before the run. */
  configKey?: string;
  seriesKey?: string;
  /** What Trends marks as a version change and facets by (CS-738). */
  configuration?: {
    os?: string;
    browser?: string;
    browserMode?: string;
    browserArgs?: string[];
    gpuDriver?: string;
    powerPlan?: string;
  };
  power?: "ac" | "battery";
  /** The state before the run: the timing health bar reads it (CS-738). */
  state?: {
    power?: "ac" | "battery";
    battery?: number;
    loadAverage?: number[];
    thermal?: string;
  };
  /** The results file's name (`<id>.json`). */
  name: string;
  /** What the run was for; runs from before identity read as baselines. */
  purpose: NonNullable<RunIdentity["purpose"]>;
  date: string;
  commit: string;
  subject?: string;
  branch?: string;
  dirty: boolean;
  note?: string;
  tags: string[];
  hardware: string;
  cpu?: string;
  browser?: string;
  configs: string[];
  repetitions: number;
  baseline?: string;
  candidate?: string;
  validity?: { valid: number; warning: number; invalid: number };
  /** The quiet bars the run ran under, each with its source (CS-1410). */
  quietBars?: Record<
    string,
    { value: number | null; default: number; source: string; loosened: boolean }
  >;
  /** "measured on a busy machine: …", when any quiet bar was above its default. */
  busyMachine?: string;
  render?: unknown;
  sweep?: unknown;
  /** Scenarios the catalog skipped in the run, with the reason (CS-1174). */
  skipped?: {
    scene: string;
    sceneTitle: string;
    scenario: string;
    reason: string;
  }[];
  scenes: Cell[];
}

export const catalog = publicCatalog as unknown as {
  datasets: Dataset[];
  scenes: Scene[];
  /** Engine settings ("1.x", "2.0", "2.0+stepwise"; engines.mjs). */
  setups: EngineConfig[];
  /** What runs measure by default, and the baseline and candidate. */
  engines: { default: string[]; baseline: string; candidate: string };
  budgets?: Budget[];
};

/** A scene and scenario as one key ("cold-orbit" is the default). */
export const cellKey = (c: Cell) =>
  c.scenario && c.scenario !== "cold-orbit"
    ? `${c.scene}|${c.scenario}`
    : c.scene;
export const cellTitle = (c: Cell) =>
  c.scenario && c.scenario !== "cold-orbit"
    ? `${c.title} · ${c.scenario}`
    : c.title;

/** Per-viewer conveniences in localStorage (never shared state). */
export const store = {
  get(key: string, fallback: Json) {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: Json) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage unavailable: the choice lasts for this page only.
    }
  },
};

export interface RunIndex {
  /** Where the results are read from (shown to the viewer). */
  directory: string;
  runs: string[];
  summaries: string[];
  /** The working tree's branch (names its engines: "2.0@<branch>"). */
  branch?: string;
}

/**
 * A dated note drawn on trend charts: changes to the method (the
 * repository's annotations.json) and to machines or data (the results
 * directory's, `dyno suite annotate`).
 */
export interface Note {
  date: string;
  kind: "method" | "machine" | "data" | "note";
  text: string;
  short?: string;
  /** Only on these metrics' charts; every chart when absent. */
  metrics?: string[];
  /**
   * Only on this device's series, by alias (a note about one machine);
   * every series when absent.
   */
  device?: string;
}

export interface Runs {
  index: RunIndex;
  /** Every run's summary, oldest first. */
  summaries: Summary[];
  /** Annotations, oldest first. */
  notes: Note[];
}

const fullCache = new Map<string, Promise<Json>>();
/** A run's full results file (cached). */
export function full(name: string): Promise<Json> {
  if (!fullCache.has(name)) {
    fullCache.set(
      name,
      fetch(`/bench-results/${name}`).then((r) => {
        if (!r.ok) {
          throw new Error(`${name}: ${r.status}`);
        }
        return r.json();
      }),
    );
  }
  return fullCache.get(name)!;
}

let runs: Promise<Runs> | undefined;
/**
 * The results directory's runs, loaded once per page (the runs layout
 * route's loader; `useRuns()` reads it in views).
 */
export function loadRuns(): Promise<Runs> {
  runs ??= (async () => {
    const index = (await (
      await fetch("/bench-results/index.json")
    ).json()) as RunIndex;
    const summaries = (
      await Promise.all(
        index.runs.map(async (name) => {
          const summaryName = name.replace(/\.json$/, ".summary.json");
          try {
            const s = index.summaries.includes(summaryName)
              ? await (await fetch(`/bench-results/${summaryName}`)).json()
              : summarizeRun(await full(name));
            // A summary stored before timer versions has no GPU time.
            return {
              ...currentGpuTimerSummary(s),
              name,
              // Runs written before identity (CS-390) are the history.
              purpose: runPurpose(s),
              id: s.id ?? name.replace(/\.json$/, ""),
            } as Summary;
          } catch {
            return undefined;
          }
        }),
      )
    )
      .filter((s): s is Summary => !!s)
      .sort((a, b) => a.date.localeCompare(b.date));
    const local = await fetch("/bench-results/annotations.json")
      .then((r) => (r.ok ? r.json() : { annotations: [] }))
      .catch(() => ({ annotations: [] }));
    const notes = [
      ...(methodNotes.annotations as Note[]),
      ...((local.annotations ?? []) as Note[]),
    ].sort((a, b) => a.date.localeCompare(b.date));
    return { index, summaries, notes };
  })();
  return runs;
}

/** The commit, with * when the working tree had changes. */
export const short = (s: Summary) =>
  `${s.commit.slice(0, 7)}${s.dirty ? "*" : ""}`;
export const when = (s: Summary) =>
  new Date(s.date).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
/** A run as one line for pickers. */
export const runLabel = (s: Summary) =>
  `${when(s)} · ${short(s)}${s.note ? ` · ${s.note}` : ""}${s.sweep ? " (sweep)" : ""}`;
export const metricInfo = (key: string) => METRICS.find((m) => m[0] === key)!;
export const geomean = (values: number[]) =>
  values.length
    ? Math.exp(values.reduce((a, v) => a + Math.log(v), 0) / values.length)
    : undefined;

/** A scene key's title from any run that measured it. */
export function titleOf(summaries: Summary[], key: string): string {
  for (const s of summaries) {
    const c = s.scenes.find((x) => cellKey(x) === key);
    if (c) {
      return cellTitle(c);
    }
  }
  return key;
}

/**
 * The studies (bench/suite/studiesEndpoint.mjs): this worktree's, and with
 * `allBranches` those only on other local branches, read-only.
 */
export async function loadStudies(allBranches = false): Promise<StudyRow[]> {
  const r = await fetch(
    `/bench-results/studies/index.json${allBranches ? "?all=1" : ""}`,
  );
  if (!r.ok) {
    throw new Error(`studies: ${r.status}`);
  }
  return ((await r.json()) as { studies: StudyRow[] }).studies;
}

/** One study, its evidence and its verdict so far. */
export async function loadStudy(
  id: string,
  branch?: string,
): Promise<StudyView> {
  const query = branch ? `?branch=${encodeURIComponent(branch)}` : "";
  const r = await fetch(
    `/bench-results/studies/${encodeURIComponent(id)}${query}`,
  );
  if (!r.ok) {
    throw new Error(`study ${id}: ${r.status}`);
  }
  return (await r.json()) as StudyView;
}
