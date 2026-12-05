// The job system behind the content workers (docs/design/job-system.md): jobs with a
// priority, dependencies and cancellation run on the workers, and their
// main-thread steps run in one apply phase of the engine's loop, within a
// time budget.
import { jobMemory, type JobMemory } from "./sharedMemory.ts";
import { FetchError, readFailure, type FetchFailure } from "./fetchFailure.ts";

/** Where a job is. */
export type JobState =
  /** Waiting for the jobs it runs after (`JobSpec.after`). */
  | "waiting"
  /** Ready, waiting for a worker. */
  | "queued"
  /** Posted to a worker. */
  | "running"
  /** Its result arrived and waits for the apply phase. */
  | "done"
  /** Applied (or, without an apply step, arrived): its promise resolved. */
  | "applied"
  | "canceled"
  | "failed";

/**
 * One job: a request type the content worker knows (`worker.ts`), a pure
 * function of its payload whose large arrays are transferred, and what the
 * main thread does with its result.
 */
export interface JobSpec<R = unknown, A = R> {
  /** The worker's request type. */
  type: string;
  /**
   * The request's fields, or a function of what the jobs it runs after
   * applied (in `after`'s order), called when it is posted.
   */
  payload?:
    | Record<string, unknown>
    | ((after: readonly unknown[]) => Record<string, unknown>);
  /** Buffers the payload hands over rather than copies. */
  transfer?: (payload: Record<string, unknown>) => Transferable[];
  /**
   * Lower runs sooner: the tileset's request priority (band plus distance,
   * `Budgeted`). A function is read each time the queue or the apply phase
   * orders its jobs, so a job follows its tile's priority. Default 0.
   */
  priority?: number | (() => number);
  /** Aborting it cancels the job wherever it is (see `Job.cancel`). */
  signal?: AbortSignal;
  /**
   * Jobs this one runs after: it is posted once they all applied, and is
   * canceled (or fails) when one of them is.
   */
  after?: readonly Job[];
  /**
   * The main-thread step, run in the apply phase (`Jobs.apply`) in priority
   * order within its budget; the job's promise resolves with what it
   * returns. Without one, the promise resolves as the result arrives.
   */
  apply?: (result: R) => A;
  /**
   * Called as the result arrives, before it waits for the apply phase:
   * cheap bookkeeping only (when it arrived, that it did).
   */
  arrived?: () => void;
  /**
   * Releases a result that won't be applied (an image to close): canceled
   * after it arrived, or its apply step threw.
   */
  discard?: (result: R) => void;
  /**
   * The job mostly waits on the network (a fetch then a decode): it is not
   * held to `cpuPerWorker`. The requests' own scheduler bounds how many
   * are in flight (`RequestScheduler`).
   */
  io?: boolean;
  /**
   * The worker group it runs on (`Jobs.addGroup`): `CONTENT_GROUP`, the
   * decode workers, by default; `APP_GROUP` for an app's jobs; or a
   * dedicated group's name. A group has workers of its own, so a job that
   * stalls or fails there never takes a content worker.
   */
  group?: string;
}

/** A submitted job. */
export interface Job<A = unknown> {
  readonly id: number;
  readonly type: string;
  readonly state: JobState;
  /** Resolves with the apply step's value; rejects with an AbortError when canceled. */
  readonly promise: Promise<A>;
  /**
   * Cancels it: a queued job never runs, a running one is told to stop
   * (its fetches abort), an arrived result is discarded, and the jobs that
   * run after it are canceled too. Nothing once applied.
   */
  cancel(): void;
}

/**
 * A progressive job on this thread: a resumable walk that hands back a
 * usable partial result as it goes (each a sound bound that only tightens,
 * say), run in slices of the apply phase's budget. The body occluder's
 * walk (`BoundJob`) is one; so would imagery compositing or a progressive
 * renderer's accumulation be.
 */
