// A resolved asset's own fetch provider (CS-1564, the owner's answer CS-1545
// A): `ResolvedAsset.fetch` comes in through the trust boundary by a brand,
// and every request of that content, a worker's included, goes through it
// and no other content's does. So a provider's files are reachable only from
// content opened with it. Hermetic: fake transports and fake workers,
// no network; the tokens and headers are canaries.
import { afterEach, describe, expect, it, vi } from "vitest";

// The decoders' wasm modules don't load in Node, and nothing here decodes.
vi.mock("../packages/core/src/io/decoders.ts", () => ({}));
import { BoundaryRefusal } from "../packages/core/src/boundary/copyIn.ts";
import {
  FetchProvider,
  isFetchProvider,
  type FetchTransport,
} from "../packages/core/src/io/fetchProvider.ts";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import {
  RequestScope,
  requestScope,
  rootResource,
} from "../packages/core/src/io/requestPath.ts";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";
import { defineResolver } from "../packages/core/src/source/resolvers.ts";
import { SourceRuntime } from "../packages/core/src/source/runtime.ts";
import type { ResolvedAsset } from "../packages/core/src/source/types.ts";
import { SUM, type SampleSource } from "./fixtures/sources/sampleKind.ts";

const TILES = new URL("./fixtures/sources/tilesKind.ts", import.meta.url);
const SAMPLE = new URL("./fixtures/sources/sampleKind.ts", import.meta.url);
const CANARY = "canary-provider-4b1e";
const FOLDER = "https://folder-a1b2.folder.invalid";

/** A provider whose transport records each URL it is asked for. */
function recording(): {
  readonly provider: FetchProvider;
  readonly urls: string[];
} {
  const urls: string[] = [];
  const transport: FetchTransport = async (url) => {
    urls.push(url);
    return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
  };
  return { provider: new FetchProvider({ transport }), urls };
}

const REF = { resolver: "files", id: "city" } as const;

/**
 * A resolver that answers `REF` with the folder's origin and `fetch`: a 3D
 * Tiles asset, or with `sample`, one the sample kind opens (its decoder's
 * jobs go through the content's host).
 */
function folderResolver(
  fetch: FetchProvider | undefined,
  id = "files",
  sample = false,
) {
  return defineResolver({
    id,
    accepts: id,
    resolve: () =>
      Promise.resolve({
        ...(sample ? {} : { kind: "3d-tiles" }),
        url: new URL(
          sample ? `${FOLDER}/city/city.sample` : `${FOLDER}/city/tileset.json`,
        ),
        credits: [],
        ...(fetch ? { fetch } : {}),
      } as ResolvedAsset),
  });
}

/** A runtime over `pool`'s jobs, or over jobs no worker runs. */
function runtime(engine: FetchProvider, pool?: WorkerPool): SourceRuntime {
  const jobs = pool?.jobs ?? new Jobs({ size: 1, post: () => {} });
  const rt = SourceRuntime.make({
    pool: { jobs, submit: (spec) => jobs.submit(spec), loadDecoder: () => {} },
    fetch: () => engine,
    clock: () => ({
      seconds: 0,
      epoch: "1970-01-01T00:00:00Z",
      timeScale: "UTC",
      wallSeconds: 0,
      stepped: false,
    }),
    report: () => {},
  });
  rt.registerKind({ id: "3d-tiles", module: TILES });
  rt.registerKind({ id: "sample", module: SAMPLE });
  return rt;
}

/**
 * Whether a message the page posted to a worker carries a resource, a
 * request scope or a provider anywhere in it: none may leave the page.
 */
function carriesPageState(value: unknown, depth = 0): boolean {
  if (typeof value !== "object" || value === null || depth > 8) {
    return false;
  }
  if (isFetchProvider(value) || value instanceof RequestScope) {
    return true;
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return false;
  }
  return Object.entries(value).some(
    ([key, field]) =>
      key === "resource" ||
      key === "fetchProvider" ||
      carriesPageState(field, depth + 1),
  );
}

/** A reply the page posted for worker request `fetch`. */
const replyTo = (worker: FakeWorker, fetch: number) =>
  worker.messages.find(
    (m) =>
      typeof m === "object" &&
      m !== null &&
      (m as { fetchReply?: number }).fetchReply === fetch,
  ) as { error?: string; status?: number } | undefined;

