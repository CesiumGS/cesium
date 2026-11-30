// Origin health (CS-146; docs/superpowers/plans/2026-11-13-streaming-robustness.md,
// section 6): latency and rate samples, the policy derived from them, the
// retry bucket, a throttled origin's window, and `Retry-After` pauses, on the
// fault harness's virtual clock (test/faultNetwork.ts). No real network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The decoders' wasm modules don't load in Node, and no test here decodes.
vi.mock("../packages/core/src/io/decoders.ts", () => ({}));
import { DEFAULT_NET_POLICY } from "../packages/core/src/io/fetchBytes.ts";
import { fetchTimed } from "../packages/core/src/io/requestPath.ts";
import { FetchError } from "../packages/core/src/io/fetchFailure.ts";
import { FetchProvider } from "../packages/core/src/io/fetchProvider.ts";
import {
  WorkerFetchServer,
  type WorkerFetchReply,
} from "../packages/core/src/io/workerFetch.ts";
import {
  NET_DEFAULTS,
  OriginHealth,
} from "../packages/core/src/streaming/OriginHealth.ts";
import { RequestScheduler } from "../packages/core/src/streaming/RequestScheduler.ts";
import { Tileset3D } from "../packages/core/src/streaming/Tileset3D.ts";
import {
  PAUSED_WARNING,
  request,
  type TilesetLoad,
} from "../packages/core/src/streaming/tilesetLoad.ts";
import type { Tile } from "../packages/core/src/streaming/Tile.ts";
import { FakeClock, FaultNetwork, seededRandom } from "./faultNetwork.ts";
import { fakeEngine } from "./fakeGpu.ts";

const ORIGIN = "https://tiles.test";
const OTHER = "https://other.test";

const KB = 1024;
const MB = 1024 * KB;

let clock: FakeClock;

beforeEach(() => {
  clock = new FakeClock();
});

afterEach(() => {
  clock.restore();
});

/** Feeds `count` identical samples. */
function feed(
  health: OriginHealth,
  count: number,
  sample: {
    ttfbMs: number;
    transferMs: number;
    bytes: number;
    maxGapMs?: number;
  },
  origin = ORIGIN,
): void {
  for (let i = 0; i < count; i++) {
    health.record(origin, sample);
  }
}

