/**
 * What the engine learns about each origin it requests from (CS-146;
 * docs/superpowers/plans/2026-11-13-streaming-robustness.md, section 6):
 * latency, chunk-gap and body-rate samples, the `NetPolicy` derived from
 * them, a retry bucket, and a `Retry-After` pause. `RequestScheduler` owns
 * one and applies what it says to the request window.
 *
 * **Only stalls abort** (the owner's CS-1550 A). The timers are the time to
 * first byte (4 times its p95, backed off after a timeout), the stall (4
 * times the p95 of the longest gap between chunks) and one hard cap per
 * request. No deadline is predicted from a body rate: rates are kept for the
 * scheduler's window (CS-1520) and the diagnostics, and abort nothing.
 *
 * **Lifetimes (CS-1049).** One instance per engine (the scheduler's), keyed
 * by the origin string: no table is keyed by a View or a World, and nothing
 * lives at module level. An origin's health outlives its tilesets (a reload
 * must not get past a `Retry-After`), so it is kept after the last user
 * leaves, up to `MAX_IDLE_ORIGINS` such origins, the longest idle forgotten
 * first.
 *
 * **Times.** `now` is `performance.now()` (ms), the scheduler's own clock.
 *
 * **Never a URL or a header value.** Nothing here sees one: a sample is
 * numbers, a failure is `FetchFailure`, and `stats` is counters.
 */

import { DEFAULT_NET_POLICY, type NetPolicy } from "../io/fetchBytes.ts";
import type { FetchFailure, TimeoutPhase } from "../io/fetchFailure.ts";

/** One value derived from the time to first byte: 4 times its p95. */
export interface DerivedTimeout {
  readonly floorMs: number;
  readonly capMs: number;
}

/**
 * The constants, one object (the plan's section 3), replaceable per engine.
 * The floors protect a CDN's cold-cache misses, which can take seconds while
 * the p95 reads tens of milliseconds; they were checked against the
 * recorded throttled profile (20 Mbit/s, 80 ms: `test/originHealth.test.ts`).
 */
export interface NetDefaults {
  /** Samples kept per origin: the last 64 successful requests. */
  readonly sampleCount: number;
  /** Samples needed before the derived policy replaces the default. */
  readonly minSamples: number;
  /** A time to first byte under this is a cache hit and measures nothing. */
  readonly cacheHitMs: number;
  /** Bodies under this measure no rate. */
  readonly minRateBytes: number;
  /** A body that took under this arrived in one burst: no rate either. */
  readonly minRateMs: number;
  /** The multiple of the p95 time to first byte, and of the p95 chunk gap. */
  readonly ttfbMultiple: number;
  readonly ttfb: DerivedTimeout;
  /**
   * The longest a request waits for its headers while the origin answers
   * others (`NetPolicy.ttfbLimitMs`): a deep queue on a saturated shared
   * link makes the headers wait for what is ahead, and the samples of
   * finished requests can't see it (only the quick ones have finished).
   */
  readonly ttfbLimitMs: number;
  /**
   * The largest factor a time-to-first-byte timeout backs the origin's
   * header timer off by (doubling on each, as TCP's RTO does), never past
   * its cap.
   */
  readonly maxTtfbBackoff: number;
  /** 4 times the p95 of the longest gap between chunks, within these. */
  readonly stall: DerivedTimeout;
  /** The most any request may take, start to last byte: a last resort. */
  readonly hardCapMs: number;
  /** The retry bucket (the AWS SDK's shape, with the SRE book's 10%). */
  readonly bucket: {
    readonly capacity: number;
    readonly retryCost: number;
    readonly successGain: number;
    readonly refillPerSecond: number;
  };
  /** The longest `Retry-After` honored as a pause, ms. */
  readonly maxPauseMs: number;
}

