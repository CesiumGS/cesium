import { describe, expect, it } from "vitest";
import {
  Browsers,
  deviceLost,
  LostDevices,
} from "../bench/suite/deviceLost.mjs";
import { failure, DeviceLostError } from "../bench/suite/frameTiming.ts";

/**
 * After a run loses its GPU device (CS-1152), the runner makes no further
 * run in that browser, skips the rest of that scene and scenario, and
 * runs the next scene in a fresh browser (bench/suite/deviceLost.mjs).
 */

class FakeBrowser {
  closed = false;
  runs: string[] = [];
  constructor(readonly id: number) {}
  async close() {
    this.closed = true;
  }
}

/** The runner's loop over scenes, as commands/suite.mjs runs it, with a fake run. */
async function runSuite(
  plan: Array<{ scene: string; scenario: string; config: string }>,
  outcome: (run: { scene: string; config: string }) => unknown,
) {
  const made: FakeBrowser[] = [];
  const browsers = new Browsers(async () => {
    const b = new FakeBrowser(made.length);
    made.push(b);
    return b;
  });
  const lost = new LostDevices(browsers);
  const log: string[] = [];
  for (const [rep, run] of plan.entries()) {
    const skipped = lost.skipReason(run.scene, run.scenario);
    if (skipped) {
      log.push(`${run.scene} ${run.config}: skipped`);
      continue;
    }
    const browser = await browsers.of("uncapped");
    expect(browser.closed).toBe(false);
    browser.runs.push(`${run.scene} ${run.config}`);
    let metrics: Record<string, unknown> = { status: "ok" };
    try {
      outcome(run);
    } catch (error) {
      metrics = failure(error);
    }
    log.push(`${run.scene} ${run.config}: ${String(metrics.status)}`);
    await lost.after({ ...run, rep, kind: "uncapped" }, metrics);
  }
  await browsers.closeAll();
  return { made, log, records: lost.records };
}

describe("a lost GPU device in a suite run", () => {
  it("is recognized by its reason", () => {
    expect(deviceLost(failure(new DeviceLostError("destroyed")))).toBe(true);
    expect(deviceLost(failure(new Error("timeout")))).toBe(false);
    expect(deviceLost({ status: "ok" })).toBe(false);
  });

  it("stops the scene and scenario, closes the browser, and runs the next scene in a fresh one", async () => {
    const plan = [
      { scene: "milk", scenario: "uncapped-orbit", config: "2.0" },
      { scene: "milk", scenario: "uncapped-orbit", config: "2.0" },
      { scene: "milk", scenario: "uncapped-orbit", config: "1.x" },
      { scene: "nyc", scenario: "uncapped-orbit", config: "2.0" },
    ];
    const { made, log, records } = await runSuite(plan, (run) => {
      if (run.scene === "milk") {
        throw new DeviceLostError("destroyed");
      }
    });
    expect(log).toEqual([
      "milk 2.0: error",
      "milk 2.0: skipped",
      "milk 1.x: skipped",
      "nyc 2.0: ok",
    ]);
    // The browser that lost the device ran nothing after it.
    expect(made[0]!.runs).toEqual(["milk 2.0"]);
    expect(made[0]!.closed).toBe(true);
    expect(made[1]!.runs).toEqual(["nyc 2.0"]);
    expect(records).toMatchObject([
      { scene: "milk", scenario: "uncapped-orbit", config: "2.0", rep: 0 },
    ]);
  });

  it("leaves the browser alone when a run fails for another reason", async () => {
    const plan = [
      { scene: "nyc", scenario: "cold-orbit", config: "2.0" },
      { scene: "nyc", scenario: "cold-orbit", config: "1.x" },
    ];
    const { made, log } = await runSuite(plan, (run) => {
      if (run.config === "2.0") {
        throw new Error("initial view did not settle");
      }
    });
    expect(log).toEqual(["nyc 2.0: error", "nyc 1.x: ok"]);
    expect(made).toHaveLength(1);
    expect(made[0]!.runs).toEqual(["nyc 2.0", "nyc 1.x"]);
  });
});
