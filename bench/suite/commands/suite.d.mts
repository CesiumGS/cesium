// Types for suite.mjs (`dyno suite …`), for its tests.
export function options(args: string[]): Record<string, unknown>;
export class SuiteUsage extends Error {}
export class SuiteRefusal extends Error {}
export const SUITE_COMMANDS: string[];
export function main(
  argv: string[],
  options?: { as?: string[] },
): Promise<Record<string, unknown>>;

/** The run's ion token, its share keys and its redactor (headlessToken.mjs). */
export interface RunIon {
  token: string | undefined;
  /** The share keys seeded into each page, by env name (CS-359). */
  keys?: Record<string, string>;
  redact: (text: string) => string;
}

/** A run's record from one page: metrics, hosts, filmstrip and waterfall. */
export interface PageRun {
  metrics: Record<string, unknown> & { status: string; message?: string };
  hosts?: Record<string, number>;
  shots?: Array<{ moment: string; png: Buffer }>;
  waterfall?: unknown[][];
}

/** One measured page load (a Playwright Browser; a run spec). */
export function runOne(
  browser: unknown,
  base: string,
  spec: Record<string, unknown>,
  results: { environment: Record<string, unknown> },
  ion?: RunIon,
): Promise<PageRun>;

/** The motion again, frames in flight and settled. */
export function runMotion(
  browser: unknown,
  base: string,
  spec: Record<string, unknown>,
  ion?: RunIon,
): Promise<{ status: string; message?: string; frames: unknown[] }>;

/** A run's record, summary and report at `file`, each redacted first. */
export function writeRunFiles(
  file: string,
  results: Record<string, unknown>,
  redact?: (text: string) => string,
): void;
