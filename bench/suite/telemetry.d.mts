// Types for telemetry.mjs: what TypeScript reads of it (the tests).
type Run = (file: string, args: string[]) => string | undefined;
export const BACKGROUND_PRIORITY: number;
export const PREEMPTIBLE_DAEMONS: string[];
export function preemptibleDaemon(command: string | undefined): string | undefined;
export interface CpuSplit {
  foregroundCores: number;
  backgroundCores: number;
  preemptibleCores: number;
  preemptible: { pid: number; name: string; cores: number }[];
  threads: number;
}
export function parseThreadPriorities(text: string | undefined): CpuSplit | undefined;
export function cpuSplit(options?: { os?: string; run?: Run }): CpuSplit | undefined;
export function parseGpuBusy(text: string | undefined): number | undefined;
export function gpuBusy(options?: { os?: string; run?: Run }): number | undefined;
export function machineState(options?: {
  os?: string;
  run?: (file: string, args: string[]) => string | undefined;
  load?: () => number[];
}): {
  power?: "ac" | "battery";
  battery?: number;
  loadAverage?: number[];
  thermal?: string;
  cpu?: {
    foregroundCores: number;
    backgroundCores: number;
    preemptibleCores: number;
  };
  gpuBusyPercent?: number;
};
export function conditions(options?: {
  run?: (file: string, args: string[]) => string | undefined;
  os?: string;
  names?: string[];
}): Record<string, unknown>;
