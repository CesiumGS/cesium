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
  onLine?: (line: string) => void;
}): Promise<string>;
