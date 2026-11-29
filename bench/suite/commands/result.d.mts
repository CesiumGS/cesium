// Types for commands/result.mjs: what TypeScript reads of it (the tests).
export function showResult(options: {
  id: string;
  values?: boolean;
  env?: Record<string, string | undefined>;
  fake?: boolean;
}): Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
