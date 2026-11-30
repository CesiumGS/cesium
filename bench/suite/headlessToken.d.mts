/** The ion token of a headless Dyno run (headlessToken.mjs, CS-1127). */
export const TOKEN_KEY: string;
export const KEYCHAIN_SERVICE: string;
export const HIDDEN: string;
/** Where a pasted share key is kept in the page, by env name (CS-359). */
export const SHARE_KEY_STORAGE: Record<string, string>;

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
export function envFileValue(
  root: string,
  name: string,
  env?: Env,
): { value: string | undefined; from: string | undefined };
/** The share keys a headless run passes to its pages, by env name. */
export function headlessKeys(root: string, env?: Env): Record<string, string>;
/** Every secret name read as `undefined`, as a Vite `define`. */
export const SECRETS_UNDEFINED: Record<string, string>;
/**
 * A headless run's Vite dev server: `createServer(config)` with the secret
 * names read as `undefined`, env files copied without them, and the names
 * out of `env` while Vite reads its config.
 */
export function headlessDevServer<S>(
  createServer: (config: Record<string, unknown>) => Promise<S>,
  config: Record<string, unknown> & {
    root?: string;
    envDir?: string;
    define?: Record<string, string>;
  },
  options?: { env?: Record<string, string | undefined> },
): Promise<S>;
export const SHARE_KEYS_MODULE: string;
export function keysForTrees(
  keys: Record<string, string>,
  trees: Array<{ root: string; label: string }>,
  options?: { exists?: (path: string) => boolean },
): {
  keys: Record<string, string>;
  withheld?: { names: string[]; trees: string[]; note: string };
};
export function secretKinds(
  token: string | undefined,
  keys?: Record<string, string | undefined>,
): string;
export function envLocalToken(root: string, env?: Env): string | undefined;
export function mainCheckoutRoot(
  root: string,
  options?: { run?: (...args: never[]) => unknown },
): string | undefined;
export function mainCheckoutToken(
  root: string,
  options?: { main?: string },
): { token: string | undefined; from: string | undefined };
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
    main?: () => { token: string | undefined; from: string | undefined };
    saved?: () => string | undefined;
    keychain?: () => string | undefined;
    platform?: string;
  },
): HeadlessToken;

export function runIon(
  root: string,
  options?: Parameters<typeof headlessToken>[1],
): HeadlessToken & {
  keys: Record<string, string>;
  redact: (text: string) => string;
};

export function markHeadlessServers(env?: Env): void;
export function isolateTokenStore(env?: Env): string;
export function tokenForms(token: string | undefined): string[];
export function isLoopbackOrigin(origin: string): boolean;
export function checkSeedOrigins(
  origins: Array<string | undefined>,
  options?: { allowRemote?: boolean; flag?: string; what?: string },
): void;

export function seedToken(
  context: {
    addInitScript(
      script: (arg: [Array<[string, string]>, string[]]) => void,
      arg: [Array<[string, string]>, string[]],
    ): Promise<void>;
  },
  token: string | undefined,
  origins: Array<string | undefined>,
  options?: { allowRemote?: boolean; keys?: Record<string, string> },
): Promise<void>;

export function redactor(
  token: string | undefined,
  more?: string[],
): (text: string) => string;

export function redactDeep<T>(value: T, redact: (text: string) => string): T;

export function scenesNeedingToken<S>(
  scenes: S[],
  datasetsOf: (
    scene: S,
  ) => Array<{ source?: { kind?: string; token?: string } } | undefined>,
): S[];
