/**
 * The fetch layer (CS-145; docs/superpowers/plans/2026-11-13-streaming-robustness.md,
 * section 3): one request through the page's `FetchProvider`, bounded by
 * three timers, its body read whole, its failure a `FetchError`.
 *
 * **Where it runs.** On the page, which makes every request (CS-809): a
 * worker's requests come here through `WorkerFetchServer`, so the timers run
 * in the thread that fetches.
 *
 * **Three timers on one `AbortController`:**
 *
 * - *Time to first byte*, armed before the request and cleared when the
 *   headers arrive (phase `ttfb`).
 * - *Stall*, armed when the headers arrive and reset on every chunk of the
 *   body (phase `stall`). A response with no stream is read in one call, so
 *   only the hard cap bounds it.
 * - *Hard cap*, armed with the request, for all of it, headers and body
 *   (phase `deadline`): a last resort, never a prediction.
 *
 * **Aborted only when it stops making progress** (CS-146, the owner's
 * CS-1550 A). A slow body that keeps delivering bytes is never cut off for
 * being slow: no deadline is predicted from a rate, since a rate sampled from
 * past requests predicts a new one only while the link, the compression, the
 * concurrency and the server all hold still, and they don't. The stall timer
 * tells a slow body from a dead one directly.
 *
 * The timers are plain `setTimeout`s, because a stall timer has to be reset
 * and `AbortSignal.timeout` can't be. The caller's signal is joined by a
 * listener, not `AbortSignal.any`.
 *
 * **The reason says which.** A cancel (the caller's signal) rejects with the
 * caller's reason, an `AbortError` by default: not a failure (`isCancel`). A
 * timer rejects with a `FetchError` of kind `"timeout"`, named
 * `TimeoutError`. A request is abandoned when either fires, even through a
 * transport that ignores the signal.
 *
 * **One attempt.** Nothing here retries: retries belong to the tile's
 * episode (CS-147) and its origin's budget (CS-146), and the provider's one
 * renewal after a 401 stays inside the time to first byte.
 */

import { FetchProvider, type ProviderRequestInit } from "./fetchProvider.ts";
import {
  FetchError,
  httpError,
  isCancel,
  type TimeoutPhase,
} from "./fetchFailure.ts";
import { READ_PREALLOCATE_LIMIT } from "./readWithProgress.ts";

/** What a request may take, ms. */
export interface NetPolicy {
  /** From the request to its response headers. */
  readonly ttfbMs: number;
  /** The longest gap between body chunks, once the headers are in. */
  readonly stallMs: number;
  /**
   * The most a request may take, from its start to its last byte: a last
   * resort, for a body that trickles forever.
   */
  readonly hardCapMs: number;
  /**
   * The longest a request may wait for its headers while its origin is
   * still answering others (CS-146): a request behind a deep queue (one
   * shared link, a browser's connection limit) isn't stuck, so its
   * `ttfbMs` timer rearms while the origin has delivered a response within
   * the last `ttfbMs` (`FetchOptions.originActiveAt`). At this limit it is
   * abandoned either way. Default `ttfbMs`: no rearming.
   */
  readonly ttfbLimitMs?: number;
}

/**
 * The policy of an origin with no samples yet (the plan's section 3, "Until
 * 8 samples exist"): 15 s to the headers (up to 60 s while the origin keeps
 * answering others), 10 s between chunks, and 180 s for the whole request.
 * CS-146 derives the first two per origin from what it delivered.
 */
export const DEFAULT_NET_POLICY: NetPolicy = Object.freeze({
  ttfbMs: 15_000,
  ttfbLimitMs: 60_000,
  stallMs: 10_000,
  hardCapMs: 180_000,
});

export interface FetchOptions {
  /** Default `DEFAULT_NET_POLICY`. */
  policy?: NetPolicy;
  /** Default `FetchProvider.default`. */
  provider?: FetchProvider;
  /**
   * When the request's origin last delivered a response, on
   * `performance.now()` (CS-146: `OriginHealth`); `-Infinity` if never. With
   * it, the time-to-first-byte timer rearms while the origin is alive, up
   * to the policy's `ttfbLimitMs`. Without it, the timer is final.
   */
  originActiveAt?: () => number;
}

/** A response with its body read: the bytes for a 2xx, none otherwise. */
export interface TimedResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: Headers;
  /** The body, for a 2xx (empty for a 204); undefined otherwise. */
  readonly bytes: ArrayBuffer | undefined;
  /**
   * How long it took, ms on `performance.now()` (cross-origin Resource
   * Timing hides these without `Timing-Allow-Origin`): from the request to
   * its headers, and from the headers to the last byte (0 outside 2xx); the
   * longest gap between the headers and the chunks of a streamed body,
   * which the stall timer is learned from; and the body's stated
   * `Content-Length` when there is one, the size as sent (encoded, under
   * gzip or brotli). The origin's samples (`OriginHealth`, CS-146).
   */
  readonly timing: {
    readonly ttfbMs: number;
    readonly transferMs: number;
    readonly maxGapMs?: number;
    readonly encodedBytes?: number;
  };
}

