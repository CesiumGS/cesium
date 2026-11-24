// Types for images.mjs (the CLI and the dev server's review endpoint).
export const REGRESSION: { mean: number; p95: number };
export const PARITY: { mean: number; p95: number };
export function readBaselines(directory: string): Record<string, unknown>;
export function approve(
  baselines: string,
  key: string,
  image: string,
  meta: Record<string, unknown>,
): void;
export function runImages(options: Record<string, unknown>): Promise<number>;
/** The image checks' ion token, refusing scenes that need one it lacks. */
export function imagesIon(options: {
  catalog: unknown;
  opts: Record<string, unknown>;
  root: string;
  env?: Record<string, string | undefined>;
}): { token: string | undefined; note: string; redact: (t: string) => string };