/** The engine's defaults (see `NetDefaults`). */
export const NET_DEFAULTS: NetDefaults = Object.freeze({
  sampleCount: 64,
  minSamples: 8,
  cacheHitMs: 5,
  minRateBytes: 16 * 1024,
  minRateMs: 10,
  ttfbMultiple: 4,
  ttfb: Object.freeze({ floorMs: 5000, capMs: 30_000 }),
  ttfbLimitMs: 60_000,
  maxTtfbBackoff: 16,
  stall: Object.freeze({ floorMs: 5000, capMs: 20_000 }),
  hardCapMs: 180_000,
  bucket: Object.freeze({
    capacity: 300,
    retryCost: 10,
    successGain: 1,
    refillPerSecond: 1,
  }),
  maxPauseMs: 60_000,
});

/** What a finished request reports. */
export interface HealthSample {
  /** From the request to its response headers, ms. */
  readonly ttfbMs: number;
  /** From the headers to the last byte, ms. */
  readonly transferMs: number;
  /**
   * The body's size as sent, the stated `Content-Length` (the encoded size
   * under gzip or brotli); 0 when unstated, which measures no rate.
   */
  readonly bytes: number;
  /**
   * The longest gap between the headers and the body's chunks, ms, for a
   * streamed body: what the stall timer is learned from.
   */
  readonly maxGapMs?: number;
}

/** Failures counted by class, since the origin was first seen. */
export interface FailureCounts {
  network: number;
  timeout: number;
  /** 4xx other than 401, 403 and 429. */
  http4xx: number;
  /** 429. */
  throttled: number;
  /** 5xx, 503 included. */
  http5xx: number;
  decode: number;
  /** 401 and 403. */
  auth: number;
}

/** One origin's health, for diagnostics. */
export interface OriginHealthStats {
  /** Time-to-first-byte samples kept (at most 64). */
  samples: number;
  /** Time to first byte, ms, when it has samples. */
  ttfbP50?: number;
  ttfbP95?: number;
  /** The longest gap between chunks, its p95, ms, when it has samples. */
  gapP95?: number;
  /**
   * Body rates of single requests, bytes as sent per second, when it has
   * samples: for the scheduler's window (CS-1520), never a timer.
   */
  rateP10?: number;
  rateP50?: number;
  /** The policy the next request takes. */
  policy: NetPolicy;
  timeouts: Record<TimeoutPhase, number>;
  failures: FailureCounts;
  retries: number;
  retriesSucceeded: number;
  /** Tokens in the retry bucket now. */
  retryBucket: number;
  /** ms of a `Retry-After` pause left, 0 when none. */
  pausedMs: number;
  /** A congestion signal since the last success (`RequestScheduler`). */
  failing: boolean;
}

/** What a failure means for the window. */
export interface FailureEffect {
  /** A 429, a 503 or a timeout: the origin is overloaded or slow. */
  readonly congested: boolean;
}

/** Idle origins (no user) whose health is kept. */
export const MAX_IDLE_ORIGINS = 64;

interface State {
  ttfb: number[];
  /** The longest gap between chunks of each streamed body, ms. */
  gaps: number[];
  /** Body rates of single requests, bytes as sent per second. */
  rates: number[];
  /** The factor timeouts have backed the header timer off by: 1, 2, 4… */
  ttfbBackoff: number;
  tokens: number;
  tokensAt: number;
  pausedUntil: number;
  failing: boolean;
  timeouts: Record<TimeoutPhase, number>;
  failures: FailureCounts;
  retries: number;
  retriesSucceeded: number;
  /** When it last delivered a response (any status), or -Infinity. */
  activeAt: number;
  /** Users of the origin now (tilesets, imagery); 0 once idle. */
  users: number;
  /** When it was last used, for forgetting the longest idle. */
  touched: number;
}

export class OriginHealth {
  private readonly origins = new Map<string, State>();

  constructor(
    private readonly now: () => number = () => performance.now(),
    private readonly constants: NetDefaults = NET_DEFAULTS,
  ) {}

  /** How many origins are kept (users or not). */
  get size(): number {
    return this.origins.size;
  }

  /** A user (a tileset) starts using `origin`. */
  use(origin: string): void {
    const state = this.state(origin);
    state.users++;
  }

