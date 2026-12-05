// Types for typecheck.mjs (the per-package type check, and its test).
export interface PackageNode {
  name: string;
  dir: string;
  dependencies: string[];
}

export type Check =
  | { kind: "package"; name: string; dir: string; why: string }
  | { kind: "project"; name: string; project: string; why: string }
  | {
      kind: "files";
      name: string;
      files: string[];
      declarations: string[];
      why: string;
    };

export interface TypecheckPlan {
  checks: Check[];
  skipped: string[];
  all: string[];
}

export const CONFIG_DIR: string;
export const NODE_TYPES_SHIM: string;
export function shimPath(root: string): string;
export const USAGE: string;

export function readPackages(
  root: string,
  io?: {
    list?: (dir: string) => string[];
    read?: (path: string) => string;
  },
): PackageNode[];

/** `names` and the packages that depend on one of them, each with what it was reached through. */
export function withDependents(
  packages: readonly PackageNode[],
  names: readonly string[],
): Map<string, string | null>;

export function planOf(input: {
  changed: readonly string[];
  packages: readonly PackageNode[];
  rootInclude: readonly string[];
  exists?: (file: string) => boolean;
}): TypecheckPlan;

export interface LibEnv {
  packages: readonly PackageNode[];
  /** A package directory's effective `lib`, or undefined when it sets none. */
  libOf: (dir: string) => string[] | undefined;
}

export function effectiveLib(
  file: string,
  io: {
    readJson: (path: string) => any;
    resolveExtends?: (name: string, fromDir: string) => string | undefined;
  },
): string[] | undefined;

export function tsLibOf(root: string): LibEnv["libOf"];

export function configFor(
  check: Check,
  root: string,
  env?: LibEnv,
): Record<string, unknown>;

export function commandFor(
  check: Check,
  root: string,
  env?: LibEnv,
): { project: string; config: Record<string, unknown> | null };

export function describe(plan: TypecheckPlan): string;

export function runChecks(
  plan: TypecheckPlan,
  root: string,
  io?: {
    run?: (root: string, project: string) => Promise<number>;
    log?: (line: string) => void;
    env?: LibEnv;
  },
): Promise<number>;

export function main(
  argv?: readonly string[],
  io?: { root?: string },
): Promise<number>;
