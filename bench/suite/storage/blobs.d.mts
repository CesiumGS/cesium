// Types for storage/blobs.mjs (the tests).
import type { Keyring } from "./keyring.mjs";
export interface BlobEntry {
  hash: string;
  bytes: number;
  type: string;
}
export const MEDIA_TYPES: Record<string, string>;
export function mediaType(file: string): string;
export function blobPath(store: string, hash: string): string | undefined;
export function putBlob(store: string, bytes: Buffer, keyring: Keyring): string;
export function readBlob(store: string, hash: string, keyring?: Keyring): Buffer | undefined;
export function ingestDirectory(store: string, directory: string, keyring: Keyring): Record<string, BlobEntry>;
