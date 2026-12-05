// Types for storage/paths.mjs (the dev server and the tests).
type Env = Record<string, string | undefined>;
export function resultsDirectory(env?: Env): string;
export function storeOf(results: string): string;
export function storeRoot(env?: Env): string;
export function storeExclusion(
  results: string,
  platform?: string,
): (path: string) => boolean;
export function stateDirectory(env?: Env): string;
export function isDeviceId(id: unknown): boolean;
export function deviceRunsDirectory(store: string, device: string, images?: boolean): string;
export function deviceEventsDirectory(store: string, device: string): string;
export function blobsDirectory(store: string): string;
export function stagingDirectory(store: string, id: string): string;
export function outboxFile(store: string): string;
export function storeDevices(store: string, kind: "runs" | "events"): string[];
export function runDirectories(results: string, images?: boolean): string[];
