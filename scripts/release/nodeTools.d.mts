export interface Command {
  file: string;
  args: string[];
  /** Extra spawn options: `{ shell: true }` only for pnpm on Windows, with fixed arguments. */
  options?: { shell?: boolean };
}
export function npmScript(options?: {
  node?: string;
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  exists?: (path: string) => boolean;
}): string | undefined;
export function npmCommand(
  args: string[],
  options?: {
    node?: string;
    env?: Record<string, string | undefined>;
    platform?: NodeJS.Platform;
    exists?: (path: string) => boolean;
  },
): Command;
export function binCommand(
  root: string,
  packageName: string,
  binName: string,
  args: string[],
  node?: string,
): Command;

/** What a test injects: the builders' options, and `exec` in place of execFileSync. */
export interface Tools {
  node?: string;
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  exists?: (path: string) => boolean;
  exec?: (file: string, args: string[], options: Record<string, unknown>) => any;
}
export function pnpmCommand(
  args: string[],
  options?: Omit<Tools, "exec">,
): Command;
export function runCommand(command: Command, spawnOptions?: Record<string, unknown>, tools?: Tools): any;
export function runNpm(args: string[], spawnOptions?: Record<string, unknown>, tools?: Tools): any;
export function runPnpm(args: string[], spawnOptions?: Record<string, unknown>, tools?: Tools): any;
export function runBin(
  root: string,
  packageName: string,
  binName: string,
  args: string[],
  spawnOptions?: Record<string, unknown>,
  tools?: Tools,
): any;
