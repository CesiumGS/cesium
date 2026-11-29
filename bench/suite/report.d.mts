// Types for report.mjs (shared by the CLI and the results page).
export const METRICS: Array<[string, string, string, number]>;
export const CONDITION_METRICS: Array<[string, string, string, number]>;
export function renderReport(
  results: unknown,
  options?: { budgets?: unknown[] },
): string;
export function summarizeRun(results: unknown): unknown;
/** The report's busy-machine banner (CS-1410); empty without the words. */
export function busyMachineSummary(text: string | undefined): string;
export function skippedSummary(
  skipped?: Array<{
    scene: string;
    sceneTitle: string;
    scenario: string;
    reason: string;
  }>,
): string;
export function runPurpose(results: unknown): "baseline" | "dev";
export const DEV_FAMILIES: Array<[string, string, string, number]>;
export function metricRow(
  key: string,
): [string, string, string, number] | undefined;
export function metricValue(
  metrics: Record<string, unknown>,
  key: string,
): number | undefined;
export function isHeadlineGroup(group: string | undefined): boolean;
/** A summary without its group D cells; undefined when it is only group D's. */
export function headlineSummary<
  T extends {
    groups?: string[];
    scenes: Array<{ scene: string; group?: string }>;
  },
>(summary: T): T | undefined;
