// The board's read budgets on this repository (CS-704's: under 3 s cold,
// under 1 s warm, the view's model under 500 ms), moved here from
// dynoWorkFlow.test.ts and dynoWorkChanges.test.ts (CS-1478). They time
// reads of the live repository by the wall clock, so they fail on a loaded
// machine and as the repository grows: quarantined (AGENTS.md, "Quarantine";
// test/quarantine.ts), so they run but don't gate a merge, until a Dyno
// measurement holds the budget instead.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { changesReader, flowReader } from "../scripts/workBoard.mjs";
import { changesOf } from "../bench/suite/workChanges.ts";
import { flowViewOf } from "../bench/suite/workFlow.ts";

const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();

describe("the flow view's read budget on this repository", () => {
  it("answers within the budget on this repository", async () => {
    const reader = flowReader(repoRoot);
    const t0 = performance.now();
    const a = await reader.read();
    expect(performance.now() - t0).toBeLessThan(3000);
    const t1 = performance.now();
    expect(await reader.read()).toBe(a);
    expect(performance.now() - t1).toBeLessThan(1000);
    const t2 = performance.now();
    flowViewOf(a);
    expect(performance.now() - t2).toBeLessThan(500);
  }, 30_000);
});

describe("the changes view's read budget on this repository", () => {
  it("answers within the budget on this repository, a week back", async () => {
    const reader = changesReader(repoRoot);
    const week = new Date(Date.now() - 7 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const t0 = performance.now();
    const a = await reader.read({ date: week });
    const cold = performance.now() - t0;
    expect(cold).toBeLessThan(3000);
    const t1 = performance.now();
    expect(await reader.read({ date: week })).toBe(a);
    expect(performance.now() - t1).toBeLessThan(1000);
    // The view's model reads it in well under the budget too.
    const t2 = performance.now();
    changesOf(a);
    expect(performance.now() - t2).toBeLessThan(500);
  }, 30_000);
});
