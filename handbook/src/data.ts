import generated from "../generated/data.json";

/** handbook/generated/data.json, written by scripts/handbookData.mjs. */
export interface SurfaceName {
  name: string;
  kind: string;
  tier: string;
}
export interface SurfaceEntry {
  entry: string;
  total: number;
  kinds: Record<string, number>;
  names: SurfaceName[];
}
export interface LayerEdge {
  from: string;
  to: string;
  value: number;
  typeOnly: number;
  dynamic: number;
}
export interface Chunk {
  name: string;
  kb: number;
}
export interface LibraryEntry {
  entry: string;
  ownKb: number;
  loadKb: number;
  loadGzipKb: number;
  sharedChunks: number;
  lazyKb: number;
  lazy: Chunk[];
}
export interface SuiteSummary {
  runs: number;
  lastDate: string;
  /** The latest run's ID: its file's name in bench/results, without `.json`. */
  lastRun: string;
  rows: number;
  pass: number;
  fail: number;
}
export type BenchRow = Record<string, string | number>;
export interface AdapterResults {
  adapter: string;
  runs: number;
  firstDate: string;
  lastDate: string;
  suites: Record<string, SuiteSummary>;
  baseline: BenchRow[];
  alloc: BenchRow[];
  instances: BenchRow[];
  hitch: BenchRow[];
  /** The latest selection parity run against 1.x, when there is one. */
  selection?: {
    lastDate: string;
    /** The run's ID, as `SuiteSummary.lastRun`. */
    lastRun: string;
    comparisons: number;
    tilesets: number;
    exact: number;
    worst: number;
  };
}
export interface ProjectState {
  id: string;
  title: string;
  total: number;
  done: number;
  inProgress: number;
  planned: number;
  proposed: number;
  /** Built, Mostly built, First slices built, In progress or Planned. */
  state: string;
}
export interface PinnedRun {
  id: string;
  /** The run's day, "2026-11-23"; null when its summary isn't in the store. */
  date: string | null;
  /** The day it was pinned. */
  pinned: string | null;
  baseline: string | null;
  candidate: string | null;
  valid: number;
  invalid: number;
  /** The verdict in words, never the measured values. */
  verdict: string;
}
export interface TabHeader {
  status: "current" | "sketch" | "stub";
  /** The day the tab was last read against the code and the tracker. */
  checked: string;
  /** The day the tab's files changed only to follow a move of the code. */
  pathsMoved: string | null;
  /** What kind of source the tab's measured numbers have, when no run ID. */
  figures: "spikes" | "observations" | null;
  /** The day a file of the tab last changed, when that is after `checked`. */
  drift: string | null;
}
export interface HandbookData {
  projects: Record<string, ProjectState>;
  pinnedRuns: PinnedRun[];
  tabs: Record<string, TabHeader>;
  meta: {
    generatedAt: string;
    commit: string;
    commitDate: string;
    dirty: boolean;
    version: string;
  };
  oneX: { version: string; total: number; names: string[] };
  surface: {
    total: number;
    tiers: Record<string, number>;
    entries: SurfaceEntry[];
  };
  layers: {
    layers: { id: string; files: number; lines: number }[];
    allowed: Record<string, string[]>;
    internalEntries: string[];
    edges: LayerEdge[];
    dynamicImports: { from: string; to: string }[];
    core: {
      tiers: {
        id: string;
        files: number;
        lines: number;
        folders: { folder: string; files: number; lines: number }[];
      }[];
      edges: { from: string; to: string; value: number; typeOnly: number }[];
      wholes: string[];
      exceptions: number;
    };
  };
  bundles: {
    globeOnly: {
      main: { kb: number; gzipKb: number };
      eager: Chunk[];
      lazy: Chunk[];
      clean: boolean;
    };
    library: {
      entries: LibraryEntry[];
      assets: Chunk[];
      combinations: { id: string; loadKb: number; loadGzipKb: number }[];
    };
  };
  runtime: {
    what: string;
    files: { name: string; kb: number | null; gzipKb?: number }[];
  }[];
  pipeline: {
    passes: {
      name: string;
      reads: string[];
      writes: string[];
      sideEffect: boolean;
    }[];
    textures: {
      name: string;
      imported: boolean;
      format?: string;
      multisampled: boolean;
    }[];
    figures: {
      drawRecordBytes: number;
      transformBytes: number;
      instanceBytes: number;
      drawItemBytes: number;
      materialBytes: number;
      anchorEyeBytes: number;
      viewBytes: number;
      indirectBytes: number;
      maxAnchors: number;
      shadowCascades: number;
      shadowSize: number;
      clusters: number[];
      sampleCount: number;
    };
  };
  bench: {
    runs: number;
    adapters: AdapterResults[];
    baselines: { name: string; date: string | null; note: string | null }[];
  };
  counts: { testFiles: number; slangFiles: number; examples: number };
  catalog: {
    scenes: number;
    scenarios: { id: string; title: string }[];
    tiers: { id: string; title: string; scenarios: number; reps: number }[];
    setups: Record<string, unknown>[];
    render: Record<string, unknown>;
    example: Record<string, unknown>;
    exampleScenario: Record<string, unknown>;
  };
  history: {
    commits: number;
    withAgent: number;
    firstDate: string;
    lastDate: string;
  };
}

export const data = generated as unknown as HandbookData;

/** Formats KB as KB or MB, with one decimal. */
export const size = (kb: number | null | undefined): string => {
  if (kb === null || kb === undefined) {
    return "not on this machine";
  }
  return kb >= 1024
    ? `${(kb / 1024).toFixed(1)} MB`
    : `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
};

const longDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
/** "8 Nov 2026". */
export const day = (iso: string): string => longDate.format(new Date(iso));

export const count = (n: number): string => n.toLocaleString("en-US");

/** The library entry of a layer ("core", "frames", ...). */
export const libraryEntry = (id: string): LibraryEntry | undefined =>
  data.bundles.library.entries.find((e) => e.entry === id);

/** The reference machine's results: the RTX adapter, when there are any. */
export const referenceAdapter = (): AdapterResults | undefined =>
  data.bench.adapters.find((a) => /rtx/i.test(a.adapter));
