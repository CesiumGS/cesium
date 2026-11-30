/** A test suite's wall time (testSuite.mjs, CS-1494). */
export const TEST_PROJECTS: string[];
export const TEST_TARGETS: string[];
export const TEST_SUITE_METRICS: string[];
export function targetScene(target: string): {
  scene: string;
  sceneTitle: string;
};
export function parseTargets(text: unknown): string[];
export interface VitestCommand {
  file: string;
  args: string[];
}
export function vitestCommand(options: {
  target: string;
  workers: number;
  nice: number;
  outputFile: string;
}): VitestCommand;
export interface VitestAnalysis {
  files: number;
  tests: number;
  failed: number;
  failedFiles: string[];
  slowest: Array<{ file: string; ms: number; failed: boolean }>;
}
export function analyzeVitestReport(
  text: string,
  options?: { slowest?: number },
): VitestAnalysis | undefined;
export interface VitestRun {
  code: number;
  wallMs: number;
  report: string | undefined;
  /** Killed past its time limit: no report was read. */
  timedOut?: boolean;
}
export const REPETITION_TIMEOUT_MS: number;
export function whileLocked<T>(
  lock: { release(): void },
  body: () => Promise<T> | T,
): Promise<T>;
export function parseCommits(text: unknown): string[];
export function buildCommand(options: { nice: number }): VitestCommand;
export function refuseTaken(
  configs: readonly { id: string; rev: string }[],
  config: { id: string; rev: string },
): void;
export const BUILD_TIMEOUT_MS: number;
export function outputTail(text: unknown, lines?: number): string;
export function addConfig<T extends { id: string; rev: string }>(
  configs: T[],
  config: T,
): T[];
export function runVitest(options: {
  command: VitestCommand;
  cwd: string;
  outputFile: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): Promise<VitestRun>;
export function repetitionValidity(options: {
  code: number;
  analysis: VitestAnalysis | undefined;
  failedBefore?: number;
  timedOut?: boolean;
  timeoutMs?: number;
}): { verdict: "valid" | "warning" | "invalid"; reasons: string[] };
export interface TestSuiteRun {
  scene: string;
  sceneTitle: string;
  scenario: string;
  config: string;
  rep: number;
  motionSeconds: number;
  metrics: {
    status: "ok" | "failed";
    suiteMs?: number;
    testFiles?: number;
    testCount?: number;
    testsFailed?: number;
  };
  validity: { verdict: "valid" | "warning" | "invalid"; reasons: string[] };
  tests: {
    target: string;
    workers: number;
    nice: number;
    exitCode: number;
    slowest?: VitestAnalysis["slowest"];
    failedFiles?: string[];
  };
}
export function measureTestSuite(options: {
  configs: Array<{ id: string; root: string }>;
  targets: string[];
  reps: number;
  workers: number;
  nice: number;
  log?: (line: string) => void;
  run?: (options: {
    command: VitestCommand;
    cwd: string;
    outputFile: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
  }) => Promise<VitestRun>;
  workDir?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): Promise<TestSuiteRun[]>;
