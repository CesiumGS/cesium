// What each suite costs, for `dyno capabilities` (CS-1748): its estimated
// duration and its cost to the machine (machine time, exclusivity, whether it
// needs quiet). A program that plans measurements reads it to choose what to
// ask for and when.
//
// The estimate is read from the measurements on record (the store's
// `measurements/*.json`, commands/measure.mjs): for a suite, the median of the
// running time (`duration_s`, from the start under the run lock to the end)
// of its latest finished measurements. Nothing else is guessed: a suite with
// none on record says "unknown", never a figure from a default. The running
// time leaves out the waits before it (for a quiet machine, a queue or the run
// lock), which depend on the machine and its other work, so the estimate is
// what the measurement itself takes once it starts. How long it takes
// varies a lot with its arguments (the scenes, the tier, the engines): the
// shortest and longest on record say how much.
import { KINDS, TAKES_RUN_LOCK, listMeasurements, storeDirectory } from "./commands/measure.mjs";

/** How many of a suite's latest finished measurements the estimate reads. */
export const ESTIMATE_FROM = 20;

/** The suites that draw: the caller takes the `gpu` lock for them (dyno skill). */
const USES_GPU = new Set(["suite", "images", "coldstart", "lab"]);

const median = (sorted) => {
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

/**
 * The estimate for each measurement kind, in the order of `KINDS`:
 * { id, command, estimated_duration_s, cost, basis }. `estimated_duration_s`
 * and `cost.machine_time_s` are whole seconds, or "unknown" when no finished
 * measurement of the kind is on record; `basis` says what they come from
 * (null when "unknown").
 */
export function suiteEstimates({ env = process.env, fake = false } = {}) {
  const done = listMeasurements(storeDirectory({ env, fake })).filter(
    (m) =>
      m.state === "done" &&
      m.completion &&
      Number.isFinite(m.completion.duration_s) &&
      m.completion.duration_s > 0,
  );
  return Object.entries(KINDS).map(([id, words]) => {
    const latest = done.filter((m) => m.kind === id).slice(-ESTIMATE_FROM);
    const seconds = latest.map((m) => m.completion.duration_s).sort((a, b) => a - b);
    const known = seconds.length > 0;
    const estimate = known ? median(seconds) : "unknown";
    return {
      id,
      command: `dyno ${words.join(" ")}`,
      estimated_duration_s: estimate,
      cost: {
        machine_time_s: estimate,
        // Every measurement runs alone: one at a time per machine, and heavy
        // work (tests, builds) waits while it runs (dyno status says busy).
        exclusive: true,
        lock: TAKES_RUN_LOCK.has(id) ? "benchmark" : null,
        gpu: USES_GPU.has(id),
        // Each waits for a quiet machine before it starts.
        needs_quiet: true,
      },
      basis: known
        ? {
            from: "recorded measurements",
            measurements: seconds.length,
            shortest_s: seconds[0],
            longest_s: seconds[seconds.length - 1],
            latest: latest.at(-1).finished,
          }
        : null,
    };
  });
}
