import type { SkyPackManifest } from "../packages/core/src/atmosphere/skyPack.ts";
export const NO_SKY_FLAG: "--no-sky";
export const SETUP_PACK_NAME: "default";
export function skyDisabled(argv: readonly string[]): boolean;
export type SkyStep =
  | { state: "skipped" | "current" | "built" }
  | {
      state: "failed";
      step: "fetch" | "build";
      warning: string;
    };
export function ensureSkyPack(options?: {
  argv?: readonly string[];
  store?: string;
  recipe?: string;
  fetchSources?: (
    recipe: string,
    store: string,
    log: (line: string) => void,
  ) => Promise<Record<string, string>>;
  buildPack?: (options: {
    outDir: string;
    files: Record<string, string>;
    recipe?: string;
    backgroundSize?: number;
    log?: (line: string) => void;
  }) => SkyPackManifest | object;
  insideWorktree?: (path: string) => boolean;
  log?: (line: string) => void;
}): Promise<SkyStep>;
export function setupSummary(sky: SkyStep): string;
