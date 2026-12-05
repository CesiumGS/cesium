/**
 * What the pick scenario asks of a view, and what it makes of the answers
 * (CS-1922; docs/design/pick-query-service.md, "The measurement"). Pure:
 * the page (suite.ts `measurePicks`) runs the picks, this module says where
 * they land and turns their times into the run's metrics.
 *
 * Three sequences, each its own samples:
 * - `idle`: single picks on a view that isn't rendering, so each pick asks
 *   for a tick of its own;
 * - `rendering`: single picks while the view renders every tick, so each
 *   rides along with a tick that draws;
 * - `hover`: a sequence of picks along a path, one at a time as a picker
 *   would ask while a pointer moves, on a view that renders every tick.
 *
 * `pickMs` is a pick's time from its request to its answer.
 */

/** How many picks each sequence makes (a scenario's `picks`). */
export interface PickPlan {
  idle: number;
  rendering: number;
  hover: number;
}

/** The sequences, in the order they run. */
export const PICK_SEQUENCES = ["idle", "rendering", "hover"] as const;
export type PickSequence = (typeof PICK_SEQUENCES)[number];

/** A point in CSS pixels from the canvas's top-left. */
export type PickPoint = readonly [x: number, y: number];

/** A seeded generator of numbers in [0, 1) (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `count` points in the middle 60 percent of a `width` × `height` view
 * (where the orbit's target is), the same for every run of the same size.
 */
export function pickPoints(
  count: number,
  width: number,
  height: number,
  seed = 1,
): PickPoint[] {
  const rand = seeded(seed);
  return Array.from({ length: count }, () => [
    Math.round(width * (0.2 + 0.6 * rand())),
    Math.round(height * (0.2 + 0.6 * rand())),
  ]);
}

/**
 * A pointer's path across the middle of the view: `count` points from the
 * left of the middle band to its right, with a seeded wobble of up to one
 * twentieth of the height, as a hand moves.
 */
export function hoverPoints(
  count: number,
  width: number,
  height: number,
  seed = 2,
): PickPoint[] {
  const rand = seeded(seed);
  return Array.from({ length: count }, (_, i) => [
    Math.round(width * (0.2 + (0.6 * i) / Math.max(1, count - 1))),
    Math.round(height * (0.5 + 0.1 * Math.sin(i / 7) + 0.05 * (rand() - 0.5))),
  ]);
}

/**
 * The value at fraction `q` of `values`, by the rank the suite's other
 * percentiles use (suite.ts `quantile`: the sorted value at `floor(n × q)`,
 * no interpolation), or undefined for none.
 */
export function percentile(
  values: readonly number[],
  q: number,
): number | undefined {
  if (values.length === 0) {
    return undefined;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}

/** One pick's outcome: its time, and whether it found anything. */
export interface PickSample {
  ms: number;
  hit: boolean;
}

/** What the pick scenario adds to a run's metrics. */
export interface PickMetrics {
  /** Over every sequence's picks: p50 and p95 of the time to an answer, ms. */
  pickMs: number;
  pickMsP95: number;
  /** How many picks were made, and how many found something. */
  picks: number;
  pickHits: number;
  /** Each sequence's p50 and p95, by `pickMs.<sequence>` and `pickMsP95.<sequence>`. */
  dev: Record<string, number>;
}

/**
 * The run's metrics from each sequence's samples. Undefined when no pick
 * ran. A run whose picks found nothing measured an empty view, which the
 * caller must refuse (`pickHits` is 0).
 */
export function pickMetrics(
  samples: Partial<Record<PickSequence, readonly PickSample[]>>,
): PickMetrics | undefined {
  const all: PickSample[] = [];
  const dev: Record<string, number> = {};
  for (const sequence of PICK_SEQUENCES) {
    const own = samples[sequence] ?? [];
    all.push(...own);
    const times = own.map((s) => s.ms);
    const p50 = percentile(times, 0.5);
    const p95 = percentile(times, 0.95);
    if (p50 !== undefined && p95 !== undefined) {
      dev[`pickMs.${sequence}`] = p50;
      dev[`pickMsP95.${sequence}`] = p95;
    }
  }
  const times = all.map((s) => s.ms);
  const p50 = percentile(times, 0.5);
  const p95 = percentile(times, 0.95);
  if (p50 === undefined || p95 === undefined) {
    return undefined;
  }
  return {
    pickMs: p50,
    pickMsP95: p95,
    picks: all.length,
    pickHits: all.filter((s) => s.hit).length,
    dev,
  };
}