describe("the derived policy", () => {
  it("is the engine's default until 8 samples exist", () => {
    const health = new OriginHealth();
    expect(health.policy(ORIGIN)).toEqual(DEFAULT_NET_POLICY);
    feed(health, 7, { ttfbMs: 80, transferMs: 100, bytes: 256 * KB });
    expect(health.policy(ORIGIN)).toEqual(DEFAULT_NET_POLICY);
    feed(health, 1, { ttfbMs: 80, transferMs: 100, bytes: 256 * KB });
    expect(health.policy(ORIGIN)).not.toEqual(DEFAULT_NET_POLICY);
  });

  it("stays at its floors for a fast origin", () => {
    const health = new OriginHealth();
    feed(health, 20, {
      ttfbMs: 80,
      transferMs: 100,
      bytes: 256 * KB,
      maxGapMs: 30,
    });
    const policy = health.policy(ORIGIN);
    // 4 times 80 ms is far below the floors: a cold cache can take seconds.
    expect(policy).toEqual({
      ttfbMs: NET_DEFAULTS.ttfb.floorMs,
      ttfbLimitMs: NET_DEFAULTS.ttfbLimitMs,
      stallMs: NET_DEFAULTS.stall.floorMs,
      hardCapMs: NET_DEFAULTS.hardCapMs,
    });
  });

  it("is 4 times the p95 time to first byte, within floor and cap", () => {
    const health = new OriginHealth();
    // 2 s at p95: 8 s to the headers.
    feed(health, 30, { ttfbMs: 2000, transferMs: 100, bytes: 64 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBe(8000);
    // 10 s at p95: the cap of 30 s.
    feed(health, 64, { ttfbMs: 10_000, transferMs: 100, bytes: 64 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBe(NET_DEFAULTS.ttfb.capMs);
  });

  it("learns the stall from the gaps between chunks, not the headers", () => {
    const health = new OriginHealth();
    // Slow headers, steady bodies: the stall follows the gaps alone.
    feed(health, 7, {
      ttfbMs: 4000,
      transferMs: 9000,
      bytes: 64 * KB,
      maxGapMs: 1500,
    });
    expect(health.policy(ORIGIN).stallMs).toBe(DEFAULT_NET_POLICY.stallMs);
    feed(health, 1, {
      ttfbMs: 4000,
      transferMs: 9000,
      bytes: 64 * KB,
      maxGapMs: 1500,
    });
    // 4 times 1.5 s.
    expect(health.policy(ORIGIN).stallMs).toBe(6000);
    expect(health.policy(ORIGIN).ttfbMs).toBe(16_000);
    // Gaps of 8 s: the cap of 20 s.
    feed(health, 64, {
      ttfbMs: 4000,
      transferMs: 9000,
      bytes: 64 * KB,
      maxGapMs: 8000,
    });
    expect(health.policy(ORIGIN).stallMs).toBe(NET_DEFAULTS.stall.capMs);
    // A body read in one call (no stream) gives no gap.
    const other = new OriginHealth();
    feed(other, 20, { ttfbMs: 80, transferMs: 100, bytes: 64 * KB });
    expect(other.policy(ORIGIN).stallMs).toBe(DEFAULT_NET_POLICY.stallMs);
  });

  it("counts a stall's wait as a gap sample", () => {
    const health = new OriginHealth();
    feed(health, 60, {
      ttfbMs: 80,
      transferMs: 100,
      bytes: 64 * KB,
      maxGapMs: 30,
    });
    for (let i = 0; i < 4; i++) {
      health.failure(ORIGIN, { kind: "timeout", phase: "stall" });
    }
    // 4 of 64 gaps at the 5 s floor: p95 is 5 s, so the stall is 20 s.
    expect(health.stats(ORIGIN)!.gapP95).toBe(5000);
    expect(health.policy(ORIGIN).stallMs).toBe(NET_DEFAULTS.stall.capMs);
  });

  it("reads p95 by rank: a few slow samples don't move it", () => {
    const health = new OriginHealth();
    feed(health, 60, { ttfbMs: 100, transferMs: 100, bytes: 64 * KB });
    feed(health, 3, { ttfbMs: 9000, transferMs: 100, bytes: 64 * KB });
    // 3 of 63 is under 5%: p95 is still 100 ms.
    expect(health.policy(ORIGIN).ttfbMs).toBe(NET_DEFAULTS.ttfb.floorMs);
    feed(health, 4, { ttfbMs: 9000, transferMs: 100, bytes: 64 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBeGreaterThan(
      NET_DEFAULTS.ttfb.floorMs,
    );
  });

  it("keeps the last 64 samples only", () => {
    const health = new OriginHealth();
    feed(health, 64, { ttfbMs: 6000, transferMs: 100, bytes: 64 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBe(24_000);
    feed(health, 64, { ttfbMs: 100, transferMs: 100, bytes: 64 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBe(NET_DEFAULTS.ttfb.floorMs);
  });

  it("takes a time to first byte under 5 ms for a cache hit", () => {
    const health = new OriginHealth();
    feed(health, 30, { ttfbMs: 3, transferMs: 1, bytes: 256 * KB });
    expect(health.policy(ORIGIN)).toEqual(DEFAULT_NET_POLICY);
    expect(health.stats(ORIGIN)?.samples).toBe(0);
  });

  it("measures a body rate only from 16 KB or more, over a measurable time", () => {
    const health = new OriginHealth();
    feed(health, 20, { ttfbMs: 80, transferMs: 100, bytes: 8 * KB });
    expect(health.stats(ORIGIN)!.rateP10).toBeUndefined();
    // A body that arrived in one burst (under 10 ms) measures nothing.
    feed(health, 20, { ttfbMs: 80, transferMs: 2, bytes: 1 * MB });
    expect(health.stats(ORIGIN)!.rateP10).toBeUndefined();
    feed(health, 8, { ttfbMs: 80, transferMs: 1000, bytes: 512 * KB });
    expect(health.stats(ORIGIN)!.rateP10).toBeCloseTo(512 * KB, 0);
  });

  it("keeps body rates for the window, never in the timers", () => {
    const health = new OriginHealth();
    feed(health, 7, { ttfbMs: 80, transferMs: 1000, bytes: 1 * MB });
    feed(health, 57, { ttfbMs: 80, transferMs: 250, bytes: 1 * MB });
    // The p10 is the 7th lowest of 64: the slow rate. The p50 the fast.
    expect(health.stats(ORIGIN)!.rateP10).toBeCloseTo(1 * MB, 0);
    expect(health.stats(ORIGIN)!.rateP50).toBeCloseTo(4 * MB, 0);
    // The policy holds no rate and no deadline from one.
    expect(Object.keys(health.policy(ORIGIN)).sort()).toEqual([
      "hardCapMs",
      "stallMs",
      "ttfbLimitMs",
      "ttfbMs",
    ]);
  });

  it("is per origin", () => {
    const health = new OriginHealth();
    feed(health, 30, { ttfbMs: 2000, transferMs: 100, bytes: 64 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBe(8000);
    expect(health.policy(OTHER)).toEqual(DEFAULT_NET_POLICY);
  });

  it("can be replaced per engine (the constants are one object)", () => {
    const health = new OriginHealth(undefined, {
      ...NET_DEFAULTS,
      ttfb: { ...NET_DEFAULTS.ttfb, floorMs: 7000 },
    });
    feed(health, 20, { ttfbMs: 80, transferMs: 100, bytes: 256 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBe(7000);
  });
});

describe("the recorded throttled profile: 20 Mbit/s, 80 ms (L1')", () => {
  const LATENCY_MS = 80;
  /** The Lab's link: 20 Mbit/s, in bytes per ms. */
  const BYTES_PER_MS = (20 * MB) / 8 / 1000;

  /** Tile sizes like the recorded midtown run: 217 requests, 271 MB. */
  function sizes(count: number): number[] {
    const random = seededRandom(11);
    return Array.from({ length: count }, () => {
      const u = random();
      return Math.round(40 * KB + u * u * u * 5 * MB);
    });
  }

  /**
   * Drives `count` requests through a scheduler and a derived policy on the
   * virtual clock, the way a tileset does: take a slot, ask for the origin's
   * policy, fetch, report the sample.
   *
   * `router`: the Lab's link, a FIFO queue behind one shared pipe that
   * answers a request whole when its turn ends (the page sees one burst,
   * its time to first byte holding the queue and the transfer).
   * `stream`: a link that shares its rate among the requests in flight and
   * streams each body, so time to first byte is the latency alone.
   */
  async function run(mode: "router" | "stream", count: number) {
    const net = new FaultNetwork(clock, 3);
    const provider = new FetchProvider({ transport: net.transport });
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    const tiles = sizes(count);
    const policies: ReturnType<RequestScheduler["policy"]>[] = [];
    const failures: FetchError[] = [];
    let next = 0;
    let settled = 0;
    let linkFreeAt = 0;
    let maxWait = 0;
    const launch = () => {
      const i = next++;
      const size = tiles[i]!;
      const url = `${ORIGIN}/t${i}.bin`;
      const t0 = clock.now();
      if (mode === "router") {
        const start = Math.max(t0 + LATENCY_MS, linkFreeAt);
        linkFreeAt = start + size / BYTES_PER_MS;
        maxWait = Math.max(maxWait, linkFreeAt - t0);
        net.rule(url, { ttfbMs: linkFreeAt - t0, size, chunks: 1 });
      } else {
        const share =
          BYTES_PER_MS / Math.max(1, scheduler.stats(ORIGIN)!.inFlight);
        const bodyMs = size / share;
        net.rule(url, {
          ttfbMs: LATENCY_MS,
          bodyMs,
          size,
          // A flow delivers continuously: a chunk about every 250 ms.
          chunks: Math.max(4, Math.round(bodyMs / 250)),
        });
      }
      const policy = scheduler.policy(ORIGIN);
      policies.push(policy);
      void fetchTimed(
        url,
        {},
        {
          policy,
          provider,
          originActiveAt: () => scheduler.activeAt(ORIGIN),
        },
      ).then(
        (response) => {
          settled++;
          scheduler.observe(ORIGIN, {
            ...response.timing,
            bytes: response.bytes!.byteLength,
          });
          scheduler.release(ORIGIN, { bytes: response.bytes!.byteLength });
        },
        (error: unknown) => {
          settled++;
          failures.push(error as FetchError);
          scheduler.failure(ORIGIN, (error as FetchError).failure);
          scheduler.release(ORIGIN);
        },
      );
    };
    for (let step = 0; settled < count && step < 2000; step++) {
      while (next < count && scheduler.tryAcquire(ORIGIN)) {
        launch();
      }
      await clock.advance(100);
    }
    return { failures, policies, settled, maxWait, scheduler };
  }

  for (const mode of ["router", "stream"] as const) {
    it(`has zero timeouts, ${mode} link`, async () => {
      const { failures, settled, policies, maxWait } = await run(mode, 60);
      expect(settled).toBe(60);
      expect(failures.map((f) => f.failure)).toEqual([]);
      if (mode === "stream") {
        // The derived policy took over from the default.
        expect(policies.at(-1)).not.toEqual(DEFAULT_NET_POLICY);
      } else {
        // The shared link made some request wait longer than the default's
        // 15 s for its headers (the scheduler's startup put dozens of
        // requests in flight at once): only the origin's liveness kept
        // them from timing out.
        expect(maxWait).toBeGreaterThan(DEFAULT_NET_POLICY.ttfbMs);
      }
    });
  }

  it("has zero timeouts on a fast link, and a policy at its floors", async () => {
    const net = new FaultNetwork(clock, 5);
    const provider = new FetchProvider({ transport: net.transport });
    const health = new OriginHealth();
    for (let i = 0; i < 40; i++) {
      const url = `${ORIGIN}/f${i}.bin`;
      net.rule(url, { ttfbMs: 20, bodyMs: 40, size: 200 * KB, chunks: 4 });
      const request = fetchTimed(
        url,
        {},
        { policy: health.policy(ORIGIN), provider },
      );
      await clock.advance(100);
      const response = await request;
      health.record(ORIGIN, {
        ...response.timing,
        bytes: response.bytes!.byteLength,
      });
    }
    expect(health.stats(ORIGIN)?.failures.timeout).toBe(0);
    expect(health.policy(ORIGIN).ttfbMs).toBe(NET_DEFAULTS.ttfb.floorMs);
  });

  it("still abandons a request that stops answering, at the floor", async () => {
    const net = new FaultNetwork(clock, 5);
    const provider = new FetchProvider({ transport: net.transport });
    const health = new OriginHealth();
    feed(health, 20, { ttfbMs: 80, transferMs: 100, bytes: 256 * KB });
    net.rule("/hang", { stall: "ttfb" });
    let error: unknown;
    void fetchTimed(
      `${ORIGIN}/hang`,
      {},
      { policy: health.policy(ORIGIN), provider },
    ).catch((e: unknown) => (error = e));
    await clock.advance(NET_DEFAULTS.ttfb.floorMs - 1);
    expect(error).toBeUndefined();
    await clock.advance(1);
    expect((error as FetchError).failure).toEqual({
      kind: "timeout",
      phase: "ttfb",
    });
  });
});

describe("a throttled origin's window", () => {
  /** An origin with a window of `window` after one period of demand. */
  function adaptive(window = 16): RequestScheduler {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    expect(scheduler.stats(ORIGIN)!.window).toBe(window);
    return scheduler;
  }

  it("halves an adaptive window on a 429", () => {
    const scheduler = adaptive();
    scheduler.failure(ORIGIN, { kind: "http", status: 429 });
    expect(scheduler.stats(ORIGIN)!.window).toBe(8);
  });

  it("halves on a 503 and on a timeout, not on other failures", () => {
    for (const failure of [
      { kind: "http", status: 503 },
      { kind: "timeout", phase: "ttfb" },
      { kind: "timeout", phase: "stall" },
      { kind: "timeout", phase: "deadline" },
    ] as const) {
      const scheduler = adaptive();
      scheduler.failure(ORIGIN, failure);
      expect(scheduler.stats(ORIGIN)!.window).toBe(8);
    }
    for (const failure of [
      { kind: "http", status: 404 },
      { kind: "http", status: 500 },
      { kind: "http", status: 401 },
      { kind: "network" },
      { kind: "decode" },
    ] as const) {
      const scheduler = adaptive();
      scheduler.failure(ORIGIN, failure);
      expect(scheduler.stats(ORIGIN)!.window).toBe(16);
    }
  });

  it("cuts once per period, however many requests fail together", async () => {
    const scheduler = adaptive();
    for (let i = 0; i < 20; i++) {
      scheduler.failure(ORIGIN, { kind: "http", status: 429 });
    }
    expect(scheduler.stats(ORIGIN)!.window).toBe(8);
    await clock.advance(1000);
    scheduler.failure(ORIGIN, { kind: "http", status: 429 });
    expect(scheduler.stats(ORIGIN)!.window).toBe(4);
  });

  it("goes down to 1, below the scheduler's floor of 2, never to 0", async () => {
    const scheduler = adaptive();
    for (let i = 0; i < 8; i++) {
      scheduler.failure(ORIGIN, { kind: "http", status: 429 });
      await clock.advance(1000);
    }
    expect(scheduler.stats(ORIGIN)!.window).toBe(1);
    // One request at a time: a dead origin is probed singly.
    expect(scheduler.tryAcquire(ORIGIN)).toBe(true);
    expect(scheduler.tryAcquire(ORIGIN)).toBe(false);
  });

  it("keeps in-flight requests: nothing is canceled", () => {
    const scheduler = adaptive();
    for (let i = 0; i < 12; i++) {
      expect(scheduler.tryAcquire(ORIGIN)).toBe(true);
    }
    scheduler.failure(ORIGIN, { kind: "http", status: 429 });
    const stats = scheduler.stats(ORIGIN)!;
    expect(stats.window).toBe(8);
    expect(stats.inFlight).toBe(12);
    expect(scheduler.tryAcquire(ORIGIN)).toBe(false);
  });

  it("doesn't touch a window pinned by maximumRequests", async () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN, 10);
    scheduler.failure(ORIGIN, { kind: "http", status: 429 });
    scheduler.failure(ORIGIN, { kind: "timeout", phase: "ttfb" });
    await clock.advance(5000);
    scheduler.failure(ORIGIN, { kind: "http", status: 503 });
    const stats = scheduler.stats(ORIGIN)!;
    expect(stats.window).toBe(10);
    expect(stats.adaptive).toBe(false);
  });

  it("isn't undone by an idle period while the origin is failing", async () => {
    const scheduler = adaptive();
    scheduler.failure(ORIGIN, { kind: "http", status: 429 });
    await clock.advance(5000); // idle: no request in flight
    expect(scheduler.tryAcquire(ORIGIN)).toBe(true);
    expect(scheduler.stats(ORIGIN)!.window).toBe(8);
  });

  it("ends the failing state at the first success, and then adapts again", async () => {
    const scheduler = adaptive();
    scheduler.failure(ORIGIN, { kind: "http", status: 429 });
    expect(scheduler.stats(ORIGIN)!.health.failing).toBe(true);
    scheduler.observe(ORIGIN, { ttfbMs: 80, transferMs: 50, bytes: 64 * KB });
    expect(scheduler.stats(ORIGIN)!.health.failing).toBe(false);
    // Back to the usual adaptation: a window that kept its demand full for a
    // hold's worth of periods steps up again from the cut.
    const cut = scheduler.stats(ORIGIN)!.window;
    let highest = cut;
    for (let period = 0; period < 12; period++) {
      while (scheduler.tryAcquire(ORIGIN)) {
        /* fill the window */
      }
      await clock.advance(1000);
      scheduler.release(ORIGIN, { bytes: 4 * MB });
      highest = Math.max(highest, scheduler.stats(ORIGIN)!.window);
    }
    expect(highest).toBeGreaterThan(cut);
  });

  it("counts the failure by class", () => {
    const scheduler = adaptive();
    const kinds: Parameters<RequestScheduler["failure"]>[1][] = [
      { kind: "network" },
      { kind: "timeout", phase: "stall" },
      { kind: "http", status: 404 },
      { kind: "http", status: 429 },
      { kind: "http", status: 500 },
      { kind: "http", status: 503 },
      { kind: "http", status: 401 },
      { kind: "http", status: 403 },
      { kind: "decode" },
    ];
    for (const failure of kinds) {
      scheduler.failure(ORIGIN, failure);
    }
    const { failures, timeouts } = scheduler.stats(ORIGIN)!.health;
    expect(failures).toEqual({
      network: 1,
      timeout: 1,
      http4xx: 1,
      throttled: 1,
      http5xx: 2,
      decode: 1,
      auth: 2,
    });
    expect(timeouts).toEqual({ ttfb: 0, stall: 1, deadline: 0 });
  });
});

describe("Retry-After", () => {
  it("pauses the origin: no slot until the time is up", async () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 3000,
    });
    expect(scheduler.tryAcquire(ORIGIN)).toBe(false);
    expect(scheduler.stats(ORIGIN)!.inFlight).toBe(0);
    await clock.advance(2999);
    expect(scheduler.tryAcquire(ORIGIN)).toBe(false);
    await clock.advance(1);
    expect(scheduler.tryAcquire(ORIGIN)).toBe(true);
  });

  it("reports when it ends, in the scheduler's own time", () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    expect(scheduler.pausedUntil(ORIGIN)).toBe(0);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 503,
      retryAfterMs: 5000,
    });
    expect(scheduler.pausedUntil(ORIGIN)).toBe(clock.now() + 5000);
    expect(scheduler.stats(ORIGIN)!.health.pausedMs).toBe(5000);
  });

  it("covers every user of the origin, and no other origin", () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN); // a tileset
    scheduler.register(ORIGIN); // imagery or terrain on the same origin
    scheduler.register(OTHER);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 1000,
    });
    expect(scheduler.tryAcquire(ORIGIN)).toBe(false);
    expect(scheduler.tryAcquire(OTHER)).toBe(true);
  });

  it("holds a pinned window too (only the pause applies to it)", async () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN, 4);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 2000,
    });
    expect(scheduler.tryAcquire(ORIGIN)).toBe(false);
    await clock.advance(2000);
    expect(scheduler.tryAcquire(ORIGIN)).toBe(true);
    expect(scheduler.stats(ORIGIN)!.window).toBe(4);
  });

  it("is capped at 60 s: a longer value is a cool-down for the tile, not a pause", () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 600_000,
    });
    expect(scheduler.pausedUntil(ORIGIN)).toBe(clock.now() + 60_000);
  });

  it("never shortens a pause already running", () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 30_000,
    });
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 1000,
    });
    expect(scheduler.pausedUntil(ORIGIN)).toBe(clock.now() + 30_000);
  });

  it("pauses only for a 429 or a 503", () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 404,
      retryAfterMs: 5000,
    });
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 500,
      retryAfterMs: 5000,
    });
    expect(scheduler.pausedUntil(ORIGIN)).toBe(0);
    expect(scheduler.tryAcquire(ORIGIN)).toBe(true);
  });

  it("survives its tilesets: a reload doesn't get past it", () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 10_000,
    });
    scheduler.unregister(ORIGIN);
    scheduler.register(ORIGIN);
    expect(scheduler.tryAcquire(ORIGIN)).toBe(false);
  });
});

