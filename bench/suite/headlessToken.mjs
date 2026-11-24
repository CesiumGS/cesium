// The ion token of a headless Dyno run (CS-1127, the owner's CS-1126 A).
//
// A headless `dyno suite run` serves the working tree frozen and built for
// production, and a production build never holds VITE_ION_TOKEN, by design
// (ionToken.ts's `envToken`, vite.config.ts's `keepEnvSecretsOut`). So every
// headless command (`suite run`, `suite images`, `suite coldstart`, `lab`,
// and the measurements that run them) resolves the token itself, at run
// time, in its own Node process, with `headlessToken`:
//
//   1. VITE_ION_TOKEN in the root `.env.local` (the one the dev server reads);
//   2. else the token pasted in Dyno, which Dyno's dev server saved on this
//      machine (ionTokenStore.mjs: a mode-600 file in Dyno's state folder);
//   3. else, on macOS, the login Keychain's generic password under the
//      service KEYCHAIN_SERVICE, read with `security find-generic-password
//      -w` (read only: Dyno never creates or changes a Keychain item).
//
// It holds the token in memory only and seeds it into each page with an
// init script that writes sessionStorage under TOKEN_KEY before the page's
// own scripts run, so the page's `readToken()` finds it as it would a
// pasted one. The token goes to the browser as the init script's argument,
// never in a URL, a file or a build; and `redactor` cuts it, and anything
// shaped like a token, out of what the runner prints or writes.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { readSavedToken } from "./ionTokenStore.mjs";

/**
 * Where a pasted token is kept in the page: ionToken.ts's TOKEN_KEY (a
 * test holds the two together). A storage key, not a secret: Snyk's
 * "hardcoded non-cryptographic secret" here is a false positive.
 */
export const TOKEN_KEY = "viewer.ionToken";

/**
 * The login Keychain item a headless run reads when `.env.local` has no
 * token: a generic password with this service name. The owner makes it once,
 * in Terminal, with `security add-generic-password -s cesium-dyno-ion-token
 * -a "$USER" -w` (the password prompted for, never typed on the command
 * line). A service name, not a secret.
 */
export const KEYCHAIN_SERVICE = "cesium-dyno-ion-token";

/** What a hidden token reads as. */
export const HIDDEN = "<token hidden>";

const nonEmpty = (value) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/**
 * VITE_ION_TOKEN from `<root>/.env.local`, or undefined. Parsed here (a
 * `KEY=value` line, the value optionally quoted), never printed.
 */