export interface SliceSpec<P> {
  /** For the inspector and the costs it learns. */
  type: string;
  /**
   * Runs for at most about `budgetMs`: the partial result, when a new one
   * is ready, and whether the walk is done.
   */
  step(budgetMs: number): { partial?: P; done: boolean };
  /** Each new partial result, as soon as its slice ends (`done` on the last). */
  onPartial?: (partial: P, done: boolean) => void;
  /** Lower runs sooner (as `JobSpec.priority`). */
  priority?: number | (() => number);
  /**
   * Its floor in each apply phase, ms: it runs for at least this long even
   * when the results and the slices before it spent the phase's budget, so
   * a walk the engine depends on can't starve while tiles stream. The phase
   * may then run over its budget by up to the floors (default 0: only what
   * is left).
   */
  minMs?: number;
  /** Aborting it cancels the walk (its inputs changed: start a new one). */
  signal?: AbortSignal;
  /** Called once when it is canceled: release the walk (a generator's `return`). */
  cancel?: () => void;
}

/** A message to a worker. */
export type JobMessage = { id: number; type: string } & Record<string, unknown>;

/** A worker's reply. */
export interface JobReply {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
  /**
   * What failed (CS-145): a request's failure as the worker caught it, or
   * `"decode"` for anything else. The job then rejects with a `FetchError`.
   */
  failure?: FetchFailure;
}

/** The workers the jobs run on (`WorkerPool`; a fake in tests). */
export interface JobPort {
  /** Most workers; worker `i` starts on its first message. */
  readonly size: number;
  post(worker: number, message: JobMessage, transfer: Transferable[]): void;
  /**
   * Called once when `Jobs.addGroup` takes the port: where its replies go
   * (`JobSink`). A port made with its workers' replies already wired
   * (`WorkerPool`'s) needn't have it.
   */
  attach?(sink: JobSink): void;
  /** Ends its workers: the group was removed, or the engine ended. */
  destroy?(): void;
}

/** What a group's port tells `Jobs`. */
export interface JobSink {
  /** A worker's reply to the job `reply.id`. */
  reply(reply: JobReply): void;
  /** A worker failed (its script, an uncaught error): everything waiting on the group fails. */
  fail(error: Error): void;
}

/** The decode workers' group: where a job runs unless it names another. */
export const CONTENT_GROUP = "content";
/** The app's own worker group (docs/design/job-system.md, "App jobs"). */
export const APP_GROUP = "app";

/** What `Jobs.addGroup` takes besides the port. */
export interface JobGroupOptions {
  /** CPU jobs one of its workers holds at once (default `CPU_PER_WORKER`). */
  cpuPerWorker?: number;
}

/** One group's counts (`JobStats.groups`). */
export interface JobGroupStats {
  /** What it is for: the name it was added under, before any suffix. */
  kind: string;
  /** Workers it may start. */
  size: number;
  /** Workers started. */
  workers: number;
  /** Ready or waiting on its workers. */
  queued: number;
  /** Posted to its workers. */
  running: number;
}

/** The job system's counts, for the inspector (`FrameStats.jobs`). */
export interface JobStats {
  /**
   * How kept data reaches the workers (`sharedMemory`): "shared" with
   * cross-origin isolation, else "transfer" (transferred or copied). The
   * jobs' API is the same either way.
   */
  memory: JobMemory;
  /** Waiting for other jobs, or for a worker. */
  queued: number;
  /** On a worker. */
  running: number;
  /** Arrived, waiting for the apply phase. */
  waiting: number;
  /** Progressive jobs taking slices of the apply phase (`Jobs.slice`). */
  slicing: number;
  /** Applied by the latest apply phase. */
  applied: number;
  /** The latest apply phase's time, ms. */
  applyMs: number;
  /** Applied since start. */
  appliedTotal: number;
  /** Canceled since start. */
  canceledTotal: number;
  /** Each worker group's counts, by group name (`CONTENT_GROUP` first). */
  groups: Record<string, JobGroupStats>;
}

