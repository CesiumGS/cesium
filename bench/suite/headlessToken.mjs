// The ion token of a headless Dyno run (CS-1127, the owner's CS-1126 A).
//
// A headless `dyno suite run` serves the working tree frozen and built for
// production, and a production build never holds VITE_ION_TOKEN, by design
// (ionToken.ts's `envToken`, vite.config.ts's `keepEnvSecretsOut`). So every
// headless command (`suite run`, `suite images`, `suite coldstart`, `lab`,
// and the measurements that run them) resolves the token itself, at run
// time, in its own Node process, with `headlessToken`:
//
//   1. VITE_ION_TOKEN as the dev server sees it: from the environment, else
//      the env files at the root in Vite's order (`.env.development.local`,
//      `.env.development`, `.env.local`, `.env`, the first one that sets it);
//   1b. else, in a linked worktree whose development env files (ENV_FILES)
//      don't set it (CS-413), the same files of the main checkout, found
//      through git's common directory, for the token alone. Not when the
//      environment sets VITE_ION_TOKEN, even empty, and not in Dyno's own
//      trees and snapshots (any tree inside a folder named `.bench`, under
//      whichever worktree made it), which hold no token
//      (copyEnvWithoutToken). Only headless runs do this: a dev server reads
//      its own tree's env files alone, so an executor copies `.env.local`
//      into its worktree (`cp -p`);
//   2. else the token pasted in Dyno and remembered, which Dyno's dev
//      server saved on this machine (ionTokenStore.mjs: a mode-600 file in
//      Dyno's state folder);
//   3. else, on macOS, and only when something in the run needs the
//      person's own token, the login Keychain's generic password under the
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
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import process from "node:process";
import {
  BUILD_SECRET_NAMES,
  ION_TOKEN_NAME,
  SHARE_KEY_NAMES,
} from "../../scripts/buildSecretNames.ts";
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

/**
 * Where a pasted share key is kept in the page, by env name: shareKeys.ts's
 * storage keys (a test holds the two together). Storage keys, not secrets.
 */
export const SHARE_KEY_STORAGE = {
  VITE_GOOGLE_MAPS_KEY: "viewer.googleMapsKey",
  VITE_ITWIN_SHARE_KEY: "viewer.itwinShareKey",
};

/** What a hidden token reads as. */
export const HIDDEN = "<token hidden>";

const nonEmpty = (value) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

/**
 * The env files the dev server reads, lowest priority first (Vite's order
 * for its development mode): a later file overrides an earlier one, and a
 * variable already in the environment overrides them all.
 */
export const ENV_FILES = [
  ".env",
  ".env.local",
  ".env.development",
  ".env.development.local",
];

// dotenv's line grammar, as Vite parses env files: `KEY=value` or
// `export KEY=value`, the value single-, double- or back-quoted (quotes may
// span lines), else up to an inline `#` comment.
const ENV_LINE =
  /(?:^|^)\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?(?:$|$)/gm;

