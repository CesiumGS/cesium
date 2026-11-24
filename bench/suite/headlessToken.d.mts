/** The ion token of a headless Dyno run (headlessToken.mjs, CS-1127). */
export const TOKEN_KEY: string;
export const KEYCHAIN_SERVICE: string;
export const HIDDEN: string;

export type HeadlessTokenSource = "env" | "saved" | "keychain" | "none";

export interface HeadlessToken {
  token: string | undefined;
  source: HeadlessTokenSource;
  note: string;
}

type Env = Record<string, string | undefined>;

export const ENV_FILES: string[];
export function parseEnv(text: string): Record<string, string>;
export function envFileToken(
  root: string,
  env?: Env,
): { token: string | undefined; from: string | undefined };
export function envLocalToken(root: string, env?: Env): string | undefined;
export function copyEnvWithoutToken(from: string, to: string): void;
export function needsTokenMessage(ids: string[], rest?: string): string;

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
    env?: Env;
    needed?: boolean;
    saved?: () => string | undefined;
    keychain?: () => string | undefined;
    platform?: string;
  },
): HeadlessToken;

export function runIon(
  root: string,
  options?: Parameters<typeof headlessToken>[1],
): HeadlessToken & { redact: (text: string) => string };

export function markHeadlessServers(env?: Env): void;
export function isolateTokenStore(env?: Env): string;
export function tokenForms(token: string | undefined): string[];
export function isLoopbackOrigin(origin: string): boolean;
export function checkSeedOrigins(
  origins: Array<string | undefined>,
  options?: { allowRemote?: boolean; flag?: string },
): void;

export function seedToken(
  context: {
    addInitScript(
      script: (arg: [string, string, string[]]) => void,
      arg: [string, string, string[]],
    ): Promise<void>;
  },
  token: string | undefined,
  origins: Array<string | undefined>,
  options?: { allowRemote?: boolean },
): Promise<void>;

export function redactor(token: string | undefined): (text: string) => string;

export function redactDeep<T>(value: T, redact: (text: string) => string): T;

export function scenesNeedingToken<S>(
  scenes: S[],
  datasetsOf: (
    scene: S,
  ) => Array<{ source?: { kind?: string; token?: string } } | undefined>,
): S[];
