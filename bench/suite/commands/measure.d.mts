// Types for measure.mjs (dyno's measurements and their tests).
export const KINDS: Record<string, string[]>;
/** The kinds whose command takes the benchmark run lock (CS-1732). */
export const TAKES_RUN_LOCK: Set<string>;
export interface Measurement {
  handle: string;
  kind: string;
  args: string[];
  target: string;
  state: string;
  requested_by: { via: string; caller?: string };
  requested: string;
  /** When it began to wait for the run lock (CS-1732). */
  waiting_for_lock_since?: string;
  /** Seconds from waiting_for_lock_since to started. */
  lock_wait_s?: number;
  /** Set when marking it running failed twice: its state is not to be trusted. */
  mark_running_error?: string;
  /** Why it failed, when the worker knows (a stalled command; CS-1757). */
  error?: string;
  started?: string;
  finished?: string;
  exit_code?: number;
  /** Set when the before-command failed and the measurement never started (CS-1747). */
  refused?: import("../hooks.mjs").Refusal;
  /** What each of the owner's hooks did; never the commands. */
  hooks?: Partial<Record<import("../hooks.mjs").HookName, import("../hooks.mjs").HookOutcome>>;
  result?: Record<string, unknown>;
  completion?: Record<string, unknown>;
  machine_at_start?: Record<string, unknown>;
  /** The quiet bars it waited for, each with its source (CS-1410). */
  quiet_bars?: import("../busyMachine.mjs").QuietBarRecords;
  /** "measured on a busy machine: …" when any bar is above its default. */
  busy_machine?: string | null;
}
export function storeDirectory(options?: {
  env?: Record<string, string | undefined>;
  fake?: boolean;
}): string;
/** The env variable that names the store a measurement's command reads its record from (CS-1757). */
export const MEASUREMENT_STORE_ENV: string;
/** The store a measurement's command reads its record from: the worker's, whatever the command's DYNO_STATE. */
export function measurementStore(options?: {
  env?: Record<string, string | undefined>;
}): string;
/** The environment a measurement's command runs in. */
export function commandEnv(
  record: { handle: string; requested_by: { via: string; caller?: string } },
  env: Record<string, string | undefined>,
): Record<string, string | undefined>;
/** Seconds a command may print nothing before it is called stalled. */
export const DEFAULT_STALL_S: number;
/** The stall bound in milliseconds from DYNO_MEASURE_STALL_S, or 0 for none. */
export function stallBoundMs(env?: Record<string, string | undefined>): number;
/** Collects a command's stdout, logs its stderr, and stops it if it prints nothing for stallMs. */
export function superviseCommand(
  child: import("node:events").EventEmitter & {
    stdout: import("node:events").EventEmitter;
    stderr: import("node:events").EventEmitter;
    kill(signal?: NodeJS.Signals): unknown;
  },
  options: { log: (text: string) => void; stallMs?: number; graceMs?: number },
): Promise<{ code: number; out: string; stalled?: string }>;
/** Runs a measuring command from the command line inside the reservation commands (CS-1747). */
/** The `dyno suite` commands that measure, run inside the reservation. */
export const MEASURING_SUITE_COMMANDS: ReadonlySet<string>;
/** The process's listeners and exit, as withReservation uses them. */
export interface SignalTarget {
  on(event: string, listener: (...args: any[]) => void): unknown; // eslint-disable-line @typescript-eslint/no-explicit-any
  off(event: string, listener: (...args: any[]) => void): unknown; // eslint-disable-line @typescript-eslint/no-explicit-any
  listenerCount(event: string): number;
  exit(code?: number): never | void;
}
export function withReservation<T>(options: {
  env?: Record<string, string | undefined>;
  run: () => T | Promise<T>;
  log?: (text: string) => void;
  signals?: SignalTarget;
}): Promise<T>;
export function readMeasurement(dir: string, handle: string): Measurement;
export function listMeasurements(dir: string): Measurement[];
/** Called once a measurement's command holds the run lock: waiting-for-lock becomes running. */
export function markMeasurementRunning(options: {
  handle: string;
  env?: Record<string, string | undefined>;
  waitMs?: number;
  pollMs?: number;
  now?: () => string;
}): Promise<Measurement>;
/** Notes on a record that marking it running failed. */
export function recordMarkRunningError(options: {
  handle: string;
  message: string;
  env?: Record<string, string | undefined>;
}): void;
import type { MachineConditions } from "./status.mjs";
/** What the waiter's gate reads of `dyno status`. */
export interface GateStatus {
  current: { handle?: string } | null;
  /** The queued entries, each with its own state (waiting-for-lock among them). */
  waiting?: { handle: string; state: string }[];
  machine: { quiet_enough: boolean; reasons: string[] };
}
export interface QuietGate {
  quiet: boolean;
  others: boolean;
  reasons: string[];
  machine: GateStatus["machine"];
}
export function quietGate(status: GateStatus, handle: string): QuietGate;
export function measureStatus(options?: {
  env?: Record<string, string | undefined>;
  fake?: boolean;
  advance?: boolean;
}): {
  state: string;
  current: Record<string, unknown> | null;
  machine: MachineConditions;
} & Record<string, unknown>;
export function work(options: {
  handle: string;
  env?: Record<string, string | undefined>;
  runCommand?: (
    record: Measurement,
    env: Record<string, string | undefined>,
    log: (text: string) => void,
  ) => Promise<{
    code: number;
    answer: Record<string, unknown>;
    /** Why the command was stopped as stalled, if it was. */
    stalled?: string;
  }>;
  status?: () => GateStatus;
  quiet?: () => {
    quiet: boolean;
    others?: boolean;
    reasons: string[];
    machine?: object;
  };
  pollMs?: number;
  log?: (text: string) => void;
}): Promise<Measurement>;

/** A dyno command's JSON answer from what it printed, after any output ahead of it. */
export function parseAnswer(text: string): Record<string, unknown> | undefined;
/** The completion record: what a caller reads when a measurement ends. */
export function completion(record: Measurement): Record<string, unknown>;