/** CPU jobs one worker holds at once: one runs, the next waits in its queue. */
export const CPU_PER_WORKER = 2;

interface Entry {
  readonly id: number;
  readonly spec: JobSpec<unknown, unknown>;
  state: JobState;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  worker: number;
  readonly group: Group;
  result: unknown;
  value: unknown;
  error: Error | undefined;
  /** Of `after`, how many haven't applied. */
  blockers: number;
  readonly dependents: Entry[];
  readonly job: Job;
  unlisten: () => void;
}

/** A worker group: a port and the load of each of its workers. */
interface Group {
  readonly name: string;
  readonly kind: string;
  readonly port: JobPort;
  readonly cpuPerWorker: number;
  readonly cpuLoad: number[];
  readonly ioLoad: number[];
  started: number;
}

const abortError = () => new DOMException("Aborted", "AbortError");

/**
 * Runs jobs on a port's workers. Ready jobs wait in one queue, ordered by
 * priority each time it is read; an idle worker takes the most urgent one,
 * so there is no per-worker queue for another to steal from (docs/design/job-system.md). Each
 * job's main-thread step runs in `apply`, the engine's apply phase, or at
 * once while no loop has taken the phase (`phased`).
 */
export class Jobs {
  /**
   * The engine's loop runs the apply phase (`apply`). While false, a
   * result is applied as it arrives, as before the job system.
   */
  get phased(): boolean {
    return this.phased_;
  }
  set phased(on: boolean) {
    this.phased_ = on;
    if (!on) {
      this.apply(Infinity);
    }
  }
  private phased_ = false;
  /** Called when results wait for the apply phase (the engine wakes). */
  onReady: (() => void) | undefined;

  /** Live jobs by id (what a reply names). */
  private readonly entries = new Map<number, Entry>();
  /** Every job by its handle: a later job's `after` reads values here. */
  private readonly byJob = new WeakMap<Job, Entry>();
  private readonly ready: Entry[] = [];
  private readonly done: Entry[] = [];
  /** Progressive jobs on this thread (`slice`), in submission order. */
  private readonly slices: SliceEntry[] = [];
  /** Canceled while running: kept until the worker replies (its load holds). */
  private readonly orphans = new Map<number, Entry>();
  /** Worker groups by name; the content group is first. */
  private readonly groups = new Map<string, Group>();
  private nextId = 1;
  /** `destroy` ran: a job submitted after it is canceled at once. */
  private destroyed = false;
  /** The apply step's cost per job type, ms (smoothed): what the budget expects. */
  private readonly costs = new Map<string, number>();
  /** How kept data reaches the workers, fixed for the page (`JobStats.memory`). */
  readonly memory: JobMemory = jobMemory();
  private readonly counts: JobStats = {
    memory: this.memory,
    slicing: 0,
    queued: 0,
    running: 0,
    waiting: 0,
    applied: 0,
    applyMs: 0,
    appliedTotal: 0,
    canceledTotal: 0,
    groups: {},
  };

  /** `port` is the content group's (`CONTENT_GROUP`). */
  constructor(
    port: JobPort,
    cpuPerWorker = CPU_PER_WORKER,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.addGroup(CONTENT_GROUP, port, { cpuPerWorker });
  }

  /**
   * A `Jobs` with no content workers, for a client that runs its own
   * worker group when no engine's `Jobs` was given (it ends the group's
   * workers with `destroy`). A job that names no group is refused.
   */
  static withoutContent(): Jobs {
    return new Jobs({ size: 0, post: () => {} });
  }

