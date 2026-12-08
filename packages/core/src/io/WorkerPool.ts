// The content worker's built URL (`?worker&url`: Vite compiles it as a
// worker and gives where it lands, relative to this module in the library
// build).
import workerUrl from "./worker.ts?worker&url";

import {
  APP_GROUP,
  Jobs,
  type Job,
  type JobReply,
  type JobSpec,
} from "./Jobs.ts";
import { StylingRuntime } from "./stylingRuntime.ts";
import { WorkerGroupPort } from "./workerGroupPort.ts";
import {
  isWorkerFetchMessage,
  WorkerFetchServer,
  type WorkerFetchHealth,
} from "./workerFetch.ts";
import { DECODER_DATA } from "./decoderWasm.ts";
import type { ResourceRef } from "./requestPath.ts";
import {
  checkedDataProvider,
  type DataResourceProvider,
} from "./dataResources.ts";
import {
  DECODER_SCOPE,
  isWorkerDataMessage,
  WorkerDataServer,
} from "./workerData.ts";
import {
  DECODER_LOAD,
  decoderTypeRefusal,
  type DecoderLoadMessage,
} from "./workerDecoders.ts";
import { WasmModuleServer, isWorkerWasmMessage } from "./workerWasm.ts";
import {
  WorkerHangError,
  WorkerWatchdog,
  isWatchdogPong,
  type WatchdogOptions,
} from "./workerWatchdog.ts";

/** The watchdog's timing, for tests (`WorkerWatchdog`). */
export type WorkerPoolWatchdog = Pick<
  WatchdogOptions,
  "hangMs" | "pingMs" | "now" | "every"
>;

/**
 * A small pool of content workers, started lazily up to `size`, with the
 * job system in front of them (`Jobs`, docs/design/job-system.md): `submit` takes a job
 * with a priority, dependencies, cancellation and a main-thread step for
 * the engine's apply phase; `request` is a job with none of these.
 *
 * A watchdog (`workerWatchdog.ts`) pings each busy worker; one that gives
 * no answer for `WORKER_HANG_MS` is terminated, its jobs fail with
 * `WorkerHangError`, and a fresh worker takes its slot. A worker that
 * fails (its script doesn't load, an error escapes it, or a reply can't be
 * read) is ended at once the same way, its jobs failing with what it said
 * (CS-1469): no job waits for the watchdog on a worker that is gone.
 */
export class WorkerPool {
  private readonly workers: Array<Worker | undefined> = [];
  /** Each worker's requests, made on the page (`workerFetch.ts`). */
  private readonly servers: WorkerFetchServer[] = [];
  /** Each worker's data reads, made on the page (`workerData.ts`). */
  private readonly dataServers: WorkerDataServer[] = [];
  /**
   * The WebAssembly modules compiled once for all this pool's workers
   * (`DecoderContext.wasmModule`, CS-2004): the pool's, so two engines
   * never share one.
   */
  private readonly wasmModules = new WasmModuleServer();
  /** Decoders loaded into every worker, in the order registered (`loadDecoder`). */
  private readonly decoders: DecoderLoadMessage[] = [];
  /**
   * Where this pool's workers read the decoders' WebAssembly
   * (`EngineOptions.decoders`; undefined: the engine's own files). The
   * pool's, so two engines never share it; borrowed, never disposed.
   */
  private decoderProvider: DataResourceProvider | undefined;
  private runtime: StylingRuntime | undefined;
  readonly jobs: Jobs;
  /**
   * What the engine learns of each origin from its workers' requests
   * (CS-146: the engine's `RequestScheduler`). Set once, before the workers
   * start: their requests take the origin's derived timers and report back.
   */
  network: WorkerFetchHealth | undefined;
  private readonly watchdog: WorkerWatchdog;
  /** The app group's watchdog: its workers run the same script, which answers pings. */
  private readonly appWatchdog: WorkerWatchdog;
  /** Where this pool's workers start, when the application named the script (`useScript`). */
  private script: string | undefined;
  private answer!: () => void;
  /**
   * Resolves at the first message any content worker sends back: its
   * script has loaded and run, and it is at work (a request on the page, a
   * reply). The engine starts the render context's later compiles then
   * (CS-1720), so they don't compete with the workers' start. Never, if no
   * worker starts or none answers.
   */
  readonly answered: Promise<void> = new Promise(
    (resolve) => (this.answer = resolve),
  );

