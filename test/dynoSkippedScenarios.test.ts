// A catalog scene can skip a scenario with a reason (CS-1174): milk-truck-fleet
// skips the uncapped orbit, a run lists the skip, and nothing else changes.
// Nothing here measures.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadCatalog,
  scenarioPlan,
  splitSkipped,
} from "../bench/suite/manifest.mjs";
import {
  renderReport,
  skippedSummary,
  summarizeRun,
} from "../bench/suite/report.mjs";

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
    expect(skipped[0]!.reason).toMatch(/600 ms/);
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
    expect(html).toContain(skipped[0]!.reason.slice(0, 20));
    expect(skippedSummary([])).toBe("");
    const summary = summarizeRun({
      date: "2026-11-24T00:00:00.000Z",
      runs: [],
      skipped,
    }) as { skipped?: unknown[] };
    expect(summary.skipped).toEqual(skipped);
  });
});

describe("what a run does with a scene's skips", () => {
  const example = scenarios.find((s) => s.id === "cold-start") ?? both[0]!;

  it("leaves the skipped scenario out of milk-truck-fleet's run", () => {
    const plan = scenarioPlan(scene("milk-truck-fleet"), scenarios, example);
    expect(plan.run.map((s) => s.id)).not.toContain("uncapped-orbit");
    expect(plan.skipped.map((s) => s.scenario)).toEqual(["uncapped-orbit"]);
  });

  it("runs every scenario for another scene", () => {
    const other = catalog.scenes.find(
      (s) => s.id !== "milk-truck-fleet" && !("example" in s),
    )!;
    const plan = scenarioPlan(other, scenarios, example);
    expect(plan.run).toEqual(scenarios);
    expect(plan.skipped).toEqual([]);
  });

  it("gives a gallery example its one scenario and no skips", () => {
    const gallery = catalog.exampleScenes[0]!;
    expect(scenarioPlan(gallery, scenarios, example)).toEqual({
      run: [example],
      skipped: [],
    });
  });
});

describe("the report of a run with a skip", () => {
  it("names the skipped scene, scenario and reason", () => {
    const { skipped } = scenarioPlan(
      scene("milk-truck-fleet"),
      scenarios,
      both[0]!,
    );
    const html = renderReport({
      date: "2026-11-24T00:00:00.000Z",
      commit: "0123456789abcdef",
      environment: {},
      runs: [],
      skipped,
    });
    expect(html).toContain("skipped by the catalog");
    expect(html).toContain("uncapped-orbit");
    expect(html).toContain("600 ms");
  });
});

describe("the catalog's checks on a skip", () => {
  const withSkip = (skip: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "skip-catalog-"));
    try {
      const file = join(dir, "manifest.json");
      writeFileSync(
        file,
        JSON.stringify({ scenes: [{ ...scene("milk-truck-fleet"), skip }] }),
      );
      return () => loadCatalog(file);
    } finally {
      // the file is read inside load, so keep it until then
      setTimeout(() => rmSync(dir, { recursive: true, force: true }), 0);
    }
  };

  it("rejects a skip of a scenario that doesn't exist", () => {
    expect(withSkip({ "no-such-orbit": "because" })).toThrow(
      /skips unknown scenario "no-such-orbit"/,
    );
  });

  it("rejects a skip with no reason", () => {
    expect(withSkip({ "uncapped-orbit": "  " })).toThrow(
      /skips "uncapped-orbit" with no reason/,
    );
  });
});
