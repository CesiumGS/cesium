// The Moon map worker's built URL (`?worker&url`, as WorkerPool's).
import moonMapWorkerUrl from "./moonMapWorker.ts?worker&url";
import { RequestScope, rootResource, type ResourceRef } from "./requestPath.ts";
import type { Attribution } from "./attribution.ts";
import type { MoonMapReply, MoonMapRequest } from "./moonMapWorker.ts";
import { workerStart } from "./WorkerPool.ts";
import { isWorkerFetchMessage, WorkerFetchServer } from "./workerFetch.ts";
import {
  checkedDataProvider,
  type DataResourceProvider,
} from "./dataResources.ts";
import { isWorkerDataMessage, WorkerDataServer } from "./workerData.ts";
import { Jobs, type Job, type JobReply } from "./Jobs.ts";
import { FetchError } from "./fetchFailure.ts";
import { WorkerGroupPort } from "./workerGroupPort.ts";

export interface MoonMap {
  /**
   * Equirectangular, longitude 0 (the near side's center) in the middle,
   * north up, sRGB (`Engine.setMoonMap`).
   */
  image: ImageBitmap;
  /** What the map must credit on screen. */
  attributions: Attribution[];
  /**
   * What went wrong without failing the load: a polar cap that did not
   * load, the band's last row stretched over it instead.
   */
  warnings: string[];
  /**
   * The map's mean albedo (`meanAlbedo` in atmosphere/albedo.ts), for
   * `Engine.setMoonMap(image, mean)`: worked out in the worker, so the page
   * needn't read the map back.
   */
  mean: number;
}

/**
 * How long the worker may take before it is stopped and the load rejects:
 * generous (a warm load at level 2 is under half a second, level 3 about
 * 1.5 s), only so a fetch that hangs can't keep the worker alive.
 */
export const MOON_MAP_TIMEOUT_MS = 120_000;

/**
 * @internal Reads the map of Cesium Moon Terrain at `url`, its root
 * tileset wherever it is served (ion's module resolves ion's,
 * `loadIonMoonMap`), from the band's `level` (2: 8 × 4 tiles of 256², a
 * map of 2048 × 1024; each level doubles it), and the polar caps at the
 * matching resolution (moonMap.ts). Rejects without access to the asset; a
 * cap that does not load leaves the band's last row stretched over it, and
 * a warning.
 *
 * The tiles are fetched, decoded and composed in a worker of their own
 * (moonMapWorker.ts), which hands back the finished map and its mean, and
 * stops: the page only uploads it. Its requests carry `headers`, made on
 * the page under the asset's request scope (CS-1626). Aborting `signal` stops the worker and rejects with an
 * AbortError; so does `timeoutMs` (`MOON_MAP_TIMEOUT_MS`) passing, with an
 * Error. The map's attributions are its resolver's, so they are not here.
 */
export async function loadMoonMapFromUrl(
  url: string,
  options: {
    headers?: Readonly<Record<string, string>>;
    level?: number;
    signal?: AbortSignal;
    timeoutMs?: number;
    /** The engine's job system, whose "moon-map" group runs the load (default: its own). */
    jobs?: Jobs;
  } = {},
): Promise<Omit<MoonMap, "attributions">> {
  // The asset's scope (CS-1626): its root, keys as given, and its headers
  // (ion's credential, from its module). The worker gets the root's own
  // address and nothing more; its reads are sent under the root's
  // resource, on the page.
  const { headers, ...rest } = options;
  const scope = new RequestScope({ root: url, headers });
  const resource = rootResource(scope);
  try {
    return await composeInWorker(
      { url: resource.address, level: options.level ?? 2 },
      { ...rest, resource },
    );
  } finally {
    scope.release();
  }
}

/**
 * The Moon's map from a host's copy of the asset (CS-808):
 * `provider` serves its files by the names its tilesets give them, from
 * `root` (default `tileset.json`), the asset's root tileset; every name is
 * checked before `provider` sees it. `attributions` are what the map must
 * credit (none by default: the host's copy carries its own). Otherwise as
 * `loadMoonMapFromUrl`: the map is read in the Moon map's worker group, whose
 * reads the page serves from `provider`.
 */
export async function loadMoonMap(options: {
  provider: DataResourceProvider;
  root?: string;
  level?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  attributions?: readonly Attribution[];
  /** The engine's job system, whose "moon-map" group runs the load (default: its own). */
  jobs?: Jobs;
}): Promise<MoonMap> {
  const { image, warnings, mean } = await composeInWorker(
    {
      url: options.root ?? "tileset.json",
      level: options.level ?? 2,
      provided: true,
    },
    { ...options, provider: checkedDataProvider(options.provider) },
  );
  return {
    image,
    attributions: [...(options.attributions ?? [])],
    warnings,
    mean,
  };
}

let script: string | undefined;

type Composed = { image: ImageBitmap; warnings: string[]; mean: number };

const MOON_MAP_GROUP = "moon-map";

/**
 * What the page keeps for one Moon map worker: the job it serves (its
 * messages don't name it), and what serves its requests to the page: its
 * fetches (an ion asset) and its data reads (a host's provider, CS-808).
 * A new kind of request adds its server here and a branch in `servePage`.
 */
interface MoonMapWorker {
  job: number;
  fetches: WorkerFetchServer;
  data: WorkerDataServer;
}

/**
 * A worker's request to the page: served, and true; false for its reply.
 * Each is scoped to the worker's job, whatever scope the worker names, so
 * a request is served from the job's own headers or provider only.
 */