  /**
   * A user is done with `origin`. Its health stays, bounded: past
   * `MAX_IDLE_ORIGINS` idle origins the longest idle goes.
   */
  release(origin: string): void {
    const state = this.origins.get(origin);
    if (!state) {
      return;
    }
    state.users = Math.max(0, state.users - 1);
    state.touched = this.now();
    this.forgetIdle();
  }

  /**
   * What the next request to `origin` may take: the engine's default until
   * the origin has 8 samples of each, then 4 times the p95 time to first
   * byte for the headers and 4 times the p95 longest gap between chunks for
   * the stall, each within its floor and cap, and the hard cap. After a
   * time-to-first-byte timeout the header timer is backed off
   * (`maxTtfbBackoff`), up to its cap, until successes come back fast. No
   * rate enters it: a body is cut off only when it stops.
   */
  policy(origin: string): NetPolicy {
    const state = this.origins.get(origin);
    if (!state) {
      return DEFAULT_NET_POLICY;
    }
    const c = this.constants;
    const derived = (samples: number[], t: DerivedTimeout) =>
      clamp(c.ttfbMultiple * percentile(samples, 0.95), t.floorMs, t.capMs);
    let ttfbMs = DEFAULT_NET_POLICY.ttfbMs;
    let stallMs = DEFAULT_NET_POLICY.stallMs;
    if (state.ttfb.length >= c.minSamples) {
      ttfbMs = derived(state.ttfb, c.ttfb);
    }
    if (state.gaps.length >= c.minSamples) {
      stallMs = derived(state.gaps, c.stall);
    }
    if (state.ttfbBackoff > 1) {
      ttfbMs = Math.max(
        ttfbMs,
        Math.min(c.ttfb.capMs, ttfbMs * state.ttfbBackoff),
      );
    }
    if (
      ttfbMs === DEFAULT_NET_POLICY.ttfbMs &&
      stallMs === DEFAULT_NET_POLICY.stallMs &&
      c.ttfbLimitMs === DEFAULT_NET_POLICY.ttfbLimitMs &&
      c.hardCapMs === DEFAULT_NET_POLICY.hardCapMs
    ) {
      return DEFAULT_NET_POLICY;
    }
    return {
      ttfbMs,
      ttfbLimitMs: c.ttfbLimitMs,
      stallMs,
      hardCapMs: c.hardCapMs,
    };
  }

  /** The header timer before any backoff: what a fast success is judged by. */
  private baseTtfbMs(state: State): number {
    const c = this.constants;
    return state.ttfb.length >= c.minSamples
      ? clamp(
          c.ttfbMultiple * percentile(state.ttfb, 0.95),
          c.ttfb.floorMs,
          c.ttfb.capMs,
        )
      : DEFAULT_NET_POLICY.ttfbMs;
  }

  /**
   * A request finished: feeds the latency, gap and rate samples and, for a
   * first attempt, the retry bucket. `retry` marks a retry's success: it is
   * counted, and earns no token (retries must not fund themselves). A
   * success also ends a congestion hold (`stats.failing`), and a fast one
   * (headers in under half the unbacked timer) halves a timeout's backoff;
   * a slow one keeps it, since the backoff is what let it through.
   */
  record(
    origin: string,
    sample: HealthSample,
    options: { retry?: boolean } = {},
  ): void {
    const state = this.state(origin);
    const c = this.constants;
    state.failing = false;
    state.activeAt = this.now();
    if (state.ttfbBackoff > 1 && sample.ttfbMs * 2 <= this.baseTtfbMs(state)) {
      state.ttfbBackoff = Math.max(1, state.ttfbBackoff / 2);
    }
    if (sample.ttfbMs >= c.cacheHitMs) {
      push(state.ttfb, sample.ttfbMs, c.sampleCount);
      if (sample.maxGapMs !== undefined) {
        push(state.gaps, sample.maxGapMs, c.sampleCount);
      }
      if (sample.bytes >= c.minRateBytes && sample.transferMs >= c.minRateMs) {
        push(
          state.rates,
          (sample.bytes * 1000) / sample.transferMs,
          c.sampleCount,
        );
      }
    }
    if (options.retry) {
      state.retriesSucceeded++;
    } else {
      this.refill(state);
      state.tokens = Math.min(
        c.bucket.capacity,
        state.tokens + c.bucket.successGain,
      );
    }
  }