/** A worker that records what the page posts, and lets a test post as the worker. */
class FakeWorker {
  static all: FakeWorker[] = [];
  messages: unknown[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: unknown): void {
    this.messages.push(message);
  }
  terminate(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
  post(data: unknown): void {
    this.onmessage?.({ data });
  }
}

const defaultProvider = FetchProvider.default;
afterEach(() => {
  FetchProvider.default = defaultProvider;
  FakeWorker.all = [];
});

const hostOf = (content: { contentSource: unknown }) =>
  (content.contentSource as SampleSource).host;

describe("ResolvedAsset.fetch comes in through the trust boundary", () => {
  it("keeps the engine's own provider by reference, and any other value is refused", async () => {
    const real = new FetchProvider();
    expect(isFetchProvider(real)).toBe(true);
    const asset = await folderResolver(real).resolve(REF, {});
    expect(asset.fetch).toBe(real);
    expect(Object.isFrozen(asset)).toBe(true);

    class Folder extends FetchProvider {}
    const forged = [
      Object.create(FetchProvider.prototype),
      { fetch: () => Promise.resolve(new Response("x")), canary: CANARY },
      // A proxy of a real provider: its identity isn't the instance's.
      new Proxy(new FetchProvider(), {}),
      "provider",
      () => new Response(CANARY),
    ];
    expect(isFetchProvider(new Folder())).toBe(true);
    for (const value of forged) {
      expect(isFetchProvider(value)).toBe(false);
      const outcome = await folderResolver(value as FetchProvider)
        .resolve(REF, {})
        .then(
          () => undefined,
          (error: unknown) => error,
        );
      expect(outcome).toBeInstanceOf(BoundaryRefusal);
      expect((outcome as Error).message).toMatch(
        /^AssetResolver\.resolve: asset\.fetch has the wrong type/,
      );
      expect((outcome as Error).message).not.toContain(CANARY);
    }
  });

  it("an asset without one still has none, and still refuses an unknown field", async () => {
    const asset = await folderResolver(undefined).resolve(REF, {});
    expect("fetch" in asset).toBe(false);
    const other = defineResolver({
      id: "files",
      accepts: "files",
      resolve: () =>
        Promise.resolve({
          url: new URL(`${FOLDER}/x.json`),
          credits: [],
          transport: 1,
        } as unknown as ResolvedAsset),
    });
    await expect(other.resolve(REF, {})).rejects.toThrow(
      /asset has a field it doesn't take/,
    );
  });
});

describe("an opened content's requests", () => {
  it("go through its asset's provider and never the engine's, and no other content reaches the provider", async () => {
    const engine = recording();
    const folder = recording();
    const rt = runtime(engine.provider);
    const picked = await rt.open(REF, {
      resolvers: [folderResolver(folder.provider)],
    });
    // Another content on the same engine, which names the folder's origin.
    const remote = await rt.open(REF, {
      resolvers: [folderResolver(undefined, "files")],
    });

    await hostOf(picked).fetch(`${FOLDER}/city/a.b3dm`, { kind: "content" });
    await hostOf(remote).fetch(`${FOLDER}/city/b.b3dm`, { kind: "content" });

    expect(folder.urls).toEqual([`${FOLDER}/city/a.b3dm`]);
    // The remote content's request went to the engine's provider, which has
    // no way to serve the folder, and never to the folder's.
    expect(engine.urls).toEqual([`${FOLDER}/city/b.b3dm`]);
  });

  it("send a decode job's worker requests through it too, by the job's scope", async () => {
    const engine = recording();
    const folder = recording();
    FetchProvider.default = engine.provider;
    const rt = runtime(engine.provider);
    const picked = await rt.open(REF, {
      resolvers: [folderResolver(folder.provider)],
    });
    const remote = await rt.open(REF, {
      resolvers: [folderResolver(undefined)],
    });
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    try {
      // Each content's job carries its content's resource, as the runtime
      // sends one; the relay serves the worker's requests under it.
      const resourceOf = (content: typeof picked) =>
        rootResource(
          requestScope({
            url: content.asset.url,
            ...(content.asset.fetch ? { fetch: content.asset.fetch } : {}),
          }),
        );
      const submit = (content: typeof picked) => {
        const resource = resourceOf(content);
        const job = pool.jobs.submit({
          type: "vendor:decode",
          payload: { url: resource.address, resource },
          io: true,
        });
        job.promise.catch(() => {});
        return job;
      };
      const first = submit(picked);
      const second = submit(remote);
      const worker = FakeWorker.all[0]!;
      worker.post({
        fetch: 1,
        url: `${FOLDER}/city/tile.glb`,
        kind: "content",
        scope: first.id,
      });
      worker.post({
        fetch: 2,
        url: "https://elsewhere.test/model.glb",
        kind: "content",
        scope: first.id,
      });
      // The other content's job names the folder's origin: the engine's
      // provider serves it, never the folder's.
      worker.post({
        fetch: 3,
        url: `${FOLDER}/city/stolen.glb`,
        kind: "content",
        scope: second.id,
      });
      // A request with no job is the engine's.
      worker.post({
        fetch: 4,
        url: `${FOLDER}/city/scopeless.glb`,
        kind: "content",
      });
      await vi.waitFor(() =>
        expect(folder.urls.length + engine.urls.length).toBe(4),
      );
      expect(folder.urls).toEqual([
        `${FOLDER}/city/tile.glb`,
        "https://elsewhere.test/model.glb",
      ]);
      expect(engine.urls.sort()).toEqual(
        [`${FOLDER}/city/scopeless.glb`, `${FOLDER}/city/stolen.glb`].sort(),
      );
      // Neither job's resource, scope or provider went to the worker.
      expect(worker.messages.filter((m) => carriesPageState(m))).toEqual([]);
    } finally {
      pool.destroy();
    }
  });

  it("send a job submitted through the content's host (the real path) through its provider, and post the worker none of it", async () => {
    const engine = recording();
    const folder = recording();
    FetchProvider.default = engine.provider;
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    try {
      const rt = runtime(engine.provider, pool);
      const picked = await rt.open(REF, {
        resolvers: [folderResolver(folder.provider, "files", true)],
      });
      const job = hostOf(picked).jobs.submit({
        type: SUM,
        payload: { values: Float64Array.of(1, 2) },
      });
      job.promise.catch(() => {});
      const worker = FakeWorker.all[0]!;
      const posted = await vi.waitFor(() => {
        const found = worker.messages.find(
          (m) => (m as { type?: string }).type === SUM,
        ) as { id: number } | undefined;
        expect(found).toBeDefined();
        return found!;
      });
      worker.post({
        fetch: 1,
        url: `${FOLDER}/city/part.bin`,
        kind: "content",
        scope: posted.id,
      });
      await vi.waitFor(() => expect(replyTo(worker, 1)).toBeDefined());
      expect(folder.urls).toEqual([`${FOLDER}/city/part.bin`]);
      expect(engine.urls).toEqual([]);
      expect(worker.messages.filter((m) => carriesPageState(m))).toEqual([]);
    } finally {
      pool.destroy();
    }
  });
});

describe("the worker relay's scopes", () => {
  it("refuses a request that names a scope no job opened, or a closed one, and serves an engine-scoped job's as the engine's", async () => {
    const engine = recording();
    const folder = recording();
    FetchProvider.default = engine.provider;
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    try {
      const resource = rootResource(
        requestScope({
          url: new URL(`${FOLDER}/city/tileset.json`),
          fetch: folder.provider,
        }),
      );
      const owned = pool.jobs.submit({
        type: "vendor:decode",
        payload: { url: resource.address, resource },
        io: true,
      });
      owned.promise.catch(() => {});
      // A job with no resource: engine-scoped.
      const plain = pool.jobs.submit({
        type: "vendor:decode",
        payload: { url: `${FOLDER}/city/plain.glb` },
        io: true,
      });
      plain.promise.catch(() => {});
      const worker = FakeWorker.all[0]!;
      worker.post({
        fetch: 1,
        url: `${FOLDER}/city/plain.glb`,
        kind: "content",
        scope: plain.id,
      });
      // A scope no job opened: never downgraded to the engine's provider.
      worker.post({
        fetch: 2,
        url: `${FOLDER}/city/forged.glb`,
        kind: "content",
        scope: 9999,
      });
      await vi.waitFor(() => expect(replyTo(worker, 1)).toBeDefined());
      expect(replyTo(worker, 2)).toMatchObject({
        error: "request refused: its job's scope isn't open",
      });
      // Once a job is canceled, its scope is closed: a late request naming
      // it is refused too.
      owned.cancel();
      worker.post({
        fetch: 3,
        url: `${FOLDER}/city/late.glb`,
        kind: "content",
        scope: owned.id,
      });
      expect(replyTo(worker, 3)).toMatchObject({
        error: "request refused: its job's scope isn't open",
      });
      expect(engine.urls).toEqual([`${FOLDER}/city/plain.glb`]);
      expect(folder.urls).toEqual([]);
    } finally {
      pool.destroy();
    }
  });
});

describe("a scope's provider", () => {
  it("is the asset's when it has one, else the engine's default read per request", () => {
    const own = new FetchProvider();
    const url = new URL(`${FOLDER}/city/tileset.json`);
    expect(
      requestScope({ url, credentials: undefined, fetch: own } as ResolvedAsset)
        .provider,
    ).toBe(own);
    const before = FetchProvider.default;
    const scope = requestScope({ url } as ResolvedAsset);
    expect(scope.provider).toBe(before);
    const next = new FetchProvider();
    FetchProvider.default = next;
    try {
      expect(scope.provider).toBe(next);
    } finally {
      FetchProvider.default = before;
    }
  });
});