function servePage(worker: MoonMapWorker, data: unknown): boolean {
  if (isWorkerFetchMessage(data)) {
    worker.fetches.serve({ ...data, scope: worker.job });
    return true;
  }
  if (isWorkerDataMessage(data)) {
    worker.data.serve(
      "dataRead" in data ? { ...data, scope: worker.job } : data,
    );
    return true;
  }
  return false;
}

/**
 * The Moon map's dedicated worker group (CS-89, docs/design/job-system.md):
 * a worker per load, ended on its reply, a cancel or a failure, with its
 * requests served on the page (`workerFetch.ts`) under the job's id. One
 * worker: loads on one `Jobs` run one after another (the Viewer makes one).
 */
function moonMapGroup(jobs: Jobs): string {
  if (jobs.hasGroup(MOON_MAP_GROUP)) {
    return MOON_MAP_GROUP;
  }
  const workers: Array<MoonMapWorker | undefined> = [];
  return jobs.addGroup(
    MOON_MAP_GROUP,
    new WorkerGroupPort<Worker>({
      size: 1,
      oneShot: true,
      start: () => {
        script ??= workerStart(new URL(moonMapWorkerUrl, import.meta.url));
        return new Worker(script, { type: "module" });
      },
      onStart: (worker, index) => {
        workers[index] = {
          job: 0,
          fetches: new WorkerFetchServer(worker),
          data: new WorkerDataServer(worker),
        };
      },
      onEnd: (index) => {
        const worker = workers[index];
        worker?.fetches.close(worker.job);
        // Its reads stop and its provider is forgotten with the job.
        worker?.data.close(worker.job);
        workers[index] = undefined;
      },
      encode: (message, index) => {
        // The request as it was made: the job's id and type, its resource
        // and the data provider stay on the page.
        const { id, jobResource, dataProvider, ...request } = message;
        delete (request as Record<string, unknown>).type;
        const worker = workers[index]!;
        worker.job = id;
        if (dataProvider !== undefined) {
          // A host's provider: its files are names, not URLs, so there is
          // nothing to bind headers to.
          worker.data.open(id, dataProvider as DataResourceProvider);
        } else {
          worker.fetches.open(id, jobResource as ResourceRef | undefined);
        }
        return request;
      },
      listen: (worker, events) => {
        worker.onmessage = (event) => events.message(event.data);
        worker.onerror = (event) => {
          event.preventDefault();
          events.error(event.message || "it did not start");
        };
        worker.onmessageerror = () => events.messageerror();
      },
      reply: (data, index): JobReply | undefined => {
        const worker = workers[index]!;
        if (servePage(worker, data)) {
          return undefined;
        }
        const reply = data as MoonMapReply;
        return reply.ok
          ? { id: worker.job, ok: true, result: reply }
          : { id: worker.job, ok: false, error: reply.error };
      },
      failure: (message) =>
        new Error(`Moon map: the worker failed (${message})`),
      unreadable: "Moon map: the worker's reply could not be read",
    }),
    { cpuPerWorker: 1 },
  );
}

/**
 * @internal The worker's part of `loadMoonMapFromUrl` and `loadMoonMap`: a job in the Moon map's
 * dedicated group of `jobs` (the engine's; default one of its own, ended
 * with the load) that starts the worker, sends the request, and stops it on
 * its reply, an error, `signal` or the timeout. The timeout runs from when
 * the worker takes the load, not while it waits behind another.
 */
export function composeInWorker(
  request: MoonMapRequest,
  {
    signal,
    timeoutMs = MOON_MAP_TIMEOUT_MS,
    resource,
    provider,
    jobs,
  }: {
    signal?: AbortSignal;
    timeoutMs?: number;
    /**
     * The asset's root resource (`request.url` is its own address): the
     * worker's reads are sent under it, on the page (CS-1626).
     */
    resource?: ResourceRef;
    /** With `request.provided`: what serves the worker's reads. */
    provider?: DataResourceProvider;
    jobs?: Jobs;
  } = {},
): Promise<Composed> {
  if (signal?.aborted) {
    return Promise.reject(aborted());
  }
  if (request.provided && !provider) {
    return Promise.reject(new TypeError("Moon map: no provider given"));
  }
  const scope = jobs ?? Jobs.withoutContent();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const job: Job<MoonMapReply & { ok: true }> = scope.submit({
    type: "moon-map",
    group: moonMapGroup(scope),
    // Read as the job is posted: the timer starts there.
    payload: () => {
      timer = setTimeout(() => {
        timedOut = true;
        job.cancel();
      }, timeoutMs);
      return {
        ...request,
        jobResource: resource,
        ...(request.provided ? { dataProvider: provider } : {}),
      };
    },
    ...(signal ? { signal } : {}),
  });
  return job.promise
    .then(({ image, warnings, mean }) => ({ image, warnings, mean }))
    .catch((error: unknown) => {
      throw timedOut
        ? new FetchError(
            { kind: "timeout", phase: "deadline" },
            `Moon map: timed out after ${timeoutMs / 1000} s`,
          )
        : error instanceof DOMException && error.name === "AbortError"
          ? aborted()
          : error;
    })
    .finally(() => {
      clearTimeout(timer);
      if (!jobs) {
        scope.destroy();
      }
    });
}

function aborted(): DOMException {
  return new DOMException("Moon map: aborted", "AbortError");
}
