// Types for lab.mjs (`dyno lab`), for its tests.
export class LabUsage extends Error {}
export class LabRefusal extends Error {}
export const LAB_SUITES: string[];
export function labSuites(
  env?: Record<string, string | undefined>,
): Record<string, [string, string]>;
export function labNeedsToken(
  name: string,
  env?: Record<string, string | undefined>,
): boolean;
export function main(
  names?: string[],
  options?: { env?: Record<string, string | undefined> },
): Promise<{
  file: string;
  run_id: string;
  suites: string[];
  errors: number;
  commit?: string;
}>;
