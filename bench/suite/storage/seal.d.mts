// Types for storage/seal.mjs (the tests).
import type { Keyring } from "./keyring.mjs";
type Bytes = Buffer | Uint8Array | string;
export class SealError extends Error {}
export function seal(
  name: string,
  plaintext: Bytes,
  keyring: Keyring,
  options?: { gzip?: boolean; version?: number; random?: (size: number) => Buffer },
): Buffer;
export function sealedHeader(sealed: Bytes): { gzip: boolean; version: number };
export function open(name: string, sealed: Bytes, keyring: Keyring): Buffer;
export function blobHash(plaintext: Bytes, keyring: Keyring, version?: number): string;
export function hashOfBlobName(name: string): string;
export function blobMatches(hash: string, plaintext: Bytes, keyring: Keyring, versions?: number[]): boolean;
export function openBlob(name: string, sealed: Bytes, keyring: Keyring): Buffer;
export function sealBlob(
  prefix: string,
  plaintext: Bytes,
  keyring: Keyring,
  options?: { gzip?: boolean; version?: number },
): { name: string; sealed: Buffer };
