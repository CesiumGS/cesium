// Types for frozen.mjs (the tests).
import type { PreviewServer } from "vite";
export function freezeTree(cwd: string): {
  repo: string;
  sha: string;
  dirty: boolean;
};
export function checkoutFrozen(repo: string, sha: string): string;
export function emptyCesium(): string;
export function serveBuild(
  root: string,
  sha: string,
  options: {
    directories: Record<string, string>;
    port: number;
    log?: (line: string) => void;
    /** The run's token: a build that holds it, in any form, is removed. */
    secrets?: Array<string | undefined>;
    /** The run's share keys, by env name: the same check (CS-359). */
    keys?: Record<string, string | undefined>;
  },
): Promise<PreviewServer>;
export const BUILD_SECRETS: string[];
export function checkBuildForTokens(
  outDir: string,
  tokens: Array<string | undefined>,
  keys?: Record<string, string | undefined>,
): void;
export function buildBench(
  vite: typeof import("vite"),
  root: string,
  sha: string,
  log?: (line: string) => void,
  options?: {
    secrets?: Array<string | undefined>;
    keys?: Record<string, string | undefined>;
  },
): Promise<Record<string, unknown>>;
