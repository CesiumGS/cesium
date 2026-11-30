// The fetch layer (CS-145): `fetchBytes` and its three timers, on the fault
// harness's virtual clock (test/faultNetwork.ts). Each timer fires its phase
// at the policy's time and not before; a stall resets on each chunk; a slow
// body that keeps delivering loads, and only the hard cap bounds the whole
// request (CS-146, CS-1550 A: no deadline predicted from a rate); a cancel
// is an `AbortError` and a timer a `TimeoutError`; a cut body is a network
// failure.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The decoders' wasm modules don't load in Node, and no test here decodes.
vi.mock("../packages/core/src/io/decoders.ts", () => ({}));
import {
  DEFAULT_NET_POLICY,
  type NetPolicy,
} from "../packages/core/src/io/fetchBytes.ts";
import {
  fetchBytes,
  fetchResponse,
  fetchTimed,
} from "../packages/core/src/io/requestPath.ts";
import { FetchError, isCancel } from "../packages/core/src/io/fetchFailure.ts";
import { FetchProvider } from "../packages/core/src/io/fetchProvider.ts";
import { FakeClock, FaultNetwork } from "./faultNetwork.ts";

const URL_ = "https://tiles.test/tile.glb";

/** Short timers, so the tests read in round numbers. */
const POLICY: NetPolicy = {
  ttfbMs: 1000,
  stallMs: 500,
  hardCapMs: 8000,
};

let clock: FakeClock;
let net: FaultNetwork;
let provider: FetchProvider;

beforeEach(() => {
  clock = new FakeClock();
  net = new FaultNetwork(clock, 7);
  provider = new FetchProvider({ transport: net.transport });
});

afterEach(() => {
  clock.restore();
});

/** Starts a request and tracks whether it has settled, and how. */
function track<T>(promise: Promise<T>) {
  const state: { done: boolean; value?: T; error?: unknown } = { done: false };
  promise.then(
    (value) => {
      state.done = true;
      state.value = value;
    },
    (error: unknown) => {
      state.done = true;
      state.error = error;
    },
  );
  return state;
}

function failureOf(error: unknown) {
  expect(error).toBeInstanceOf(FetchError);
  return (error as FetchError).failure;
}

