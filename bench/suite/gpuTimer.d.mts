// Types for gpuTimer.mjs (shared by the CLI and Dyno).
export const GPU_TIMER: number;
export const NEXT_GPU_TIMER: number;
export const NEXT_ENGINE_TIMER: number;
export const WEBGL_GPU_TIMER: number;
export function isCurrentGpuTimer(version: number | undefined): boolean;
export function comparableGpu(
  a: number | undefined,
  b: number | undefined,
): boolean;
export const GPU_METRICS: Record<string, Record<number, string>>;
export const MOTION_START: number;
export const QUEUED_START_METRICS: Record<string, string>;
export function gpuTimerOf(metrics: { gpuTimer?: number } | undefined): number;
export function currentGpuTimer<T>(results: T): T;
export function currentGpuTimerSummary<T>(summary: T): T;
