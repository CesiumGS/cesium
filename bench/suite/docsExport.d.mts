export const EXPORT_NAME: RegExp;
export function exportsDirectory(root?: string): string;
export function exportDocs(options?: {
  root?: string;
  onLine?: (line: string) => void;
  /** Skip `hitld publish check`: the page goes to dist/unchecked/, never offered. */
  buildOnly?: boolean;
}): Promise<{
  file: string;
  name: string;
  bytes: number;
  check: { ok: true; message?: string } | null;
  /** Why a page was held back as unchecked, when it was. */
  unchecked?: string;
}>;
export function listExports(
  root?: string,
): { name: string; bytes: number; at: string }[];
export const uncheckedDirectory: (root?: string) => string;
export class DocsRefused extends Error {}
export function heavyWorkRefusal(options?: {
  env?: NodeJS.ProcessEnv;
}): Promise<string | undefined>;
export function regenerateFigures(options?: {
  root?: string;
  full?: boolean;
  /** Fail, after the data is written, when the exported page's font can't be provided. */
  requireFont?: boolean;
  onLine?: (line: string) => void;
}): Promise<string>;
/** What to start for a program: under `nice -n 5` except on Windows. No shell. */
export function commandFor(
  file: string,
  args: string[],
  options?: { nice?: boolean; platform?: NodeJS.Platform },
): { file: string; args: string[] };
/** `hitld publish check` as `node <hitld's script> …`, never `npx` or `npx.cmd`. */
export function hitldCheckCommand(
  page: string,
  options?: { root?: string; node?: string },
): { file: string; args: string[] };
