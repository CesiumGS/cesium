/** The ion token of a headless Dyno run (headlessToken.mjs, CS-1127). */
export const TOKEN_KEY: string;
export const KEYCHAIN_SERVICE: string;
export const HIDDEN: string;

export type HeadlessTokenSource = "env.local" | "saved" | "keychain" | "none";

export interface HeadlessToken {
  token: string | undefined;
  source: HeadlessTokenSource;
  note: string;
}

export function envLocalToken(root: string): string | undefined;

export function keychainToken(
  service?: string,
  options?: {
    platform?: string;
    run?: (
      file: string,
      args: string[],
      options: Record<string, unknown>,
    ) => string | Buffer;
  },
): string | undefined;

export function headlessToken(
  root: string,
  options?: {
    env?: Record<string, string | undefined>;
    saved?: () => string | undefined;
    keychain?: () => string | undefined;
    platform?: string;
  },
): HeadlessToken;

export function seedToken(
  context: {
    addInitScript(
      script: (arg: [string, string, string[]]) => void,
      arg: [string, string, string[]],
    ): Promise<void>;
  },
  token: string | undefined,
  origins: Array<string | undefined>,
): Promise<void>;

export function redactor(token: string | undefined): (text: string) => string;

export function redactDeep<T>(value: T, redact: (text: string) => string): T;

export function scenesNeedingToken<S>(
  scenes: S[],
  datasetsOf: (
    scene: S,
  ) => Array<{ source?: { kind?: string; token?: string } } | undefined>,
): S[];
