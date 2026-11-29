/**
 * Workers' data-resource reads through the page's providers (CS-808), as
 * workerFetch.ts carries their requests: a host's `DataResourceProvider`
 * is an object on the page (its own API, IndexedDB, signed URLs), so a
 * worker that reads a sky pack, a Moon map or a decoder's WebAssembly asks
 * the page, which reads it and hands the bytes back, transferred. The
 * worker checks what it gets as it would any provider's bytes.
 *
 * The page keeps a provider per scope: a job's (`open`, closed with the
 * job) or the decoders' (`DECODER_SCOPE`, for the worker's life).
 *
 * Worker to page: `{ dataRead: n, name, scope, maxBytes? }`; `{ dataCancel: n }`
 * stops one. Page to worker: `{ dataReply: n, body }`, or
 * `{ dataReply: n, name, error, status?, abort? }`. The page checks the
 * name (`dataResourceNameProblem`) before any provider sees it, and the
 * byte cap after the read. An error's text is built from the name and the
 * status alone: a provider's own message may name a URL or a key.
 */

import { FetchError, readFailure, type FetchFailure } from "./fetchFailure.ts";
import {
  DataResourceError,
  dataResourceNameProblem,
  errorNameOf,
  errorStatusOf,
  ownedBytes,
  type DataReadOptions,
  type DataResourceProvider,
} from "./dataResources.ts";

/** The scope the decoders' WebAssembly is read in. */
export const DECODER_SCOPE = -1;

export interface WorkerDataRead {
  dataRead: number;
  name: string;
  scope: number;
  /** The most bytes the worker takes: the page stops a longer read. */
  maxBytes?: number;
}

export interface WorkerDataCancel {
  dataCancel: number;
}

export type WorkerDataReply =
  | { dataReply: number; body: ArrayBuffer }
  | {
      dataReply: number;
      /** The name read, for the worker's `DataResourceError.resource`. */
      name: string;
      error: string;
      /** A `DataResourceError`'s status (0: none); absent for another error. */
      status?: number;
      abort?: true;
      /**
       * A request's failure, as data (CS-145): its kind, status, timeout
       * phase and retry delay, with no URL and no header value.
       */
      failure?: FetchFailure;
    };

/** Whether a worker's message is one of the data bridge's. */
export function isWorkerDataMessage(
  data: unknown,
): data is WorkerDataRead | WorkerDataCancel {
  return (
    typeof data === "object" &&
    data !== null &&
    ("dataRead" in data || "dataCancel" in data)
  );
}

// ---- Worker side ----------------------------------------------------------

const pending = new Map<
  number,
  { resolve: (body: ArrayBuffer) => void; reject: (error: unknown) => void }
>();
let nextRead = 1;

/**
 * In a worker: a provider whose reads the page serves from scope `scope`'s
 * provider.
 */
