export interface Command {
  file: string;
  args: string[];
  /** Extra spawn options: `{ shell: true }` only for npm without its script, on Windows. */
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