describe("the retry bucket", () => {
  it("holds 300, charges 10 a retry, and refuses the 31st", () => {
    const health = new OriginHealth();
    expect(health.stats(ORIGIN)).toBeUndefined();
    let granted = 0;
    while (health.tryRetry(ORIGIN) && granted < 100) {
      granted++;
    }
    expect(granted).toBe(30);
    expect(health.stats(ORIGIN)!.retryBucket).toBe(0);
  });

  it("is a bucket per origin", () => {
    const health = new OriginHealth();
    while (health.tryRetry(ORIGIN)) {
      /* drain */
    }
    expect(health.tryRetry(OTHER)).toBe(true);
  });

  it("gains 1 for each success, so 10 successes buy one retry", () => {
    const health = new OriginHealth();
    while (health.tryRetry(ORIGIN)) {
      /* drain */
    }
    for (let i = 0; i < 9; i++) {
      health.record(ORIGIN, { ttfbMs: 80, transferMs: 50, bytes: 64 * KB });
    }
    expect(health.tryRetry(ORIGIN)).toBe(false);
    health.record(ORIGIN, { ttfbMs: 80, transferMs: 50, bytes: 64 * KB });
    expect(health.tryRetry(ORIGIN)).toBe(true);
    expect(health.tryRetry(ORIGIN)).toBe(false);
  });

  it("refills 1 a second: a dead origin is probed once every 10 s", async () => {
    const health = new OriginHealth();
    while (health.tryRetry(ORIGIN)) {
      /* drain */
    }
    await clock.advance(9999);
    expect(health.tryRetry(ORIGIN)).toBe(false);
    await clock.advance(1);
    expect(health.tryRetry(ORIGIN)).toBe(true);
    expect(health.tryRetry(ORIGIN)).toBe(false);
    await clock.advance(10_000);
    expect(health.tryRetry(ORIGIN)).toBe(true);
  });

  it("never holds more than 300", async () => {
    const health = new OriginHealth();
    health.tryRetry(ORIGIN); // 290
    await clock.advance(600_000);
    for (let i = 0; i < 50; i++) {
      health.record(ORIGIN, { ttfbMs: 80, transferMs: 50, bytes: 64 * KB });
    }
    expect(health.stats(ORIGIN)!.retryBucket).toBe(300);
  });

  it("costs nothing for a retry that waits out a Retry-After", () => {
    const health = new OriginHealth();
    for (let i = 0; i < 100; i++) {
      expect(health.tryRetry(ORIGIN, { free: true })).toBe(true);
    }
    expect(health.stats(ORIGIN)!.retryBucket).toBe(300);
  });

  it("counts a retry that ended in success", () => {
    const health = new OriginHealth();
    health.tryRetry(ORIGIN);
    health.record(
      ORIGIN,
      { ttfbMs: 80, transferMs: 50, bytes: 64 * KB },
      { retry: true },
    );
    const stats = health.stats(ORIGIN)!;
    expect(stats.retries).toBe(1);
    expect(stats.retriesSucceeded).toBe(1);
    // A retry's success earns no token: only first attempts do (the SRE book's
    // 10% ratio would otherwise let retries fund themselves).
    expect(stats.retryBucket).toBe(290);
  });
});