export function envLocalToken(root) {
  const file = join(root, ".env.local");
  if (!existsSync(file)) {
    return undefined;
  }
  let found;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?VITE_ION_TOKEN\s*=\s*(.*)$/.exec(line);
    if (match) {
      let value = match[1].trim();
      const quoted = /^(["'])(.*)\1$/.exec(value);
      value = quoted ? quoted[2] : value.replace(/\s+#.*$/, "");
      found = nonEmpty(value);
    }
  }
  return found;
}

/**
 * The login Keychain's generic password for `service`, or undefined when
 * there is no such item (or no Keychain: not macOS). Read only. The
 * password comes back on the command's standard output, into memory; its
 * standard error (which names the item when it is missing) is dropped.
 */
export function keychainToken(
  service = KEYCHAIN_SERVICE,
  { platform = process.platform, run = execFileSync } = {},
) {
  if (platform !== "darwin") {
    return undefined;
  }
  try {
    return nonEmpty(
      String(
        run("security", ["find-generic-password", "-s", service, "-w"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          // A Keychain that asks for permission would wait for a click a
          // headless run never gets.
          timeout: 10_000,
        }),
      ),
    );
  } catch {
    return undefined;
  }
}

/**
 * The run's token and where it came from: `.env.local` first, then the
 * token saved from Dyno's settings, then the Keychain. Every headless
 * command calls this. `note` says where it came from, or where none was
 * found, for the run's first lines; it never holds the token.
 */
export function headlessToken(
  root,
  {
    env = process.env,
    saved = () => readSavedToken(env),
    keychain = () => keychainToken(),
    platform = process.platform,
  } = {},
) {
  const fromFile = envLocalToken(root);
  if (fromFile) {
    return {
      token: fromFile,
      source: "env.local",
      note: "ion token: VITE_ION_TOKEN from .env.local, held in memory and seeded into each page",
    };
  }
  const fromDyno = saved();
  if (fromDyno) {
    return {
      token: fromDyno,
      source: "saved",
      note: "ion token: the one pasted in Dyno, saved on this machine, held in memory and seeded into each page",
    };
  }
  const fromKeychain = keychain();
  if (fromKeychain) {
    return {
      token: fromKeychain,
      source: "keychain",
      note: `ion token: the login Keychain's "${KEYCHAIN_SERVICE}" item, held in memory and seeded into each page`,
    };
  }
  return {
    token: undefined,
    source: "none",
    note:
      platform === "darwin"
        ? `ion token: none (no VITE_ION_TOKEN in .env.local, none pasted in Dyno, and no "${KEYCHAIN_SERVICE}" item in the login Keychain)`
        : "ion token: none (no VITE_ION_TOKEN in .env.local, and none pasted in Dyno)",
  };
}

/**
 * Seeds `token` into every page of `context` (a Playwright BrowserContext
 * or Page) before its scripts run: sessionStorage under TOKEN_KEY, on the
 * run's own origins only (`origins`), so no other site's frame gets it.
 * The token goes as the init script's argument, never in a URL or a file.
 */
export async function seedToken(context, token, origins) {
  if (!token) {
    return;
  }
  const allowed = [...new Set(origins.filter(Boolean))].map(
    (o) => new URL(o).origin,
  );
  await context.addInitScript(
    ([key, value, own]) => {
      try {
        if (own.includes(globalThis.location.origin)) {
          globalThis.sessionStorage.setItem(key, value);
        }
      } catch {
        // Storage blocked (an opaque origin): the page has no token.
      }
    },
    [TOKEN_KEY, token, allowed],
  );
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A function that hides `token` (as is, URL-encoded, and in base64 and
 * base64url) and anything shaped like a token (a JWT, an `access_token=`
 * query value) in a string. With no token it still hides the shapes.
 */
export function redactor(token) {
  const forms = [];
  if (token && token.length >= 8) {
    const base64 = Buffer.from(token, "utf8").toString("base64");
    forms.push(
      token,
      encodeURIComponent(token),
      base64,
      base64.replace(/=+$/, ""),
      Buffer.from(token, "utf8").toString("base64url"),
    );
  }
  const exact = forms.length
    ? new RegExp(
        [...new Set(forms)]
          .sort((a, b) => b.length - a.length)
          .map(escape)
          .join("|"),
        "g",
      )
    : undefined;
  return (text) => {
    if (typeof text !== "string") {
      return text;
    }
    let out = exact ? text.replace(exact, HIDDEN) : text;
    out = out.replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, HIDDEN);
    out = out.replace(
      /([?&](?:access_token|accessToken|token|key)=)[^&\s"'#]{8,}/gi,
      `$1${HIDDEN}`,
    );
    return out;
  };
}

/** `value` with `redact` applied to every string in it (a copy). */
export function redactDeep(value, redact) {
  if (typeof value === "string") {
    return redact(value);
  }
  if (Array.isArray(value)) {
    return value.map((v) => redactDeep(v, redact));
  }
  if (
    value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, redactDeep(v, redact)]),
    );
  }
  return value;
}

/**
 * The scenes of `scenes` that need the person's own ion token: those with a
 * dataset streamed from ion with `"token": "env"` (the evaluation token
 * reaches only the public ones). `datasetsOf(scene)` is manifest.mjs's
 * `sceneDatasets` bound to the catalog.
 */
export function scenesNeedingToken(scenes, datasetsOf) {
  return scenes.filter((scene) =>
    datasetsOf(scene).some(
      (d) => d?.source?.kind === "ion" && d.source.token === "env",
    ),
  );
}
