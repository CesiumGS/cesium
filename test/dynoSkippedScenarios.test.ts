// A catalog scene can skip a scenario with a reason (CS-1174): milk-truck-fleet
// skips the uncapped orbit, a run lists the skip, and nothing else changes.
// Nothing here measures.
import { describe, expect, it } from "vitest";
import { loadCatalog, splitSkipped } from "../bench/suite/manifest.mjs";
import { skippedSummary, summarizeRun } from "../bench/suite/report.mjs";

const catalog = loadCatalog();
const scene = (id: string) => catalog.scenes.find((s) => s.id === id)!;
const scenarios = catalog.scenarios as Array<{ id: string }>;
const both = scenarios.filter(
  (s) => s.id === "cold-orbit" || s.id === "uncapped-orbit",
);

describe("a scene skipping a scenario", () => {
  it("skips the uncapped orbit for milk-truck-fleet, with the reason", () => {
    const { run, skipped } = splitSkipped(scene("milk-truck-fleet"), both);
    expect(run.map((s) => s.id)).toEqual(["cold-orbit"]);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({
      scene: "milk-truck-fleet",
      scenario: "uncapped-orbit",
    });
    expect(skipped[0].reason).toMatch(/600 ms/);
  });

  it("changes no other scene's scenarios", () => {
    for (const s of catalog.scenes.filter((x) => x.id !== "milk-truck-fleet")) {
      expect(s.skip).toBeUndefined();
      const { run, skipped } = splitSkipped(s, both);
      expect(run).toEqual(both);
      expect(skipped).toEqual([]);
    }
  });

  it("keeps the display-paced scenarios of milk-truck-fleet", () => {
    const { run } = splitSkipped(scene("milk-truck-fleet"), scenarios);
    expect(run.map((s) => s.id)).toContain("cold-orbit");
  });

  it("lists the skip and its reason in the report and the summary", () => {
    const { skipped } = splitSkipped(scene("milk-truck-fleet"), both);
    const html = skippedSummary(skipped);
    expect(html).toContain("uncapped-orbit");
    expect(html).toContain(skipped[0].reason.slice(0, 20));
    expect(skippedSummary([])).toBe("");
    const summary = summarizeRun({
      date: "2026-11-24T00:00:00.000Z",
      runs: [],
      skipped,
    }) as { skipped?: unknown[] };
    expect(summary.skipped).toEqual(skipped);
  });
});