describe("lifetimes", () => {
  it("keeps no state between two schedulers (no module-level table)", () => {
    const a = new RequestScheduler();
    const b = new RequestScheduler();
    a.register(ORIGIN);
    b.register(ORIGIN);
    a.failure(ORIGIN, { kind: "http", status: 429, retryAfterMs: 5000 });
    expect(a.tryAcquire(ORIGIN)).toBe(false);
    expect(b.tryAcquire(ORIGIN)).toBe(true);
    expect(b.stats(ORIGIN)!.health.failures.throttled).toBe(0);
  });

  it("forgets the longest-idle origins beyond a bound of 64", async () => {
    const health = new OriginHealth();
    for (let i = 0; i < 200; i++) {
      const origin = `https://o${i}.test`;
      health.use(origin);
      health.failure(origin, { kind: "network" });
      health.release(origin);
      await clock.advance(1);
    }
    expect(health.size).toBe(64);
    expect(health.stats("https://o199.test")).toBeDefined();
    expect(health.stats("https://o136.test")).toBeDefined();
    expect(health.stats("https://o135.test")).toBeUndefined();
    expect(health.stats("https://o0.test")).toBeUndefined();
  });

  it("never forgets an origin whose Retry-After still holds", async () => {
    const health = new OriginHealth();
    health.use("https://o0.test");
    health.failure("https://o0.test", {
      kind: "http",
      status: 429,
      retryAfterMs: 50_000,
    });
    health.release("https://o0.test");
    for (let i = 1; i < 200; i++) {
      const origin = `https://o${i}.test`;
      health.use(origin);
      health.failure(origin, { kind: "network" });
      health.release(origin);
      await clock.advance(1);
    }
    expect(health.pausedUntil("https://o0.test")).toBeGreaterThan(0);
    expect(health.stats("https://o1.test")).toBeUndefined();
  });

  it("is the scheduler's bound too", () => {
    const scheduler = new RequestScheduler();
    for (let i = 0; i < 200; i++) {
      const origin = `https://o${i}.test`;
      scheduler.register(origin);
      scheduler.failure(origin, { kind: "network" });
      scheduler.unregister(origin);
    }
    expect(scheduler.healthOrigins).toBe(64);
  });

  it("keeps a failure's URL and headers out of its stats", () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    const failure = new FetchError(
      { kind: "http", status: 503, retryAfterMs: 1000 },
      "terrain tile: 503",
    ).failure;
    scheduler.failure(ORIGIN, failure);
    const text = JSON.stringify(scheduler.stats(ORIGIN));
    expect(text).not.toMatch(/\?|key=|token|authorization/i);
  });
});

