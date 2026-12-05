// The page's side of the kernel worker (docs/design/breps-and-geometry-queries.md): typed calls
// that become the messages of kernelProtocol.ts, with stage callbacks for a
// loading overlay. Provisional; the CSG sample reshapes it.
//
// A client owns one Web Worker, made on its first call, and its calls run
// there one at a time. A new `importStep` or `boolean` supersedes any still
// pending on the client: the old one's promise rejects with `KernelCanceled`
// and the worker is told to stop it at its next stage. Use a client per
// kernel to run two at once (SMLib's context isn't thread-safe, and Open
// CASCADE's is heavy: one worker each).
//
// The worker is a dedicated group of the job system (CS-89,
// docs/design/job-system.md): each call is a job in the group "brep-kernel"
// of the engine's `Jobs` (`options.jobs`), or of a `Jobs` of the client's
// own, so it is scheduled, counted and canceled there. The group ends with
// that `Jobs`, or with `dispose`.
import { Jobs, type Job, type JobReply } from "../io/Jobs.ts";
import { WorkerGroupPort } from "../io/workerGroupPort.ts";
// The page draws the forms it gets: this installs the world's b-rep draw
// path (`World.addBrep`) in its seam (CS-1709).
import "../scene/world/brep.ts";
import type {
  BooleanOperation,
  KernelForm,
  KernelName,
  KernelReply,
  KernelRequest,
  Primitive,
  SolidRecipe,
  StepPart,
} from "./kernelProtocol.ts";

/** What a client needs of a worker: a Web Worker has it. */
export interface KernelWorkerLike {
  postMessage(message: KernelRequest, transfer?: ArrayBuffer[]): void;
  terminate(): void;
  addEventListener(
    type: "message",
    listener: (event: { data: KernelReply }) => void,
  ): void;
  addEventListener(
    type: "error" | "messageerror",
    listener: (event: { message?: string }) => void,
  ): void;
}

export interface KernelClientOptions {
  /**
   * Makes the worker. Default: `kernelWorker.ts` as a module Web Worker, which
   * hosts SMLib alone. A host with kernels of its own passes a worker entry
   * that calls `serveKernelHost` with them.
   */
  createWorker?: () => KernelWorkerLike;
  /**
   * The job system the calls run in, as a dedicated worker group of its
   * own (the engine's: they show beside its other jobs, and end with it).
   * Default: a `Jobs` of the client's own, ended by `dispose`.
   */
  jobs?: Jobs;
}

/** A call that a newer one replaced, or that `dispose` ended. */
export class KernelCanceled extends Error {
  constructor(reason = "the request was superseded") {
    super(reason);
    this.name = "KernelCanceled";
  }
}

/** Called as a request moves to its next stage (the worker is not blocking this thread). */
export type KernelStageListener = (stage: string) => void;

export interface CallOptions {
  onStage?: KernelStageListener;
  /** Ask for `validateBrep`'s findings with the forms (default false). */
  validate?: boolean;
  /** Ask for `prepareGpuPatches`' result with the forms, to pass to `World.addBrep` as `prepared` (default false). */
  prepare?: boolean;
}

export interface ImportResult {
  forms: KernelForm[];
  loadMs: number;
  importMs: number;
  convertMs: number;
}

export interface RegisterStepResult {
  part: StepPart;
  loadMs: number;
  importMs: number;
  convertMs: number;
}

export interface BooleanResult {
  result: KernelForm;
  loadMs: number;
  booleanMs: number;
  convertMs: number;
}

export interface EvaluateResult {
  result: KernelForm;
  loadMs: number;
  /** Primitives, placements and booleans, in the kernel. */
  kernelMs: number;
  booleans: number;
  convertMs: number;
  /** The worker's copy of the form for the reply, ms. */
  packMs: number;
  /** The worker's waits on its message loop between stages, ms. */
  stageMs: number;
  /** Faces the conversion took from the kernel's cache of the last solid converted (0 for a kernel with none). */
  extractReused: number;
  /** Request posted to the page's receipt of the reply, split by where the time went, ms. */
  hops: {
    /** The page's post to the worker taking the request up. */
    request: number;
    /** The worker's own time on it. */
    worker: number;
    /** The worker's post to the page's message event: serializing, the hop, deserializing. */
    reply: number;
  };
}

interface CallKind {
  readonly supersedable: boolean;
  readonly onStage: KernelStageListener | undefined;
}

export class KernelClient {
  private readonly jobs: Jobs;
  private readonly ownsJobs: boolean;
  private group: string | undefined;
  /** The calls a newer supersedable one replaces. */
  private readonly superseding = new Set<Job<KernelReply>>();
  /** Each call's stage listener, by job. */
  private readonly stages = new Map<number, KernelStageListener>();
  private disposed = false;
  /** Keys of the STEP parts the worker holds (`registerStep`). */
  private readonly registered = new Set<number>();
  /** Keys of parts a failed worker took with it: refused until registered again. */
  private readonly lost = new Set<number>();
  /** The parts the latest worker took when it ended, for its failure's message. */
  private justLost: number[] = [];

