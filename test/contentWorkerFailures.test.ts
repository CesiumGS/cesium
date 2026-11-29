// The content worker's half of the failure path (CS-145, review Important 1):
// the real `io/worker.ts`, loaded in Node with a stand-in `self`, answers a
// job whose request failed with the failure as data. A status outside 2xx is
// "http" with its status (never "decode"), a timeout on the page keeps its
// phase, and a canceled job carries no failure. The page's bridge is played
// by the test: it reads the worker's `{ fetch }` message and replies.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The decoders' wasm modules don't load in Node, and no test here decodes.
vi.mock("../packages/core/src/io/decoders.ts", () => ({}));

import type { WorkerFetchReply } from "../packages/core/src/io/workerFetch.ts";
import type { WorkerDataReply } from "../packages/core/src/io/workerData.ts";

type Handler = (event: { data: unknown }) => unknown;

/** Messages the worker posted, in order. */
const posted: Record<string, unknown>[] = [];
let onmessage: Handler;

beforeAll(async () => {
  const scope = {
    onmessage: undefined as Handler | undefined,
    postMessage: (message: Record<string, unknown>) => {
      posted.push(structuredClone(message));
    },
  };
  vi.stubGlobal("self", scope);
  // `workerFetch` posts through the global scope, as a worker's does.
  vi.stubGlobal("postMessage", scope.postMessage);
  await import("../packages/core/src/io/worker.ts");
  onmessage = scope.onmessage!;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

const RECT = { west: 0, south: 0, east: 0.1, north: 0.1 };

/** Lets the worker's pending promises run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Starts job `id`, answers its one request with `reply`, and returns the
 * job's reply.
 */
async function run(
  id: number,
  job: Record<string, unknown>,
  reply: (fetch: number) => WorkerFetchReply | undefined,
) {
  posted.length = 0;
  void onmessage({ data: { id, ...job } });
  await settle();
  const request = posted.find((m) => "fetch" in m) as
    { fetch: number; url: string } | undefined;
  expect(request).toBeDefined();
  const answer = reply(request!.fetch);
  if (answer) {
    await onmessage({ data: answer });
  }
  await settle();
  await settle();
  return posted.find((m) => m.id === id && "ok" in m) as
    { id: number; ok: boolean; error?: string; failure?: unknown } | undefined;
}

const http503 = (fetch: number): WorkerFetchReply => ({
  fetchReply: fetch,
  status: 503,
  contentType: null,
  retryAfter: "4",
});

/**
 * Starts sky pack fetch job `id`, answers its data read with `reply` (as
 * the page's data bridge would), and returns the job's reply.
 */
async function readThroughBridge(
  id: number,
  reply: (dataRead: number) => WorkerDataReply,
) {
  posted.length = 0;
  void onmessage({
    data: { id, type: "skyPackFetch", manifest: "manifest.json" },
  });
  await settle();
  const request = posted.find((m) => "dataRead" in m) as
    { dataRead: number; name: string; scope: number } | undefined;
  expect(request).toMatchObject({ name: "manifest.json", scope: id });
  await onmessage({ data: reply(request!.dataRead) });
  await settle();
  await settle();
  return posted.find((m) => m.id === id && "ok" in m) as
    { id: number; ok: boolean; error?: string; failure?: unknown } | undefined;
}

describe("the content worker's failed replies", () => {
  it("a terrain tile's 503 is http 503, with its Retry-After", async () => {
    const reply = await run(
      1,
      {
        type: "terrain",
        url: "https://t.test/1.terrain",
        rect: RECT,
        skirtHeight: 0,
      },
      http503,
    );
    expect(reply).toMatchObject({
      ok: false,
      error: "terrain tile: 503",
      failure: { kind: "http", status: 503, retryAfterMs: 4000 },
    });
  });

  it("an upsample's refetch 503 is http 503", async () => {
    const reply = await run(
      2,
      {
        type: "terrain",
        url: "https://t.test/2.terrain",
        rect: RECT,
        skirtHeight: 0,
        upsample: { rect: RECT, url: "https://t.test/0.terrain" },
      },
      http503,
    );
    expect(reply?.failure).toEqual({
      kind: "http",
      status: 503,
      retryAfterMs: 4000,
    });
  });

  it("an imagery tile's 503 is http 503", async () => {
    const reply = await run(
      3,
      { type: "image", url: "https://i.test/3.png" },
      http503,
    );
    expect(reply).toMatchObject({
      error: "imagery tile: 503",
      failure: { kind: "http", status: 503 },
    });
  });

  it("a star map face's 503 is http 503", async () => {
    const reply = await run(
      4,
      { type: "starMapFetch", urls: ["https://s.test/px.png"] },
      http503,
    );
    expect(reply).toMatchObject({
      error: "star map: 503",
      failure: { kind: "http", status: 503 },
    });
  });

  it("a sky pack's 503 is http 503, naming the file", async () => {
    // A sky pack reads through the page's data provider (CS-808): the test
    // plays the page's data bridge, answering the provider's 503.
    const reply = await readThroughBridge(7, (dataRead) => ({
      dataReply: dataRead,
      name: "manifest.json",
      error: "manifest.json could not be read (status 503)",
      status: 503,
    }));
    expect(reply).toMatchObject({
      error: expect.stringContaining("manifest.json, fetch: status 503"),
      failure: { kind: "http", status: 503 },
    });
  });

  it("a sky pack's timeout on the page keeps its phase through the data bridge", async () => {
    const reply = await readThroughBridge(8, (dataRead) => ({
      dataReply: dataRead,
      name: "manifest.json",
      error: "manifest.json: the read failed (TimeoutError)",
      failure: { kind: "timeout", phase: "stall" },
    }));
    expect(reply).toMatchObject({
      error: expect.stringContaining("manifest.json, fetch"),
      failure: { kind: "timeout", phase: "stall" },
    });
  });

  it("a timeout on the page keeps its phase", async () => {
    const reply = await run(
      5,
      {
        type: "terrain",
        url: "https://t.test/5.terrain",
        rect: RECT,
        skirtHeight: 0,
      },
      (fetch) => ({
        fetchReply: fetch,
        error: "the body stopped for 10 s (stall)",
        failure: { kind: "timeout", phase: "stall" },
      }),
    );
    expect(reply).toMatchObject({
      ok: false,
      error: "the body stopped for 10 s (stall)",
      failure: { kind: "timeout", phase: "stall" },
    });
  });

  it("a canceled job carries no failure", async () => {
    posted.length = 0;
    void onmessage({
      data: {
        id: 6,
        type: "terrain",
        url: "https://t.test/6.terrain",
        rect: RECT,
        skirtHeight: 0,
      },
    });
    await settle();
    await onmessage({ data: { id: 6, type: "cancel" } });
    await settle();
    await settle();
    const reply = posted.find((m) => m.id === 6 && "ok" in m);
    expect(reply).toMatchObject({ ok: false });
    expect(reply).not.toHaveProperty("failure");
    // The worker told the page to stop the request.
    expect(posted.some((m) => "fetchCancel" in m)).toBe(true);
  });

  it("a provider's bytes make no request, and a body that isn't bytes is decode", async () => {
    posted.length = 0;
    void onmessage({
      data: {
        id: 8,
        type: "terrain",
        url: "https://t.test/8.terrain",
        rect: RECT,
        skirtHeight: 0,
        body: new Blob(["x"]),
      },
    });
    await settle();
    await settle();
    expect(posted.some((m) => "fetch" in m)).toBe(false);
    expect(posted.find((m) => m.id === 8 && "ok" in m)).toMatchObject({
      ok: false,
      failure: { kind: "decode" },
    });
  });

  it("bytes that don't decode are decode", async () => {
    const reply = await run(
      7,
      {
        type: "terrain",
        url: "https://t.test/7.terrain",
        rect: RECT,
        skirtHeight: 0,
      },
      (fetch) => ({
        fetchReply: fetch,
        status: 200,
        contentType: "application/vnd.quantized-mesh",
        body: new ArrayBuffer(3),
      }),
    );
    expect(reply).toMatchObject({ ok: false, failure: { kind: "decode" } });
  });
});