describe("a request queued behind a busy origin", () => {
  const POLICY = {
    ...DEFAULT_NET_POLICY,
    ttfbMs: 1000,
    ttfbLimitMs: 5000,
  };

  function start(
    activeAt: () => number,
    policy: typeof POLICY | Omit<typeof POLICY, "ttfbLimitMs"> = POLICY,
  ) {
    const net = new FaultNetwork(clock, 5);
    const provider = new FetchProvider({ transport: net.transport });
    net.rule("/queued", { ttfbMs: 4500, size: 100 });
    net.rule("/hang", { stall: "ttfb" });
    const state: { error?: unknown; response?: unknown } = {};
    const run = (path: string) =>
      void fetchTimed(
        `${ORIGIN}${path}`,
        {},
        { policy, provider, originActiveAt: activeAt },
      ).then(
        (r) => (state.response = r),
        (e: unknown) => (state.error = e),
      );
    return { state, run };
  }

  it("keeps waiting while the origin delivers, and is answered", async () => {
    const { state, run } = start(() => clock.now());
    run("/queued");
    await clock.advance(4600);
    expect(state.error).toBeUndefined();
    expect(state.response).toBeDefined();
  });

  it("gives up at the limit even while the origin delivers", async () => {
    const { state, run } = start(() => clock.now());
    run("/hang");
    await clock.advance(4999);
    expect(state.error).toBeUndefined();
    await clock.advance(1);
    expect((state.error as FetchError).failure).toEqual({
      kind: "timeout",
      phase: "ttfb",
    });
  });

  it("gives up at ttfbMs when the origin has been quiet", async () => {
    const { state, run } = start(() => -Infinity);
    run("/hang");
    await clock.advance(999);
    expect(state.error).toBeUndefined();
    await clock.advance(1);
    expect((state.error as FetchError).failure.phase).toBe("ttfb");
  });

  it("gives up when the last answer is older than ttfbMs", async () => {
    // It answered at 0.5 s; nothing since.
    const { state, run } = start(() => 500);
    run("/hang");
    await clock.advance(1000); // 500 > 1000 - 1000: still alive, rearms
    expect(state.error).toBeUndefined();
    await clock.advance(1000); // 500 > 2000 - 1000 is false
    expect((state.error as FetchError).failure.phase).toBe("ttfb");
  });

  it("has no limit, so no rearming, in a policy without one", async () => {
    const { state, run } = start(() => clock.now(), {
      ...DEFAULT_NET_POLICY,
      ttfbMs: 1000,
      ttfbLimitMs: undefined,
    });
    run("/hang");
    await clock.advance(1000);
    expect((state.error as FetchError).failure.phase).toBe("ttfb");
  });
});