  /** The app group's workers (`APP_GROUP`): theirs alone, started with their first job. */
  static readonly APP_WORKERS = 2;

  constructor(
    readonly size = Math.max(
      1,
      Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 4) - 1),
    ),
    /** Starts worker `index` (default: the content worker); a test's own threads. */
    private readonly start: (index: number) => Worker = () =>
      new Worker(this.script ?? workerScript(), { type: "module" }),
    watchdog: WorkerPoolWatchdog = {},
  ) {
    this.watchdog = new WorkerWatchdog({
      ...watchdog,
      size,
      busy: (index) => this.jobs.busy(index),
      ping: (index, message) => this.workers[index]?.postMessage(message),
      hung: (index) => this.replace(index),
    });
    this.jobs = new Jobs({
      size,
      post: (worker, message, transfer) => {
        const target = this.worker(worker);
        const server = this.servers[worker]!;
        if (message.type === "cancel") {
          server.close(message.id);
          this.dataServers[worker]!.close(message.id);
          target.postMessage(message, transfer);
          this.watchdog.arm();
          return;
        }
        // Every job opens its scope on the page, so the page refuses a
        // request that names a scope no job opened (`workerFetch.ts`). A
        // job's resource stays on the page (its scope holds the content's
        // keys, headers and provider): the worker's requests name the job,
        // and the page sends them under it. A job with none is
        // engine-scoped. A job's data provider stays on the page too: the
        // worker's reads name the job, and the page serves them
        // (`workerData.ts`).
        const { resource, dataProvider, ...rest } = message;
        server.open(message.id, resource as ResourceRef | undefined);
        if ("dataProvider" in message) {
          this.dataServers[worker]!.open(
            message.id,
            dataProvider as DataResourceProvider,
          );
        }
        target.postMessage(rest, transfer);
        // A job posted is a job the watchdog watches (as every post).
        this.watchdog.arm();
      },
    });
    this.appWatchdog = this.addAppGroup(size, watchdog);
  }

  /**
   * The app's own workers (`APP_GROUP`), apart from the decode workers: an
   * app job that stalls or fails never takes one of theirs. No public way
   * in yet (`engine.jobs.run`, CS-100, loads an app's module by URL); until
   * then they run the content worker's script, with its requests served on
   * the page as the content workers' are, and the same watchdog. Decoders
   * (`loadDecoder`) load into the content workers only. The test hook
   * `start` sees them as indices `size` and up.
   */
  private addAppGroup(
    size: number,
    timing: WorkerPoolWatchdog,
  ): WorkerWatchdog {
    const appSize = Math.min(WorkerPool.APP_WORKERS, size);
    const servers: Array<WorkerFetchServer | undefined> = [];
    const port: WorkerGroupPort<Worker> = new WorkerGroupPort<Worker>({
      size: appSize,
      start: (index) => this.start(size + index),
      onStart: (worker, index) => {
        servers[index] = new WorkerFetchServer(worker);
      },
      onEnd: (index) => {
        servers[index]?.closeAll();
        servers[index] = undefined;
        watchdog.forget(index);
      },
      encode: (message, index) => {
        const server = servers[index]!;
        if (message.type === "cancel") {
          server.close(message.id);
          return message;
        }
        // As the content workers': every job opens its scope, and a job's
        // resource stays on the page.
        const { resource, ...rest } = message;
        server.open(message.id, resource as ResourceRef | undefined);
        return rest;
      },
      onPost: () => watchdog.arm(),
      reply: (data, index) => {
        if (isWatchdogPong(data)) {
          watchdog.answered(index, data.seq);
          return undefined;
        }
        if (isWorkerFetchMessage(data)) {
          servers[index]?.serve(data);
          return undefined;
        }
        const reply = data as JobReply;
        servers[index]?.close(reply.id);
        return reply;
      },
      failure: (message) => new Error(`the app worker failed: ${message}`),
    });
    const watchdog = new WorkerWatchdog({
      ...timing,
      size: appSize,
      busy: (index) => this.jobs.busy(index, APP_GROUP),
      ping: (index, message) => {
        if (port.started(index)) {
          port.send(index, message);
        }
      },
      hung: (index) => {
        port.end(index);
        this.jobs.workerLost(
          index,
          new WorkerHangError(watchdog.hangMs, "an app worker"),
          APP_GROUP,
        );
      },
    });
    this.jobs.addGroup(APP_GROUP, port, { cpuPerWorker: 1 });
    return watchdog;
  }

  /**
   * Runs a request on a worker. Aborting `signal` cancels it there (its
   * fetches abort) and rejects with an AbortError. It may fetch, so it
   * isn't held to the jobs' per-worker CPU limit.
   */
  request<T>(
    type: string,
    payload: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    return this.jobs.submit<T>({
      type,
      payload,
      io: true,
      ...(signal ? { signal } : {}),
    }).promise;
  }

  /**
   * Loads a decoder module (a source kind's, CS-847) into every worker of
   * the pool: those started now, and each one that starts later, before
   * its first job. Its jobs then run with `submit({ type: jobType })`. A
   * job type loads once; another URL for it is refused. A decoder's job
   * type is namespaced (`<namespace>:<name>`, as "csv:rows") and never one
   * of the worker's own (`BUILT_IN_JOB_TYPES`: "gltf", "terrain"...), so a
   * kind can't take over the built-in jobs.
   */
  loadDecoder(jobType: string, url: string | URL): void {
    const refusal = decoderTypeRefusal(jobType);
    if (refusal !== undefined) {
      throw new TypeError(`WorkerPool.loadDecoder: ${refusal}.`);
    }
    const href = String(url);
    const known = this.decoders.find((d) => d.jobType === jobType);
    if (known) {
      if (known.url !== href) {
        throw new Error(
          `WorkerPool: the job type "${jobType}" is loaded from another module already.`,
        );
      }
      return;
    }
    const message: DecoderLoadMessage = {
      type: DECODER_LOAD,
      jobType,
      url: href,
    };
    this.decoders.push(message);
    for (const worker of this.workers) {
      worker?.postMessage(message);
    }
  }

  /**
   * Where this pool's workers read the decoders' WebAssembly
   * (`EngineOptions.decoders`). Set once, before the first worker starts:
   * a worker reads its decoders once.
   */
  useDecoders(provider: DataResourceProvider): void {
    if (this.workers.some(Boolean)) {
      throw new Error(
        "WorkerPool.useDecoders: set the decoders' provider before any worker starts",
      );
    }
    this.decoderProvider = checkedDataProvider(provider);
  }

  /** Whether a decoder for `jobType` was loaded (`loadDecoder`). */
  hasDecoder(jobType: string): boolean {
    return this.decoders.some((d) => d.jobType === jobType);
  }

  /**
   * The styling runtime's job types (CS-1324, io/stylingRuntime.ts),
   * loaded into every worker on the first call.
   */
  stylingRuntime(): StylingRuntime {
    this.runtime ??= new StylingRuntime(this);
    return this.runtime;
  }

  /** Submits a job (`Jobs.submit`). */
  submit<R, A = R>(spec: JobSpec<R, A>): Job<A> {
    return this.jobs.submit(spec);
  }

  /**
   * Starts this pool's workers from the script at `url` (a URL or a path,
   * read against the page) instead of the one built beside the library: the
   * application serves the script itself, from its own origin, so a page
   * that loads the library from a CDN can keep WebAssembly out of its own
   * policy (`Engine.create`'s `workerUrl`). Throws once a worker has
   * started.
   */
  useScript(url: string | URL): void {
    if (this.workers.length > 0) {
      throw new Error(
        "The content workers have started: name their script before the first one does.",
      );
    }
    this.script = workerStart(new URL(url, globalThis.location?.href));
  }

  /**
   * Starts every worker now, so their modules load while the app resolves
   * endpoints: started on the first request, the first tiles waited for
   * them (r38).
   */
  warm(): void {
    for (let i = 0; i < this.size; i++) {
      this.worker(i);
    }
  }

  destroy(): void {
    // Jobs first: canceling posts to the workers, which would arm the
    // watchdog again.
    this.jobs.destroy();
    this.watchdog.dispose();
    this.appWatchdog.dispose();
    for (const worker of this.workers) {
      worker?.terminate();
    }
    this.workers.length = 0;
    this.servers.length = 0;
    this.dataServers.length = 0;
    this.wasmModules.clear();
  }

  /**
   * Ends worker `index`, which stopped answering (or failed: `error`): its
   * requests stop, its jobs fail, and the next job posted to its slot
   * starts a fresh one.
   */
  private replace(
    index: number,
    error: Error = new WorkerHangError(this.watchdog.hangMs),
  ): void {
    this.workers[index]?.terminate();
    this.servers[index]?.closeAll();
    this.dataServers[index]?.closeAll();
    this.workers[index] = undefined;
    this.wasmModules.workerLost(index);
    this.watchdog.forget(index);
    this.jobs.workerLost(index, error);
  }

  private worker(index: number): Worker {
    let worker = this.workers[index];
    if (!worker) {
      worker = this.start(index);
      const started = worker;
      const server = new WorkerFetchServer(
        worker,
        undefined,
        undefined,
        () => this.network,
      );
      const data = new WorkerDataServer(worker);
      // A worker that fails ends now, and its jobs fail with it (CS-1469),
      // as the other groups' (`WorkerGroupPort`). A late event from a worker
      // already replaced is moot.
      worker.onerror = (event: Event) => {
        if (this.workers[index] === worker) {
          // preventDefault() hides the console's report of the error until
          // CS-1440's `Engine.errors` report lands; the job's rejection and
          // this pool's replacement carry the message meanwhile.
          event.preventDefault?.();
          const message = (event as ErrorEvent).message;
          this.replace(
            index,
            new Error(
              message
                ? `a content worker failed: ${message}`
                : "a content worker failed: its script didn't load, or it stopped as it started",
            ),
          );
        }
      };
      worker.onmessageerror = () => {
        if (this.workers[index] === worker) {
          this.replace(
            index,
            new Error("a content worker's reply couldn't be read"),
          );
        }
      };
      worker.onmessage = (event: MessageEvent<JobReply>) => {
        this.answer();
        if (isWatchdogPong(event.data)) {
          this.watchdog.answered(index, event.data.seq);
          return;
        }
        if (isWorkerFetchMessage(event.data)) {
          server.serve(event.data);
          return;
        }
        if (isWorkerDataMessage(event.data)) {
          data.serve(event.data);
          return;
        }
        if (isWorkerWasmMessage(event.data)) {
          this.wasmModules.serve(index, event.data, (reply) =>
            started.postMessage(reply),
          );
          return;
        }
        server.close(event.data.id);
        data.close(event.data.id);
        this.jobs.reply(event.data);
      };
      this.workers[index] = worker;
      this.servers[index] = server;
      this.dataServers[index] = data;
      // The decoders' WebAssembly through this pool's provider, if it has
      // one: the scope lives as long as the worker.
      if (this.decoderProvider) {
        data.open(DECODER_SCOPE, this.decoderProvider);
        worker.postMessage({ type: DECODER_DATA });
      }
      // Its decoders first: they load before any job reaches it.
      for (const message of this.decoders) {
        worker.postMessage(message);
      }
    }
    return worker;
  }
}

let script: string | undefined;

function workerScript(): string {
  script ??= workerStart(new URL(workerUrl, import.meta.url));
  return script;
}

/**
 * Where a worker at `url` starts. Browsers start a worker only from the
 * page's own origin, so with the library served from another one (a CDN)
 * workers start from a same-origin blob that imports the real script
 * (which then needs CORS, as the library's other files do); its own
 * imports and wasm resolve against its real URL.
 */
export function workerStart(url: URL): string {
  const origin = globalThis.location?.origin;
  return origin === undefined || url.origin === origin
    ? url.href
    : URL.createObjectURL(
        new Blob([`import ${JSON.stringify(url.href)};\n`], {
          type: "text/javascript",
        }),
      );
}
