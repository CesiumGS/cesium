// Types for affectedTests.mjs (the affected-tests gate, and its test).
export const HEAVY_ABOVE: number;
export const WORKERS: number;
export const PROJECTS: readonly string[];
export const INSTALL_TRIGGERS: ReadonlyArray<{ glob: string; why: string }>;
export const DATA_PATHS: readonly string[];
export const NON_RENDERING: readonly string[];
export const LAB_ADVICE: ReadonlyArray<{
  paths: readonly string[];
  suites: readonly string[];
}>;

/**
 * Whether `file`, from the root, fits `glob` (`*`, `?`, `**`, `{a,b}`; a
 * trailing `/**` takes the folder itself too).
 */
export function fitsGlob(file: string, glob: string): boolean;

export class UsageError extends Error {}

export interface GateOptions {
  base: string | undefined;
  files: string[] | undefined;
  plan: boolean;
  json: boolean;
  heavyAbove: number;
  maxWorkers: number;
  vitest: string[];
}

export function parseArgs(argv: readonly string[]): GateOptions;

/** `files` and the relative modules they import, from the root. */
export function closureUnder(
  root: string,
  files: readonly string[],
  read?: (path: string) => string | undefined,
): string[];

/** The setup files of Vitest's projects, from the root. */
export function setupPathsOf(
  configs: ReadonlyArray<{ setupFiles?: unknown; globalSetup?: unknown }>,
  inside: (file: string) => string | undefined,
): string[];

export interface GateDeps {
  run?: (command: string, args: string[]) => Promise<number>;
  graph?: () => Promise<{
    triggers: readonly Trigger[];
    related: (files: readonly string[]) => Promise<readonly string[]>;
    close: () => Promise<void>;
  }>;
  wait?: () => Promise<void>;
  nice?: () => void;
}

/** The gate: resolves to the exit code. */
export function main(argv?: readonly string[], deps?: GateDeps): Promise<number>;

export function checkFiles(root: string, files: readonly string[]): void;
export function mainBranch(root: string): string;
export function commitChanges(root: string, base: string): string[];

/** A change that runs the whole suite: a file, or a glob. */
export type Trigger =
  | { file: string; why: string; glob?: undefined }
  | { glob: string; why: string; file?: undefined };

export function fullSuiteTrigger(
  changed: readonly string[],
  triggers: readonly Trigger[],
): { file: string; why: string } | null;

/** What a commit's gate runs, and why. */
export interface Plan {
  changed: string[];
  /** True when nothing changed: the scans run alone. */
  empty: boolean;
  /** The change that runs the whole suite, or null. */
  full: { file: string; why: string } | null;
  files: Array<{ file: string; why: string[] }>;
  heavy: boolean;
  /**
   * Whether the whole `npm run test:data` follows, and the changes (under
   * frames, time, crs or test/data) that call for it.
   */
  data: { run: boolean; because: string[] };
  lab: Array<{ suite: string; because: string[] }>;
}

export function planOf(options: {
  changed: readonly string[];
  related: (files: readonly string[]) => Promise<readonly string[]>;
  triggers?: readonly Trigger[];
  scans?: ReadonlyArray<{ file: string; why: string }>;
  inputs?: ReadonlyArray<{ file: string; why: string; inputs: readonly string[] }>;
  quarantined?: readonly string[];
  heavyAbove?: number;
}): Promise<Plan>;

export function labAdviceOf(
  changed: readonly string[],
): Array<{ suite: string; because: string[] }>;

export function mergeInputs(
  hand: ReadonlyArray<{ file: string; why: string; inputs: readonly string[] }>,
  found: ReadonlyArray<{ file: string; why: string; inputs: readonly string[] }>,
  scans?: ReadonlyArray<{ file: string; why: string }>,
): Array<{ file: string; why: string; inputs: readonly string[] }>;

export function vitestGraph(root: string): Promise<{
  triggers: Trigger[];
  related: (files: readonly string[]) => Promise<string[]>;
  close: () => Promise<void>;
}>;

export function describePlan(plan: Plan, options?: { heavyAbove?: number }): string;
