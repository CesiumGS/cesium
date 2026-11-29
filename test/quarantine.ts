// The quarantine (CS-1478): test files that are load-sensitive and not yet
// fixed. `npm test` leaves them out, so they don't gate a merge; they run
// on their own (`TEST_QUARANTINE=only npx vitest run`) and in the nightly
// stress lane (scripts/stressLane.mjs), which runs the whole suite with
// them in. AGENTS.md's "Quarantine" section lists the same files, and
// test/quarantine.test.ts checks that the two agree.
//
// A file leaves when it is fixed (fake clocks and timers, fake transports,
// fixtures instead of the live repository, no wall-clock limits) and passes
// the stress lane; one that reads live data on purpose stays. Plain data:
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
