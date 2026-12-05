// Types for hooks.mjs (the commands the owner sets locally, CS-1747).
export type HookName = "before" | "after" | "completion";
export const HOOKS: readonly HookName[];
export const DEFAULT_TIMEOUT_S: number;
export const REFUSED_CODE: string;
export function hooksFile(dir: string): string;
export interface HooksConfig {
  /** Each configured command as an argument array. */
  commands: Partial<Record<HookName, string[]>>;
  timeoutS: number;
  /** Why the file was set aside or partly read; never a command. */
  problem?: string;
}
/** `uid`: the user the file must belong to (this process's by default). */
export function readHooks(dir: string, options?: { uid?: number }): HooksConfig;
/** The environment variable a hook finds its measurement's handle in. */
export const HOOK_HANDLE_ENV: string;
/** Whether each hook is set; never the commands. */
export function hooksConfigured(dir: string): {
  completion_command: boolean;
  before_command: boolean;
  after_command: boolean;
  problem?: string;
};
/** What a run of one hook leaves in the measurement's record. */
export interface HookOutcome {
  ran: boolean;
  ok?: boolean;
  at?: string;
  exit_code?: number | null;
  signal?: string;
  timed_out?: boolean;
  timeout_s?: number;
  error?: string;
  problem?: string;
}
export function runHook(
  dir: string,
  name: HookName,
  handle: string,
  options?: {
    env?: Record<string, string | undefined>;
    log?: (text: string) => void;
    run?: typeof import("node:child_process").spawnSync;
    kill?: (pid: number, signal: NodeJS.Signals) => void;
    now?: () => Date;
    uid?: number;
  },
): HookOutcome;
/** The structured reason a failed before-command gives. */
export interface Refusal {
  code: string;
  message: string;
  exit_code: number | null;
  signal?: string;
  timed_out?: boolean;
}
export function refusalOf(outcome: HookOutcome): Refusal;
export function logTo(file: string): (text: string) => void;
