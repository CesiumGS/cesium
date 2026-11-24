// The ion token pasted in Dyno, saved on this machine for headless runs
// (CS-1127, the owner's widening of CS-1126 A).
//
// When someone pastes a token in Dyno's ion token settings and has it
// remembered, the page sends it to its own dev server (in a request body,
// never a URL), and the server keeps it in one file outside the repository:
//
//   <DYNO_STATE, else ~/.cesium-bench/dyno>/secrets/ion-token
//
// The folder is mode 700 and the file mode 600, written whole (a temporary
// file renamed into place). Clearing the token in Dyno, or keeping it for
// the session only, deletes the file. Headless runs read the file directly,
// after VITE_ION_TOKEN (headlessToken.mjs). No page ever reads the token
// back: the endpoint says only whether one is saved, since any process on
// this machine can reach a loopback server and send any header.
//
// Why a file and not the Keychain: the only way to write a Keychain item
// from a server, `security add-generic-password -w <token>`, puts the token
// on a command line any process can read with `ps`; and a file works on
// every platform Dyno runs on. The Keychain stays a read-only source.
//
//   GET    <prefix>   { "saved": true } or { "saved": false }, never the token
//   PUT    <prefix>   { "token": "…" }   saves it
//   DELETE <prefix>                     clears it
//
// Every request must come from this machine (a loopback address, and a
// Host, or under HTTP/2 an :authority, of exactly localhost, 127.0.0.1 or
// [::1], with an optional port, so a rebound DNS name is refused) and from the dev server's own pages (the
// X-Dyno-Token header, which a cross-origin page could send only after a
// preflight that is never granted, and a same-origin Sec-Fetch-Site and
// Origin). PUT and DELETE are refused on a headless run's dev server
// (DYNO_TOKEN_STORE=read-only, set by the run: markHeadlessServers in
// headlessToken.mjs): only the server the person uses changes the token.
// Nothing about the token is logged, and no response echoes a request.

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { randomBytes } from "node:crypto";

/** Where the endpoint listens on the dev server. */
export const TOKEN_ENDPOINT = "/dyno-api/ion-token";
/** The header the dev server's pages send with every request. */
export const TOKEN_HEADER = "x-dyno-token";
/** The largest body a save accepts, bytes. */
export const MAX_TOKEN_BODY = 8 * 1024;

/** The saved token's file: inside Dyno's state folder, never the repository. */
export function tokenStoreFile(env = process.env) {
  const state = env.DYNO_STATE ?? join(homedir(), ".cesium-bench", "dyno");
  return join(state, "secrets", "ion-token");
}

/** Whether `token` could be an ion token: one line of printable ASCII. */
export const plausibleToken = (token) =>
  typeof token === "string" &&
  token.length >= 8 &&
  token.length <= 4096 &&
  /^[\x21-\x7e]+$/.test(token);

/** The saved token, or undefined. Never printed. */
export function readSavedToken(env = process.env) {
  const file = tokenStoreFile(env);
  try {
    const token = readFileSync(file, "utf8").trim();
    return plausibleToken(token) ? token : undefined;
  } catch {
    return undefined;
  }
}

/** Saves `token` (mode 600, in a mode-700 folder), replacing any. */
export function writeSavedToken(token, env = process.env) {
  if (!plausibleToken(token)) {
    throw new Error("not an ion token");
  }
  const file = tokenStoreFile(env);
  const dir = join(file, "..");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(temporary, `${token}\n`, { mode: 0o600, flag: "wx" });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** Clears the saved token. */
export function clearSavedToken(env = process.env) {
  rmSync(tokenStoreFile(env), { force: true });
}

/** Whether the saved token's file exists. */
export const hasSavedToken = (env = process.env) =>
  existsSync(tokenStoreFile(env));

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * A Host header's name, exactly as sent (no normalizing: `127.1` and
 * `localhost.` stay themselves), without its port; undefined if malformed.
 */
export function hostName(host) {
  if (typeof host !== "string" || !host) {
    return undefined;
  }
  const match = /^(\[[0-9a-fA-F:.]+\]|[^:[\]]+)(?::(\d{1,5}))?$/.exec(host);
  return match?.[1].toLowerCase();
}

/** Whether a request comes from this machine and the dev server's own pages. */
export function fromThisMachine(req) {
  if (!LOOPBACK.has(req.socket?.remoteAddress ?? "")) {
    return false;
  }
  const headers = req.headers ?? {};
  // HTTP/1.1 sends Host; HTTP/2 (the dev server's --https) sends the
  // :authority pseudo-header instead (req.authority in Node's compat API).
  // Either is checked exactly as sent.
  const host =
    typeof headers.host === "string"
      ? headers.host
      : typeof req.authority === "string"
        ? req.authority
        : typeof headers[":authority"] === "string"
          ? headers[":authority"]
          : "";
  if (!LOCAL_HOSTS.has(hostName(host) ?? "")) {
    return false;
  }
  if (headers[TOKEN_HEADER] !== "1") {
    return false;
  }
  const site = headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin") {
    return false;
  }
  if (typeof headers.origin === "string") {
    try {
      return new URL(headers.origin).host === host;
    } catch {
      return false;
    }
  }
  return true;
}

/** A request's body, at most MAX_TOKEN_BODY bytes, or undefined past it. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size <= MAX_TOKEN_BODY) {
        chunks.push(chunk);
      }
    });
    req.on("end", () =>
      resolve(
        size <= MAX_TOKEN_BODY ? Buffer.concat(chunks).toString("utf8") : null,
      ),
    );
    req.on("error", reject);
  });
}

/**
 * The endpoint's handler (connect-style): answers requests to `prefix` and
 * passes everything else on. `env` says where the store is.
 */
export function tokenStoreHandler({
  prefix = TOKEN_ENDPOINT,
  env = process.env,
} = {}) {
  return async (req, res, next) => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== prefix) {
      next();
      return;
    }
    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader("Cache-Control", "no-store");
      if (body === undefined) {
        res.end();
      } else {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(body));
      }
    };
    if (!fromThisMachine(req)) {
      send(403, { error: "only this machine's Dyno pages" });
      return;
    }
    try {
      const readOnly = env.DYNO_TOKEN_STORE === "read-only";
      if (req.method === "GET") {
        // Whether one is saved, never the token itself.
        send(200, { saved: readSavedToken(env) !== undefined });
      } else if (
        readOnly &&
        (req.method === "PUT" || req.method === "DELETE")
      ) {
        send(403, {
          error: "a headless run's server: change the token in Dyno",
        });
      } else if (req.method === "PUT") {
        const type = String(req.headers["content-type"] ?? "");
        if (!type.startsWith("application/json")) {
          send(415, { error: "a JSON body" });
          return;
        }
        const text = await readBody(req);
        let token;
        try {
          token = text === null ? undefined : JSON.parse(text)?.token;
        } catch {
          token = undefined;
        }
        if (!plausibleToken(token)) {
          send(400, { error: "not an ion token" });
          return;
        }
        writeSavedToken(token, env);
        send(204);
      } else if (req.method === "DELETE") {
        clearSavedToken(env);
        send(204);
      } else {
        res.setHeader("Allow", "GET, PUT, DELETE");
        send(405, { error: "GET, PUT or DELETE" });
      }
    } catch {
      send(500, { error: "the token store failed" });
    }
  };
}

/** Dyno's dev server's token store endpoint (a Vite plugin, dev only). */
export function ionTokenStore(options = {}) {
  return {
    name: "dyno-ion-token-store",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(tokenStoreHandler(options));
    },
  };
}
