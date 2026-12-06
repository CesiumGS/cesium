// Types for labVerdict.mjs (only what the tests read).
export interface RowVerdict {
  key: string;
  pass: boolean | "skipped";
  reasons: string[];
}
export interface SuiteVerdict {
  pass: boolean;
  rows: number;
  failed: number;
  skipped: number;
  reasons: string[];
  baseline: {
    file: string;
    date: string | null;
    commit: string | null;
    dirty: boolean | null;
  } | null;
  verdicts: RowVerdict[];
}
export interface Baseline {
  file: string;
  date?: string;
  commit?: string | null;
  dirty?: boolean | null;
  rows: unknown[];
}
export const PARITY_SPECS: Record<string, unknown>;
export const PARITY_SUITES: string[];
export const DEVICE_LOST: RegExp;
export function suiteRows(name: string, result: unknown): unknown[] | undefined;
export function classIsKnown(cls: string): boolean;
export function classesWithBaselines(
  dir: string,
  suite: string,
  own: string,
): string[];
export function readPath(row: unknown, path: string): unknown;
export function rendererClass(
  adapter?: { vendor?: string; architecture?: string } | null,
): string;
export function suiteVerdict(
  name: string,
  rows: unknown,
  options?: { baseline?: Baseline | null; problem?: string | null },
): SuiteVerdict;
export function findBaseline(
  dir: string,
  suite: string,
  rendererClassName: string,
  options?: { exclude?: string[] },
): Baseline | null;
export function runVerdicts(
  results: Record<string, unknown>,
  options?: {
    adapter?: { vendor?: string; architecture?: string } | null;
    dir?: string;
    problems?: Record<string, string>;
    exclude?: string[];
  },
): {
  exitCode: number;
  lines: string[];
  verdicts: Record<string, SuiteVerdict>;
};