  /**
   * Adds a worker group of its own: workers (its `port`'s) that only the
   * jobs naming it (`JobSpec.group`) run on, scheduled by the same
   * priorities and apply phase as the rest. The group belongs to this
   * `Jobs` and ends with it (`destroy`), or sooner with `removeGroup`.
   * Returns its name: `kind`, or `kind-2` and so on when that is taken.
   */
  addGroup(
    kind: string,
    port: JobPort,
    { cpuPerWorker = CPU_PER_WORKER }: JobGroupOptions = {},
  ): string {
    let name = kind;
    for (let n = 2; this.groups.has(name); n++) {
      name = `${kind}-${n}`;
    }
    const group: Group = {
      name,
      kind,
      port,
      cpuPerWorker,
      cpuLoad: [],
      ioLoad: [],
      started: 0,
    };
    this.groups.set(name, group);
    port.attach?.({
      reply: (reply) => this.reply(reply),
      fail: (error) => this.failGroup(name, error),
    });
    return name;
  }

  /** Whether a group of this name is there. */
  hasGroup(name: string): boolean {
    return this.groups.has(name);
  }

  /**
   * Ends a group: its jobs are canceled (AbortError) wherever they are,
   * and its workers end. The content group stays.
   */
  removeGroup(name: string): void {
    const group = this.groups.get(name);
    if (!group || name === CONTENT_GROUP) {
      return;
    }
    for (const entry of [...this.entries.values()]) {
      if (entry.group === group) {
        this.cancel(entry);
      }
    }
    for (const [id, orphan] of [...this.orphans]) {
      if (orphan.group === group) {
        this.orphans.delete(id);
      }
    }
    this.groups.delete(name);
    group.port.destroy?.();
  }

  /**
   * A group's worker failed: the jobs posted to it and those waiting for
   * it fail with `error` (the group's other jobs would find a new worker
   * without what they were counting on).
   */
  failGroup(name: string, error: Error): void {
    const group = this.groups.get(name);
    if (!group) {
      return;
    }
    for (const [id, orphan] of [...this.orphans]) {
      if (orphan.group === group) {
        this.orphans.delete(id);
        this.release(orphan);
      }
    }
    for (const entry of [...this.entries.values()]) {
      if (
        entry.group === group &&
        (entry.state === "running" ||
          entry.state === "queued" ||
          entry.state === "waiting")
      ) {
        this.fail(entry, error);
      }
    }
  }

  submit<R, A = R>(spec: JobSpec<R, A>): Job<A> {
    const group = this.groups.get(spec.group ?? CONTENT_GROUP);
    if (!group) {
      throw new Error(`Jobs: no worker group "${spec.group}".`);
    }
    if (group.port.size === 0) {
      // It would wait forever (`withoutContent`'s content group).
      throw new Error(`Jobs: the worker group "${group.name}" has no workers.`);
    }
    const id = this.nextId++;
    let resolve!: (value: unknown) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<A>((res, rej) => {
      resolve = res as (value: unknown) => void;
      reject = rej;
    });
    const entry: Entry = {
      id,
      spec: spec as JobSpec<unknown, unknown>,
      state: "waiting",
      resolve,
      reject,
      worker: -1,
      group,
      result: undefined,
      value: undefined,
      error: undefined,
      blockers: 0,
      dependents: [],
      job: {
        id,
        type: spec.type,
        get state() {
          return entry.state;
        },
        promise,
        cancel: () => this.cancel(entry),
      },
      unlisten: () => {},
    };
    this.entries.set(id, entry);
    this.byJob.set(entry.job, entry);
    // After `destroy` no worker takes it (CS-1469): canceled now, never
    // posted to a group whose workers are gone.
    if (spec.signal?.aborted || this.destroyed) {
      this.cancel(entry);
      return entry.job as Job<A>;
    }
    if (spec.signal) {
      const signal = spec.signal;
      const onAbort = () => this.cancel(entry);
      signal.addEventListener("abort", onAbort, { once: true });
      entry.unlisten = () => signal.removeEventListener("abort", onAbort);
    }
    for (const job of spec.after ?? []) {
      const before = this.byJob.get(job);
      if (job.state === "applied") {
        continue;
      }
      if (job.state === "canceled" || !before) {
        this.cancel(entry);
        return entry.job as Job<A>;
      }
      if (job.state === "failed") {
        this.fail(entry, dependencyError(before.error));
        return entry.job as Job<A>;
      }
      entry.blockers++;
      before.dependents.push(entry);
    }
    if (entry.blockers === 0) {
      entry.state = "queued";
      this.ready.push(entry);
      this.pump();
    }
    return entry.job as Job<A>;
  }