/** An env file's variables, as dotenv (and so Vite) reads them. */
export function parseEnv(text) {
  const out = {};
  const lines = text.replace(/\r\n?/gm, "\n");
  for (const match of lines.matchAll(ENV_LINE)) {
    let value = (match[2] ?? "").trim();
    const quote = value[0];
    value = value.replace(/^(['"`])([\s\S]*)\1$/gm, "$2");
    if (quote === '"') {
      value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
    }
    out[match[1]] = value;
  }
  return out;
}

/**
 * The variable `name` as the dev server would see it, and where it came
 * from: the environment first (set there, even empty, it decides, as in
 * Vite), else the highest-priority env file at `root` that sets it
 * (ENV_FILES). Parsed here, never printed.
 */
export function envFileValue(root, name, env = process.env) {
  if (Object.hasOwn(env, name)) {
    const value = nonEmpty(env[name]);
    return {
      value,
      from: value ? "the environment" : undefined,
    };
  }
  let value;
  let from;
  for (const file of ENV_FILES) {
    const path = join(root, file);
    if (!existsSync(path)) {
      continue;
    }
    const vars = parseEnv(readFileSync(path, "utf8"));
    if (Object.hasOwn(vars, name)) {
      value = vars[name];
      from = file;
    }
  }
  const found = nonEmpty(value);
  return found ? { value: found, from } : { value: undefined, from: undefined };
}

/** VITE_ION_TOKEN as the dev server would see it (`envFileValue`). */
export function envFileToken(root, env = process.env) {
  const { value, from } = envFileValue(root, ION_TOKEN_NAME, env);
  return { token: value, from };
}

/** Whether any env file at `root` sets VITE_ION_TOKEN (even to nothing). */
function envFilesSetToken(root) {
  return ENV_FILES.some((name) => {
    const file = join(root, name);
    return (
      existsSync(file) &&
      Object.hasOwn(parseEnv(readFileSync(file, "utf8")), "VITE_ION_TOKEN")
    );
  });
}

/**
 * The main checkout's root when `root` is a linked worktree of it, else
 * undefined: `root` is the main checkout, not in a git repository, or one of
 * Dyno's own trees (frozen trees and snapshots, which hold no token), that is
 * any tree inside a folder named `.bench`, whichever worktree made it. Found
 * through git's common directory, `<main checkout>/.git`.
 */
export function mainCheckoutRoot(root, { run = execFileSync } = {}) {
  if (inBenchFolder(root)) {
    return undefined;
  }
  try {
    const common = String(
      run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 10_000,
      }),
    ).trim();
    if (!common || basename(common) !== ".git") {
      return undefined;
    }
    const main = dirname(common);
    return realpathOrSelf(root) === realpathOrSelf(main) ? undefined : main;
  } catch {
    return undefined;
  }
}

/** Whether `root`, or a folder it is in, is named `.bench` (Dyno's trees). */
function inBenchFolder(root) {
  return realpathOrSelf(root).split(sep).includes(".bench");
}

function realpathOrSelf(path) {
  try {
    return realpathSync(resolve(path));
  } catch {
    return resolve(path);
  }
}

/**
 * VITE_ION_TOKEN from the main checkout's env files, for a linked worktree
 * whose env files don't set it; undefined otherwise. Parsed here, never
 * printed.
 */
export function mainCheckoutToken(root, { main } = {}) {
  if (envFilesSetToken(root)) {
    return { token: undefined, from: undefined };
  }
  const mainRoot = main ?? mainCheckoutRoot(root);
  // An empty environment: the caller has already read the real one.
  return mainRoot
    ? envFileToken(mainRoot, {})
    : { token: undefined, from: undefined };
}

/**
 * The share keys a headless run passes to its pages (CS-359), by env name:
 * VITE_GOOGLE_MAPS_KEY and VITE_ITWIN_SHARE_KEY as the dev server sees
 * them (`envFileValue`); only those that are set. Held in memory and seeded
 * into each page (`seedToken`'s `keys`), since no build holds one.
 */
export function headlessKeys(root, env = process.env) {
  const keys = {};
  for (const name of SHARE_KEY_NAMES) {
    const { value } = envFileValue(root, name, env);
    if (value) {
      keys[name] = value;
    }
  }
  return keys;
}

/**
 * Every secret name read as `undefined` (scripts/buildSecretNames.ts): the
 * `define` buildBench gives a build, and `headlessDevServer` a dev server.
 */
export const SECRETS_UNDEFINED = Object.fromEntries(
  BUILD_SECRET_NAMES.map((name) => [`import.meta.env.${name}`, "undefined"]),
);

/**
 * A Vite dev server for a headless run (CS-359): `createServer(config)`,
 * except that no page it serves can read the ion token or a share key from
 * the env files or the environment. Its pages then get a key only when the
 * run seeds one, as production-built pages do, so withholding a key is one
 * switch and the run's record says what the pages had.
 *
 * - The three names read as `undefined` (SECRETS_UNDEFINED), over the
 *   tree's own config, whatever commit it is, and over any `define` a
 *   plugin's `config` hook returns: a last plugin (`enforce: "post"`) sets
 *   them again after every other plugin's.
 * - Its env files are copies without them (`copyEnvWithoutToken`) in a
 *   temporary `envDir`, so `import.meta.env` as a whole holds none either;
 *   the tree's other settings stay.
 * - They are out of `env` (this process's environment) while Vite reads
 *   its config, since Vite's `loadEnv` takes VITE_ names from there too.
 *
 * Interactive dev servers (`npm run dev`, `dyno serve`, the owner's own
 * browser) don't come through here: they keep the env-file fallback. Only
 * a headless command's servers do: `suite run --dev` and its snapshots,
 * `suite images`, `lab` and `trace`.
 */
export async function headlessDevServer(
  createServer,
  config,
  { env = process.env } = {},
) {
  const from = config.envDir ?? config.root ?? process.cwd();
  const envDir = mkdtempSync(join(tmpdir(), "dyno-headless-env-"));
  for (const file of ENV_FILES) {
    copyEnvWithoutToken(join(from, file), join(envDir, file));
  }
  process.once("exit", () => rmSync(envDir, { recursive: true, force: true }));
  const held = BUILD_SECRET_NAMES.filter((name) => Object.hasOwn(env, name)).map(
    (name) => [name, env[name]],
  );
  for (const [name] of held) {
    delete env[name];
  }
  try {
    return await createServer({
      ...config,
      envDir,
      define: { ...config.define, ...SECRETS_UNDEFINED },
      plugins: [...(config.plugins ?? []), secretsUndefinedLast()],
    });
  } finally {
    for (const [name, value] of held) {
      env[name] = value;
    }
  }
}

/**
 * A plugin whose `config` hook runs after every other plugin's and sets
 * SECRETS_UNDEFINED again, so no plugin's `define` can give a headless dev
 * server's pages a secret.
 */
function secretsUndefinedLast() {
  return {
    name: "dyno-headless-secrets-undefined",
    enforce: "post",
    // order "post" too: Vite sorts config hooks by their own order, so enforce alone isn't last (CS-413 check, Minor 1).
    config: { order: "post", handler: () => ({ define: { ...SECRETS_UNDEFINED } }) },
  };
}

/** Where a tree that reads the share keys at run time keeps them. */
export const SHARE_KEYS_MODULE = join("bench", "suite", "shareKeys.ts");

/**
 * The share keys a run may seed, given the trees it serves (`trees`: each
 * served harness root with a label, such as its commit). A tree from before
 * CS-359 has no SHARE_KEYS_MODULE: its build reads VITE_GOOGLE_MAPS_KEY as
 * `undefined` and loads Google's tiles through ion's shared key, while a
 * newer tree with a seeded key calls Google directly. So when any served
 * tree lacks the module, the Google key is withheld from every page, and
 * every configuration takes ion's path. `withheld` says which and why, for
 * the run's log and its record; it never holds a value.
 */
export function keysForTrees(keys, trees, { exists = existsSync } = {}) {
  const older = trees.filter(
    ({ root }) => !exists(join(root, SHARE_KEYS_MODULE)),
  );
  if (!keys.VITE_GOOGLE_MAPS_KEY || !older.length) {
    return { keys, withheld: undefined };
  }
  const rest = { ...keys };
  delete rest.VITE_GOOGLE_MAPS_KEY;
  const labels = [...new Set(older.map(({ label }) => label))];
  return {
    keys: rest,
    withheld: {
      names: ["VITE_GOOGLE_MAPS_KEY"],
      trees: labels,
      note: `the Google Maps key is withheld from every page: ${labels.join(", ")} predate${labels.length === 1 ? "s" : ""} CS-359 (no ${SHARE_KEYS_MODULE}) and load Google's tiles through ion's shared key, so every configuration does`,
    },
  };
}

/** How the run's secrets read in a message: by kind, never by value. */
export function secretKinds(token, keys = {}) {
  const kinds = [
    ...(token ? ["the ion token"] : []),
    ...(keys.VITE_GOOGLE_MAPS_KEY ? ["the Google Maps key"] : []),
    ...(keys.VITE_ITWIN_SHARE_KEY ? ["the iTwin share key"] : []),
  ];
  return kinds.length > 1
    ? `${kinds.slice(0, -1).join(", ")} and ${kinds.at(-1)}`
    : (kinds[0] ?? "the ion token");
}

/**
 * Copies the env file `from` to `to` without VITE_ION_TOKEN, and without
 * the share keys (CS-359) (mode 600), or
 * removes `to` when `from` doesn't exist. Frozen trees and snapshots
 * (frozen.mjs, snapshot.mjs) keep their other settings this way, while no
 * build of any commit can hold the token: commits from before 2026-11-07
 * read VITE_ION_TOKEN in production code, and a run seeds the token into
 * its pages instead.
 */
export function copyEnvWithoutToken(from, to) {
  if (!existsSync(from)) {
    rmSync(to, { force: true });
    return;
  }
  // dotenv's own grammar (line endings normalized first, as it does): each
  // entry of a secret's name goes whole, a quoted value over several lines too.
  const text = readFileSync(from, "utf8").replace(/\r\n?/g, "\n");
  const kept = text.replace(ENV_LINE, (entry, key) =>
    BUILD_SECRET_NAMES.includes(key) ? "" : entry,
  );
  if (BUILD_SECRET_NAMES.some((name) => Object.hasOwn(parseEnv(kept), name))) {
    throw new Error(
      "couldn't copy the env file without its secrets; nothing was copied",
    );
  }
  rmSync(to, { force: true });
  writeFileSync(to, kept, { mode: 0o600 });
}

/** VITE_ION_TOKEN from the env files at `root` (and `env`), or undefined. */
export const envLocalToken = (root, env = process.env) =>
  envFileToken(root, env).token;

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
 * The run's token and where it came from: VITE_ION_TOKEN as the dev server
 * sees it (the environment, then the env files in Vite's order); then, in a
 * linked worktree whose env files don't set it, and unless the environment
 * sets it (even empty) or the tree is one of Dyno's own under `.bench`, the
 * main checkout's env files; then the token pasted in Dyno and saved on this
 * machine; then the Keychain. Every headless command calls this. With
 * `needed: false` (nothing in the run needs the person's own token) the
 * Keychain isn't read. `note` says where it came from, or where none was
 * found; it never holds the token.
 */
export function headlessToken(
  root,
  {
    env = process.env,
    needed = true,
    // A linked worktree whose env files don't set the token: the main checkout's.
    main = () => mainCheckoutToken(root),
    saved = () => readSavedToken(env),
    // DYNO_TOKEN_KEYCHAIN=off: never read the Keychain.
    keychain = () =>
      env.DYNO_TOKEN_KEYCHAIN === "off" ? undefined : keychainToken(),
    platform = process.platform,
  } = {},
) {
  const fromFile = envFileToken(root, env);
  if (fromFile.token) {
    return {
      token: fromFile.token,
      source: "env",
      note: `ion token: VITE_ION_TOKEN from ${fromFile.from}, held in memory and seeded into each page`,
    };
  }
  // An environment that sets VITE_ION_TOKEN, even empty, decides, as in Vite.
  const fromMain = Object.hasOwn(env, ION_TOKEN_NAME)
    ? { token: undefined, from: undefined }
    : main();
  if (fromMain.token) {
    return {
      token: fromMain.token,
      source: "env",
      note: `ion token: VITE_ION_TOKEN from the main checkout's ${fromMain.from} (this worktree has none), held in memory and seeded into each page`,
    };
  }
  const fromDyno = saved();
  if (fromDyno) {
    return {
      token: fromDyno,
      source: "saved",
      note: "ion token: the one pasted in Dyno and remembered, saved on this machine; held in memory and seeded into each page",
    };
  }
  const fromKeychain = needed && platform === "darwin" ? keychain() : undefined;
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
    note: `ion token: none (no VITE_ION_TOKEN in the environment or ${ENV_FILES.join(", ")} here or in the main checkout, none pasted in Dyno and remembered${
      platform !== "darwin"
        ? ""
        : needed
          ? `, and no "${KEYCHAIN_SERVICE}" item in the login Keychain`
          : "; the Keychain isn't read, since nothing in this run needs one"
    })`,
  };
}

/**
 * Why a run is refused: `ids` (scenes or suites) need the person's own ion
 * token and the run has none; where to get one; and, when `rest` names
 * the run without them, that command.
 */
export function needsTokenMessage(ids, rest) {
  return `${ids.join(", ")} need${ids.length === 1 ? "s" : ""} a Cesium ion token, and this run has none: set VITE_ION_TOKEN in .env.local at the repository root, paste one in Dyno and turn on Remember (it is then saved on this machine), or add a login Keychain item with the service name ${KEYCHAIN_SERVICE} (the dyno skill says how)${rest ? `; or run the rest alone (${rest})` : ""}`;
}

/**
 * `headlessToken`'s answer, with the run's share keys (`headlessKeys`) and
 * the redactor for the token and the keys.
 */
export function runIon(root, options = {}) {
  const found = headlessToken(root, options);
  const keys = headlessKeys(root, options.env);
  return {
    ...found,
    keys,
    redact: redactor(found.token, Object.values(keys)),
  };
}

/**
 * Marks this process's dev servers as a headless run's: their token store
 * answers whether a token is saved, and refuses to save or clear one
 * (ionTokenStore.mjs). Only the server the person uses changes it.
 */
export function markHeadlessServers(env = process.env) {
  env.DYNO_TOKEN_STORE = "read-only";
}

/**
 * Points this process's DYNO_STATE at an empty temporary folder (removed
 * when the process exits), once the run's token is resolved. Servers the
 * run starts, in this process or as children, then find no saved token,
 * even those running another tree's vite.config.ts with an older token
 * store that answered GET with the token. In a run's process only Dyno's
 * measurement records and this store read DYNO_STATE, and a run writes
 * neither. Returns the folder.
 */
export function isolateTokenStore(env = process.env) {
  const dir = mkdtempSync(join(tmpdir(), "dyno-no-token-store-"));
  env.DYNO_STATE = dir;
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether `origin` is this machine's: localhost, 127.0.0.1 or [::1]. */
export function isLoopbackOrigin(origin) {
  try {
    return LOOPBACK_HOSTS.has(new URL(origin).hostname);
  } catch {
    return false;
  }
}

/** Refuses origins off this machine unless `allowRemote` (named by `flag`). */
export function checkSeedOrigins(
  origins,
  { allowRemote = false, flag, what = "the ion token" } = {},
) {
  if (allowRemote) {
    return;
  }
  const away = origins.filter((o) => o && !isLoopbackOrigin(o));
  if (away.length) {
    throw new Error(
      `${what} go${/ and /.test(what) ? "" : "es"} only to pages served from this machine (localhost, 127.0.0.1 or [::1]), not ${away.map((o) => new URL(o).origin).join(", ")}${flag ? `; ${flag} allows it` : ""}`,
    );
  }
}

/**
 * Seeds `token` (and the share keys in `keys`, by env name: SHARE_KEY_STORAGE)
 * into every page of `context` (a Playwright BrowserContext or Page) before
 * its scripts run: sessionStorage under TOKEN_KEY (and each key's storage
 * name), on the run's own origins only (`origins`), so no other site's frame
 * gets them. Origins off this machine are refused unless `allowRemote`. The
 * values go as the init script's argument, never in a URL or a file.
 * Playwright sends that script to the browser in a protocol message, so
 * `DEBUG=pw:protocol` would print them: never set it on a run with a token
 * or a key.
 */
export async function seedToken(
  context,
  token,
  origins,
  { allowRemote = false, keys = {} } = {},
) {
  const entries = [
    ...(token ? [[TOKEN_KEY, token]] : []),
    ...Object.entries(keys)
      .filter(([name, value]) => value && SHARE_KEY_STORAGE[name])
      .map(([name, value]) => [SHARE_KEY_STORAGE[name], value]),
  ];
  if (!entries.length) {
    return;
  }
  checkSeedOrigins(origins, { allowRemote, what: secretKinds(token, keys) });
  const allowed = [...new Set(origins.filter(Boolean))].map(
    (o) => new URL(o).origin,
  );
  await context.addInitScript(
    ([pairs, own]) => {
      try {
        if (own.includes(globalThis.location.origin)) {
          for (const [key, value] of pairs) {
            globalThis.sessionStorage.setItem(key, value);
          }
        }
      } catch {
        // Storage blocked (an opaque origin): the page has none.
      }
    },
    [entries, allowed],
  );
}

/**
 * `token` as it could appear in text: as is, URL-encoded, and in base64
 * (with and without padding) and base64url. None for a token shorter than
 * 8 characters.
 */
export function tokenForms(token) {
  if (!token || token.length < 8) {
    return [];
  }
  const base64 = Buffer.from(token, "utf8").toString("base64");
  return [
    ...new Set([
      token,
      encodeURIComponent(token),
      base64,
      base64.replace(/=+$/, ""),
      Buffer.from(token, "utf8").toString("base64url"),
    ]),
  ];
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A function that hides `token` and each of `more` (the share keys; as is,
 * URL-encoded, and in base64 and base64url) and anything shaped like a
 * token (a JWT, an `access_token=` query value) in a string. With none it
 * still hides the shapes.
 */
export function redactor(token, more = []) {
  const forms = [token, ...more].flatMap(tokenForms);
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