/** A 2xx response's body. */
export interface FetchResult {
  readonly status: number;
  readonly headers: Headers;
  readonly bytes: ArrayBuffer;
}

/** Statuses whose response has no body (`new Response` refuses one with it). */
export const NO_BODY: ReadonlySet<number> = new Set([204, 205, 304]);

/**
 * One request, bounded by its three timers. Resolves with any status: a
 * 2xx with its whole body, any other with its status and headers (its body
 * not read). Rejects with a `FetchError` for a timeout or a network failure
 * (a truncated body among them), and with the caller's reason when its
 * signal aborts.
 */
export async function fetchTimed(
  url: string,
  init: ProviderRequestInit = {},
  options: FetchOptions = {},
): Promise<TimedResponse> {
  const policy = options.policy ?? DEFAULT_NET_POLICY;
  const provider = options.provider ?? FetchProvider.default;
  const caller = init.signal ?? undefined;
  caller?.throwIfAborted();
  const controller = new AbortController();
  const signal = controller.signal;
  const startedAt = performance.now();
  const fire = (phase: TimeoutPhase) =>
    controller.abort(
      timeoutError(phase, policy, performance.now() - startedAt),
    );
  const onCancel = () => controller.abort(caller!.reason);
  caller?.addEventListener("abort", onCancel, { once: true });
  // Settles when either the caller or a timer abandons the request, so a
  // transport that ignores the signal can't hold it.
  const abandoned = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
  abandoned.catch(() => {});
  let gap: ReturnType<typeof setTimeout> | undefined;
  const hardCap = setTimeout(() => fire("deadline"), policy.hardCapMs);
  try {
    const limit = Math.max(policy.ttfbMs, policy.ttfbLimitMs ?? 0);
    const armTtfb = (delay: number): void => {
      gap = setTimeout(() => {
        const now = performance.now();
        const left = startedAt + limit - now;
        const active = options.originActiveAt?.() ?? -Infinity;
        if (left > 0 && active > now - policy.ttfbMs) {
          // Not stuck, queued: its origin delivered something lately.
          armTtfb(Math.min(policy.ttfbMs, left));
          return;
        }
        fire("ttfb");
      }, delay);
    };
    armTtfb(policy.ttfbMs);
    const response = await Promise.race([
      provider.fetch(url, { ...init, signal }),
      abandoned,
    ]);
    clearTimeout(gap);
    gap = undefined;
    const headersAt = performance.now();
    const ok = response.status >= 200 && response.status < 300;
    if (!ok) {
      void response.body?.cancel().catch(() => {});
      return {
        status: response.status,
        ok,
        headers: response.headers,
        bytes: undefined,
        timing: { ttfbMs: headersAt - startedAt, transferMs: 0 },
      };
    }
    const stated = contentLength(response);
    let lastChunkAt = headersAt;
    let maxGapMs: number | undefined;
    const bytes = NO_BODY.has(response.status)
      ? new ArrayBuffer(0)
      : await readBody(response, stated, signal, abandoned, (ended) => {
          const now = performance.now();
          maxGapMs = Math.max(maxGapMs ?? 0, now - lastChunkAt);
          lastChunkAt = now;
          if (!ended) {
            clearTimeout(gap);
            gap = setTimeout(() => fire("stall"), policy.stallMs);
          }
        });
    return {
      status: response.status,
      ok,
      headers: response.headers,
      bytes,
      timing: {
        ttfbMs: headersAt - startedAt,
        transferMs: performance.now() - headersAt,
        ...(maxGapMs !== undefined ? { maxGapMs } : {}),
        ...(stated !== undefined ? { encodedBytes: stated } : {}),
      },
    };
  } catch (error) {
    if (signal.aborted) {
      // The caller's reason, or the timer's `FetchError`: whichever came first.
      throw signal.reason;
    }
    if (error instanceof FetchError) {
      throw error;
    }
    // The transport's own error. Its message may name the URL: it isn't kept.
    throw new FetchError(
      { kind: "network" },
      `network error (${isCancel(error) ? "aborted" : errorName(error)})`,
    );
  } finally {
    clearTimeout(gap);
    clearTimeout(hardCap);
    caller?.removeEventListener("abort", onCancel);
  }
}

/**
 * One request's body, bounded by the three timers. Rejects with a
 * `FetchError` for a status outside 2xx too (kind `"http"`, with any
 * `Retry-After`).
 */
