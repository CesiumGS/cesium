/**
 * Failures as data (CS-145; docs/superpowers/plans/2026-11-13-streaming-robustness.md,
 * section 4). A failed request is a `FetchError` whose `failure` says what
 * happened: a network error, a timeout and its phase, an HTTP status with any
 * `Retry-After`, or content that arrived and couldn't be decoded. It crosses
 * the worker boundary as that record (`JobReply.failure`), not as a string,
 * so the status survives for the retry policy (CS-147) to read.
 *
 * **Never a URL.** No failure, and no message made here, holds a URL or a
 * header value: a URL can carry a key in its query. Call sites name the kind
 * of request and the status ("terrain tile: 503"), never the address.
 *
 * **A cancel is not a failure.** `isCancel` tells a cancel (an `AbortError`:
 * a job canceled, a tile deselected) from a timeout (a `FetchError` named
 * `TimeoutError`). Every site that used to recognize an abort by its name
 * asks `isCancel` instead.
 */

/** What went wrong with a request. */
export type FailureKind =
  /** No response, a dropped connection, or a body cut short. */
  | "network"
  /** A timer ran out (`TimeoutPhase`). */
  | "timeout"
  /** The server answered with a status outside 2xx. */
  | "http"
  /** The bytes arrived and couldn't be turned into content. */
  | "decode";

/** Which of a request's timers ran out (`NetPolicy`). */
export type TimeoutPhase =
  /** No response headers in time. */
  | "ttfb"
  /** The body stopped arriving for too long. */
  | "stall"
  /**
   * The whole request passed its hard cap (`NetPolicy.hardCapMs`), a last
   * resort: no deadline is predicted from a rate (CS-146).
   */
  | "deadline";

/** A failed request, as data. Holds no URL and no header value. */
export interface FetchFailure {
  readonly kind: FailureKind;
  /** The HTTP status, for kind `"http"`. */
  readonly status?: number;
  /** For kind `"timeout"`. */
  readonly phase?: TimeoutPhase;
  /** From `Retry-After` (seconds or an HTTP date), ms from when it arrived. */
  readonly retryAfterMs?: number;
  /**
   * `"endpoint"` when the request was a content service's account lookup
   * (ion's asset endpoint): only that answer says whether the token is
   * refused or the account lacks the asset (CS-1704). Set on the main
   * thread, so it isn't read back from a worker's reply.
   */
  readonly source?: "endpoint";
}

/**
 * A request's failure. Its `name` is `"TimeoutError"` for a timeout, so
 * code that tells errors apart by name never takes one for a cancel, and
 * `"FetchError"` otherwise. Its message is for people and holds no URL.
 */
export class FetchError extends Error {
  readonly failure: FetchFailure;

  constructor(failure: FetchFailure, message: string) {
    super(message);
    this.failure = Object.freeze({ ...failure });
    this.name = failure.kind === "timeout" ? "TimeoutError" : "FetchError";
  }
}

/**
 * Whether `error` is a cancel (an `AbortError`: a canceled job, a deselected
 * tile, a view's cancel) rather than a failure. False for a timeout, whose
 * name is `TimeoutError`.
 */
