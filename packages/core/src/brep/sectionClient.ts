// The page's side of the section worker: a `SectionRunner` that sections in a
// Web Worker, so caps that follow a moving clip cost the page's thread
// nothing but the messages. Provisional.
//
// One worker, made on the first call. A form is sent the first time it is
// sectioned and kept there until `forget` or `dispose`; the worker runs
// requests in order, so a caller keeps one in flight (as `BrepCaps` does).
//
// The worker is a dedicated group of the job system (CS-89,
// docs/design/job-system.md): each section is a job in the group
// "brep-section" of the engine's `Jobs` (`options.jobs`), or of a `Jobs` of
// the client's own. The group ends with that `Jobs`, or with `dispose`.
import { Jobs, type JobReply } from "../io/Jobs.ts";
import { WorkerGroupPort } from "../io/workerGroupPort.ts";
import type { BrepForm } from "./form.ts";
import {
  type SectionMessage,
  type SectionOutcome,
  type SectionReply,
  type SectionRequest,
  type SectionRunner,
} from "./sectionHost.ts";

/** What a client needs of a worker: a Web Worker has it. */
export interface SectionWorkerLike {
  postMessage(message: SectionMessage, transfer?: ArrayBuffer[]): void;
  terminate(): void;
  addEventListener(
    type: "message",
    listener: (event: { data: SectionReply }) => void,
  ): void;
  addEventListener(
    type: "error" | "messageerror",
    listener: (event: { message?: string }) => void,
  ): void;
}

export interface SectionClientOptions {
  /** Makes the worker (default: `sectionWorker.ts` as a module Web Worker). */
  createWorker?: () => SectionWorkerLike;
  /**
   * The job system the sections run in, as a dedicated worker group of
   * their own (the engine's: they show beside its other jobs, and end with
   * it). Default: a `Jobs` of the client's own, ended by `dispose`.
   */
  jobs?: Jobs;
}

export class SectionClient implements SectionRunner {
  private readonly jobs: Jobs;
  private readonly ownsJobs: boolean;
  private port: WorkerGroupPort<SectionWorkerLike> | undefined;
  private group: string | undefined;
  private nextKey = 1;
  private keys = new WeakMap<BrepForm, number>();
  private disposed = false;

  constructor(private readonly options: SectionClientOptions = {}) {
    this.ownsJobs = options.jobs === undefined;
    this.jobs = options.jobs ?? Jobs.withoutContent();
  }

  run(request: SectionRequest): Promise<SectionOutcome> {
    if (this.disposed) {
      return Promise.reject(new Error("the section worker was ended"));
    }
    try {
      const { port, group } = this.connect();
      let key = this.keys.get(request.form);
      if (key === undefined) {
        key = this.nextKey++;
        this.keys.set(request.form, key);
        port.send(0, { type: "form", key, form: request.form });
      }
      return this.jobs
        .submit<SectionOutcome>({
          type: "section",
          group,
          payload: {
            key,
            planes: request.planes.map((plane) => ({
              point: Array.from(plane.point),
              normal: Array.from(plane.normal),
              ...(plane.limits
                ? {
                    limits: plane.limits.map((limit) => ({
                      point: Array.from(limit.point),
                      normal: Array.from(limit.normal),
                    })),
                  }
                : {}),
              ...(plane.id !== undefined ? { id: plane.id } : {}),
            })),
            ...(request.options ? { options: request.options } : {}),
            ...(request.prepare ? { prepare: request.prepare } : {}),
          },
        })
        .promise.catch((error: unknown) => {
          // Ended by `dispose` (the group's removal cancels it).
          throw error instanceof Error && error.name === "AbortError"
            ? new Error("the section worker was ended")
            : error;
        });
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  /** Drops the worker's copy of a form (it is sent again if sectioned again). */
  forget(form: BrepForm): void {
    const key = this.keys.get(form);
    if (key !== undefined) {
      this.keys.delete(form);
      if (this.port?.started(0)) {
        this.port.send(0, { type: "forget", key });
      }
    }
  }

  /** Ends the worker; requests still waiting reject. */
  dispose(): void {
    this.disposed = true;
    if (this.group !== undefined) {
      this.jobs.removeGroup(this.group);
      this.group = undefined;
      this.port = undefined;
    }
    if (this.ownsJobs) {
      this.jobs.destroy();
    }
  }

  /** The client's group in the job system, added on the first call. */
  private connect(): {
    port: WorkerGroupPort<SectionWorkerLike>;
    group: string;
  } {
    if (this.port && this.group !== undefined) {
      return { port: this.port, group: this.group };
    }
    const port = new WorkerGroupPort<SectionWorkerLike>({
      size: 1,
      start: () =>
        this.options.createWorker?.() ??
        (new Worker(new URL("./sectionWorker.ts", import.meta.url), {
          type: "module",
        }) as unknown as SectionWorkerLike),
      reply: (data) => reply(data as SectionReply),
      // This worker can't stop a section; its reply comes and is dropped.
      encode: (message) => (message.type === "cancel" ? undefined : message),
      failure: (message) => new Error(`the section worker failed: ${message}`),
      unreadable: "the section worker sent a message that failed",
      // A new worker doesn't have the forms.
      onEnd: () => {
        this.keys = new WeakMap();
      },
    });
    this.port = port;
    this.group = this.jobs.addGroup("brep-section", port, {
      cpuPerWorker: 1,
    });
    return { port, group: this.group };
  }
}

function reply(reply: SectionReply): JobReply {
  return reply.type === "error"
    ? { id: reply.id, ok: false, error: reply.message }
    : { id: reply.id, ok: true, result: reply.outcome };
}