describe("the page's fetch server feeds origin health", () => {
  let net: FaultNetwork;
  let scheduler: RequestScheduler;
  let replies: WorkerFetchReply[];
  let server: WorkerFetchServer;
  let next: number;

  beforeEach(() => {
    net = new FaultNetwork(clock, 9);
    scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    replies = [];
    next = 1;
    server = new WorkerFetchServer(
      { postMessage: (reply: WorkerFetchReply) => void replies.push(reply) },
      () => new FetchProvider({ transport: net.transport }),
      undefined,
      () => scheduler,
    );
  });

  const get = (path: string) => {
    server.serve({ fetch: next++, url: `${ORIGIN}${path}`, kind: "content" });
  };

  it("records a success as a sample", async () => {
    net.rule("/ok", { ttfbMs: 50, bodyMs: 100, size: 64 * KB });
    get("/ok");
    await clock.advance(200);
    const health = scheduler.stats(ORIGIN)!.health;
    expect(health.samples).toBe(1);
    expect(health.ttfbP50).toBe(50);
  });

  it("takes the origin's derived timers once it has samples", async () => {
    net.rule("/ok", { ttfbMs: 50, bodyMs: 10, size: 64 * KB });
    net.rule("/hang", { stall: "ttfb" });
    for (let i = 0; i < 8; i++) {
      get("/ok");
      await clock.advance(100);
    }
    replies.length = 0;
    get("/hang");
    // Derived: the floor of 5 s, not the default's 15 s.
    await clock.advance(NET_DEFAULTS.ttfb.floorMs - 1);
    expect(replies).toEqual([]);
    await clock.advance(1);
    expect(replies[0]).toMatchObject({
      failure: { kind: "timeout", phase: "ttfb" },
    });
    expect(scheduler.stats(ORIGIN)!.health.timeouts.ttfb).toBe(1);
  });

  it("answers a 429 with a halved window and a pause", async () => {
    net.rule("/busy", { status: 429, headers: { "Retry-After": "7" } });
    get("/busy");
    await clock.advance(50);
    const stats = scheduler.stats(ORIGIN)!;
    expect(stats.window).toBe(8);
    expect(stats.health.failures.throttled).toBe(1);
    expect(scheduler.pausedUntil(ORIGIN)).toBe(clock.now() - 50 + 5 + 7000);
    expect(scheduler.tryAcquire(ORIGIN)).toBe(false);
  });

  it("counts a 404 without narrowing the window", async () => {
    get("/missing"); // no rule: 404
    await clock.advance(50);
    const stats = scheduler.stats(ORIGIN)!;
    expect(stats.window).toBe(16);
    expect(stats.health.failures.http4xx).toBe(1);
  });

  it("counts a network failure", async () => {
    net.rule("/cut", { drop: "before" });
    get("/cut");
    await clock.advance(50);
    expect(scheduler.stats(ORIGIN)!.health.failures.network).toBe(1);
  });

  it("doesn't count a cancel as a failure", async () => {
    net.rule("/slow", { ttfbMs: 500 });
    get("/slow");
    server.serve({ fetchCancel: 1 });
    await clock.advance(1000);
    const failures = scheduler.stats(ORIGIN)!.health.failures;
    expect(Object.values(failures).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it("is the engine's own scheduler, for the engine's workers", async () => {
    const engine = await fakeEngine();
    expect(engine.scene.workers.network).toBe(engine.requests);
  });
});

describe("an origin whose misses are slower than its hits (fix round 1)", () => {
  it("backs the header timer off after a timeout, up to its cap", () => {
    const health = new OriginHealth();
    feed(health, 20, { ttfbMs: 80, transferMs: 100, bytes: 256 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBe(5000);
    health.failure(ORIGIN, { kind: "timeout", phase: "ttfb" });
    expect(health.policy(ORIGIN).ttfbMs).toBe(10_000);
    health.failure(ORIGIN, { kind: "timeout", phase: "ttfb" });
    health.failure(ORIGIN, { kind: "timeout", phase: "ttfb" });
    expect(health.policy(ORIGIN).ttfbMs).toBe(NET_DEFAULTS.ttfb.capMs);
    // The stall has its own samples, the gaps: the header backoff leaves it.
    expect(health.policy(ORIGIN).stallMs).toBe(DEFAULT_NET_POLICY.stallMs);
  });

  it("backs off from the default too, before 8 samples", () => {
    const health = new OriginHealth();
    health.failure(ORIGIN, { kind: "timeout", phase: "ttfb" });
    expect(health.policy(ORIGIN).ttfbMs).toBe(30_000);
  });

  it("keeps the backoff through slow successes, halves it on fast ones", () => {
    const health = new OriginHealth();
    // Enough fast samples that two censored ones don't move the p95.
    feed(health, 60, { ttfbMs: 80, transferMs: 100, bytes: 256 * KB });
    health.failure(ORIGIN, { kind: "timeout", phase: "ttfb" });
    health.failure(ORIGIN, { kind: "timeout", phase: "ttfb" });
    expect(health.policy(ORIGIN).ttfbMs).toBe(20_000);
    // A 6 s answer got through only because of the backoff: it stays.
    health.record(ORIGIN, { ttfbMs: 6000, transferMs: 100, bytes: 64 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBe(20_000);
    // A fast one halves it.
    health.record(ORIGIN, { ttfbMs: 80, transferMs: 100, bytes: 64 * KB });
    expect(health.policy(ORIGIN).ttfbMs).toBe(10_000);
  });

  it("counts a timeout's wait as a sample, so the p95 can grow past it", () => {
    const health = new OriginHealth();
    feed(health, 60, { ttfbMs: 80, transferMs: 100, bytes: 64 * KB });
    for (let i = 0; i < 4; i++) {
      health.failure(
        ORIGIN,
        { kind: "timeout", phase: "ttfb" },
        { waitedMs: 5000 },
      );
    }
    // 4 of 64 samples at 5 s: the p95 is 5 s, so 20 s before any backoff.
    expect(health.stats(ORIGIN)!.ttfbP95).toBe(5000);
  });

  it("counts a stall at the stall time that request had, not the origin's now", () => {
    const health = new OriginHealth();
    feed(health, 60, {
      ttfbMs: 80,
      transferMs: 100,
      bytes: 64 * KB,
      maxGapMs: 30,
    });
    // 24 requests stalled together, each after its own 5 s. The first 4
    // lift the origin's stall timer to 20 s; the rest still waited 5 s.
    for (let i = 0; i < 24; i++) {
      health.failure(
        ORIGIN,
        { kind: "timeout", phase: "stall" },
        { stallMs: 5000 },
      );
    }
    expect(health.policy(ORIGIN).stallMs).toBe(NET_DEFAULTS.stall.capMs);
    // 40 of the 64 gaps are 5 s, none is more: the p95 is 5 s, not 20 s.
    expect(health.stats(ORIGIN)!.gapP95).toBe(5000);
  });

  it("doesn't back off on a stall or a deadline", () => {
    const health = new OriginHealth();
    feed(health, 20, { ttfbMs: 80, transferMs: 100, bytes: 256 * KB });
    health.failure(ORIGIN, { kind: "timeout", phase: "stall" });
    health.failure(ORIGIN, { kind: "timeout", phase: "deadline" });
    expect(health.policy(ORIGIN).ttfbMs).toBe(5000);
  });

  it("loads isolated 6 s misses after fast hits", async () => {
    const net = new FaultNetwork(clock, 4);
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    const replies: WorkerFetchReply[] = [];
    const server = new WorkerFetchServer(
      { postMessage: (reply: WorkerFetchReply) => void replies.push(reply) },
      () => new FetchProvider({ transport: net.transport }),
      undefined,
      () => scheduler,
    );
    net.rule("/hit", { ttfbMs: 80, bodyMs: 20, size: 64 * KB });
    net.rule("/miss", { ttfbMs: 6000, bodyMs: 20, size: 64 * KB });
    let id = 1;
    for (let i = 0; i < 20; i++) {
      server.serve({ fetch: id++, url: `${ORIGIN}/hit${i}`, kind: "content" });
      await clock.advance(200);
    }
    replies.length = 0;
    // The user idles, then pans into tiles the server renders on demand.
    await clock.advance(30_000);
    for (let i = 0; i < 6; i++) {
      server.serve({ fetch: id++, url: `${ORIGIN}/miss${i}`, kind: "content" });
      await clock.advance(31_000);
    }
    const failed = replies.filter((r) => "error" in r);
    const loaded = replies.filter((r) => "status" in r && r.status === 200);
    // The first is cut off at the derived 5 s; the backoff lets the rest in.
    expect(failed).toHaveLength(1);
    expect(loaded).toHaveLength(5);
    expect(scheduler.stats(ORIGIN)!.health.failing).toBe(false);
  });
});

describe("a compressed body's rate (fix round 1)", () => {
  function serve() {
    const net = new FaultNetwork(clock, 6);
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    const replies: WorkerFetchReply[] = [];
    const server = new WorkerFetchServer(
      { postMessage: (reply: WorkerFetchReply) => void replies.push(reply) },
      () => new FetchProvider({ transport: net.transport }),
      undefined,
      () => scheduler,
    );
    let id = 1;
    const get = (path: string) =>
      server.serve({ fetch: id++, url: `${ORIGIN}${path}`, kind: "content" });
    return { net, scheduler, replies, get };
  }

  /** A gzip body that states `stated` bytes and decodes to 4 times that. */
  const gzip = (stated: number, bodyMs: number) => ({
    ttfbMs: 80,
    bodyMs,
    size: stated * 4,
    chunks: Math.max(4, Math.round(bodyMs / 250)),
    headers: {
      "Content-Length": String(stated),
      "Content-Encoding": "gzip",
    },
  });

  it("measures the rate in bytes as sent", async () => {
    const { net, scheduler, get } = serve();
    net.rule("/z", gzip(256 * KB, 1000));
    for (let i = 0; i < 8; i++) {
      get(`/z${i}`);
      await clock.advance(1200);
    }
    // 256 KB as sent in 1 s, though 1 MB decoded.
    expect(scheduler.stats(ORIGIN)!.health.rateP10).toBeCloseTo(256 * KB, -3);
  });

  it("measures no rate for a body of no stated length", () => {
    const health = new OriginHealth();
    feed(health, 20, { ttfbMs: 80, transferMs: 1000, bytes: 0 });
    expect(health.stats(ORIGIN)!.rateP10).toBeUndefined();
  });

  it("loads a large compressed body on a slow link", async () => {
    const { net, replies, get } = serve();
    net.rule("/z", gzip(256 * KB, 1000));
    for (let i = 0; i < 8; i++) {
      get(`/z${i}`);
      await clock.advance(1200);
    }
    replies.length = 0;
    // 4 MB as sent (16 MB decoded) at the same 256 KB/s: 16 s, chunks
    // every 250 ms. Nothing predicts its end, so nothing cuts it short.
    net.rule("/big", gzip(4 * MB, 16_000));
    get("/big");
    await clock.advance(17_000);
    expect(replies).toHaveLength(1);
    expect(replies[0]).not.toHaveProperty("error");
    expect((replies[0] as { status: number }).status).toBe(200);
  });
});

describe("aborted only when a request stops making progress (CS-1550 A)", () => {
  /** A page fetch server on the engine's scheduler, over a fault network. */
  function serve() {
    const net = new FaultNetwork(clock, 8);
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    const replies: WorkerFetchReply[] = [];
    const server = new WorkerFetchServer(
      { postMessage: (reply: WorkerFetchReply) => void replies.push(reply) },
      () => new FetchProvider({ transport: net.transport }),
      undefined,
      () => scheduler,
    );
    let id = 1;
    const get = (path: string) =>
      server.serve({ fetch: id++, url: `${ORIGIN}${path}`, kind: "content" });
    return { net, scheduler, replies, get };
  }

  /** 20 quick requests, so the origin's timers are derived (5 s and 5 s). */
  async function warm(
    net: FaultNetwork,
    get: (path: string) => void,
    replies: WorkerFetchReply[],
    scheduler: RequestScheduler,
  ) {
    net.rule("/warm", { ttfbMs: 80, bodyMs: 40, size: 64 * KB, chunks: 4 });
    for (let i = 0; i < 20; i++) {
      get(`/warm${i}`);
      await clock.advance(200);
    }
    replies.length = 0;
    expect(scheduler.policy(ORIGIN)).toMatchObject({
      ttfbMs: NET_DEFAULTS.ttfb.floorMs,
      stallMs: NET_DEFAULTS.stall.floorMs,
    });
  }

  const loaded = (reply: WorkerFetchReply | undefined) =>
    reply !== undefined && "status" in reply && reply.status === 200;
  const failure = (reply: WorkerFetchReply | undefined) =>
    (reply as { failure?: unknown } | undefined)?.failure;

  it("loads a slow but steady body: one byte a second for a minute", async () => {
    const { net, scheduler, replies, get } = serve();
    await warm(net, get, replies, scheduler);
    net.rule("/trickle", { ttfbMs: 80, size: 60, chunks: 60, bodyMs: 60_000 });
    get("/trickle");
    await clock.advance(59_000);
    expect(replies).toEqual([]);
    await clock.advance(1100);
    expect(loaded(replies[0])).toBe(true);
  });

  it("aborts a body that stops, at the stall time", async () => {
    const { net, scheduler, replies, get } = serve();
    await warm(net, get, replies, scheduler);
    // 4 chunks a second apart, then nothing after the second.
    net.rule("/stops", {
      ttfbMs: 80,
      size: 400,
      chunks: 4,
      bodyMs: 4000,
      stall: "mid-body",
      faultAfterChunk: 2,
    });
    get("/stops");
    // The second chunk lands at 80 + 2000 ms; the stall is 5 s from it.
    await clock.advance(80 + 2000 + 4999);
    expect(replies).toEqual([]);
    await clock.advance(1);
    expect(failure(replies[0])).toEqual({ kind: "timeout", phase: "stall" });
  });

  it("counts 24 bodies that stall together at the stall time each had", async () => {
    const { net, scheduler, replies, get } = serve();
    await warm(net, get, replies, scheduler);
    net.rule("/stops", {
      ttfbMs: 80,
      size: 400,
      chunks: 4,
      bodyMs: 4000,
      stall: "mid-body",
      faultAfterChunk: 2,
    });
    for (let i = 0; i < 24; i++) {
      get(`/stops${i}`);
    }
    await clock.advance(80 + 2000 + 5000);
    expect(replies.filter((r) => failure(r))).toHaveLength(24);
    // The warm gaps (20) and 24 stalls at the 5 s each had: the p95 is 5 s.
    expect(scheduler.stats(ORIGIN)!.health.gapP95).toBe(
      NET_DEFAULTS.stall.floorMs,
    );
  });

  it("aborts a body past the hard cap, however steady", async () => {
    const { net, scheduler, replies, get } = serve();
    await warm(net, get, replies, scheduler);
    // One byte a second for 200 s: never a stall, but past 180 s.
    net.rule("/forever", {
      ttfbMs: 80,
      size: 200,
      chunks: 200,
      bodyMs: 200_000,
    });
    get("/forever");
    await clock.advance(NET_DEFAULTS.hardCapMs - 1);
    expect(replies).toEqual([]);
    await clock.advance(1);
    expect(failure(replies[0])).toEqual({ kind: "timeout", phase: "deadline" });
  });

  it("loads one large body after a burst from a server that limits each request", async () => {
    const { net, scheduler, replies, get } = serve();
    // A server (or a CDN, or HTTP/1.1 at a high round-trip time) that gives
    // each request 256 KB/s however many are in flight. Three bursts of 24,
    // each body 1 MB in 4 s.
    for (let i = 0; i < 24; i++) {
      scheduler.tryAcquire(ORIGIN);
    }
    net.rule("/burst", {
      ttfbMs: 80,
      size: 1 * MB,
      chunks: 16,
      bodyMs: 4000,
    });
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 24; i++) {
        get(`/burst${round}-${i}`);
      }
      await clock.advance(4200);
    }
    expect(replies.filter(loaded)).toHaveLength(72);
    for (let i = 0; i < 24; i++) {
      scheduler.release(ORIGIN);
    }
    replies.length = 0;
    // Then one 3 MB refinement at 1 in flight, at the same 256 KB/s: 12 s.
    // A deadline from the burst's rates, scaled by requests in flight, came
    // out near 1.5 s here (the review's N1); with stalls only it loads.
    expect(scheduler.tryAcquire(ORIGIN)).toBe(true);
    net.rule("/refine", {
      ttfbMs: 80,
      size: 3 * MB,
      chunks: 48,
      bodyMs: 12_000,
    });
    get("/refine");
    await clock.advance(12_200);
    expect(replies).toHaveLength(1);
    expect(loaded(replies[0])).toBe(true);
  });
});

describe("waiting out a pause (fix round 1)", () => {
  it("wakes the loop once, when the pause ends", async () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    const resume = vi.fn();
    scheduler.onResume = resume;
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 3000,
    });
    expect(scheduler.anyPaused).toBe(true);
    await clock.advance(2999);
    expect(resume).not.toHaveBeenCalled();
    await clock.advance(1);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(scheduler.anyPaused).toBe(false);
  });

  it("moves the wake when the pause grows", async () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    const resume = vi.fn();
    scheduler.onResume = resume;
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 503,
      retryAfterMs: 1000,
    });
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 503,
      retryAfterMs: 5000,
    });
    await clock.advance(1000);
    expect(resume).not.toHaveBeenCalled();
    await clock.advance(4000);
    expect(resume).toHaveBeenCalledTimes(1);
  });

  it("leaves no timer once disposed", () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 1000,
    });
    expect(clock.pending).toBe(1);
    scheduler.dispose();
    expect(clock.pending).toBe(0);
  });

  /** The part of a tileset `request` reads, with `wanted` tiles on ORIGIN. */
  function fakeTileset(scheduler: RequestScheduler, wanted: number) {
    const tiles = Array.from(
      { length: wanted },
      () => ({ state: "unloaded", contentOrigin: ORIGIN }) as unknown as Tile,
    );
    return {
      engine: { requests: scheduler, tilesets: [] },
      state: {
        wanted: new Map(tiles.map((t) => [t, 0])),
        wantedPaused: 0,
        loading: new Map(),
        ready: [],
        externals: [],
        policy: {},
        inFlight: 0,
        destroyed: false,
        headers: undefined,
        source: undefined,
      },
      warnings: new Set<string>(),
      useOrigin: () => {},
    } as unknown as TilesetLoad;
  }

  it("counts the wanted tiles that wait on a pause, and warns once", () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 1000,
    });
    const tileset = fakeTileset(scheduler, 3);
    request(tileset, new Map(), new Map());
    expect(tileset.state.wantedPaused).toBe(3);
    expect([...tileset.warnings]).toEqual([PAUSED_WARNING]);
    expect(PAUSED_WARNING).not.toMatch(/https?:/);
  });

  it("counts none once the pause is over, and drops its warning", async () => {
    const scheduler = new RequestScheduler();
    scheduler.register(ORIGIN);
    scheduler.failure(ORIGIN, {
      kind: "http",
      status: 429,
      retryAfterMs: 1000,
    });
    const tileset = fakeTileset(scheduler, 3);
    request(tileset, new Map(), new Map());
    await clock.advance(1000);
    request(tileset, new Map(), new Map());
    expect(tileset.state.wantedPaused).toBe(0);
    expect(tileset.warnings.has(PAUSED_WARNING)).toBe(false);
  });

  /** A tileset's `needsFrames` over only the state it reads. */
  function needsFrames(wanted: number, paused: number): boolean {
    const tileset = Object.create(Tileset3D.prototype) as Tileset3D;
    Object.assign(tileset, {
      state: {
        queries: [],
        ready: [],
        externals: [],
        wanted: new Map(Array.from({ length: wanted }, (_, i) => [i, 0])),
        wantedPaused: paused,
        frame: 100,
        lastChange: 0,
        casterWake: false,
        policy: {
          memoryAdjustedScreenSpaceError: 16,
          maximumScreenSpaceError: 16,
        },
        selectedThresholds: [],
      },
      imagery: undefined,
      imageryPending: false,
    });
    return tileset.needsFrames;
  }

  it("doesn't keep the loop ticking for tiles that only wait on a pause", () => {
    expect(needsFrames(3, 3)).toBe(false);
    expect(needsFrames(3, 2)).toBe(true);
    expect(needsFrames(3, 0)).toBe(true);
  });

  it("is woken by the engine's scheduler when the pause ends", async () => {
    const engine = await fakeEngine();
    const wake = vi.spyOn(engine, "wake");
    expect(engine.requests.onResume).toBeTypeOf("function");
    engine.requests.onResume!();
    expect(wake).toHaveBeenCalled();
  });
});