  constructor(private readonly options: KernelClientOptions = {}) {
    this.ownsJobs = options.jobs === undefined;
    this.jobs = options.jobs ?? Jobs.withoutContent();
  }

  /** Loads a kernel in the worker (the first call that needs it does so too). */
  async load(
    kernel: KernelName,
    options: Pick<CallOptions, "onStage"> & { url?: string } = {},
  ): Promise<{ ms: number }> {
    const reply = await this.send(
      (id) => ({
        type: "load",
        id,
        kernel,
        ...(options.url ? { url: options.url } : {}),
      }),
      { supersedable: false, onStage: options.onStage },
    );
    return { ms: reply.type === "loaded" ? reply.ms : 0 };
  }

  /**
   * Imports a STEP file: one form per solid, in meters. `kernel` names the
   * kernel to read it (default: the first registered that reads STEP files).
   * The bytes' buffer moves to the worker (a view of part of a larger buffer
   * is copied first), so `bytes` is detached afterwards.
   */
  async importStep(
    bytes: Uint8Array,
    options: CallOptions & { kernel?: KernelName } = {},
  ): Promise<ImportResult> {
    const whole =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
    const moved = whole ? bytes : bytes.slice();
    const reply = await this.send(
      (id) => ({
        type: "importStep",
        id,
        ...(options.kernel ? { kernel: options.kernel } : {}),
        bytes: moved,
        validate: options.validate ?? false,
        prepare: options.prepare ?? false,
      }),
      { supersedable: true, onStage: options.onStage },
      [moved.buffer as ArrayBuffer],
    );
    if (reply.type !== "imported") {
      throw new Error(`unexpected reply ${reply.type}`);
    }
    const { forms, loadMs, importMs, convertMs } = reply;
    return { forms, loadMs, importMs, convertMs };
  }

  /**
   * Imports a STEP file and keeps its solid in the worker under `key`, for
   * `evaluate`'s recipes' `step` leaves (a file of several solids is fused;
   * the part is centered on its bounds). `kernel` as for `importStep`; the
   * recipes that use the part name the same kernel. Not superseded by
   * evaluations. The bytes' buffer moves to the worker, as `importStep`'s.
   */
  async registerStep(
    key: number,
    bytes: Uint8Array,
    options: Pick<CallOptions, "onStage"> & { kernel?: KernelName } = {},
  ): Promise<RegisterStepResult> {
    const whole =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
    const moved = whole ? bytes : bytes.slice();
    const reply = await this.send(
      (id) => ({
        type: "registerStep",
        id,
        ...(options.kernel ? { kernel: options.kernel } : {}),
        key,
        bytes: moved,
      }),
      { supersedable: false, onStage: options.onStage },
      [moved.buffer as ArrayBuffer],
    );
    if (reply.type !== "stepRegistered") {
      throw new Error(`unexpected reply ${reply.type}`);
    }
    this.registered.add(key);
    this.lost.delete(key);
    const { part, loadMs, importMs, convertMs } = reply;
    return { part, loadMs, importMs, convertMs };
  }

  /** Frees the part `registerStep` kept under `key`. */
  async releaseStep(key: number): Promise<void> {
    if (this.lost.delete(key)) {
      return; // its worker failed and took it already
    }
    const reply = await this.send((id) => ({ type: "releaseStep", id, key }), {
      supersedable: false,
      onStage: undefined,
    });
    if (reply.type !== "stepReleased") {
      throw new Error(`unexpected reply ${reply.type}`);
    }
    this.registered.delete(key);
  }

  /** A boolean of two primitives (the first tagged 1, the second 2) in a kernel, converted to the render form. */
  async boolean(
    kernel: KernelName,
    job: { operation: BooleanOperation; a: Primitive; b: Primitive },
    options: CallOptions = {},
  ): Promise<BooleanResult> {
    const reply = await this.send(
      (id) => ({
        type: "boolean",
        id,
        kernel,
        ...job,
        validate: options.validate ?? false,
        prepare: options.prepare ?? false,
      }),
      { supersedable: true, onStage: options.onStage },
    );
    if (reply.type !== "boolean") {
      throw new Error(`unexpected reply ${reply.type}`);
    }
    const { result, loadMs, booleanMs, convertMs } = reply;
    return { result, loadMs, booleanMs, convertMs };
  }