describe("fetchBytes", () => {
  it("returns a 2xx body whole", async () => {
    net.rule(URL_, { size: 300, bodyMs: 40 });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(100);
    expect(state.done).toBe(true);
    expect(state.value!.status).toBe(200);
    expect(state.value!.bytes.byteLength).toBe(300);
    expect(clock.pending).toBe(0);
  });

  it("returns a 204 as no bytes", async () => {
    net.rule(URL_, { status: 204 });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(10);
    expect(state.value!.status).toBe(204);
    expect(state.value!.bytes.byteLength).toBe(0);
  });

  it("rejects a status outside 2xx as http, with its Retry-After", async () => {
    net.rule(URL_, { status: 503, headers: { "Retry-After": "3" } });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(10);
    expect(failureOf(state.error)).toEqual({
      kind: "http",
      status: 503,
      retryAfterMs: 3000,
    });
    expect((state.error as Error).name).toBe("FetchError");
  });

  it("reads a Retry-After date against the clock", async () => {
    net.rule(URL_, () => ({
      status: 429,
      headers: { "Retry-After": clock.httpDate(20) },
    }));
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(10);
    const failure = failureOf(state.error);
    expect(failure.status).toBe(429);
    // The date has whole seconds; the response came 5 ms after it was made.
    expect(failure.retryAfterMs).toBeGreaterThan(18_000);
    expect(failure.retryAfterMs).toBeLessThanOrEqual(20_000);
  });

  it("times out waiting for the headers at ttfbMs, and not before", async () => {
    net.rule(URL_, { stall: "ttfb" });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(999);
    expect(state.done).toBe(false);
    await clock.advance(1);
    expect(state.done).toBe(true);
    expect(failureOf(state.error)).toEqual({ kind: "timeout", phase: "ttfb" });
    expect((state.error as Error).name).toBe("TimeoutError");
    expect(isCancel(state.error)).toBe(false);
    expect(net.log[0]!.outcome).toBe("aborted:ttfb");
    expect(clock.pending).toBe(0);
  });

  it("times out a body that stops, at stallMs after the last chunk", async () => {
    net.rule(URL_, {
      size: 400,
      chunks: 4,
      bodyMs: 400,
      stall: "mid-body",
      faultAfterChunk: 2,
    });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    // Headers at 5 ms; chunks at 105 and 205 ms; then nothing.
    await clock.advance(704);
    expect(state.done).toBe(false);
    await clock.advance(1);
    expect(failureOf(state.error)).toEqual({ kind: "timeout", phase: "stall" });
    expect(net.log[0]!.outcome).toBe("aborted:mid-body");
    expect(clock.pending).toBe(0);
  });

  it("resets the stall timer on each chunk", async () => {
    // Chunks 400 ms apart, each inside the 500 ms stall: 2.4 s in all.
    net.rule(URL_, { size: 600, chunks: 6, bodyMs: 2400 });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(2500);
    expect(state.error).toBeUndefined();
    expect(state.value!.bytes.byteLength).toBe(600);
  });

  it("loads a slow body that keeps delivering, whatever its size", async () => {
    // 1,000 bytes stated, at 250 bytes a second: no rate predicts its end.
    net.rule(URL_, { size: 1000, chunks: 10, bodyMs: 4000 });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(5 + 4000);
    expect(state.error).toBeUndefined();
    expect(state.value!.bytes.byteLength).toBe(1000);
    expect(clock.pending).toBe(0);
  });

  it("aborts a request at its hard cap, headers included", async () => {
    // Chunks 400 ms apart never stall, but the request runs 600 ms plus 16 s.
    net.rule(URL_, { ttfbMs: 600, size: 1000, chunks: 40, bodyMs: 16_000 });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(7999);
    expect(state.done).toBe(false);
    await clock.advance(1);
    expect(failureOf(state.error)).toEqual({
      kind: "timeout",
      phase: "deadline",
    });
    expect((state.error as Error).message).toBe(
      "the request passed its limit of 8 s (hard cap)",
    );
    // The body's own chunks stopped with it, and no timer is left.
    expect(clock.pending).toBe(0);
  });

  it("reports the longest gap between chunks", async () => {
    net.rule(URL_, { size: 600, chunks: 6, bodyMs: 2400 });
    const state = track(fetchTimed(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(2500);
    expect(state.value!.timing.maxGapMs).toBe(400);
  });

  it("counts the wait for the end of the stream in the longest gap", async () => {
    // One chunk at 100 ms, then the stream ends 3 s later: a server that
    // cleans up before its terminating chunk. The stall timer guards that
    // wait, so the gap sample must see it.
    const late = new FetchProvider({
      transport: () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            setTimeout(() => controller.enqueue(new Uint8Array(10)), 100);
            setTimeout(() => controller.close(), 3100);
          },
        });
        return Promise.resolve(new Response(stream, { status: 200 }));
      },
    });
    const state = track(
      fetchTimed(
        URL_,
        {},
        { policy: { ...POLICY, stallMs: 5000 }, provider: late },
      ),
    );
    await clock.advance(3200);
    expect(state.error).toBeUndefined();
    expect(state.value!.timing.maxGapMs).toBe(3000);
  });

  it("aborts a stream whose end lags past the stall time", async () => {
    const late = new FetchProvider({
      transport: () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            setTimeout(() => controller.enqueue(new Uint8Array(10)), 100);
            setTimeout(() => controller.close(), 9000);
          },
        });
        return Promise.resolve(new Response(stream, { status: 200 }));
      },
    });
    const state = track(
      fetchTimed(URL_, {}, { policy: POLICY, provider: late }),
    );
    await clock.advance(100 + 500);
    expect(failureOf(state.error)).toEqual({ kind: "timeout", phase: "stall" });
  });

  it("has a default of 15 s to the headers, 10 s of stall and 180 s in all", () => {
    expect(DEFAULT_NET_POLICY).toEqual({
      ttfbMs: 15_000,
      ttfbLimitMs: 60_000,
      stallMs: 10_000,
      hardCapMs: 180_000,
    });
  });

  it("rejects a cancel with the caller's AbortError, not a failure", async () => {
    net.rule(URL_, { stall: "ttfb" });
    const controller = new AbortController();
    const state = track(
      fetchBytes(
        URL_,
        { signal: controller.signal },
        { policy: POLICY, provider },
      ),
    );
    await clock.advance(200);
    controller.abort();
    await clock.advance(0);
    expect(isCancel(state.error)).toBe(true);
    expect(state.error).not.toBeInstanceOf(FetchError);
    expect(clock.pending).toBe(0);
  });

  it("rejects a cancel during the body as a cancel", async () => {
    net.rule(URL_, { size: 400, chunks: 4, bodyMs: 400 });
    const controller = new AbortController();
    const state = track(
      fetchBytes(
        URL_,
        { signal: controller.signal },
        { policy: POLICY, provider },
      ),
    );
    await clock.advance(150);
    controller.abort();
    await clock.advance(0);
    expect(isCancel(state.error)).toBe(true);
  });

  it("is a network failure when the connection drops", async () => {
    net.rule(URL_, { drop: "before" });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(10);
    expect(failureOf(state.error)).toEqual({ kind: "network" });
  });

  it("is a network failure when the body drops part way", async () => {
    net.rule(URL_, { size: 400, chunks: 4, bodyMs: 400, drop: "mid-body" });
    const state = track(fetchBytes(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(500);
    expect(failureOf(state.error)).toEqual({ kind: "network" });
    expect(clock.pending).toBe(0);
  });

  it("is a network failure when a body ends short of its Content-Length", async () => {
    const short = new FetchProvider({
      transport: async () =>
        new Response(new Uint8Array(10), {
          headers: { "Content-Length": "20" },
        }),
    });
    await expect(
      fetchBytes(URL_, {}, { policy: POLICY, provider: short }),
    ).rejects.toMatchObject({ failure: { kind: "network" } });
  });

  it("accepts an encoded body of another length than stated", async () => {
    const gzip = new FetchProvider({
      transport: async () =>
        new Response(new Uint8Array(10), {
          headers: { "Content-Length": "20", "Content-Encoding": "gzip" },
        }),
    });
    const result = await fetchBytes(
      URL_,
      {},
      { policy: POLICY, provider: gzip },
    );
    expect(result.bytes.byteLength).toBe(10);
  });

  it("accepts a cross-origin body shorter than its Content-Length", async () => {
    // A cross-origin response shows the encoded length and hides
    // `Content-Encoding`: a compressed image can decode a few bytes shorter.
    const cors = new FetchProvider({
      transport: async () => {
        const response = new Response(new Uint8Array(10), {
          headers: { "Content-Length": "20" },
        });
        Object.defineProperty(response, "type", { value: "cors" });
        return response;
      },
    });
    const result = await fetchBytes(
      URL_,
      {},
      { policy: POLICY, provider: cors },
    );
    expect(result.bytes.byteLength).toBe(10);
  });

  it("checks a cross-origin body whose Content-Encoding reads identity", async () => {
    // A CORS tile server that exposes `Content-Encoding: identity`: a cut
    // body is a network failure, not bytes for the decoder.
    const cors = new FetchProvider({
      transport: async () => {
        const response = new Response(new Uint8Array(10), {
          headers: { "Content-Length": "20", "Content-Encoding": "identity" },
        });
        Object.defineProperty(response, "type", { value: "cors" });
        return response;
      },
    });
    await expect(
      fetchBytes(URL_, {}, { policy: POLICY, provider: cors }),
    ).rejects.toMatchObject({ failure: { kind: "network" } });
  });

  it.each<[string, boolean]>([
    ["a cancel just before the timer stays a cancel", true],
    ["a timer just before the cancel stays a timeout", false],
  ])("%s", async (_, cancelFirst) => {
    net.rule(URL_, { stall: "ttfb" });
    const controller = new AbortController();
    // Both fire at 1,000 ms; timers due together run in the order they
    // were made, so making the cancel's first puts it first.
    if (cancelFirst) {
      setTimeout(() => controller.abort(), POLICY.ttfbMs);
    }
    const state = track(
      fetchBytes(
        URL_,
        { signal: controller.signal },
        { policy: POLICY, provider },
      ),
    );
    if (!cancelFirst) {
      setTimeout(() => controller.abort(), POLICY.ttfbMs);
    }
    await clock.advance(POLICY.ttfbMs);
    expect(state.done).toBe(true);
    expect(isCancel(state.error)).toBe(cancelFirst);
    if (!cancelFirst) {
      expect(failureOf(state.error)).toEqual({
        kind: "timeout",
        phase: "ttfb",
      });
    }
    expect(clock.pending).toBe(0);
  });

  it("keeps a timeout that fired first when the cancel comes in the same turn", async () => {
    // The caller cancels synchronously while the timer's abort is still
    // being dispatched: the first reason, the timeout, stands.
    const controller = new AbortController();
    const sameTurn = new FetchProvider({
      transport: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init!.signal!.addEventListener("abort", () => {
            controller.abort();
            reject(init!.signal!.reason);
          });
        }),
    });
    const state = track(
      fetchBytes(
        URL_,
        { signal: controller.signal },
        { policy: POLICY, provider: sameTurn },
      ),
    );
    await clock.advance(POLICY.ttfbMs);
    expect(controller.signal.aborted).toBe(true);
    expect(isCancel(state.error)).toBe(false);
    expect(failureOf(state.error)).toEqual({ kind: "timeout", phase: "ttfb" });
    expect(clock.pending).toBe(0);
  });

  it("abandons a request whose transport ignores the signal", async () => {
    const deaf = new FetchProvider({
      transport: () => new Promise<Response>(() => {}),
    });
    const state = track(
      fetchBytes(URL_, {}, { policy: POLICY, provider: deaf }),
    );
    await clock.advance(1000);
    expect(failureOf(state.error)).toEqual({ kind: "timeout", phase: "ttfb" });
  });
});

