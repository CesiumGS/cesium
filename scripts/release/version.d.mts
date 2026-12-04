import type { Tools } from "./nodeTools.mjs";

/** The stable group's version now and after `changeset version`, from a scratch copy. */
export function planRelease(root: string, tools?: Tools): { before: string; after: string };

/** Why a planned release is refused, or undefined. */
export function planProblem(plan: { before: string; after: string }): string | undefined;

/** Writes a release record in `root`; throws, with the tree untouched, when refused. */
export function writeReleaseRecord(
  root: string,
  options?: { lockfile?: boolean; log?: (line: string) => void; tools?: Tools },
): { before: string; after: string };

/** Moves the lockfile's workspace versions with the packages': pnpm's, or npm's without pnpm-lock.yaml. */
export function refreshLockfile(root: string, tools?: Tools): void;