  /**
   * Submits a progressive job on this thread (`SliceSpec`). It takes slices
   * of the apply phase's budget after the arrived results, most urgent
   * first, and its promise resolves with its last partial result when it is
   * done. While no loop runs the phase (`phased`), it runs to the end now.
   */
  slice<P>(spec: SliceSpec<P>): Job<P | undefined> {
    const id = this.nextId++;
    let resolve!: (value: P | undefined) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<P | undefined>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const slice: SliceEntry = {
      id,
      spec: spec as SliceSpec<unknown>,
      state: "queued",
      last: undefined,
      resolve: resolve as (value: unknown) => void,
      reject,
      unlisten: () => {},
      job: {
        id,
        type: spec.type,
        get state() {
          return slice.state;
        },
        promise,
        cancel: () => this.cancelSlice(slice),
      },
    };
    if (spec.signal?.aborted || this.destroyed) {
      this.cancelSlice(slice);
      return slice.job as Job<P | undefined>;
    }
    if (spec.signal) {
      const signal = spec.signal;
      const onAbort = () => this.cancelSlice(slice);
      signal.addEventListener("abort", onAbort, { once: true });
      slice.unlisten = () => signal.removeEventListener("abort", onAbort);
    }
    this.slices.push(slice);
    if (this.phased_) {
      this.onReady?.();
    } else {
      this.stepSlice(slice, Infinity);
    }
    return slice.job as Job<P | undefined>;
  }

  /** A worker's reply to job `reply.id`. */
  reply(reply: JobReply): void {
    const orphan = this.orphans.get(reply.id);
    if (orphan) {
      // Canceled while it ran: its worker is free now.
      this.orphans.delete(reply.id);
      this.release(orphan);
      if (reply.ok) {
        orphan.spec.discard?.(reply.result);
      }
      this.pump();
      return;
    }
    const entry = this.entries.get(reply.id);
    if (!entry || entry.state !== "running") {
      return;
    }
    this.release(entry);
    if (reply.ok && entry.spec.arrived) {
      try {
        entry.spec.arrived();
      } catch (error) {
        this.failArrived(entry, reply.result, asError(error));
        this.pump();
        return;
      }
    }
    if (!reply.ok) {
      const failure = readFailure(reply.failure);
      this.fail(
        entry,
        failure
          ? new FetchError(failure, reply.error ?? "job failed")
          : new Error(reply.error),
      );
    } else if (entry.spec.apply && this.phased_) {
      entry.state = "done";
      entry.result = reply.result;
      this.done.push(entry);
      this.onReady?.();
    } else {
      entry.result = reply.result;
      this.applyOne(entry);
    }
    this.pump();
  }