describe("fetchTimed and fetchResponse", () => {
  it("resolve a status outside 2xx with its headers and no body", async () => {
    net.rule(URL_, { status: 404, headers: { "Retry-After": "5" } });
    const timed = track(fetchTimed(URL_, {}, { policy: POLICY, provider }));
    const response = track(
      fetchResponse(URL_, {}, { policy: POLICY, provider }),
    );
    await clock.advance(10);
    expect(timed.value).toMatchObject({ status: 404, ok: false });
    expect(timed.value!.bytes).toBeUndefined();
    expect(timed.value!.headers.get("Retry-After")).toBe("5");
    expect(response.value!.status).toBe(404);
    expect(response.value!.headers.get("Retry-After")).toBe("5");
  });

  it("fetchResponse carries a 2xx body already read", async () => {
    net.rule(URL_, {
      size: 64,
      headers: { "Content-Type": "model/gltf-binary" },
    });
    const state = track(fetchResponse(URL_, {}, { policy: POLICY, provider }));
    await clock.advance(10);
    const response = state.value!;
    expect(response.ok).toBe(true);
    expect(response.headers.get("Content-Type")).toBe("model/gltf-binary");
    expect((await response.arrayBuffer()).byteLength).toBe(64);
  });
});

describe("no URL and no header value in a failure", () => {
  const SECRET_URL =
    "https://tiles.test/secret-path/tile.glb?key=SECRET-KEY&session=S3SS10N";
  const HEADERS = { Authorization: "Bearer SECRET-TOKEN" };

  /** Every string a failure exposes. */
  function exposed(error: unknown): string {
    const fetchError = error as FetchError;
    const cause = fetchError.cause as Error | undefined;
    return [
      fetchError.message,
      String(fetchError),
      fetchError.name,
      fetchError.stack ?? "",
      String(cause ?? ""),
      cause?.stack ?? "",
      JSON.stringify(fetchError.failure),
      JSON.stringify(fetchError),
    ].join("\n");
  }

  it.each([
    ["an http status", { status: 503, headers: { "Retry-After": "3" } }],
    ["a time to first byte", { stall: "ttfb" as const }],
    [
      "a stall",
      {
        size: 400,
        bodyMs: 400,
        stall: "mid-body" as const,
        faultAfterChunk: 1,
      },
    ],
    ["a drop", { drop: "before" as const }],
    ["a drop mid-body", { size: 400, bodyMs: 400, drop: "mid-body" as const }],
  ])("for %s", async (_, behavior) => {
    net.rule("secret-path", behavior);
    const state = track(
      fetchBytes(
        SECRET_URL,
        { headers: HEADERS },
        { policy: POLICY, provider },
      ),
    );
    await clock.advance(5000);
    expect(state.error).toBeInstanceOf(FetchError);
    const text = exposed(state.error);
    for (const secret of [
      "tiles.test",
      "secret-path",
      "SECRET-KEY",
      "S3SS10N",
      "SECRET-TOKEN",
      "Bearer",
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("for a transport error that names the URL", async () => {
    const loud = new FetchProvider({
      transport: async (url) => {
        throw new TypeError(`failed to fetch ${url}`);
      },
    });
    const error = await fetchBytes(
      SECRET_URL,
      { headers: HEADERS },
      { policy: POLICY, provider: loud },
    ).catch((e: unknown) => e);
    expect(failureOf(error)).toEqual({ kind: "network" });
    expect(exposed(error)).not.toContain("SECRET-KEY");
    expect(exposed(error)).not.toContain("tiles.test");
  });
});
