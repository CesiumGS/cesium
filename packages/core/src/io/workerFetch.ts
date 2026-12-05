/**
 * Workers' requests through the page's request path (CS-809, CS-1626). A
 * worker never fetches: it asks the page, which makes the request (origin
 * rules, hooks, credentials, proxy, the one retry) and hands the body back,
 * transferred. So a host's hooks and function proxies run where the host
 * set them, and neither a source's headers (an asset token) nor an
 * inherited key ever reaches a worker: the page keeps the job's resource
 * (`ResourceRef`), and a worker holds only addresses as the content gave
 * them.
 *
 * Worker to page: `{ fetch: n, url, kind, accept?, scope?, parent? }`
 * (`scope`: the job it serves; `parent`: the own address of the resource
 * that named `url`, when that isn't the job's resource, such as an i3dm's
 * external glTF naming its buffers). The page accepts a `parent` only if it
 * served that address in that job, and otherwise takes the job's resource
 * as the parent, so a worker can't claim a parent it wasn't given. Then it
 * composes the request from the job's scope. Page to worker:
 * `{ fetchReply: n, status, contentType, retryAfter?, body? }` (a body only
 * for a 2xx), or `{ fetchReply: n, error, abort?, failure? }`. Worker to
 * page `{ fetchCancel: n }` stops one.
 *
 * The page opens a scope for every job it posts (`WorkerPool`): under the
 * job's resource, whose scope holds the content's provider
 * (`ResolvedAsset.fetch`, CS-1564), or engine-scoped for a job with none.
 * It refuses a request that names a scope it didn't open or already
 * closed, rather than send it as the engine's. A worker names its scope
 * itself, so "no other content's request goes through a content's
 * provider" holds while the worker's code is trusted (the engine's, and
 * the decoders kinds register): code in a worker could name another open
 * job's scope.
 *
 * The page makes each request with `fetchResource` (CS-145): its three
 * timers run here, and a timeout or a network failure reaches the worker as a
 * `FetchError` with its `FetchFailure`, never as a cancel.
 */

import { DEFAULT_NET_POLICY, NO_BODY, type NetPolicy } from "./fetchBytes.ts";
import {
  FetchError,
  httpFailure,
  isCancel,
  readFailure,
  type FetchFailure,
} from "./fetchFailure.ts";
import type { FetchProvider, RequestKind } from "./fetchProvider.ts";
import {
  fetchResource,
  scopeless,
  type ResourceInit,
  type ResourceRef,
} from "./requestPath.ts";

/** A worker's request, as posted to the page. */
export interface WorkerFetchRequest {
  fetch: number;
  url: string;
  kind: RequestKind;
  accept?: string;
  /** The job (or request) it serves: its resource's scope sends it. */
  scope?: number;
  /** The own address of the resource that named `url`, when it isn't the job's. */
  parent?: string;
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
  /** The own address of the resource that named the URL (`WorkerFetchRequest.parent`). */
  parent?: string;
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
      ...(init.parent !== undefined ? { parent: init.parent } : {}),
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
 * The page's side of one worker: serves its requests on the request path,
 * each under the resource of the job (or request) it belongs to.
 */
export class WorkerFetchServer {
  private readonly inFlight = new Map<number, AbortController>();
  /** Requests by the job they serve, to stop them with it. */
  private readonly byScope = new Map<number, Set<number>>();
  /**
   * Each open job's resource (none for an engine-scoped job), and the
   * resources it served, by own address.
   */
  private readonly jobs = new Map<
    number,
    {
      readonly resource: ResourceRef | undefined;
      readonly served: Map<string, ResourceRef>;
    }
  >();

  constructor(
    private readonly port: WorkerFetchPort,
    /** The provider of a request with no job resource; default `FetchProvider.default`. */
    private readonly provider: () => FetchProvider | undefined = () =>
      undefined,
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
   * Opens scope `scope` (a job id) with its `resource`: requests the worker
   * makes while it runs are sent under it. A job with no resource is
   * engine-scoped: its requests take the server's provider, as a request
   * that names no scope does. A request that names a scope no job opened
   * (or one already closed) is refused, never sent as the engine's: so a
   * content's request goes through its own provider (`ResolvedAsset.fetch`,
   * CS-1564) or none.
   */
  open(scope: number, resource: ResourceRef | undefined) {
    this.jobs.set(scope, {
      resource,
      served: resource
        ? new Map([[resource.address, resource]])
        : new Map<string, ResourceRef>(),
    });
  }

  /** Stops a scope's requests and forgets its resource. */
  close(scope: number): void {
    for (const id of this.byScope.get(scope) ?? []) {
      this.inFlight.get(id)?.abort();
    }
    this.byScope.delete(scope);
    this.jobs.delete(scope);
  }

  /** Stops every request (its worker was ended) and forgets every scope's resource. */
  closeAll(): void {
    for (const controller of this.inFlight.values()) {
      controller.abort();
    }
    this.byScope.clear();
    this.jobs.clear();
  }

  /**
   * The resource a worker's request names: the job's own, or one under the
   * parent it names if the page served that address in this job, else
   * under the job's resource. A request that names no scope, or an
   * engine-scoped job's, is scope-less. The caller has refused a scope that
   * isn't open.
   */
  private resourceOf(request: WorkerFetchRequest): {
    resource: ResourceRef;
    served?: Map<string, ResourceRef>;
  } {
    const job =
      request.scope !== undefined ? this.jobs.get(request.scope) : undefined;
    if (!job?.resource) {
      return { resource: scopeless(request.url, undefined, this.provider()) };
    }
    if (request.url === job.resource.address && request.parent === undefined) {
      return { resource: job.resource, served: job.served };
    }
    const parent =
      (request.parent !== undefined
        ? job.served.get(request.parent)
        : undefined) ?? job.resource;
    return {
      resource: { scope: parent.scope, address: request.url, parent },
      served: job.served,
    };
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
    if (scope !== undefined && !this.jobs.has(scope)) {
      // A scope no job opened, or one already closed: never downgraded to
      // the engine's provider, which would send a content's request past
      // its own. Refused before any request, so no origin's health hears of
      // it.
      this.port.postMessage(
        {
          fetchReply: request.fetch,
          error: "request refused: its job's scope isn't open",
        },
        [],
      );
      return;
    }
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
      const { resource, served } = this.resourceOf(request);
      const init: ResourceInit = {
        kind: request.kind,
        signal: controller.signal,
        ...(request.accept ? { accept: request.accept } : {}),
      };
      const health = origin === undefined ? undefined : this.health();
      const policy =
        health && origin !== undefined
          ? health.policy(origin)
          : this.policy(request.url);
      stallMs = policy.stallMs;
      const response = await fetchResource(resource, init, {
        policy,
        ...(health && origin !== undefined
          ? { originActiveAt: () => health.activeAt(origin) }
          : {}),
      });
      const body = response.bytes;
      if (response.ok) {
        // Served in this job: a later request may name it as its parent.
        served?.set(resource.address, resource);
      }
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
          // The request path's message, which shows a URL only through
          // `displayUrl`; anything else is named by its kind only.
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