export function isCancel(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * A `Retry-After` value as ms from `now`: a count of seconds, or an HTTP date
 * (RFC 9110, section 10.2.3). Undefined when absent or unreadable; never
 * negative.
 */
export function parseRetryAfter(
  value: string | null | undefined,
  now: number = Date.now(),
): number | undefined {
  const text = value?.trim();
  if (!text) {
    return undefined;
  }
  if (/^\d+$/.test(text)) {
    const ms = Number(text) * 1000;
    return Number.isFinite(ms) ? ms : undefined;
  }
  // An HTTP date starts with its day's name (all three of RFC 9110's
  // forms do); `Date.parse` alone would read "-3" as a year.
  const at = /^[A-Za-z]{3}/.test(text) ? Date.parse(text) : Number.NaN;
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

/**
 * Whether `failure` is a refusal of authority that stands (a 401 or a 403):
 * the request path already renewed or asked its hook, and sent it at most
 * once more (CS-1626). So it is final for the tile's episode (CS-147): not
 * one of the transient failures an episode retries, and the two retries
 * can't multiply.
 */
export function isFinalRefusal(failure: FetchFailure): boolean {
  return (
    failure.kind === "http" &&
    (failure.status === 401 || failure.status === 403)
  );
}

/** What a response with a status outside 2xx says, as a failure. */
export function httpFailure(
  response: { readonly status: number; readonly headers: Headers },
  now?: number,
): FetchFailure {
  const retryAfterMs = parseRetryAfter(
    response.headers.get("Retry-After"),
    now,
  );
  return {
    kind: "http",
    status: response.status,
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
  };
}

/**
 * The error for a response with a status outside 2xx. `message` names the
 * kind of request and the status, never the URL.
 */
export function httpError(
  response: { readonly status: number; readonly headers: Headers },
  message: string,
  source?: "endpoint",
): FetchError {
  return new FetchError(
    { ...httpFailure(response), ...(source ? { source } : {}) },
    message,
  );
}

/**
 * `response`, when its status is 2xx; otherwise throws `httpError` with
 * `"<what>: <status>"` (`"terrain tile: 503"`). `what` names the kind of
 * request, never its URL. Every status check in the content worker goes
 * through here, so a status is never lost as a decode error.
 */
export function requireOk<
  R extends {
    readonly ok: boolean;
    readonly status: number;
    readonly headers: Headers;
  },
>(response: R, what: string): R {
  if (!response.ok) {
    throw httpError(response, `${what}: ${response.status}`);
  }
  return response;
}

/**
 * The failure `error` stands for, to send across the worker boundary: its
 * own for a `FetchError`, or for an error whose `cause` is one (a loader
 * that names its file around the request's failure); none for a cancel; and
 * `"decode"` for anything else (the bytes arrived and couldn't be turned
 * into content).
 */
export function failureOf(error: unknown): FetchFailure | undefined {
  if (error instanceof FetchError) {
    return error.failure;
  }
  // For CS-147: a wrapped request failure is read before `isCancel`, so an
  // error named AbortError around a FetchError cause would count as that
  // failure, not as a cancel. No loader wraps a cancel that way today.
  if (error instanceof Error && error.cause instanceof FetchError) {
    return error.cause.failure;
  }
  return isCancel(error) ? undefined : { kind: "decode" };
}

/** A content worker's reply for a job that failed (`JobReply`). */
export interface FailedReply {
  readonly id: number;
  readonly ok: false;
  /** For people; never a URL. */
  readonly error: string;
  /** What failed; none for a cancel. */
  readonly failure?: FetchFailure;
}

/**
 * The content worker's reply for job `id`, which threw `error`: its
 * message, and what failed as data (`failureOf`), so a request's status or
 * timeout phase reaches `Jobs` intact.
 */
export function failedReply(id: number, error: unknown): FailedReply {
  const failure = failureOf(error);
  return {
    id,
    ok: false,
    error: error instanceof Error ? error.message : String(error),
    ...(failure ? { failure } : {}),
  };
}

const KINDS: ReadonlySet<string> = new Set([
  "network",
  "timeout",
  "http",
  "decode",
]);
const PHASES: ReadonlySet<string> = new Set(["ttfb", "stall", "deadline"]);

/**
 * A failure read back from a message (a worker's reply): only the known
 * fields, of the right types. Undefined when `value` isn't one.
 */
export function readFailure(value: unknown): FetchFailure | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const { kind, status, phase, retryAfterMs } = value as Record<
    string,
    unknown
  >;
  if (typeof kind !== "string" || !KINDS.has(kind)) {
    return undefined;
  }
  return {
    kind: kind as FailureKind,
    ...(Number.isInteger(status) ? { status: status as number } : {}),
    ...(typeof phase === "string" && PHASES.has(phase)
      ? { phase: phase as TimeoutPhase }
      : {}),
    ...(typeof retryAfterMs === "number" &&
    Number.isFinite(retryAfterMs) &&
    retryAfterMs >= 0
      ? { retryAfterMs }
      : {}),
  };
}
