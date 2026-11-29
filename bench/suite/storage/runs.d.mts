// Types for storage/runs.mjs (the dev server and the tests).
import type { BlobEntry } from "./blobs.mjs";
import type { Keyring } from "./keyring.mjs";
export interface RunTarget {
  store: string | undefined;
  device?: string;
  directory: string;
  assets: string;
}
export function runIdOfFile(name: string): string | undefined;
export function runTarget(options: {
  results: string;
  device?: { id?: string } & Record<string, unknown>;
  id: string;
  images?: boolean;
}): RunTarget;
export function settleAssets(
  target: RunTarget,
  keyring: () => Keyring,
): Record<string, BlobEntry> | undefined;
export function noteWritten(
  target: RunTarget,
  files: string[],
  blobs?: Record<string, BlobEntry>,
): void;
export function unionFiles(
  results: string,
  options?: { images?: boolean; filter?: (name: string) => boolean },
): Map<string, string>;
export function findRunFile(
  results: string,
  name: string,
  options?: { images?: boolean },
): string | undefined;
export function findRunAsset(
  results: string,
  id: string,
  file: string,
  options?: { images?: boolean },
): { path: string; type: string } | undefined;
export function inside(directory: string, name: string): string | undefined;
export function prepareTarget(target: RunTarget): void;
