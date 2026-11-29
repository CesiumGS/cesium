/**
 * Workers' requests through the page's `FetchProvider` (CS-809). A worker
 * never fetches: it asks the page, which makes the request (origin rules,
 * hooks, credentials, proxy, the 401 renewal) and hands the body back,
 * transferred. So a host's hooks and function proxies run where the host
 * set them, and a source's headers (an asset token) never reach a worker:
 * the page keeps them, keyed by the job or request they came with.
 *
 * Worker to page: `{ fetch: n, url, kind, accept?, scope? }` (`scope`: the
 * job it serves, whose headers it carries). Page to worker:
 * `{ fetchReply: n, status, contentType, retryAfter?, body? }` (a body only
 * for a 2xx), or `{ fetchReply: n, error, abort?, failure? }`. Worker to
 * page `{ fetchCancel: n }` stops one.
 *
 * The page makes each request with `fetchTimed` (CS-145): its three timers
 * run here, and a timeout or a network failure reaches the worker as a
 * `FetchError` with its `FetchFailure`, never as a cancel.
 */

import {
  DEFAULT_NET_POLICY,
  fetchTimed,
  NO_BODY,
  type NetPolicy,
} from "./fetchBytes.ts";
import {
  FetchError,
  httpFailure,
  isCancel,
  readFailure,
  type FetchFailure,
} from "./fetchFailure.ts";
import {
  FetchProvider,
  type ProviderRequestInit,
  type RequestKind,
} from "./fetchProvider.ts";

/** A worker's request, as posted to the page. */
export interface WorkerFetchRequest {
  fetch: number;
  url: string;
  kind: RequestKind;
  accept?: string;
  /** The job (or request) it serves: its headers go with it. */
  scope?: number;
}

export interface WorkerFetchCancel {
  fetchCancel: number;
}

export type WorkerFetchReply =
  | {
      fetchReply: number;
      status: number;
      contentType: string | null;
      /** The response's `Retry-After`, outside 2xx. */
      retryAfter?: string;
      body?: ArrayBuffer;
    }
  | {
      fetchReply: number;
      /** For people; never a URL. */
      error: string;
      abort?: true;
      /** What failed, for anything but a cancel. */
      failure?: FetchFailure;
    };

/** Whether a worker's message is one of the bridge's (not a job reply). */
export function isWorkerFetchMessage(
  data: unknown,
): data is WorkerFetchRequest | WorkerFetchCancel {
  return (
    typeof data === "object" &&
    data !== null &&
    ("fetch" in data || "fetchCancel" in data)
  );
}

// ---- Worker side ----------------------------------------------------------

/** What a worker's `fetch` stand-in takes. */
export interface WorkerFetchInit {
  kind: RequestKind;
  accept?: string;
  /** The job it serves (`WorkerFetchRequest.scope`). */
  scope?: number;
  signal?: AbortSignal;
}

const pending = new Map<
  number,
  { resolve: (response: Response) => void; reject: (error: unknown) => void }
>();
let nextFetch = 1;

/**
 * In a worker: a request made by the page's provider. Resolves with a
 * `Response` holding the body (none for a status outside 2xx).
 */
export function workerFetch(
  url: string,
  init: WorkerFetchInit,
): Promise<Response> {
  const scope = globalThis as unknown as {
    postMessage(message: unknown): void;
  };
  const id = nextFetch++;
  init.signal?.throwIfAborted();
  return new Promise<Response>((resolve, reject) => {
    const onAbort = () => {
      pending.delete(id);
      scope.postMessage({ fetchCancel: id } satisfies WorkerFetchCancel);
      reject(init.signal!.reason);
    };
    init.signal?.addEventListener("abort", onAbort, { once: true });
    const done = () => init.signal?.removeEventListener("abort", onAbort);
    pending.set(id, {
      resolve: (response) => {
        done();
        resolve(response);
      },
      reject: (error) => {
        done();
        reject(error);
      },
    });
    scope.postMessage({
      fetch: id,
      url,
      kind: init.kind,
      ...(init.accept ? { accept: init.accept } : {}),
      ...(init.scope !== undefined ? { scope: init.scope } : {}),
    } satisfies WorkerFetchRequest);
  });
}

