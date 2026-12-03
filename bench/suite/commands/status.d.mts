// Types for status.mjs: what TypeScript reads of it (the tests).
type Env = Record<string, string | undefined>;
type Run = (file: string, args: string[]) => string | undefined;
export interface QuietBars {
  foreground: number;
  background: number | null;
  gpu: number;
  load: number;
}
export function quietBars(env?: Env): QuietBars;
export interface QuietBarSetting<T = number> {
  value: T;
  default: number;
  /** "default", or the setting that moved the bar (DYNO_QUIET_GPU). */
  source: string;
}
export function quietBarSettings(env?: Env): {
  foreground: QuietBarSetting;
  background: QuietBarSetting<number | null>;
  gpu: QuietBarSetting;
  load: QuietBarSetting;
};
export interface MachineConditions {
  load: {
    one_minute: number | null;
    cores: number;
    per_core: number | null;
    quiet_below: number;
    counted: boolean;
  };
  cpu: {
    read: string | null;
    note?: string;
    readings?: number;
    cores?: number;
    foreground_cores?: number;
    foreground_per_core?: number;
    foreground_quiet_below?: number;
    background_cores?: number;
    background_per_core?: number;
    background_quiet_below?: number | null;
    background_counted?: boolean;
    preemptible_cores?: number;
    preemptible_per_core?: number;
    preemptible_counted?: boolean;
    preemptible_processes?: { pid: number; name: string; cores: number }[];
    preemptible_note?: string;
  };
  gpu: {
    busy_percent: number | null;
    quiet_below: number;
    read: string | null;
    readings?: number;
    note?: string;
  };
  power: string;
  thermal: string;
  quiet_enough: boolean;
  reasons: string[];
}
export function machineConditions(options?: {
  env?: Env;
  os?: string;
  run?: Run;
  load?: () => number[];
  cores?: number;
  readings?: number;
  gapMs?: number;
  sleep?: (ms: number) => void;
  measuring?: boolean;
}): MachineConditions;
export function fakeMachineConditions(options?: {
  env?: Env;
  measuring?: boolean;
}): MachineConditions;
export interface StoreRow {
  name: string;
  path: string;
  exists: boolean;
  bytes: number;
  files: number;
}
export function storageStatus(options?: {
  env?: Env;
  fake?: boolean;
}): Promise<{ stores: StoreRow[] }>;
/** The machine's state and the measurements behind it (CS-1732: `waiting` entries carry their own state). */
export function machineState(options: {
  holder?: Record<string, unknown>;
  measurements: {
    handle: string;
    kind: string;
    state: string;
    requested: string;
    started?: string;
    requested_by: { via: string; caller?: string };
  }[];
  now: number;
  conditions: unknown;
}): {
  state: "busy" | "waiting-for-quiet" | "quiet";
  current: Record<string, unknown> | null;
  waiting: {
    handle: string;
    kind: string;
    state: string;
    via: string;
    caller?: string;
    since: string;
    for_seconds: number;
  }[];
  conditions: unknown;
};
