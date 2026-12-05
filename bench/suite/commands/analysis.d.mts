// Types for analysis.mjs (dyno analysis compare and trend, and their tests).
export const MIN_CHANGE: number;
export const MIN_REPS: number;
export const MIN_RUNS: number;
export const CAVEAT: string;
export interface Verdict {
  verdict: "faster" | "slower" | "cant-tell";
  reason?: string;
  ratio?: number;
  interval?: [number, number];
  noise: { first: number | null; second: number | null };
}
export function judge(
  first: number[],
  second: number[],
  options?: { minChange?: number },
): Verdict;
export interface DeviceRecord {
  id?: string;
  alias?: string;
  class?: string;
  hardware?: string;
}
export function deviceOf(summary: Record<string, unknown>): DeviceRecord;
export function sameDevice(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): { same: boolean; by: "id" | "alias" | "none"; reason?: string };
