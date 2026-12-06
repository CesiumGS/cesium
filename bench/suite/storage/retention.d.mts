// Types for storage/retention.mjs (the tests).
type Env = Record<string, string | undefined>;
export class RetentionError extends Error {}
export const KEEP_REASONS: string[];
export const BUILT_IN_RETENTION: Readonly<{
  keep_days: number | null;
  keep: readonly string[];
}>;
export interface RetentionPolicy {
  keep_days: number | null;
  keep: string[];
  source: "default" | "file";
}
export function retentionPolicy(env?: Env): RetentionPolicy;
export function retentionStatement(policy: RetentionPolicy): string;
export function describeRetention(policy: RetentionPolicy): {
  keep_days: number | null;
  keep: string[];
  source: string;
  automatic: false;
  statement: string;
};
export function planRetention(options: {
  results: Array<{ id: string; date: string }>;
  policy: RetentionPolicy;
  now?: Date;
  cited?: Map<string, Array<{ study: string; branch: string }>>;
  pinned?: Set<string>;
}): { prune: string[]; kept: Array<{ id: string; reason: string }> };
export function recordPruned(options: {
  results: string;
  id: string;
  reason: string;
  at?: Date;
  env?: Env;
}): unknown;
export function prunedRecord(options: {
  results: string;
  id: string;
}): { pruned_at: string; reason: string | null; device: string | null } | null;
