/**
 * The Google Maps Map Tiles API key and the iTwin share key (CS-359), the
 * two keys Dyno's views can use besides the ion token (ionToken.ts). Each
 * is, first found: the one pasted in this browser's session, then the
 * `.env.local` value on an interactive dev server only (a headless run's dev
 * servers read the names as `undefined`: headlessDevServer in
 * headlessToken.mjs, so its pages get a key only by seeding). A production
 * build never holds
 * either (`keepEnvSecretsOut` in vite.config.ts fails a build that still
 * has one), and a headless run seeds them into its pages at run time
 * (headlessToken.mjs), as a pasted one.
 *
 * A pasted key stays in this session's storage, never in localStorage, and
 * never goes into a log, a report or the console. Code passes it to the
 * request that needs it, and nothing else. That request differs by key:
 *
 * - The iTwin share key goes in an `Authorization` header.
 * - The Google Maps key goes in a URL (`…/root.json?key=…`), as Google's
 *   Map Tiles API requires, so it is in that request's URL wherever the
 *   browser shows or logs it (its network panel, a HAR). A headless run's
 *   redactor hides it in what the run writes; an interactive page has no
 *   redactor.
 *
 * Cesium 1.x keeps the iTwin key globally once set
 * (`ITwinPlatform.defaultShareKey`); the Viewer drops it there when the key
 * is cleared (views/viewerHost.ts).
 */

/**
 * Where a pasted key is kept (headlessToken.mjs's SHARE_KEY_STORAGE seeds
 * the same names). Storage keys, not secrets: Snyk's "hardcoded
 * non-cryptographic secret" here is a false positive.
 */
export const GOOGLE_MAPS_KEY_STORAGE = "viewer.googleMapsKey";
export const ITWIN_SHARE_KEY_STORAGE = "viewer.itwinShareKey";

const nonEmpty = (value: string | null | undefined): string | undefined =>
  value?.trim() ? value.trim() : undefined;

/** The key pasted in this session under `storageKey`. */
function pasted(storageKey: string): string | undefined {
  try {
    return nonEmpty(sessionStorage.getItem(storageKey));
  } catch {
    return undefined;
  }
}

/**
 * The Google Maps key: pasted, else VITE_GOOGLE_MAPS_KEY on the dev server.
 * Vite replaces the `import.meta.env` reads at build time: in a production
 * build the condition is `false` and the key's string is dropped with its
 * branch.
 */
export function googleMapsKey(): string | undefined {
  return (
    pasted(GOOGLE_MAPS_KEY_STORAGE) ??
    (import.meta.env.DEV
      ? nonEmpty(import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined)
      : undefined)
  );
}

/** The iTwin share key: pasted, else VITE_ITWIN_SHARE_KEY on the dev server. */
export function itwinShareKey(): string | undefined {
  return (
    pasted(ITWIN_SHARE_KEY_STORAGE) ??
    (import.meta.env.DEV
      ? nonEmpty(import.meta.env.VITE_ITWIN_SHARE_KEY as string | undefined)
      : undefined)
  );
}

/** Where the iTwin share key in use comes from, for the dialog's note. */
export function itwinShareKeySource(): "pasted" | "env" | "none" {
  return pasted(ITWIN_SHARE_KEY_STORAGE)
    ? "pasted"
    : itwinShareKey()
      ? "env"
      : "none";
}

const CHANGED = "dyno:share-key";

/**
 * Keeps `value` for this session under `storageKey` (one of the storage
 * names above), or clears it when empty; views hear of it (`onShareKeyChange`).
 */
export function saveShareKey(
  storageKey: string,
  value: string | undefined,
): void {
  const key = nonEmpty(value);
  try {
    sessionStorage.removeItem(storageKey);
    if (key) {
      sessionStorage.setItem(storageKey, key);
    }
  } catch {
    // Storage blocked: nothing is kept.
  }
  globalThis.dispatchEvent?.(new Event(CHANGED));
}

/** Calls `listener` when a share key is pasted or cleared. */
export function onShareKeyChange(listener: () => void): () => void {
  addEventListener(CHANGED, listener);
  return () => removeEventListener(CHANGED, listener);
}
