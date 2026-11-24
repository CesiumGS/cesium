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
}
export function storeDirectory(options?: {
  env?: Record<string, string | undefined>;
  fake?: boolean;
}): string;
export function readMeasurement(dir: string, handle: string): Measurement;
export interface QuietGate {
  quiet: boolean;
  others: boolean;
  reasons: string[];
  machine: Record<string, unknown>;
}
export function quietGate(
  status: {
    current: { handle?: string } | null;
    machine: { quiet_enough: boolean; reasons: string[] } & Record<
      string,
      unknown
    >;
  },
  handle: string,
): QuietGate;
export function measureStatus(options?: {
  env?: Record<string, string | undefined>;
  fake?: boolean;
  advance?: boolean;
}): {
  state: string;
  current: Record<string, unknown> | null;
  machine: { quiet_enough: boolean; reasons: string[] } & Record<
    string,
    unknown
  >;
} & Record<string, unknown>;
export function work(options: {
  handle: string;
  env?: Record<string, string | undefined>;
  runCommand?: (
    record: Measurement,
    env: Record<string, string | undefined>,
    log: (text: string) => void,
  ) => Promise<{ code: number; answer: Record<string, unknown> }>;
  status?: () => {
    current: { handle?: string } | null;
    machine: { quiet_enough: boolean; reasons: string[] } & Record<
      string,
      unknown
    >;
  };
  quiet?: () => {
    quiet: boolean;
    others?: boolean;
    reasons: string[];
    machine?: Record<string, unknown>;
  };
  pollMs?: number;
  log?: (text: string) => void;
}): Promise<Measurement>;
