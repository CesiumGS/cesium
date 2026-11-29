// A `JobPort` over Web Workers that a client starts itself: the port of a
// dedicated worker group (the Moon map, Slang, the b-rep kernels and
// sections) and of the app group (docs/design/job-system.md). The workers
// start on their first message and belong to the port: `destroy` (the
// group's end, with the engine) terminates them.
import type { JobMessage, JobPort, JobReply, JobSink } from "./Jobs.ts";

/** What a port needs of a worker: a Web Worker has it. */
export interface GroupWorker {
  postMessage(message: never, transfer?: never): void;
  terminate(): void;
}

/** How the port hears a worker. */
export interface GroupWorkerEvents {
  message(data: unknown): void;
  /** The worker failed: its script, or an uncaught error. */
  error(message: string): void;
  messageerror(): void;
}

export interface WorkerGroupPortOptions<W extends GroupWorker> {
  /** Most workers; the group's `size`. */
  size: number;
  /** Starts worker `index`. */
  start(index: number): W;
  /**
   * What a worker's message is to the jobs: its reply, or `undefined` for a
   * message that isn't one (a stage report, a request to the page), which
   * the client reads here as a side effect.
   */
  reply(data: unknown, index: number): JobReply | undefined;
  /**
   * The message as the worker takes it, or `undefined` to send nothing
   * (a cancel that worker has no way to take: its reply comes anyway).
   * Default: the job's message as it is.
   */
  encode?(message: JobMessage, index: number): unknown;
  /**
   * Hears a worker (default: `addEventListener`). A client's worker that
   * is not a Web Worker's shape (assigned handlers) wires them here.
   */
  listen?(worker: W, events: GroupWorkerEvents): void;
  /** A worker started (a client's per-worker state, such as a request server). */
  onStart?(worker: W, index: number): void;
  /** A worker ended (terminated, failed or one-shot done). */
  onEnd?(index: number): void;
  /**
   * The worker serves one job, then ends: its reply, or the job's cancel,
   * terminates it, and the next job starts a new one. The Moon map's.
   */
  oneShot?: boolean;
  /** What the message of a failed worker says (the client's wording). */
  failure?(message: string): Error;
  /** What an unreadable reply says. */
  unreadable?: string;
  /** A job's message reached worker `index` (a watchdog arms here). */
  onPost?(index: number): void;
}

/**
 * Worker `i` of a group, started on its first message. A failed worker
 * (an `error`, or a reply that can't be read) is terminated and its group's
 * jobs fail (`JobSink.fail`); the next job starts a new one.
 */
export class WorkerGroupPort<W extends GroupWorker> implements JobPort {
  readonly size: number;
  private readonly workers: Array<W | undefined> = [];
  private sink: JobSink | undefined;

  constructor(private readonly options: WorkerGroupPortOptions<W>) {
    this.size = options.size;
  }

  attach(sink: JobSink): void {
    this.sink = sink;
  }

  post(index: number, message: JobMessage, transfer: Transferable[]): void {
    if (message.type === "cancel" && this.options.oneShot) {
      // The worker has no way to stop a job but ending: its reply won't come.
      // (Jobs holds the canceled job until a reply frees its worker's
      // load, so it says so, once the cancel has returned.)
      this.end(index);
      const { id } = message;
      queueMicrotask(() =>
        this.sink?.reply({ id, ok: false, error: "canceled" }),
      );
      return;
    }
    if (message.type === "cancel" && !this.started(index)) {
      // Its worker has ended (and its jobs failed): nothing to stop, and
      // no worker to start for it. The reply frees the job's slot.
      const { id } = message;
      queueMicrotask(() =>
        this.sink?.reply({ id, ok: false, error: "canceled" }),
      );
      return;
    }
    // Started first: a client's per-worker state (`onStart`) is there for
    // `encode`.
    const worker = this.worker(index);
    const encoded = this.options.encode
      ? this.options.encode(message, index)
      : message;
    if (encoded === undefined) {
      return;
    }
    (worker.postMessage as (m: unknown, t: unknown) => void)(encoded, transfer);
    this.options.onPost?.(index);
  }

  /**
   * Sends a message that is no job's (a section worker's form, say): it
   * reaches worker `index` ahead of any job posted after it.
   */
  send(index: number, message: unknown, transfer: Transferable[] = []): void {
    (this.worker(index).postMessage as (m: unknown, t: unknown) => void)(
      message,
      transfer,
    );
  }

  /** Whether worker `index` is running. */
  started(index: number): boolean {
    return this.workers[index] !== undefined;
  }

  destroy(): void {
    for (let i = 0; i < this.workers.length; i++) {
      this.end(i);
    }
  }

  /**
   * Ends worker `index` now (the watchdog found it hung); the next job
   * posted to it starts a new one. Its jobs are the caller's to fail.
   */
  end(index: number): void {
    const worker = this.workers[index];
    if (worker) {
      this.workers[index] = undefined;
      worker.terminate();
      this.options.onEnd?.(index);
    }
  }

  private worker(index: number): W {
    let worker = this.workers[index];
    if (!worker) {
      worker = this.options.start(index);
      this.workers[index] = worker;
      this.options.onStart?.(worker, index);
      const events: GroupWorkerEvents = {
        message: (data) => {
          if (this.workers[index] !== worker) {
            return; // an ended worker's late message
          }
          const reply = this.options.reply(data, index);
          if (reply) {
            if (this.options.oneShot) {
              this.end(index);
            }
            this.sink?.reply(reply);
          }
        },
        error: (message) => {
          if (this.workers[index] !== worker) {
            return;
          }
          this.end(index);
          this.sink?.fail(
            this.options.failure?.(message) ?? new Error(message),
          );
        },
        messageerror: () => {
          if (this.workers[index] !== worker) {
            return;
          }
          // Ended as on an error: a reply it sends later would be taken
          // for the next job's.
          this.end(index);
          this.sink?.fail(
            new Error(this.options.unreadable ?? "a worker's reply failed"),
          );
        },
      };
      if (this.options.listen) {
        this.options.listen(worker, events);
      } else {
        const target = worker as unknown as {
          addEventListener(type: string, listener: (e: never) => void): void;
        };
        target.addEventListener("message", ((e: { data: unknown }) =>
          events.message(e.data)) as (e: never) => void);
        target.addEventListener("error", ((e: { message?: string }) =>
          events.error(e.message ?? "no message")) as (e: never) => void);
        target.addEventListener("messageerror", (() =>
          events.messageerror()) as (e: never) => void);
      }
    }
    return worker;
  }
}
