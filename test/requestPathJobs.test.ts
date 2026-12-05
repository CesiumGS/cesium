// Planted canaries on the paths a worker's requests take through the page
// (CS-1626): the Moon map's dedicated worker, and a registered decoder's job
// on the content pool. Each puts a fake key in the root's query and a fake
// header on its credential, and checks that the page sends both to the
// root's origin, none to another, and that the worker's messages hold
// neither. The workers are fakes that post the request a real one would.
import { afterEach, describe, expect, it, vi } from "vitest";

// The decoders' wasm modules don't load in Node, and nothing here decodes.
vi.mock("../packages/core/src/io/decoders.ts", () => ({}));
import {
  FetchProvider,
  type FetchTransport,
} from "../packages/core/src/io/fetchProvider.ts";
import { Jobs } from "../packages/core/src/io/Jobs.ts";
import { composeInWorker } from "../packages/core/src/io/moonMapLoad.ts";
import {
  RequestScope,
  rootResource,
} from "../packages/core/src/io/requestPath.ts";
import { WorkerPool } from "../packages/core/src/io/WorkerPool.ts";

const KEY = "canary-key-5c19";
const HEADER = "canary-header-e7a0";

interface Sent {
  url: string;
  headers: Record<string, string>;
}

/** The engine's provider, recording each request. */
function record(): Sent[] {
  const sent: Sent[] = [];
  const transport: FetchTransport = async (url, init) => {
    sent.push({
      url,
      headers: { ...(init?.headers as Record<string, string> | undefined) },
    });
    return new Response(new Uint8Array([1, 2, 3]));
  };
  FetchProvider.default = new FetchProvider({ transport });
  return sent;
}

/** A worker that records what the page posts, and lets a test post as the worker. */
class FakeWorker {
  static all: FakeWorker[] = [];
  messages: unknown[] = [];
  terminated = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: unknown): void {
    this.messages.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  /** The worker posts `data` to the page. */
  post(data: unknown): void {
    this.onmessage?.({ data });
  }
}

const canaries = (value: unknown) =>
  [KEY, HEADER].filter((c) => JSON.stringify(value).includes(c));

afterEach(() => {
  vi.unstubAllGlobals();
  FakeWorker.all = [];
});

/** The root `https://moon.test/t/tileset.json` with the canary key and header, and its job's resource. */
function content() {
  const scope = new RequestScope({
    root: `https://moon.test/t/tileset.json?key=${KEY}`,
    headers: { "X-Canary": HEADER },
  });
  return rootResource(scope);
}

describe("the Moon map's worker load", () => {
  it("its reads are sent under the load's resource: the root's key and header reach its origin and no other, and the worker never holds them", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const sent = record();
    const resource = content();
    const jobs = Jobs.withoutContent();
    const done = composeInWorker(
      { url: resource.address, level: 2 },
      { resource, jobs },
    );
    done.catch(() => {});
    const worker = FakeWorker.all[0]!;
    // What the worker was sent: the root's own address, no key, no header.
    expect(worker.messages).toHaveLength(1);
    expect(canaries(worker.messages)).toEqual([]);
    // The worker reads a child tileset and a file on another origin: it
    // names no scope (the page's relay gives it the load's).
    worker.post({
      fetch: 1,
      url: "https://moon.test/t/band/0.json",
      kind: "content",
    });
    worker.post({
      fetch: 2,
      url: "https://other.test/x.b3dm",
      kind: "content",
    });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    const [own, other] = sent as [Sent, Sent];
    expect(new URL(own.url).searchParams.get("key")).toBe(KEY);
    expect(own.headers["X-Canary"]).toBe(HEADER);
    expect(canaries(other)).toEqual([]);
    // A worker that names another scope gets the load's all the same.
    worker.post({
      fetch: 3,
      url: "https://moon.test/t/band/1.json",
      kind: "content",
      scope: 99,
    });
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(new URL(sent[2]!.url).searchParams.get("key")).toBe(KEY);
    // Nothing the page replied holds a canary.
    await vi.waitFor(() => expect(worker.messages.length).toBeGreaterThan(3));
    expect(canaries(worker.messages)).toEqual([]);
    jobs.destroy();
  });
});

describe("a registered decoder's job on the content pool", () => {
  it("its requests are sent under its job's resource, with the key and header on the root's origin only, and the worker's job message holds neither", async () => {
    const sent = record();
    const pool = new WorkerPool(1, () => new FakeWorker() as unknown as Worker);
    const resource = content();
    const job = pool.jobs.submit({
      type: "vendor:decode",
      payload: { url: resource.address, resource },
      io: true,
    });
    job.promise.catch(() => {});
    const worker = FakeWorker.all[0]!;
    const message = worker.messages[0] as Record<string, unknown>;
    expect(message.url).toBe(resource.address);
    expect(message.resource).toBeUndefined();
    expect(canaries(message)).toEqual([]);
    // As `io/worker.ts` makes a registered decoder's requests: the job's scope.
    worker.post({
      fetch: 1,
      url: "https://moon.test/t/a.bin",
      kind: "content",
      scope: job.id,
    });
    worker.post({
      fetch: 2,
      url: "https://other.test/b.bin",
      kind: "content",
      scope: job.id,
    });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(new URL(sent[0]!.url).searchParams.get("key")).toBe(KEY);
    expect(sent[0]!.headers["X-Canary"]).toBe(HEADER);
    expect(canaries(sent[1])).toEqual([]);
    await vi.waitFor(() => expect(worker.messages.length).toBeGreaterThan(2));
    expect(canaries(worker.messages)).toEqual([]);
    // The job's end closes its scope: a late request naming it is refused
    // and never sent, not sent as the page's (CS-1564).
    worker.post({ id: job.id, ok: true, result: 1 });
    await expect(job.promise).resolves.toBe(1);
    worker.post({
      fetch: 3,
      url: "https://moon.test/t/late.bin",
      kind: "content",
      scope: job.id,
    });
    expect(
      worker.messages.find(
        (m) => (m as { fetchReply?: number }).fetchReply === 3,
      ),
    ).toMatchObject({ error: "request refused: its job's scope isn't open" });
    expect(sent).toHaveLength(2);
    pool.destroy();
  });
});
