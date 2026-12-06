/** A Dyno page's cold start (coldStart.mjs, CS-706). */
export const COLD_START_GOAL_MS: number;
export const COLD_START_BUDGET_MS: number;
export const COLD_START_METRICS: Array<[string, string, string]>;

export interface ColdStartResource {
  name: string;
  startTime: number;
  responseEnd: number;
}
export interface ColdStartPhase {
  name: "modules" | "device" | "engine setup" | "content" | "first frame";
  from: number;
  to: number;
  ms: number;
}
export interface ColdStartMetrics {
  firstFrameMs?: number;
  modulesMs?: number;
  adapterMs?: number;
  deviceMs?: number;
  engineMs?: number;
  contentMs?: number;
  frameDataMs?: number;
  moduleRequests: number;
  requests: number;
  duplicateFetches: number;
  devices: number;
  shaderModules?: number;
  pipelines?: number;
}
/**
 * The port the command's own server listens on: `--port`, else the first
 * free port from 5200 to 5299 (`pair`: with the next one free too).
 */
export function coldStartPort(
  opts: { port?: string | number | boolean },
  deps?: {
    pair?: boolean;
    free?: (port: number) => Promise<boolean>;
    log?: (line: string) => void;
  },
): Promise<number>;
export function pageHooks(): void;
export function analyzeColdStart(load: {
  marks: Record<string, number>;
  resources: ColdStartResource[];
  devices: number;
  shaderModules?: number;
  pipelines?: number;
}): {
  metrics: ColdStartMetrics;
  phases: ColdStartPhase[];
  /** The reference data's span, first request to last answer. */
  frameData?: { from?: number; to?: number };
  frameDataRequests: Array<{ path: string; startMs?: number; endMs?: number }>;
  duplicates: Array<{ path: string; count: number }>;
  firstModuleMs?: number;
};
export interface PreemptibleProcess {
  pid: number;
  name: string;
  cores: number;
}
/** A load's quiet check (CS-1742): CPU share without the preemptible daemons. */
export interface QuietReading {
  waitedMs: number;
  cpuPercent: number;
  cpuPercentAll: number;
  preemptibleCores: number;
  preemptible: PreemptibleProcess[];
  quiet: boolean;
}
export function shareWithoutPreemptible(
  raw: number,
  split?: { preemptibleCores?: number; preemptible?: PreemptibleProcess[] },
  cores?: number,
): {
  percent: number;
  preemptibleCores: number;
  preemptible: PreemptibleProcess[];
};
export function preemptibleText(preemptible?: PreemptibleProcess[]): string;
export function busyReason(
  background: Pick<QuietReading, "cpuPercent" | "waitedMs" | "preemptible">,
): string;
export function quietMachine(
  maxPercent: number,
  maxMs?: number,
  deps?: {
    times?: () => { busy: number; all: number };
    split?: () => unknown;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    cores?: number;
  },
): Promise<QuietReading>;
export function median(values: Array<number | undefined>): number | undefined;
export function overBudget(
  results: {
    runs: Array<{
      config: string;
      scenario: string;
      metrics: { firstFrameMs?: number };
      background?: { quiet?: boolean };
    }>;
  },
  budgetMs: number,
): Array<{ config: string; firstFrameMs?: number; cantTell?: boolean }>;
export function budgetCheck(
  results: Parameters<typeof overBudget>[0],
  budgetMs: number,
  bars: import("./busyMachine.mjs").QuietBarRecords | undefined,
): {
  mode: "stop" | "warn";
  over: ReturnType<typeof overBudget>;
  lines: string[];
  exitCode: 0 | 1;
};
export function measureColdStart(
  opts: Record<string, unknown>,
  context: { root: string; log: (line: string) => void },
): Promise<{
  runs: unknown[];
  configs: Array<{ id: string; commit: string; subject: string; date: string }>;
  browser: string;
  headless: boolean;
}>;

/** Main-thread time categories, in the order reports list them. */
export const CPU_CATEGORIES: readonly string[];
export function cpuCategory(
  stack: ReadonlyArray<{ functionName: string; url: string }>,
): string;
export function cpuByCategory(
  profile: {
    nodes: Array<{
      id: number;
      callFrame: { functionName: string; url: string };
      children?: number[];
    }>;
    startTime: number;
    samples: number[];
    timeDeltas: number[];
  },
  startUs: number,
  endMs: number,
): Record<string, number>;

/** Time to first pixel (coldStart.mjs, firstPixel.mjs, CS-1702). */
export const FIRST_PIXEL_ROUTES: readonly string[];
export const FIRST_PIXEL_METRICS: Array<[string, string, string]>;
export function routeScene(route: string): string;
export function firstPixelUrl(base: string, route: string): string;
export function measureFirstPixel(
  opts: Record<string, unknown>,
  context: {
    root: string;
    log: (line: string) => void;
    ion?: unknown;
    allowRemote?: boolean;
    deps?: {
      chromium?: unknown;
      coldLoad?: (...args: any[]) => Promise<any>;
      open?: (kind: string) => Promise<{ base: string; close(): Promise<void> }>;
      quiet?: (percent: number) => Promise<any>;
    };
  },
): Promise<{
  runs: any[];
  problems: string[];
  configs: Array<{ id: string; commit: string; subject: string; date: string }>;
  browser: string;
  headless: boolean;
  cpuProfile: boolean;
  routes: string[];
  served: string[];
  warm: boolean;
}>;
