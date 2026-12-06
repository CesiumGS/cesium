// Types for workapi.mjs (`dyno suite workapi`, CS-1193), for its tests.
export const WORK_API_RUN: string;
export const WORK_API_CONFIGS: string[];
export function workApiArgs(opts: Record<string, unknown>): string[];
export function runIdFrom(output: string): string | undefined;
export function runWorkApi(options: {
  args: string[];
  env?: Record<string, string | undefined>;
  log?: (text: string) => void;
  spawnFn?: (...a: any[]) => any;
}): Promise<{ code: number; run_id: string | undefined }>;
