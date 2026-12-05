// Types for storage/classification.mjs (the tests).
import type { Label } from "./labels.mjs";
export * from "./labels.mjs";
type Env = Record<string, string | undefined>;
export interface ReadLabel extends Label {
  source: "run" | "default" | "relabel";
  at?: string;
  reason?: string;
}
export function labelOf(options: {
  results: string;
  id: string;
  fields?: Record<string, unknown>;
  env?: Env;
}): ReadLabel;
export function relabelRun(options: {
  results: string;
  id: string;
  fields?: Record<string, unknown>;
  classification?: string;
  destination?: string;
  reason?: string;
  env?: Env;
  at?: Date;
}): { event: Record<string, unknown>; from: ReadLabel; to: Label };
