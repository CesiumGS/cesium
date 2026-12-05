// The quarantine (CS-1478): test files that are load-sensitive and not yet
// fixed. `npm test` leaves them out, so they don't gate a merge; they run
// on their own (`TEST_QUARANTINE=only npx vitest run`) and in the nightly
// stress lane (scripts/stressLane.mjs), which runs the whole suite with
// them in. AGENTS.md's "Quarantine" section lists the same files, and
// test/quarantine.test.ts checks that the two agree.
//
// A file leaves when it is fixed to AGENTS.md's hermetic-tests rule
// ("Testing cadence") and passes the stress lane; one that reads live data
// on purpose stays. Plain data:
// the Vitest config and the stress lane read it.

/** One quarantined test file. */
export interface Quarantined {
  /** The file, from the repository root. */
  readonly file: string;
  /** What makes it load-sensitive. */
  readonly why: string;
  /** The work item that fixes it, or, for a file kept here on purpose, the item that put it here. */
  readonly item: string;
}

export const QUARANTINE: readonly Quarantined[] = [
  {
    file: "test/dynoWorkBudget.test.ts",
    why: "times reads of the live repository by the wall clock (CS-704's budgets)",
    item: "CS-1488",
  },
  {
    file: "test/dynoWorkLive.test.ts",
    why: "compares the board with hitld over the live tracker, which moves while the suite runs; kept on purpose, so the stress lane checks real data",
    item: "CS-1478",
  },
  {
    file: "test/packedSet.test.ts",
    why: "a set's replacement fails under load and passes alone (trains EE and FF)",
    item: "CS-1588",
  },
  {
    file: "test/usdSubsetComposition.test.ts",
    why: "the hostile inputs' time ceiling fails under load and passes alone (trains EE and FF)",
    item: "CS-1589",
  },
  {
    file: "test/release.test.ts",
    why: "three different release-record tests failed under load and passed alone (trains DD and EE, and CS-413's run)",
    item: "CS-1506",
  },
  {
    file: "test/curvilinearRoutes.test.ts",
    why: "settle() waits three fixed 5 ms ticks for route pipelines that compile on real promises, so under load the draws aren't routed yet (trains II and JJ)",
    item: "CS-1203",
  },
  {
    file: "test/bulk.test.ts",
    why: "its abort-after-10-steps test busy-waits on the wall clock and fails under load",
    item: "CS-1570",
  },
  {
    file: "test/sourceSeam.test.ts",
    why: "heap and array-buffer bounds (T1) and a 1 s wall-clock ceiling, in a 5,000-line file",
    item: "CS-1491",
  },
  {
    file: "test/trustBoundary.test.ts",
    why: "a heap and array-buffer bound (I2) that other work in the worker moves",
    item: "CS-1491",
  },
  {
    file: "test/measure.test.ts",
    why: "the Moon visibility test and a 100 ms wall-clock ceiling fail under load",
    item: "CS-1509",
  },
  {
    file: "test/casterLoop.test.ts",
    why: "the continuous-mode and full-cache flight tests wait on real wall-clock limits (the file's own limits are 30 s to 300 s)",
    item: "CS-1515",
  },
  {
    file: "test/geometryBrep.test.ts",
    why: "checks b-rep queries against dense tessellations (a long computation, in HEAVY) and times out under load",
    item: "CS-1614",
  },
  {
    file: "test/viewOnBody.test.ts",
    why: "failed under load on 2026-11-29 and passed alone",
    item: "CS-1614",
  },
  {
    file: "test/identity.test.ts",
    why: "bounds heap growth with process.memoryUsage, which other work in the worker moves (30 s limit)",
    item: "CS-1491",
  },
  {
    file: "test/terrainRefit.test.ts",
    why: "asserts a hostile input finishes within 200 ms of wall-clock time",
    item: "CS-1614",
  },
  {
    file: "test/dynoWorkAgents.test.ts",
    why: "a real 200 ms cache age: two reads must land inside it, and a loaded machine outlasts it",
    item: "CS-1614",
  },
  {
    file: "test/dynoRunLock.test.ts",
    why: "waits a fixed 150 ms for a polling lock's wait notice, and times real processes by the wall clock",
    item: "CS-1614",
  },
  {
    file: "test/routeTableCost.test.ts",
    why: "two lattices of one degree sharing the route's modules and pipelines fails under load and passes alone, in train LLLL and CS-737's full run",
    item: "CS-1785",
  },
  {
    file: "test/loadFrameData.test.ts",
    why: "loads the four files, and the span matches the packs fails under load and passes alone, in train VVVV",
    item: "CS-1859",
  },
  {
    file: "test/gridSource.test.ts",
    why: "refuses PROJ's own proj_capi.mjs from a provider when it isn't its pin: the expected rejection escaped as an unhandled rejection under load in train GGGGG and passes alone",
    item: "CS-1902",
  },
  {
    file: "test/engineLoads.test.ts",
    why: "stars: canceled: its warn spy catches ModelResource garbage-collected warnings in the shared unit worker under load and passes alone",
    item: "CS-1903",
  },
];

/** The quarantined files, from the repository root. */
export const QUARANTINED_FILES: readonly string[] = QUARANTINE.map(
  (q) => q.file,
);

/**
 * Which files a Vitest run takes, by `TEST_QUARANTINE`: unset, the suite
 * without the quarantine (what gates a merge); `only`, the quarantine
 * alone; `with`, the whole suite (the stress lane's).
 */
export function quarantineMode(
  value: string | undefined,
): "without" | "only" | "with" {
  if (value === undefined || value === "" || value === "0") {
    return "without";
  }
  if (value === "only" || value === "with") {
    return value;
  }
  throw new Error(
    `TEST_QUARANTINE is "${value}": use "only" (the quarantine alone) or "with" (the whole suite), or leave it unset`,
  );
}