  /**
   * An attempt failed: counted by class; a time-to-first-byte timeout backs
   * the header timer off and counts its wait (`waitedMs`) as a sample; a
   * stall counts the stall time as a gap sample; and a `Retry-After` on a
   * 429 or a 503 pauses the origin (never longer than 60 s: a longer one is
   * the tile's cool-down, not the origin's pause). Says whether it was a
   * congestion signal, which the scheduler answers by narrowing the window.
   * A 404, a 500 and the like say nothing about load.
   */
  failure(
    origin: string,
    failure: FetchFailure,
    options: { waitedMs?: number; stallMs?: number } = {},
  ): FailureEffect {
    const state = this.state(origin);
    const counts = state.failures;
    const status = failure.status;
    if (failure.kind === "http" || failure.kind === "decode") {
      state.activeAt = this.now(); // the origin answered, with an error
    }
    let congested = false;
    switch (failure.kind) {
      case "network":
        counts.network++;
        break;
      case "timeout":
        counts.timeout++;
        if (failure.phase) {
          state.timeouts[failure.phase]++;
        }
        if (failure.phase === "ttfb") {
          // The headers took at least this long: a censored sample, so the
          // p95 can grow past a timer that cut every slow answer off; and
          // the timer backs off until answers come back fast, so an origin
          // whose misses take longer than its hits doesn't time out forever.
          const waited = options.waitedMs ?? this.policy(origin).ttfbMs;
          push(state.ttfb, waited, this.constants.sampleCount);
          state.ttfbBackoff = Math.min(
            this.constants.maxTtfbBackoff,
            state.ttfbBackoff * 2,
          );
        } else if (failure.phase === "stall") {
          // The gap was at least the stall time this request had (sent with
          // the failure, not the origin's now: requests that stalled
          // together each waited their own): a censored gap sample, so a
          // body that pauses longer than its peers can lift the p95.
          push(
            state.gaps,
            options.stallMs ?? this.policy(origin).stallMs,
            this.constants.sampleCount,
          );
        }
        congested = true;
        break;
      case "decode":
        counts.decode++;
        break;
      case "http":
        if (status === 401 || status === 403) {
          counts.auth++;
        } else if (status === 429) {
          counts.throttled++;
          congested = true;
        } else if (status !== undefined && status >= 500) {
          counts.http5xx++;
          congested = status === 503;
        } else {
          counts.http4xx++;
        }
        break;
    }
    if (
      failure.kind === "http" &&
      (status === 429 || status === 503) &&
      failure.retryAfterMs !== undefined
    ) {
      const until =
        this.now() + Math.min(failure.retryAfterMs, this.constants.maxPauseMs);
      state.pausedUntil = Math.max(state.pausedUntil, until);
    }
    if (congested) {
      state.failing = true;
    }
    return { congested };
  }

  /**
   * Spends a retry token: false when the bucket is empty. `free` is a retry
   * that waits out a `Retry-After` (the server asked for it) or one the tab
   * caused: it costs nothing and is always granted. The first attempt of a
   * tile never asks.
   */
  tryRetry(origin: string, options: { free?: boolean } = {}): boolean {
    const state = this.state(origin);
    state.retries++;
    if (options.free) {
      return true;
    }
    this.refill(state);
    const cost = this.constants.bucket.retryCost;
    if (state.tokens < cost) {
      state.retries--;
      return false;
    }
    state.tokens -= cost;
    return true;
  }

  /** `performance.now()` before which no request goes out, or 0. */
  pausedUntil(origin: string): number {
    const state = this.origins.get(origin);
    return state && state.pausedUntil > this.now() ? state.pausedUntil : 0;
  }