  /**
   * A tree of primitives and booleans made in a kernel and converted to the
   * render form: its `faceTags` are the recipe's leaf tags, so each face says
   * which leaf made it. Supersedes the call still pending on this client.
   */
  async evaluate(
    kernel: KernelName,
    recipe: SolidRecipe,
    options: CallOptions = {},
  ): Promise<EvaluateResult> {
    const gone = stepKeys(recipe).filter((key) => this.lost.has(key));
    if (gone.length > 0) {
      throw new Error(
        `the STEP parts registered under ${gone.join(", ")} were in a kernel worker that failed: register them again (registerStep)`,
      );
    }
    const postedAt = performance.timeOrigin + performance.now();
    const reply = await this.send(
      (id) => ({
        type: "evaluate",
        id,
        kernel,
        recipe,
        validate: options.validate ?? false,
        prepare: options.prepare ?? false,
      }),
      { supersedable: true, onStage: options.onStage },
    );
    const receivedAt = performance.timeOrigin + performance.now();
    if (reply.type !== "evaluated") {
      throw new Error(`unexpected reply ${reply.type}`);
    }
    const {
      result,
      loadMs,
      kernelMs,
      booleans,
      convertMs,
      packMs,
      stageMs,
      extractReused,
    } = reply;
    return {
      result,
      loadMs,
      kernelMs,
      booleans,
      convertMs,
      packMs,
      stageMs,
      extractReused,
      hops: {
        request: reply.startedAt - postedAt,
        worker: reply.sentAt - reply.startedAt,
        reply: receivedAt - reply.sentAt,
      },
    };
  }

  /** Ends the worker; pending calls reject with `KernelCanceled`. */
  dispose(): void {
    this.disposed = true;
    if (this.group !== undefined) {
      this.jobs.removeGroup(this.group);
      this.group = undefined;
    }
    if (this.ownsJobs) {
      this.jobs.destroy();
    }
    this.stages.clear();
    this.superseding.clear();
  }

  /** The client's group in the job system, added on the first call. */
  private connect(): string {
    if (this.group !== undefined) {
      return this.group;
    }
    this.group = this.jobs.addGroup(
      "brep-kernel",
      new WorkerGroupPort<KernelWorkerLike>({
        size: 1,
        start: () =>
          this.options.createWorker?.() ??
          (new Worker(new URL("./kernelWorker.ts", import.meta.url), {
            type: "module",
          }) as unknown as KernelWorkerLike),
        reply: (data) => this.reply(data as KernelReply),
        // A new worker holds none of the parts the old one did.
        onEnd: () => {
          this.justLost = [...this.registered];
          for (const key of this.registered) {
            this.lost.add(key);
          }
          this.registered.clear();
        },
        // A worker that fails (its script, an uncaught error) fails everything waiting on it.
        failure: (message) => {
          const lost =
            this.justLost.length > 0
              ? `; the STEP parts registered under ${this.justLost.join(", ")} went with it: register them again`
              : "";
          return new Error(`the kernel worker failed: ${message}${lost}`);
        },
        unreadable: "the kernel worker sent a message that failed",
      }),
      // The worker runs one request at a time: the next waits in the
      // queue, where a newer call can still replace it.
      { cpuPerWorker: 1 },
    );
    return this.group;
  }

  private send(
    make: (id: number) => KernelRequest,
    options: CallKind,
    transfer: ArrayBuffer[] = [],
  ): Promise<KernelReply> {
    if (this.disposed) {
      return Promise.reject(new KernelCanceled("the kernel worker was ended"));
    }
    const group = this.connect();
    // The job system gives the request its id.
    const request: KernelRequest = make(0);
    const { type, ...rest } = request;
    const payload: Record<string, unknown> = { ...rest };
    delete payload.id;
    if (options.supersedable) {
      for (const call of this.superseding) {
        this.superseding.delete(call);
        call.cancel();
      }
    }
    const job = this.jobs.submit<KernelReply>({
      type,
      payload,
      transfer: () => transfer,
      group,
    });
    if (options.onStage) {
      this.stages.set(job.id, options.onStage);
    }
    if (options.supersedable) {
      this.superseding.add(job);
    }
    const done = () => {
      this.stages.delete(job.id);
      this.superseding.delete(job);
    };
    return job.promise.then(
      (reply) => {
        done();
        return reply;
      },
      (error: unknown) => {
        done();
        // Canceled here (superseded, or ended) or by the worker.
        throw error instanceof Error &&
          (error.name === "AbortError" || error.message === "canceled")
          ? new KernelCanceled(
              this.disposed ? "the kernel worker was ended" : undefined,
            )
          : error;
      },
    );
  }

  /** A worker's message as a reply to a job, or `undefined` for a stage report. */
  private reply(reply: KernelReply): JobReply | undefined {
    switch (reply.type) {
      case "stage":
        this.stages.get(reply.id)?.(reply.stage);
        return undefined;
      case "error":
        return { id: reply.id, ok: false, error: reply.message };
      case "canceled":
        return { id: reply.id, ok: false, error: "canceled" };
      default:
        return { id: reply.id, ok: true, result: reply };
    }
  }
}

/** The `step` keys a recipe's leaves name. */
function stepKeys(recipe: SolidRecipe): number[] {
  switch (recipe.type) {
    case "step":
      return [recipe.step];
    case "boolean":
      return recipe.operands.flatMap(stepKeys);
    default:
      return [];
  }
}
