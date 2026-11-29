// Types for storage/keyring.mjs (the tests). A Keyring never serializes a key.
type Env = Record<string, string | undefined>;
type Random = (size: number) => Buffer;
export class Keyring {
  constructor(
    versions: Map<number, { content: Buffer; naming: Buffer }>,
    current: number,
  );
  readonly current: number;
  readonly versions: number[];
  has(version: number): boolean;
  contentKey(version?: number): Buffer;
  namingKey(version?: number): Buffer;
  withNewVersion(random?: Random): Keyring;
  serializeForKeyringFileOnly(): string;
  toJSON(): { current: number; versions: number[] };
}
export function keyringFile(env?: Env): string;
export function newKeyring(random?: Random): Keyring;
export function parseKeyring(text: string): Keyring;
export function readKeyring(env?: Env): Keyring | undefined;
export function writeKeyring(keyring: Keyring, env?: Env, options?: { replace?: boolean }): Keyring;
export function ensureKeyring(env?: Env, random?: Random): Keyring;