/**
 * In a worker's `onmessage`: settles the request a reply names. Returns
 * whether the message was one.
 */
export function settleWorkerFetch(data: unknown): boolean {
  if (typeof data !== "object" || data === null || !("fetchReply" in data)) {
    return false;
  }
  const reply = data as WorkerFetchReply;
  const entry = pending.get(reply.fetchReply);
  pending.delete(reply.fetchReply);
  if (!entry) {
    return true;
  }
  if ("error" in reply) {
    const failure = readFailure(reply.failure);
    entry.reject(
      reply.abort
        ? new DOMException("Aborted", "AbortError")
        : failure
          ? new FetchError(failure, reply.error)
          : new Error(reply.error),
    );
  } else {
    const headers: Record<string, string> = {};
    if (reply.contentType) {
      headers["Content-Type"] = reply.contentType;
    }
    if (reply.retryAfter) {
      headers["Retry-After"] = reply.retryAfter;
    }
    entry.resolve(
      new Response(NO_BODY.has(reply.status) ? null : (reply.body ?? null), {
        status: reply.status,
        headers,
      }),
    );
  }
  return true;
}

// ---- Page side ------------------------------------------------------------

/**
 * What the page learns of each origin from its requests (CS-146:
 * `RequestScheduler`): the policy a request takes, when the origin last
 * answered, and each request's sample or failure. Keyed by origin
 * (`scheme://host:port`), never by URL.
 */
export interface WorkerFetchHealth {
  policy(origin: string): NetPolicy;
  activeAt(origin: string): number;
  observe(
    origin: string,
    sample: {
      ttfbMs: number;
      transferMs: number;
      bytes: number;
      maxGapMs?: number;
    },
  ): void;
  failure(
    origin: string,
    failure: FetchFailure,
    options?: { waitedMs?: number; stallMs?: number },
  ): void;
}

/** A URL's origin as the scheduler keys it; undefined for one with none. */
function originOf(url: string): string | undefined {
  try {
    const origin = new URL(url).origin;
    return origin === "null" ? undefined : origin;
  } catch {
    return undefined;
  }
}

/** Where a worker's replies go (a `Worker`, or a fake in tests). */
export interface WorkerFetchPort {
  postMessage(message: WorkerFetchReply, transfer: Transferable[]): void;
}

/**
 * The page's side of one worker: serves its requests with the provider,
 * each with the headers of the job (or request) it belongs to.
 */
export class WorkerFetchServer {
  private readonly inFlight = new Map<number, AbortController>();
  /** Requests by the job they serve, to stop them with it. */
  private readonly byScope = new Map<number, Set<number>>();
  private readonly headers = new Map<
    number,
    Readonly<Record<string, string>>
  >();

  constructor(
    private readonly port: WorkerFetchPort,
    private readonly provider: () => FetchProvider = () =>
      FetchProvider.default,
    /** A request's timers when no origin health is given. */
    private readonly policy: (url: string) => NetPolicy = () =>
      DEFAULT_NET_POLICY,
    /**
     * The engine's origin health, read per request (it may be set after the
     * server): the timers derive from what the origin delivered, and each
     * request's outcome feeds it back.
     */
    private readonly health: () => WorkerFetchHealth | undefined = () =>
      undefined,
  ) {}

  /**
   * Keeps `headers` for scope `scope` (a job id): requests the worker makes
   * while it runs carry them.
   */
  open(scope: number, headers: Readonly<Record<string, string>> | undefined) {
    if (headers) {
      this.headers.set(scope, headers);
    }
  }

