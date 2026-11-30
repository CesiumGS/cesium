// Types for measure.mjs (dyno's measurements and their tests).
export const KINDS: Record<string, string[]>;
export interface Measurement {
  handle: string;
  kind: string;
  args: string[];
  target: string;
  state: string;
  requested_by: { via: string; caller?: string };
  requested: string;
  started?: string;
  finished?: string;
  exit_code?: number;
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
export function readMeasurement(dir: string, handle: string): Measurement;
import type { MachineConditions } from "./status.mjs";
/** What the waiter's gate reads of `dyno status`. */
export interface GateStatus {
  current: { handle?: string } | null;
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
  ) => Promise<{ code: number; answer: Record<string, unknown> }>;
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