export function workerDataProvider(scope: number): DataResourceProvider {
  return {
    async read(name: string, options: DataReadOptions = {}) {
      const { signal, onProgress, maxBytes } = options;
      signal?.throwIfAborted();
      const port = globalThis as unknown as {
        postMessage(message: unknown): void;
      };
      const id = nextRead++;
      const body = await new Promise<ArrayBuffer>((resolve, reject) => {
        const onAbort = () => {
          pending.delete(id);
          port.postMessage({ dataCancel: id } satisfies WorkerDataCancel);
          reject(signal!.reason);
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        const done = () => signal?.removeEventListener("abort", onAbort);
        pending.set(id, {
          resolve: (bytes) => {
            done();
            resolve(bytes);
          },
          reject: (error) => {
            done();
            reject(error);
          },
        });
        port.postMessage({
          dataRead: id,
          name,
          scope,
          ...(maxBytes !== undefined ? { maxBytes } : {}),
        } satisfies WorkerDataRead);
      });
      onProgress?.(0, body.byteLength);
      onProgress?.(body.byteLength, body.byteLength);
      return new Uint8Array(body);
    },
  };
}

/**
 * In a worker's `onmessage`: settles the read a reply names. Returns
 * whether the message was one.
 */
export function settleWorkerData(data: unknown): boolean {
  if (typeof data !== "object" || data === null || !("dataReply" in data)) {
    return false;
  }
  const reply = data as WorkerDataReply;
  const entry = pending.get(reply.dataReply);
  pending.delete(reply.dataReply);
  if (!entry) {
    return true;
  }
  if ("error" in reply) {
    // Read as data, as workerFetch.ts reads its failures: a failure only of
    // a known kind and fields (readFailure), a status only when whole.
    const failure = readFailure(reply.failure);
    const status =
      typeof reply.status === "number" && Number.isInteger(reply.status)
        ? reply.status
        : undefined;
    entry.reject(
      reply.abort
        ? new DOMException("Aborted", "AbortError")
        : failure !== undefined
          ? new FetchError(failure, String(reply.error))
          : status !== undefined
            ? new DataResourceError(
                String(reply.name),
                String(reply.error),
                status === 0 ? undefined : status,
              )
            : new Error(String(reply.error)),
    );
  } else {
    entry.resolve(reply.body);
  }
  return true;
}

// ---- Page side ------------------------------------------------------------

/** The page's own refusals: their words are the engine's, so they cross. */
const refusals = new WeakSet<DataResourceError>();

function refuse(name: string, detail: string): DataResourceError {
  const error = new DataResourceError(name, detail);
  refusals.add(error);
  return error;
}

const tooLong = (name: string, max: number) =>
  refuse(name, `${name} is longer than the ${max} bytes expected`);

/** Where a worker's replies go (a `Worker`, or a fake in tests). */
export interface WorkerDataPort {
  postMessage(message: WorkerDataReply, transfer: Transferable[]): void;
}

/** The page's side of one worker: serves its reads from each scope's provider. */
export class WorkerDataServer {
  private readonly providers = new Map<number, DataResourceProvider>();
  private readonly inFlight = new Map<
    number,
    { controller: AbortController; scope: number }
  >();

  constructor(private readonly port: WorkerDataPort) {}

  /** Serves scope `scope`'s reads from `provider`. */
  open(scope: number, provider: DataResourceProvider): void {
    this.providers.set(scope, provider);
  }

  /** Stops a scope's reads and forgets its provider. */
  close(scope: number): void {
    for (const [, read] of this.inFlight) {
      if (read.scope === scope) {
        read.controller.abort();
      }
    }
    this.providers.delete(scope);
  }

  /**
   * Stops every read and forgets every provider: the worker is gone (the
   * pool's watchdog replaced it). A fresh worker's pool opens its scopes
   * again.
   */
  closeAll(): void {
    for (const [, read] of this.inFlight) {
      read.controller.abort();
    }
    this.providers.clear();
  }

  /** Serves a bridge message from the worker. */
  serve(message: WorkerDataRead | WorkerDataCancel): void {
    if ("dataCancel" in message) {
      this.inFlight.get(message.dataCancel)?.controller.abort();
      return;
    }
    void this.run(message);
  }

  private async run(request: WorkerDataRead): Promise<void> {
    const controller = new AbortController();
    this.inFlight.set(request.dataRead, { controller, scope: request.scope });
    const { name } = request;
    try {
      const provider = this.providers.get(request.scope);
      if (!provider) {
        throw refuse(name, `no data provider serves ${name} here`);
      }
      // The seam's check, here on the page, whatever the worker asked.
      const problem = dataResourceNameProblem(name);
      if (problem !== undefined) {
        throw refuse(
          String(name),
          `a worker asked for a name that isn't a data resource's: ${problem}`,
        );
      }
      const max = request.maxBytes;
      const bytes = await provider.read(request.name, {
        signal: controller.signal,
        ...(max !== undefined
          ? {
              maxBytes: max,
              onProgress: (received: number) => {
                if (received > max) {
                  throw tooLong(name, max);
                }
              },
            }
          : {}),
      });
      // Whatever the provider reported, before anything is copied.
      if (max !== undefined && bytes.byteLength > max) {
        throw tooLong(name, max);
      }
      // Bytes only the engine holds: a host's buffer is copied, never
      // detached by the transfer.
      const body = ownedBytes(bytes).buffer;
      this.port.postMessage({ dataReply: request.dataRead, body }, [body]);
    } catch (error) {
      const abort =
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError");
      const reply = { dataReply: request.dataRead, name: String(name) };
      this.port.postMessage(
        abort
          ? { ...reply, error: "aborted", abort: true }
          : error instanceof DataResourceError
            ? {
                ...reply,
                // The engine's own refusals on the page keep their words;
                // a provider's become its name and status.
                error: refusals.has(error)
                  ? error.message
                  : `${reply.name} could not be read${errorStatusOf(error) ? ` (status ${errorStatusOf(error)})` : ""}`,
                status: errorStatusOf(error) ?? 0,
              }
            : {
                ...reply,
                error: `${reply.name}: the read failed (${errorNameOf(error)})`,
                // A request's failure keeps its kind: data the engine made.
                ...(error instanceof FetchError
                  ? { failure: { ...error.failure } }
                  : {}),
              },
        [],
      );
    } finally {
      this.inFlight.delete(request.dataRead);
    }
  }
}