  /** Stops a scope's requests and forgets its headers. */
  close(scope: number): void {
    for (const id of this.byScope.get(scope) ?? []) {
      this.inFlight.get(id)?.abort();
    }
    this.byScope.delete(scope);
    this.headers.delete(scope);
  }

  /** Stops every request (its worker was ended) and forgets every scope's headers. */
  closeAll(): void {
    for (const controller of this.inFlight.values()) {
      controller.abort();
    }
    this.byScope.clear();
    this.headers.clear();
  }

  /** Serves a bridge message from the worker. */
  serve(message: WorkerFetchRequest | WorkerFetchCancel): void {
    if ("fetchCancel" in message) {
      this.inFlight.get(message.fetchCancel)?.abort();
      return;
    }
    void this.run(message);
  }

  private async run(request: WorkerFetchRequest) {
    const scope = request.scope;
    const controller = new AbortController();
    this.inFlight.set(request.fetch, controller);
    if (scope !== undefined) {
      let set = this.byScope.get(scope);
      if (!set) {
        set = new Set();
        this.byScope.set(scope, set);
      }
      set.add(request.fetch);
    }
    const origin = originOf(request.url);
    const startedAt = performance.now();
    let stallMs: number | undefined;
    try {
      const init: ProviderRequestInit = {
        kind: request.kind,
        signal: controller.signal,
        ...(request.accept ? { accept: request.accept } : {}),
        ...(scope !== undefined && this.headers.has(scope)
          ? { headers: this.headers.get(scope) }
          : {}),
      };
      const health = origin === undefined ? undefined : this.health();
      const policy =
        health && origin !== undefined
          ? health.policy(origin)
          : this.policy(request.url);
      stallMs = policy.stallMs;
      const response = await fetchTimed(request.url, init, {
        provider: this.provider(),
        policy,
        ...(health && origin !== undefined
          ? { originActiveAt: () => health.activeAt(origin) }
          : {}),
      });
      const body = response.bytes;
      if (health && origin !== undefined) {
        if (response.ok && body) {
          // The rate is of bytes as sent: the stated length, never the
          // decoded size (a gzip or brotli body decodes larger). Without a
          // stated length it measures no rate. Rates steer the window only.
          const { ttfbMs, transferMs, maxGapMs, encodedBytes } =
            response.timing;
          health.observe(origin, {
            ttfbMs,
            transferMs,
            bytes: encodedBytes ?? 0,
            ...(maxGapMs !== undefined ? { maxGapMs } : {}),
          });
        } else if (!response.ok) {
          health.failure(origin, httpFailure(response));
        }
      }
      const retryAfter = response.ok
        ? null
        : response.headers.get("Retry-After");
      this.port.postMessage(
        {
          fetchReply: request.fetch,
          status: response.status,
          contentType: response.headers.get("Content-Type"),
          ...(retryAfter ? { retryAfter } : {}),
          ...(body ? { body } : {}),
        },
        body ? [body] : [],
      );
    } catch (error) {
      const abort = controller.signal.aborted || isCancel(error);
      // A request that failed before any bytes arrived: never "decode".
      const failure: FetchFailure | undefined = abort
        ? undefined
        : error instanceof FetchError
          ? error.failure
          : { kind: "network" };
      if (failure && origin !== undefined) {
        this.health()?.failure(origin, failure, {
          waitedMs: performance.now() - startedAt,
          ...(stallMs !== undefined ? { stallMs } : {}),
        });
      }
      this.port.postMessage(
        {
          fetchReply: request.fetch,
          // `fetchTimed`'s message, which names no URL; anything else is
          // named by its kind only.
          error: abort
            ? "aborted"
            : error instanceof FetchError
              ? error.message
              : `request failed (${error instanceof Error ? error.name : "error"})`,
          ...(abort ? { abort: true as const } : {}),
          ...(failure ? { failure } : {}),
        },
        [],
      );
    } finally {
      this.inFlight.delete(request.fetch);
      if (scope !== undefined) {
        this.byScope.get(scope)?.delete(request.fetch);
      }
    }
  }
}
