// Types for stressLane.mjs (the nightly stress lane, and its test).
export const STRESS_SCHEMA: number;

export interface StressOptions {
  seed: number;
  load: number;
  out: string;
  vitest: string[];
}

export function parseArgs(
  argv: readonly string[],
  options?: { cores?: number; random?: () => number },
): StressOptions;

/** The parts of Vitest's JSON report the record reads. */
export interface VitestReport {
  numTotalTests?: number;
  numFailedTests?: number;
  testResults?: Array<{
    name: string;
    status: string;
    message?: string;
    assertionResults?: Array<{
      fullName?: string;
      title?: string;
      status: string;
      failureMessages?: string[];
    }>;
  }>;
}

export interface StressFile {
  file: string;
  status: string;
  failed: Array<{ test: string; message: string }>;
  message?: string;
}

/** What the lane's reporter (stressLaneReporter.mjs) writes. */
export interface StressRun {
  reason: string;
  unhandled: string[];
}

export interface StressRecord {
  schema: number;
  files: number;
  tests: number;
  failed_tests: number;
  failed: StressFile[];
  new_failures: string[];
  quarantine_passed: string[];
  quarantine_failed: string[];
  run?: StressRun;
  [field: string]: unknown;
}

export function recordOf(
  report: VitestReport,
  options: {
    root: string;
    quarantined: readonly string[];
    [run: string]: unknown;
  },
): StressRecord;

export function exitOf(record: StressRecord, vitestExit: number): 0 | 1;

/** Whether `dyno status --json`'s answer lets heavy work start. */
export function dynoLets(answer: unknown): boolean;
