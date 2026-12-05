// Types for commands/result.mjs: what TypeScript reads of it (the tests).
type Env = Record<string, string | undefined>;
export function showResult(options: {
  id: string;
  values?: boolean;
  env?: Record<string, string | undefined>;
  fake?: boolean;
}): Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export function labelResult(options: {
  id: string;
  classification?: string;
  destination?: string;
  reason?: string;
  env?: Env;
  fake?: boolean;
}): Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export function fetchResult(options: {
  id: string;
  file: string;
  to: string;
  env?: Env;
  fake?: boolean;
}): Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