  /**
   * The apply phase: arrived results' main-thread steps, most urgent first,
   * until `budgetMs` is spent. At least one runs, so a step longer than the
   * budget still makes progress; after the first, a step expected (from its
   * type's recent cost) to overrun waits for the next phase. Returns how
   * many applied.
   */
  apply(budgetMs: number): number {
    const start = this.now();
    let applied = 0;
    if (this.done.length > 1) {
      sortByPriority(this.done);
    }
    while (this.done.length > 0) {
      const elapsed = this.now() - start;
      const next = this.done[0]!;
      if (
        applied > 0 &&
        elapsed + (this.costs.get(next.spec.type) ?? 0) > budgetMs
      ) {
        break;
      }
      this.done.shift();
      const t0 = this.now();
      this.applyOne(next);
      const cost = this.now() - t0;
      const previous = this.costs.get(next.spec.type);
      this.costs.set(
        next.spec.type,
        previous === undefined ? cost : previous * 0.8 + cost * 0.2,
      );
      applied++;
    }
    // Progressive jobs share what is left, most urgent first. With nothing
    // left, a slice runs only for its floor (`SliceSpec.minMs`), or, as the
    // first when no result applied, for a step.
    if (this.slices.length > 0) {
      const order = sortSlices(this.slices);
      for (let i = 0; i < order.length; i++) {
        const slice = order[i]!;
        const left = budgetMs - (this.now() - start);
        const give = Math.max(left, slice.spec.minMs ?? 0);
        if (give <= 0 && (i > 0 || applied > 0)) {
          continue;
        }
        this.stepSlice(slice, Math.max(give, 0));
      }
    }
    this.counts.applied = applied;
    this.counts.applyMs = this.now() - start;
    this.pump();
    return applied;
  }

  /** How much main-thread work waits for the apply phase: results and slices. */
  get waiting(): number {
    return this.done.length + this.slices.length;
  }

  get stats(): JobStats {
    let queued = 0;
    let running = 0;
    const groups: Record<string, JobGroupStats> = {};
    for (const group of this.groups.values()) {
      groups[group.name] = {
        kind: group.kind,
        size: group.port.size,
        workers: group.started,
        queued: 0,
        running: 0,
      };
    }
    for (const entry of this.entries.values()) {
      if (entry.state === "waiting" || entry.state === "queued") {
        queued++;
        groups[entry.group.name]!.queued++;
      } else if (entry.state === "running") {
        running++;
        groups[entry.group.name]!.running++;
      }
    }
    for (const orphan of this.orphans.values()) {
      groups[orphan.group.name]!.running++;
    }
    return {
      ...this.counts,
      groups,
      queued,
      running: running + this.orphans.size,
      waiting: this.done.length,
      slicing: this.slices.length,
    };
  }

  /**
   * Whether worker `worker` of a group (default the content group) holds a
   * job now (running, or canceled and not yet answered). Every group
   * numbers its workers from 0.
   */
  busy(worker: number, groupName: string = CONTENT_GROUP): boolean {
    const group = this.groups.get(groupName);
    return (
      group !== undefined &&
      (group.cpuLoad[worker] ?? 0) + (group.ioLoad[worker] ?? 0) > 0
    );
  }

  /**
   * Worker `worker` of a group (default the content group) is gone (the
   * watchdog ended it, `workerWatchdog.ts`): every job it held fails with
   * `error`, and the jobs that run after them fail too. None is posted
   * again. Its slot is free, and the next job posted to it goes to the
   * worker that replaces it. The same index in another group is another
   * worker, and is untouched.
   */
  workerLost(
    worker: number,
    error: Error,
    groupName: string = CONTENT_GROUP,
  ): void {
    const group = this.groups.get(groupName);
    if (!group) {
      return;
    }
    for (const [id, orphan] of this.orphans) {
      if (orphan.group === group && orphan.worker === worker) {
        this.orphans.delete(id);
        this.release(orphan);
      }
    }
    for (const entry of [...this.entries.values()]) {
      if (
        entry.group === group &&
        entry.state === "running" &&
        entry.worker === worker
      ) {
        this.fail(entry, error);
      }
    }
    if (worker < group.started) {
      group.cpuLoad[worker] = 0;
      group.ioLoad[worker] = 0;
    }
    this.pump();
  }

  /** Cancels every job (AbortError), and every job submitted after. */
  destroy(): void {
    this.destroyed = true;
    for (const entry of [...this.entries.values()]) {
      this.cancel(entry);
    }
    for (const slice of [...this.slices]) {
      this.cancelSlice(slice);
    }
    this.orphans.clear();
    // Every group ends with the engine; the content group's port is the
    // pool's, which ends its own workers.
    for (const group of this.groups.values()) {
      group.port.destroy?.();
    }
  }

