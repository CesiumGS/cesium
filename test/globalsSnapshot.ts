// A record of an object's own properties and a way back to it: the `unit`
// project's setup (test/unitSetup.ts) puts `globalThis` back after each
// file, since its files share a worker (CS-1479).

/** Each own property's descriptor, by key. */
export type GlobalsSnapshot = ReadonlyMap<PropertyKey, PropertyDescriptor>;

/** Vitest's own globals, which it adds and reads while a file runs. */
const RUNNER = /^__vitest|^__VITEST/;

/**
 * Node's own: undici (behind `fetch`) installs its global dispatcher under
 * symbols the first time a file fetches, as properties that can't be
 * redefined or removed, and every later file shares it.
 */
const NODE_SYMBOL = /^undici\./;

const runnerOwns = (key: PropertyKey) =>
  typeof key === "string"
    ? RUNNER.test(key)
    : typeof key === "symbol" && NODE_SYMBOL.test(key.description ?? "");

/** The descriptors of `target`'s own properties now. */
export function snapshotGlobals(target: object): GlobalsSnapshot {
  const out = new Map<PropertyKey, PropertyDescriptor>();
  for (const key of Reflect.ownKeys(target)) {
    out.set(key, Reflect.getOwnPropertyDescriptor(target, key)!);
  }
  return out;
}

const same = (a: PropertyDescriptor, b: PropertyDescriptor) =>
  a.value === b.value &&
  a.get === b.get &&
  a.set === b.set &&
  a.writable === b.writable &&
  a.enumerable === b.enumerable &&
  a.configurable === b.configurable;

/**
 * Puts `target`'s own properties back to `snapshot`: removes those added
 * since and restores those changed or removed. Vitest's own globals and Node's fetch
 * dispatcher stay as they are, and so does a property that can no longer be redefined (not
 * configurable); the keys left as they were are returned.
 */
export function restoreGlobals(
  target: object,
  snapshot: GlobalsSnapshot,
): PropertyKey[] {
  const kept: PropertyKey[] = [];
  for (const key of Reflect.ownKeys(target)) {
    if (!snapshot.has(key) && !runnerOwns(key)) {
      if (!Reflect.deleteProperty(target, key)) {
        kept.push(key);
      }
    }
  }
  for (const [key, was] of snapshot) {
    if (runnerOwns(key)) {
      continue;
    }
    const now = Reflect.getOwnPropertyDescriptor(target, key);
    if (now && same(now, was)) {
      continue;
    }
    if (!Reflect.defineProperty(target, key, was)) {
      kept.push(key);
    }
  }
  return kept;
}

/**
 * `restoreGlobals`, refusing what it can't put back: throws an error that
 * names those keys, so a global that leaks into the next file is told, not
 * dropped.
 */
export function putGlobalsBack(
  target: object,
  snapshot: GlobalsSnapshot,
): void {
  const kept = restoreGlobals(target, snapshot);
  if (kept.length > 0) {
    throw new Error(
      `the globals ${kept.map((k) => JSON.stringify(String(k))).join(", ")} changed in this file and can't be put back (not configurable); the files after it, in this worker, would see them`,
    );
  }
}