  /**
   * When `origin` last delivered a response, any status (`performance.now()`),
   * or `-Infinity`: a request waiting for its headers isn't stuck while this
   * is recent (`FetchOptions.originActiveAt`).
   */
  activeAt(origin: string): number {
    return this.origins.get(origin)?.activeAt ?? -Infinity;
  }

  /** Whether `origin` is in a congestion hold (a signal, no success since). */
  failing(origin: string): boolean {
    return this.origins.get(origin)?.failing ?? false;
  }

  stats(origin: string): OriginHealthStats | undefined {
    const state = this.origins.get(origin);
    if (!state) {
      return undefined;
    }
    this.refill(state);
    const now = this.now();
    return {
      samples: state.ttfb.length,
      ...(state.ttfb.length > 0
        ? {
            ttfbP50: percentile(state.ttfb, 0.5),
            ttfbP95: percentile(state.ttfb, 0.95),
          }
        : {}),
      ...(state.gaps.length > 0
        ? { gapP95: percentile(state.gaps, 0.95) }
        : {}),
      ...(state.rates.length > 0
        ? {
            rateP10: percentile(state.rates, 0.1),
            rateP50: percentile(state.rates, 0.5),
          }
        : {}),
      policy: this.policy(origin),
      timeouts: { ...state.timeouts },
      failures: { ...state.failures },
      retries: state.retries,
      retriesSucceeded: state.retriesSucceeded,
      retryBucket: Math.floor(state.tokens),
      pausedMs: Math.max(0, state.pausedUntil - now),
      failing: state.failing,
    };
  }

  private state(origin: string): State {
    let state = this.origins.get(origin);
    if (!state) {
      const now = this.now();
      state = {
        ttfb: [],
        gaps: [],
        rates: [],
        ttfbBackoff: 1,
        tokens: this.constants.bucket.capacity,
        tokensAt: now,
        pausedUntil: 0,
        failing: false,
        timeouts: { ttfb: 0, stall: 0, deadline: 0 },
        failures: {
          network: 0,
          timeout: 0,
          http4xx: 0,
          throttled: 0,
          http5xx: 0,
          decode: 0,
          auth: 0,
        },
        retries: 0,
        retriesSucceeded: 0,
        activeAt: -Infinity,
        users: 0,
        touched: now,
      };
      this.origins.set(origin, state);
      // An origin no tileset registered (a one-off load's) is idle from the
      // start: the bound applies to it too.
      this.forgetIdle(state);
    }
    state.touched = this.now();
    return state;
  }

  /** Adds what refilled since the last look (1 token a second, to 300). */
  private refill(state: State): void {
    const now = this.now();
    const bucket = this.constants.bucket;
    const earned = ((now - state.tokensAt) / 1000) * bucket.refillPerSecond;
    if (earned > 0) {
      state.tokens = Math.min(bucket.capacity, state.tokens + earned);
      state.tokensAt = now;
    }
  }

  /**
   * Past `MAX_IDLE_ORIGINS` idle origins, forgets the longest idle: never
   * `keep`, and never one still paused (its `Retry-After` must hold).
   */
  private forgetIdle(keep?: State): void {
    const now = this.now();
    let idle = 0;
    for (const state of this.origins.values()) {
      if (state.users === 0) {
        idle++;
      }
    }
    while (idle > MAX_IDLE_ORIGINS) {
      let oldest: string | undefined;
      let oldestAt = Infinity;
      for (const [origin, state] of this.origins) {
        if (
          state !== keep &&
          state.users === 0 &&
          state.pausedUntil <= now &&
          state.touched < oldestAt
        ) {
          oldest = origin;
          oldestAt = state.touched;
        }
      }
      if (oldest === undefined) {
        return;
      }
      this.origins.delete(oldest);
      idle--;
    }
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function push(ring: number[], value: number, limit: number): void {
  ring.push(value);
  if (ring.length > limit) {
    ring.shift();
  }
}

/** The nearest-rank percentile `p` (0 to 1) of `values`. */
function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1]!;
}