  /**
   * Posts ready jobs, most urgent first, while workers have room. A group
   * whose workers are full holds only its own jobs back.
   */
  private pump(): void {
    if (this.ready.length === 0) {
      return;
    }
    sortByPriority(this.ready);
    const full = new Set<Group>();
    for (let i = 0; i < this.ready.length;) {
      const entry = this.ready[i]!;
      const io = entry.spec.io === true;
      if (!io && full.has(entry.group)) {
        i++;
        continue;
      }
      const worker = this.pickWorker(entry.group, io);
      if (worker < 0) {
        full.add(entry.group);
        i++;
        continue;
      }
      this.ready.splice(i, 1);
      this.post(entry, worker);
    }
  }

  /**
   * The worker for a job: an idle started one, else a new one while there
   * is room, else the least loaded (a CPU job only where it has room under
   * the group's `cpuPerWorker`). -1: none can take a CPU job now.
   */
  private pickWorker(group: Group, io: boolean): number {
    let best = -1;
    let bestLoad = Infinity;
    for (let w = 0; w < group.started; w++) {
      const load = group.cpuLoad[w]! + group.ioLoad[w]!;
      if (!io && group.cpuLoad[w]! >= group.cpuPerWorker) {
        continue;
      }
      if (load < bestLoad) {
        best = w;
        bestLoad = load;
      }
    }
    if ((best < 0 || bestLoad > 0) && group.started < group.port.size) {
      const w = group.started++;
      group.cpuLoad[w] = 0;
      group.ioLoad[w] = 0;
      return w;
    }
    return best;
  }

  private post(entry: Entry, worker: number): void {
    const spec = entry.spec;
    let payload: Record<string, unknown>;
    try {
      payload =
        typeof spec.payload === "function"
          ? spec.payload(spec.after?.map((job) => this.valueOf(job)) ?? [])
          : (spec.payload ?? {});
    } catch (error) {
      this.fail(entry, asError(error));
      return;
    }
    entry.state = "running";
    entry.worker = worker;
    (spec.io ? entry.group.ioLoad : entry.group.cpuLoad)[worker]!++;
    entry.group.port.post(
      worker,
      { ...payload, id: entry.id, type: spec.type },
      spec.transfer?.(payload) ?? [],
    );
  }

  private valueOf(job: Job): unknown {
    return this.byJob.get(job)?.value;
  }

  private release(entry: Entry): void {
    if (entry.worker >= 0) {
      (entry.spec.io ? entry.group.ioLoad : entry.group.cpuLoad)[
        entry.worker
      ]!--;
      entry.worker = -1;
    }
  }

  private applyOne(entry: Entry): void {
    let value: unknown;
    try {
      value = entry.spec.apply ? entry.spec.apply(entry.result) : entry.result;
    } catch (error) {
      this.failArrived(entry, entry.result, asError(error));
      return;
    }
    entry.result = undefined;
    entry.value = value;
    entry.state = "applied";
    entry.unlisten();
    this.counts.appliedTotal++;
    this.entries.delete(entry.id);
    entry.resolve(value);
    for (const dependent of entry.dependents) {
      if (dependent.state === "waiting" && --dependent.blockers === 0) {
        dependent.state = "queued";
        this.ready.push(dependent);
      }
    }
    entry.dependents.length = 0;
  }

  /** One slice of a progressive job: its partial goes out at once. */
  private stepSlice(slice: SliceEntry, budgetMs: number): void {
    slice.state = "running";
    do {
      let out: { partial?: unknown; done: boolean };
      try {
        out = slice.spec.step(budgetMs);
      } catch (error) {
        this.endSlice(slice, "failed");
        slice.reject(asError(error));
        return;
      }
      if (slice.state !== "running") {
        return; // canceled from inside its step or a listener
      }
      if ("partial" in out && out.partial !== undefined) {
        slice.last = out.partial;
        slice.spec.onPartial?.(out.partial, out.done);
      }
      if (out.done) {
        this.endSlice(slice, "applied");
        this.counts.appliedTotal++;
        slice.resolve(slice.last);
        return;
      }
    } while (budgetMs === Infinity);
    slice.state = "queued";
  }

