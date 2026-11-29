// Sealing and naming (CS-734; docs/design/benchmark-devices-and-sharing.md,
// section 2, "Sealing and naming"). Everything that leaves the device is
// sealed; local copies stay plain. Node's own crypto only.
//
// A sealed object is a 22-byte header, then the ciphertext, then GCM's
// 16-byte tag:
//
//   bytes 0-3    "DYNO"
//   byte  4      format version (1)
//   byte  5      flags: bit 0, the plaintext was gzipped (records; images
//                are stored as they are)
//   bytes 6-9    key version, unsigned big-endian
//   bytes 10-21  a random 96-bit nonce
//
// AES-256-GCM under the content key of that version, with the header and
// the object's name as additional data: a changed byte anywhere, an object
// moved to another name, or a header edited to name another key version
// fails the tag, and opening refuses it.
//
// A blob's name is HMAC-SHA256 of its plaintext under the naming key, in
// hex: it deduplicates within the store and says nothing without the key.
// Opening a blob recomputes the HMAC, so its integrity doesn't rest on
// whoever held the bytes.
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

const MAGIC = Buffer.from("DYNO", "latin1");
const FORMAT = 1;
const HEADER_BYTES = 22;
const TAG_BYTES = 16;
const GZIP = 1;

/** A refusal to open: the bytes, the name or the key don't belong together. */
export class SealError extends Error {
  constructor(message) {
    super(message);
    this.name = "SealError";
  }
}

const nameBytes = (name) => {
  if (typeof name !== "string" || name === "") {
    throw new TypeError("a sealed object needs its name");
  }
  return Buffer.from(name, "utf8");
};

/**
 * Seals `plaintext` (bytes or a string) for the object `name`. `gzip`
 * compresses first (records; not for PNG or JPEG).
 */
export function seal(
  name,
  plaintext,
  keyring,
  { gzip = false, version = keyring.current, random = randomBytes } = {},
) {
  const body = Buffer.from(plaintext);
  const header = Buffer.alloc(HEADER_BYTES);
  MAGIC.copy(header, 0);
  header[4] = FORMAT;
  header[5] = gzip ? GZIP : 0;
  header.writeUInt32BE(version, 6);
  random(12).copy(header, 10);
  const cipher = createCipheriv(
    "aes-256-gcm",
    keyring.contentKey(version),
    header.subarray(10, 22),
  );
  cipher.setAAD(Buffer.concat([header, nameBytes(name)]));
  const encrypted = Buffer.concat([
    cipher.update(gzip ? gzipSync(body) : body),
    cipher.final(),
  ]);
  return Buffer.concat([header, encrypted, cipher.getAuthTag()]);
}

/** The header's fields, or a SealError for bytes that aren't a sealed object. */
export function sealedHeader(sealed) {
  const bytes = Buffer.from(sealed);
  if (
    bytes.length < HEADER_BYTES + TAG_BYTES ||
    !bytes.subarray(0, 4).equals(MAGIC)
  ) {
    throw new SealError("not a sealed object");
  }
  if (bytes[4] !== FORMAT) {
    throw new SealError(`sealed in format ${bytes[4]}, which this Dyno doesn't know`);
  }
  if ((bytes[5] & ~GZIP) !== 0) {
    throw new SealError("sealed with flags this Dyno doesn't know");
  }
  return { gzip: (bytes[5] & GZIP) !== 0, version: bytes.readUInt32BE(6) };
}

/**
 * Opens a sealed object as the object `name`. Refuses (SealError) a changed
 * byte, another object's name, and a key version the keyring doesn't hold or
 * that isn't the one it was sealed with.
 */
export function open(name, sealed, keyring) {
  const bytes = Buffer.from(sealed);
  const { gzip, version } = sealedHeader(bytes);
  if (!keyring.has(version)) {
    throw new SealError(`sealed under key version ${version}, which this keyring doesn't hold`);
  }
  const header = bytes.subarray(0, HEADER_BYTES);
  const decipher = createDecipheriv(
    "aes-256-gcm",
    keyring.contentKey(version),
    header.subarray(10, 22),
  );
  decipher.setAAD(Buffer.concat([header, nameBytes(name)]));
  decipher.setAuthTag(bytes.subarray(bytes.length - TAG_BYTES));
  let body;
  try {
    body = Buffer.concat([
      decipher.update(bytes.subarray(HEADER_BYTES, bytes.length - TAG_BYTES)),
      decipher.final(),
    ]);
  } catch {
    throw new SealError(
      `${name} doesn't open: its bytes were changed, it was sealed for another name, or under another key`,
    );
  }
  return gzip ? gunzipSync(body) : body;
}

/** A blob's keyed hash: HMAC-SHA256 of its plaintext, in hex. */
export const blobHash = (plaintext, keyring, version = keyring.current) =>
  createHmac("sha256", keyring.namingKey(version))
    .update(Buffer.from(plaintext))
    .digest("hex");

const HASH = /^[0-9a-f]{64}$/;

/** The keyed hash a blob's object name ends with (`…/<hash>[.sealed]`). */
export function hashOfBlobName(name) {
  const last = String(name).split("/").pop().replace(/\.sealed$/, "");
  if (!HASH.test(last)) {
    throw new SealError(`${name} isn't a blob's name (a keyed hash)`);
  }
  return last;
}

/** Whether `plaintext` is the blob named `hash`, under any held key version. */
export function blobMatches(hash, plaintext, keyring, versions = keyring.versions) {
  const want = Buffer.from(hash, "hex");
  return versions.some((v) =>
    timingSafeEqual(Buffer.from(blobHash(plaintext, keyring, v), "hex"), want),
  );
}

/**
 * Opens a sealed blob and checks that its plaintext's HMAC, under the key
 * version it was sealed with, is its name.
 */
export function openBlob(name, sealed, keyring) {
  const hash = hashOfBlobName(name);
  const body = open(name, sealed, keyring);
  if (!blobMatches(hash, body, keyring, [sealedHeader(sealed).version])) {
    throw new SealError(`${name} opened, but its contents aren't the blob its name says`);
  }
  return body;
}

/** Seals a blob: its object name (`<prefix><hash>.sealed`) and its bytes. */
export function sealBlob(prefix, plaintext, keyring, options = {}) {
  const version = options.version ?? keyring.current;
  const name = `${prefix}${blobHash(plaintext, keyring, version)}.sealed`;
  return { name, sealed: seal(name, plaintext, keyring, options) };
}
