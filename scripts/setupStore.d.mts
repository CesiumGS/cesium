/** BENCH_STORE, else ~/.cesium-bench: the root of every store setup writes. */
export function setupStoreRoot(env?: Record<string, string | undefined>): string;
/** A store's folder under the root. */
export function setupStorePath(
  env: Record<string, string | undefined> | undefined,
  ...names: string[]
): string;