export async function fetchBytes(
  url: string,
  init: ProviderRequestInit = {},
  options: FetchOptions = {},
): Promise<FetchResult> {
  const response = await fetchTimed(url, init, options);
  if (!response.ok || response.bytes === undefined) {
    throw httpError(response, `request failed (${response.status})`);
  }
  return {
    status: response.status,
    headers: response.headers,
    bytes: response.bytes,
  };
}

/**
 * `fetchTimed` as a `Response`, for code that reads one: its body already
 * read (none outside 2xx), its status and headers kept.
 */
export async function fetchResponse(
  url: string,
  init: ProviderRequestInit = {},
  options: FetchOptions = {},
): Promise<Response> {
  const response = await fetchTimed(url, init, options);
  return new Response(
    NO_BODY.has(response.status) ? null : (response.bytes ?? null),
    { status: response.status, headers: response.headers },
  );
}

function timeoutError(
  phase: TimeoutPhase,
  policy: NetPolicy,
  waitedMs: number,
): FetchError {
  const message =
    phase === "ttfb"
      ? `no response within ${seconds(Math.max(policy.ttfbMs, Math.round(waitedMs)))} (time to first byte)`
      : phase === "stall"
        ? `the body stopped for ${seconds(policy.stallMs)} (stall)`
        : `the request passed its limit of ${seconds(policy.hardCapMs)} (hard cap)`;
  return new FetchError({ kind: "timeout", phase }, message);
}

function seconds(ms: number): string {
  return `${Number((ms / 1000).toFixed(1))} s`;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "error";
}

/** The response's `Content-Length`, when it states a whole number of bytes. */
function contentLength(response: Response): number | undefined {
  const header = response.headers.get("Content-Length");
  return header !== null && /^\d+$/.test(header) ? Number(header) : undefined;
}

/**
 * Whether the decoded body's length can be checked against `Content-Length`:
 * only when the body is known not to be content-encoded. A `Content-Encoding`
 * that reads `identity` is checked, even cross-origin (a server that exposes
 * it). Any other encoding isn't. With none visible, a same-origin response
 * is checked, but a cross-origin (`"cors"`) one isn't: it shows
 * `Content-Length`, the encoded length, while hiding `Content-Encoding`, so
 * a compressed body there can decode shorter than stated. Then only the
 * stream's own error tells a cut body (browsers and Node error a stream
 * that ends short of its length).
 */
function lengthCheckable(response: Response): boolean {
  const encoding = response.headers.get("Content-Encoding");
  if (encoding !== null) {
    return encoding.trim().toLowerCase() === "identity";
  }
  return response.type !== "cors";
}

/**
 * The body, read chunk by chunk (`onChunk` after the headers and after each
 * chunk, to reset the stall timer). A stream that errors, or that ends
 * short of a stated length where that can be checked (`lengthCheckable`), is
 * a network failure. With a stated length, the chunks are copied as they
 * arrive into one buffer of that length, or of `READ_PREALLOCATE_LIMIT` when
 * it states more; a body that outgrows it is kept as chunks and joined.
 */
async function readBody(
  response: Response,
  stated: number | undefined,
  signal: AbortSignal,
  abandoned: Promise<never>,
  onChunk: (ended?: boolean) => void,
): Promise<ArrayBuffer> {
  const reader = response.body?.getReader();
  if (!reader) {
    return Promise.race([response.arrayBuffer(), abandoned]);
  }
  const onAbort = () => void reader.cancel(signal.reason).catch(() => {});
  signal.addEventListener("abort", onAbort, { once: true });
  let filled: Uint8Array | undefined =
    stated === undefined
      ? undefined
      : new Uint8Array(Math.min(stated, READ_PREALLOCATE_LIMIT));
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    onChunk();
    for (;;) {
      let next: ReadableStreamReadResult<Uint8Array>;
      try {
        next = await Promise.race([reader.read(), abandoned]);
      } catch (error) {
        if (signal.aborted) {
          throw error;
        }
        throw new FetchError(
          { kind: "network" },
          `the body failed after ${received} bytes (${errorName(error)})`,
        );
      }
      if (next.done) {
        // The wait for the end of the stream is a gap too: the stall timer
        // guards it, so the sample must see it.
        onChunk(true);
        break;
      }
      const value = next.value;
      if (filled !== undefined && received + value.byteLength > filled.length) {
        chunks.push(filled.subarray(0, received));
        filled = undefined;
      }
      if (filled !== undefined) {
        filled.set(value, received);
      } else {
        chunks.push(value);
      }
      received += value.byteLength;
      onChunk();
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
  if (stated !== undefined && received < stated && lengthCheckable(response)) {
    throw new FetchError(
      { kind: "network" },
      `the body ended at ${received} of ${stated} bytes`,
    );
  }
  if (filled !== undefined) {
    return received === filled.length
      ? (filled.buffer as ArrayBuffer)
      : (filled.buffer.slice(0, received) as ArrayBuffer);
  }
  const out = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}