  private endSlice(slice: SliceEntry, state: JobState): void {
    slice.state = state;
    slice.unlisten();
    const at = this.slices.indexOf(slice);
    if (at >= 0) {
      this.slices.splice(at, 1);
    }
  }

  private cancelSlice(slice: SliceEntry): void {
    if (
      slice.state === "applied" ||
      slice.state === "canceled" ||
      slice.state === "failed"
    ) {
      return;
    }
    this.endSlice(slice, "canceled");
    this.counts.canceledTotal++;
    slice.spec.cancel?.();
    slice.reject(abortError());
  }

  private cancel(entry: Entry): void {
    const state = entry.state;
    if (state === "applied" || state === "canceled" || state === "failed") {
      return;
    }
    if (state === "queued") {
      this.ready.splice(this.ready.indexOf(entry), 1);
    } else if (state === "running") {
      entry.group.port.post(entry.worker, { id: entry.id, type: "cancel" }, []);
      this.orphans.set(entry.id, entry);
    } else if (state === "done") {
      this.done.splice(this.done.indexOf(entry), 1);
      entry.spec.discard?.(entry.result);
      entry.result = undefined;
    }
    entry.state = "canceled";
    this.counts.canceledTotal++;
    this.settle(entry);
    entry.reject(abortError());
    for (const dependent of entry.dependents.splice(0)) {
      this.cancel(dependent);
    }
  }

  /** Fails a job whose result arrived: the result is released (`discard`). */
  private failArrived(entry: Entry, result: unknown, error: Error): void {
    try {
      entry.spec.discard?.(result);
    } catch {
      // `error` is the failure reported; a release that throws adds nothing.
    }
    this.fail(entry, error);
  }

  private fail(entry: Entry, error: Error): void {
    if (entry.state === "running") {
      this.release(entry);
    }
    if (entry.state === "queued") {
      this.ready.splice(this.ready.indexOf(entry), 1);
    }
    entry.state = "failed";
    entry.error = error;
    entry.result = undefined;
    this.settle(entry);
    entry.reject(error);
    for (const dependent of entry.dependents.splice(0)) {
      this.fail(dependent, dependencyError(error));
    }
  }

  private settle(entry: Entry): void {
    entry.unlisten();
    this.entries.delete(entry.id);
  }
}

interface SliceEntry {
  readonly id: number;
  readonly spec: SliceSpec<unknown>;
  state: JobState;
  last: unknown;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  unlisten: () => void;
  readonly job: Job;
}

/** A copy, most urgent first; equal priorities keep submission order. */
function sortSlices(slices: readonly SliceEntry[]): SliceEntry[] {
  const keys = new Map<SliceEntry, number>();
  for (const slice of slices) {
    const p = slice.spec.priority;
    keys.set(slice, typeof p === "function" ? p() : (p ?? 0));
  }
  return [...slices].sort((a, b) => keys.get(a)! - keys.get(b)! || a.id - b.id);
}

function priorityOf(entry: Entry): number {
  const p = entry.spec.priority;
  return typeof p === "function" ? p() : (p ?? 0);
}

/** In place, most urgent first; equal priorities keep submission order. */
function sortByPriority(entries: Entry[]): void {
  const keys = new Map<Entry, number>();
  for (const entry of entries) {
    keys.set(entry, priorityOf(entry));
  }
  entries.sort((a, b) => keys.get(a)! - keys.get(b)! || a.id - b.id);
}

function dependencyError(cause: Error | undefined): Error {
  return new Error(`a job it runs after failed: ${cause?.message ?? "?"}`);
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
