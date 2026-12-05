// Types for storage/labels.mjs (the tests).
type Env = Record<string, string | undefined>;
export interface Label {
  classification: string;
  destination: string;
}
export class ClassificationError extends Error {}
export const KNOWN_LABELS: string[];
export const DESTINATIONS: string[];
export const BUILT_IN_DEFAULT: Readonly<Label>;
export const WORD: RegExp;
export function parseLabel(value: unknown, option?: string): string;
export function parseDestination(value: unknown, option?: string): string;
export function storeDefault(env?: Env): Label;
export function resolveClassification(
  opts?: Record<string, unknown>,
  env?: Env,
): Label;
export function mayGoTo(destination: string, target: string): boolean;
export function mayEnterGitTree(classification: string): boolean;
export function gitWorkTreeOf(path: string): string | undefined;
