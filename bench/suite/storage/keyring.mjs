// The store's keyring (CS-734; docs/design/benchmark-devices-and-sharing.md,
// section 2, "Sealing and naming" and "Credentials"): a content key that
// seals objects (AES-256-GCM) and a naming key that names blobs
// (HMAC-SHA256), each 32 random bytes, in numbered versions.
//
// It lives in one file outside the repository, in Dyno's state folder:
//
//   <DYNO_STATE, else ~/.cesium-bench/dyno>/secrets/store-keyring.json
//
// The folder is mode 700 and the file mode 600, written whole and never
// overwritten (a temporary file linked into place). A new version is added
// for new writes; old versions stay, so old objects stay readable.
//
// No key ever reaches output: a Keyring prints, logs and serializes as its
// version numbers only (toJSON and util.inspect), and its keys are reachable
// only through `contentKey` and `namingKey`, which the sealing code calls.
// Joining another device's keyring and the OS keychain are CS-735's (B3).
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { inspect } from "node:util";
import { writeDurable } from "./durable.mjs";
import { stateDirectory } from "./paths.mjs";

const FORMAT = 1;
const KEY_BYTES = 32;

/** The keyring's file. */
export const keyringFile = (env = process.env) =>
  join(stateDirectory(env), "secrets", "store-keyring.json");

export class Keyring {
  #versions;
  /** The version new writes use. */
  current;

  /**
   * @param {Map<number, {content: Buffer, naming: Buffer}>} versions
   * @param {number} current
   */
  constructor(versions, current) {
    if (!versions.has(current)) {
      throw new Error(`the keyring has no key version ${current}`);
    }
    for (const [v, k] of versions) {
      if (
        !Number.isInteger(v) ||
        v < 1 ||
        k.content?.length !== KEY_BYTES ||
        k.naming?.length !== KEY_BYTES
      ) {
        throw new Error(`the keyring's key version ${v} isn't two 32-byte keys`);
      }
    }
    this.#versions = versions;
    this.current = current;
  }

  /** The key versions held, oldest first. */
  get versions() {
    return [...this.#versions.keys()].sort((a, b) => a - b);
  }

  has(version) {
    return this.#versions.has(version);
  }

  #key(version, which) {
    const keys = this.#versions.get(version);
    if (!keys) {
      throw new Error(`no key version ${version} in this keyring`);
    }
    return keys[which];
  }

  contentKey(version = this.current) {
    return this.#key(version, "content");
  }

  namingKey(version = this.current) {
    return this.#key(version, "naming");
  }

  /** A keyring with one more version, current for new writes. */
  withNewVersion(random = randomBytes) {
    const next = Math.max(...this.versions) + 1;
    const versions = new Map(this.#versions);
    versions.set(next, {
      content: random(KEY_BYTES),
      naming: random(KEY_BYTES),
    });
    return new Keyring(versions, next);
  }

  /** The keyring's file body. Only the keyring's own file holds it. */
  serializeForKeyringFileOnly() {
    return `${JSON.stringify({
      format: FORMAT,
      current: this.current,
      versions: Object.fromEntries(
        this.versions.map((v) => [
          v,
          {
            content: this.#key(v, "content").toString("base64"),
            naming: this.#key(v, "naming").toString("base64"),
          },
        ]),
      ),
    })}\n`;
  }

  toJSON() {
    return { current: this.current, versions: this.versions };
  }

  toString() {
    return `Keyring(versions ${this.versions.join(", ")}; current ${this.current})`;
  }

  [inspect.custom]() {
    return this.toString();
  }
}

/** A keyring with one fresh version (tests pass their own `random`). */
export const newKeyring = (random = randomBytes) =>
  new Keyring(
    new Map([[1, { content: random(KEY_BYTES), naming: random(KEY_BYTES) }]]),
    1,
  );

/** Reads a keyring file's body. Refuses anything malformed. */
export function parseKeyring(text) {
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error("the store's keyring isn't readable");
  }
  if (body?.format !== FORMAT || typeof body.versions !== "object") {
    throw new Error("the store's keyring isn't in a format this Dyno knows");
  }
  const versions = new Map();
  for (const [v, k] of Object.entries(body.versions)) {
    versions.set(Number(v), {
      content: Buffer.from(String(k?.content ?? ""), "base64"),
      naming: Buffer.from(String(k?.naming ?? ""), "base64"),
    });
  }
  return new Keyring(versions, Number(body.current));
}

/** The keyring, or undefined when none has been made. */
export function readKeyring(env = process.env) {
  const file = keyringFile(env);
  if (!existsSync(file)) {
    return undefined;
  }
  return parseKeyring(readFileSync(file, "utf8"));
}

/**
 * Writes `keyring` as the file. With `replace`, an existing file is replaced
 * whole (a new version added); without it, an existing file is never touched
 * and the one there wins.
 */
export function writeKeyring(
  keyring,
  env = process.env,
  { replace = false } = {},
) {
  const file = keyringFile(env);
  const dir = join(file, "..");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  // Flushed to disk before it takes the name, and the folder after: a power
  // loss can't leave an empty keyring that every later run refuses.
  writeDurable(file, keyring.serializeForKeyringFileOnly(), {
    mode: 0o600,
    replace,
  });
  return readKeyring(env);
}

/** The keyring, made on first use. */
export const ensureKeyring = (env = process.env, random = randomBytes) =>
  readKeyring(env) ?? writeKeyring(newKeyring(random), env);
