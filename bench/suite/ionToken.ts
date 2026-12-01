import {
  EVALUATION_TOKEN,
  EVALUATION_TOKEN_ERROR,
} from "virtual:dyno-evaluation-token";

/**
 * The Cesium ion token every Dyno view, example, Lab page and benchmark
 * uses, first found: the one pasted in Dyno's ion token settings in this
 * browser (this session, or remembered on this device), VITE_ION_TOKEN from
 * .env.local (dev server only: production builds never contain it),
 * CesiumJS's evaluation token (public assets only).
 *
 * Headless runs use another order (headlessToken.mjs): VITE_ION_TOKEN
 * first, then a token pasted here and remembered, which the dev server
 * saves on this machine for them (ionTokenStore.mjs), then the Keychain.
 * They seed theirs into each page as a pasted one. A page never reads the
 * saved token back; it can ask only whether one is saved.
 *
 * The token never goes into a URL, a log, a report or the console: code
 * passes it to ion requests, and a remembered one to this machine's own
 * dev server in a request body, and nothing else.
 */

/**
 * CesiumJS's public evaluation token, read from the pinned 1.x's source
 * (kept current by the repo's token workflow) rather than copied here, by
 * a virtual module the dev server, a build and Vitest all serve
 * (evaluationToken.mjs). `undefined` when it can't be read: see
 * `EVALUATION_TOKEN_MISSING`.
 */
export const DEFAULT_ION_TOKEN: string | undefined = EVALUATION_TOKEN;

/**
 * Why there is no evaluation token, in words for the person, or `undefined`
 * when there is one. Never silent: where the fallback would have run, the
 * error or the warning says this.
 */
export const EVALUATION_TOKEN_MISSING: string | undefined =
  EVALUATION_TOKEN === undefined
    ? `CesiumJS's evaluation token isn't available (${
        EVALUATION_TOKEN_ERROR ?? "not found"
      }), so public ion assets outside this account can't load; reinstall the pinned 1.x (pnpm install)`
    : undefined;

/**
 * Where a pasted token is kept (the name predates the Dyno-wide setting).
 * A storage key, not a secret: Snyk's "hardcoded non-cryptographic secret"
 * here is a false positive.
 */
export const TOKEN_KEY = "viewer.ionToken";

/** Where the token in use came from. */
export type TokenSource = "pasted" | "env" | "evaluation" | "none";

const nonEmpty = (value: string | null | undefined): string | undefined =>
  value?.trim() ? value.trim() : undefined;

/** The pasted ion token (this session, or remembered on this device). */
export function readToken(): string | undefined {
  try {
    return (
      nonEmpty(sessionStorage.getItem(TOKEN_KEY)) ??
      nonEmpty(localStorage.getItem(TOKEN_KEY))
    );
  } catch {
    return undefined;
  }
}

/** Whether the pasted token is remembered on this device. */
export function isRemembered(): boolean {
  try {
    return nonEmpty(localStorage.getItem(TOKEN_KEY)) !== undefined;
  } catch {
    return false;
  }
}

/**
 * VITE_ION_TOKEN from .env.local, on the dev server only. Vite replaces both
 * `import.meta.env` reads at build time: in a production build the
 * condition is `false` and the token's string is dropped with its branch
 * (and `keepEnvSecretsOut` in vite.config.ts fails a build that still has
 * it).
 */
export function envToken(): string | undefined {
  return import.meta.env.DEV
    ? nonEmpty(import.meta.env.VITE_ION_TOKEN as string | undefined)
    : undefined;
}

/** The dev server's token store (bench/suite/ionTokenStore.mjs). */
const TOKEN_STORE = "/dyno-api/ion-token";
const STORE_HEADERS = { "X-Dyno-Token": "1" };

/** Whether a token is saved on this machine for headless runs, once asked. */
let saved = false;

const inDevPage = (): boolean =>
  import.meta.env.DEV && typeof window !== "undefined";

/** Whether a token is saved on this machine for headless runs (as last asked). */
export const savedOnMachine = (): boolean => saved;

/**
 * Asks the dev server whether a token is saved on this machine (never the
 * token itself); every view hears of a change (`onTokenChange`). Dev only.
 * The token settings ask when they open, so no page load makes the request.
 */
