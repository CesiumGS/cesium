// Types for wholeRepoGate.mjs (the whole-repository check's turn, and its test).
export interface ProcessEntry {
  pid: number;
  ppid: number;
  /** Start time, in milliseconds. */
  started: number;
  command: string;
}

export const LIMIT: number;
export const POLL_SECONDS: number;
export const LAUNCHERS: readonly string[];

export function wholeRepoJob(command: string): string | null;
export function isGate(command: string): boolean;
export function parseProcesses(text: string): ProcessEntry[];
export function listProcesses(): ProcessEntry[];

export function standing(
  processes: readonly ProcessEntry[],
  self: number,
): { running: ProcessEntry[]; earlier: ProcessEntry[] };

export function turn(
  processes: readonly ProcessEntry[],
  self: number,
  limit?: number,
): { go: boolean; running: ProcessEntry[]; earlier: ProcessEntry[] };

export function waitForTurn(io?: {
  self?: number;
  limit?: number;
  list?: () => ProcessEntry[];
  sleep?: (seconds: number) => Promise<void>;
  say?: (line: string) => void;
  pollSeconds?: number;
}): Promise<number>;

export function parseArgs(argv: readonly string[]): {
  limit: number;
  status: boolean;
  command: string[];
};

export function main(
  argv?: readonly string[],
  io?: {
    start?: (command: string[]) => Promise<number>;
    list?: () => ProcessEntry[];
    say?: (line: string) => void;
    self?: number;
    sleep?: (seconds: number) => Promise<void>;
    pollSeconds?: number;
  },
): Promise<number>;
