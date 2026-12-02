// The one verified fetcher: setup's grid and catalog downloads and the dev
// server's grid cache both use it. Nothing it fetches is kept unless it has
// exactly the expected length and SHA-256.
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  fstatSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { basename, dirname } from "node:path";

const DEFAULT_STALL_MS = 60_000;
const DEFAULT_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 2_000;

/** `redirect: "error"` rejects with a TypeError whose cause names the redirect. */
const isRedirect = (error) =>
  /redirect/i.test(`${error?.message} ${error?.cause?.message}`);

/** A refusal no retry can fix: a wrong hash, length or status class. */
class Refused extends Error {}

/**
 * Downloads `url` to `path`, verified against `expected`.
 *
 * Redirects are not followed (a mirror answering with one is an error). The
 * timeout bounds a stall, not the transfer: an attempt aborts when the
 * connection or the headers take longer than `stallMs` (default 60,000), or
 * when no body bytes arrive for `stallMs`. A large file on a slow but moving
 * link finishes. A failed or stalled attempt (network error, stall, HTTP 5xx,
 * a body that ends short) is retried `retries` more times (default 2), waiting
 * `retryDelayMs` (default 2,000) between tries; a wrong hash, a body past the
 * length, an HTTP 4xx or a redirect is final. After the last try it throws,
 * naming the file, the URL and the last error.
 *
 * Each try writes its own `<path>.<random>.partial` (two calls for one path
 * never share a file; the last verified writer wins), abandoned as soon as it
 * passes `expected.bytes`; a wrong length, a wrong stored size or a wrong hash
 * deletes the partial file. Only a verified file is renamed to `path`, so an
 * existing file at `path` survives a refused refresh.
 *
 * Callers: setup's frames data and catalog (`frameData.mjs`), PROJ grids
 * (`projGrids.mjs`), the sky pack (`skyPack.mjs`), the STEP samples
 * (`stepSamples.mjs`) and the handbook font (`handbookData.mjs`).
 *
 * @param {string} url
 * @param {string} path
 * @param {{ sha256: string; bytes: number }} expected
 * @param {{ fetch?: typeof fetch; stallMs?: number; retries?: number; retryDelayMs?: number }} [options]
 * @returns {Promise<void>}
 */
export async function verifiedDownload(url, path, expected, options = {}) {
  const {
    fetch: fetcher = fetch,
    stallMs = DEFAULT_STALL_MS,
    retries = DEFAULT_RETRIES,
    retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  } = options;
  const name = basename(path);
  let last;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
    try {
      await attemptDownload(url, path, expected, fetcher, stallMs);
      return;
    } catch (error) {
      last = error;
      if (error instanceof Refused || isRedirect(error)) {
        last = error instanceof Refused ? error : new Refused(String(error), { cause: error });
        break;
      }
    }
  }
  const message = last instanceof Error ? last.message : String(last);
  const tried = retries > 0 && !(last instanceof Refused);
  const suffix = tried ? ` (${url}, after ${retries + 1} tries)` : "";
  throw last instanceof Error && message.startsWith(`${name}:`)
    ? new Error(`${message}${suffix}`, { cause: last })
    : new Error(`${name}: ${url} failed${tried ? ` after ${retries + 1} tries` : ""}: ${String(last)}`, {
        cause: last,
      });
}

/** One try. Throws `Refused` for a final refusal, any other error to retry. */
async function attemptDownload(url, path, expected, fetcher, stallMs) {
  const name = basename(path);
  // Its own partial file per try, so concurrent calls never share one.
  const partial = `${path}.${randomUUID()}.partial`;
  const controller = new AbortController();
  let timer;
  const { promise: stalled, reject: stallReject } = Promise.withResolvers();
  stalled.catch(() => {});
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const error = new Error(`${name}: no data for ${stallMs} ms from ${url}`);
      controller.abort(error);
      stallReject(error);
    }, stallMs);
  };
  const guarded = (promise) => Promise.race([promise, stalled]);
  let fd;
  try {
    arm();
    const response = await guarded(
      fetcher(url, { redirect: "error", signal: controller.signal }),
    );
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel().catch(() => {});
      const error = `${name}: HTTP ${response.status} from ${url}`;
      throw response.status >= 400 && response.status < 500
        ? new Refused(error)
        : new Error(error);
    }
    mkdirSync(dirname(path), { recursive: true });
    fd = openSync(partial, "wx");
    const hash = createHash("sha256");
    const reader = response.body.getReader();
    let received = 0;
    for (;;) {
      arm();
      const { done, value } = await guarded(reader.read());
      if (done) {
        break;
      }
      received += value.byteLength;
      if (received > expected.bytes) {
        await reader.cancel().catch(() => {});
        throw new Refused(
          `${name}: more than ${expected.bytes} bytes from ${url}; refused`,
        );
      }
      hash.update(value);
      for (let at = 0; at < value.byteLength;) {
        const n = writeSync(fd, value, at, value.byteLength - at);
        if (n <= 0) {
          throw new Refused(`${name}: write to ${partial} stalled; refused`);
        }
        at += n;
      }
    }
    if (received !== expected.bytes) {
      throw new Error(
        `${name}: ${received} bytes, expected ${expected.bytes}; refused`,
      );
    }
    const actual = hash.digest("hex");
    if (actual !== expected.sha256) {
      throw new Refused(
        `${name}: SHA-256 mismatch (expected ${expected.sha256}, got ${actual}); refused`,
      );
    }
    // The stored file, not just the stream, must be the verified length.
    const stored = fstatSync(fd).size;
    if (stored !== expected.bytes) {
      throw new Refused(
        `${name}: ${stored} bytes stored, expected ${expected.bytes}; refused`,
      );
    }
    const done = fd;
    fd = undefined;
    closeSync(done);
    renameSync(partial, path);
  } catch (error) {
    controller.abort();
    if (fd !== undefined) {
      closeSync(fd);
    }
    rmSync(partial, { force: true });
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