export async function refreshSavedOnMachine(): Promise<boolean> {
  if (!inDevPage()) {
    return saved;
  }
  try {
    const r = await fetch(TOKEN_STORE, {
      headers: STORE_HEADERS,
      cache: "no-store",
    });
    const body = r.ok ? ((await r.json()) as { saved?: boolean }) : undefined;
    const now = body?.saved === true;
    if (now !== saved) {
      saved = now;
      dispatchEvent(new Event(CHANGED));
    }
  } catch {
    // No store (not Dyno's dev server): nothing known to be saved.
  }
  return saved;
}

/**
 * Saves `token` on this machine through the dev server, in a request body
 * (never a URL), or clears it there; dev only, so a production build has
 * none of this.
 */
function storeToken(token: string | undefined): void {
  if (!inDevPage()) {
    return;
  }
  saved = token !== undefined;
  fetch(
    TOKEN_STORE,
    token
      ? {
          method: "PUT",
          headers: { ...STORE_HEADERS, "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        }
      : { method: "DELETE", headers: STORE_HEADERS },
  ).catch(() => {
    // No store: the token stays in this browser only.
  });
}

/** A token of the person's own (pasted, or .env.local in dev), not the evaluation one. */
export const userToken = (): string | undefined => readToken() ?? envToken();

/** The token to use now. */
export const ionToken = (): string | undefined =>
  userToken() ?? DEFAULT_ION_TOKEN;

/** Where `ionToken()` comes from now. */
export function tokenSource(): TokenSource {
  return readToken()
    ? "pasted"
    : envToken()
      ? "env"
      : DEFAULT_ION_TOKEN
        ? "evaluation"
        : "none";
}

const CHANGED = "dyno:ion-token";
const OPEN_SETTINGS = "dyno:ion-token-settings";

/**
 * Keeps `token` for this session, or on this device with `remember`; a
 * remembered one is also saved on this machine for headless runs (the dev
 * server's store), and one for this session only never goes to disk (any
 * saved copy is cleared). None clears it everywhere. Every view hears of
 * it (`onTokenChange`).
 */
export function saveToken(token: string | undefined, remember: boolean): void {
  const value = nonEmpty(token);
  storeToken(remember ? value : undefined);
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
    if (value) {
      (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, value);
    }
  } catch {
    // Storage blocked: nothing is kept, and the source stays as it was.
  }
  dispatchEvent(new Event(CHANGED));
}

/** Calls `listener` when the token changes, here or in another tab. */
export function onTokenChange(listener: () => void): () => void {
  const storage = (e: StorageEvent) => {
    if (e.key === null || e.key === TOKEN_KEY) {
      listener();
    }
  };
  addEventListener(CHANGED, listener);
  addEventListener("storage", storage);
  return () => {
    removeEventListener(CHANGED, listener);
    removeEventListener("storage", storage);
  };
}

/** Opens Dyno's ion token settings (the shell's rail item). */
export const openTokenSettings = (): void => {
  dispatchEvent(new Event(OPEN_SETTINGS));
};

/** Calls `listener` when a view asks for the token settings. */
export function onOpenTokenSettings(listener: () => void): () => void {
  addEventListener(OPEN_SETTINGS, listener);
  return () => removeEventListener(OPEN_SETTINGS, listener);
}

/**
 * Whether `error` is ion turning content away for want of a token: none at
 * all, or one ion refused (401, 403), or (with only the evaluation token)
 * an asset outside its reach (404). The person's own token getting a 404
 * means the asset isn't in their account, which a new token won't fix.
 */
export function needsToken(
  error: unknown,
  source: TokenSource = tokenSource(),
): boolean {
  const text = error instanceof Error ? error.message : String(error);
  if (/ion asset \d+: no access token/.test(text)) {
    return true;
  }
  const status = /ion asset \d+: endpoint request failed \((\d{3})\)/.exec(
    text,
  )?.[1];
  return (
    status === "401" ||
    status === "403" ||
    (status === "404" && (source === "evaluation" || source === "none"))
  );
}

/** The end of an error for a page that needs the person's own token. */
export const NEEDS_TOKEN =
  "needs a Cesium ion token: paste one in Dyno (ion token, in the rail), or set VITE_ION_TOKEN in .env.local for the dev server";

/** The person's own token, or an error saying where `who` gets one. */
export function requireToken(who: string): string {
  const token = userToken();
  if (!token) {
    throw new Error(`${who} ${NEEDS_TOKEN}`);
  }
  return token;
}
