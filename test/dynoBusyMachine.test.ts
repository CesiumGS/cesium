// CS-1410: Dyno records the quiet bars a measurement ran under, and says in
// its verdict when it was measured on a busy machine. Each path runs on the
// fake target or on fixture records; nothing measures.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  busyMachineFields,
  busyMachineText,
  isBusyMachine,
  quietBarRecord,
} from "../bench/suite/busyMachine.mjs";
import { budgetCheck } from "../bench/suite/coldStart.mjs";
import { dispatch } from "../bench/suite/commands/dispatch.mjs";
import { showLines } from "../bench/suite/commands/runs.mjs";
import { showResult } from "../bench/suite/commands/result.mjs";
import { TABLE } from "../bench/suite/commands/table.mjs";
import { busyMachineSummary, summarizeRun } from "../bench/suite/report.mjs";
import { readPinnedRuns } from "../scripts/handbookContent.mjs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const summarize = (results: object) => summarizeRun(results) as Json;

describe("the quiet bars a run records", () => {
  it("are the defaults, each saying so, when no setting moves one", () => {
    const bars = quietBarRecord({});
    expect(bars).toEqual({
      foreground: {
        value: 0.2,
        default: 0.2,
        source: "default",
        loosened: false,
      },
      background: {
        value: 0.2,
        default: 0.2,
        source: "default",
        loosened: false,
      },
      gpu: { value: 15, default: 15, source: "default", loosened: false },
      load: { value: 0.3, default: 0.3, source: "default", loosened: false },
    });
    expect(isBusyMachine(bars)).toBe(false);
    expect(busyMachineText(bars)).toBeUndefined();
  });

  it("say which setting moved each bar", () => {
    const bars = quietBarRecord({
      DYNO_QUIET_FOREGROUND: "1.5",
      DYNO_QUIET_GPU: "60",
    });
    expect(bars.foreground).toMatchObject({
      value: 1.5,
      source: "DYNO_QUIET_FOREGROUND",
      loosened: true,
    });
    expect(bars.gpu).toMatchObject({
      value: 60,
      source: "DYNO_QUIET_GPU",
      loosened: true,
    });
    expect(bars.background.source).toBe("default");
    expect(isBusyMachine(bars)).toBe(true);
  });

  it("count a background bar that is off as loosened", () => {
    const bars = quietBarRecord({ DYNO_QUIET_BACKGROUND: "off" });
    expect(bars.background).toMatchObject({ value: null, loosened: true });
    expect(busyMachineText(bars)).toContain("background CPU off");
  });

  it("read an older record that carries a preemptible work cap bar (CS-1724's first version)", () => {
    // The cap was removed (the owner, 2026-12-02); records written while it
    // existed keep their bar, and every reader still takes them.
    const old = {
      ...quietBarRecord({}),
      preemptible: {
        value: 3,
        default: 1.5,
        source: "DYNO_QUIET_PREEMPTIBLE",
        loosened: true,
      },
    };
    expect(isBusyMachine(old)).toBe(true);
    expect(busyMachineText(old)).toMatch(/^measured on a busy machine/);
    const calm = {
      ...quietBarRecord({}),
      preemptible: {
        value: 1.5,
        default: 1.5,
        source: "default",
        loosened: false,
      },
    };
    expect(isBusyMachine(calm)).toBe(false);
    expect(busyMachineText(calm)).toBeUndefined();
  });

  it("don't count a bar set at the default, below it, or to nonsense", () => {
    const bars = quietBarRecord({
      DYNO_QUIET_FOREGROUND: "0.2",
      DYNO_QUIET_GPU: "5",
      DYNO_QUIET_LOAD: "abc",
    });
    expect(bars.foreground).toMatchObject({
      source: "DYNO_QUIET_FOREGROUND",
      loosened: false,
    });
    expect(bars.gpu).toMatchObject({ value: 5, loosened: false });
    // A setting that can't be read leaves the default, and says so.
    expect(bars.load).toMatchObject({ value: 0.3, source: "default" });
    expect(isBusyMachine(bars)).toBe(false);
  });

  it("give the verdict's words with each loosened bar, its default and its source", () => {
    const text = busyMachineText(
      quietBarRecord({
        DYNO_QUIET_FOREGROUND: "0.6",
        DYNO_QUIET_GPU: "50",
      }),
    );
    expect(text).toMatch(/^measured on a busy machine/);
    expect(text).toContain(
      "foreground CPU 0.6 per core (default 0.2 per core, DYNO_QUIET_FOREGROUND)",
    );
    expect(text).toContain("GPU busy share 50% (default 15%, DYNO_QUIET_GPU)");
    // The bars left alone aren't listed as loosened.
    expect(text).not.toContain("background CPU");
  });

  it("go into a run's fields: the bars always, the words only when loosened", () => {
    expect(busyMachineFields({}).busyMachine).toBeUndefined();
    expect(busyMachineFields({}).quietBars.gpu.source).toBe("default");
    const loosened = busyMachineFields({ DYNO_QUIET_GPU: "50" });
    expect(loosened.busyMachine).toMatch(/measured on a busy machine/);
    expect(loosened.quietBars.gpu.loosened).toBe(true);
  });
});

describe("the cold start's first-frame budget", () => {
  const run = (
    config: string,
    firstFrameMs: number | undefined,
    quiet = true,
  ) => ({
    config,
    scenario: "cold-browser-no-board",
    metrics: { firstFrameMs },
    background: { quiet },
  });
  const slow = { runs: [run("dyno@a", 1600), run("dyno@a", 1700)] };

  it("stops the run under the default bars", () => {
    const check = budgetCheck(slow, 1400, quietBarRecord({}));
    expect(check.mode).toBe("stop");
    expect(check.exitCode).toBe(1);
    expect(check.over).toEqual([{ config: "dyno@a", firstFrameMs: 1600 }]);
    expect(check.lines[0]).toMatch(/^over budget: dyno@a first frame 1600 ms/);
    expect(check.lines.join("\n")).not.toContain("busy machine");
  });

  it("warns and lets the run end under loosened bars, and says it was measured on a busy machine", () => {
    const bars = quietBarRecord({ DYNO_QUIET_FOREGROUND: "1" });
    const check = budgetCheck(slow, 1400, bars);
    expect(check.mode).toBe("warn");
    expect(check.exitCode).toBe(0);
    // The finding is still recorded.
    expect(check.over).toEqual([{ config: "dyno@a", firstFrameMs: 1600 }]);
    expect(check.lines[0]).toMatch(
      /^warning, not a stop .*over budget: dyno@a/,
    );
    expect(check.lines.at(-1)).toMatch(/^measured on a busy machine/);
    expect(check.lines.at(-1)).toContain("DYNO_QUIET_FOREGROUND");
  });

  it("warns on a configuration it can't judge, under loosened bars only", () => {
    const none = { runs: [run("dyno@a", 900, false)] };
    expect(budgetCheck(none, 1400, quietBarRecord({})).exitCode).toBe(1);
    const warned = budgetCheck(
      none,
      1400,
      quietBarRecord({ DYNO_QUIET_GPU: "50" }),
    );
    expect(warned.exitCode).toBe(0);
    expect(warned.lines[0]).toMatch(/^warning, not a stop .*can't tell/);
  });

  it("says within budget, and still says busy, when a loosened run is under budget", () => {
    const fast = { runs: [run("dyno@a", 900)] };
    const check = budgetCheck(
      fast,
      1400,
      quietBarRecord({ DYNO_QUIET_GPU: "50" }),
    );
    expect(check.exitCode).toBe(0);
    expect(check.lines[0]).toMatch(/^within budget/);
    expect(check.lines.at(-1)).toMatch(/^measured on a busy machine/);
  });
});

describe("a measurement on the fake target", () => {
  let state: string;
  let env: Record<string, string | undefined>;
  beforeEach(() => {
    state = mkdtempSync(join(tmpdir(), "dyno-busy-"));
    env = {
      ...process.env,
      DYNO_STATE: state,
      DYNO_FAKE: undefined,
      DYNO_QUIET_FOREGROUND: undefined,
      DYNO_QUIET_BACKGROUND: undefined,
      DYNO_QUIET_GPU: undefined,
      DYNO_QUIET_LOAD: undefined,
    };
  });
  afterEach(() => rmSync(state, { recursive: true, force: true }));

  async function json(...argv: string[]): Promise<Json> {
    const out: string[] = [];
    await dispatch([...argv, "--json"], {
      table: TABLE,
      env,
      stdout: (line) => out.push(line),
      stderr: () => {},
    });
    return JSON.parse(out.join("\n"));
  }

  /** What the command prints without --json: the CLI's own lines. */
  async function text(...argv: string[]): Promise<string> {
    const out: string[] = [];
    await dispatch(argv, {
      table: TABLE,
      env,
      stdout: (line) => out.push(line),
      stderr: () => {},
    });
    return out.join("\n");
  }

  async function finished() {
    const start = await json(
      "measure",
      "start",
      "suite",
      "--fake",
      "--fake-steps",
      "1",
    );
    let status = start;
    for (let i = 0; i < 4 && status.state !== "done"; i++) {
      status = await json("measure", "status", start.handle, "--fake");
    }
    return { start, status };
  }

  it("records the default bars and says nothing about a busy machine", async () => {
    const { start, status } = await finished();
    expect(start.quiet_bars.gpu).toMatchObject({
      source: "default",
      loosened: false,
    });
    expect(start.busy_machine).toBeNull();
    expect(status.completion.busy_machine).toBeNull();
    const shown = await json("result", "show", status.run_id, "--fake");
    expect(shown).not.toHaveProperty("busy_machine");
    expect(await text("result", "show", status.run_id, "--fake")).not.toContain(
      "busy machine",
    );
    expect(
      await text("measure", "status", status.handle, "--fake"),
    ).not.toContain("busy machine");
  });

  it("records loosened bars with their sources, and the verdict says it was measured on a busy machine", async () => {
    env.DYNO_QUIET_GPU = "60";
    env.DYNO_QUIET_FOREGROUND = "1";
    const { start, status } = await finished();
    expect(start.quiet_bars).toMatchObject({
      gpu: { value: 60, source: "DYNO_QUIET_GPU", loosened: true },
      foreground: { value: 1, source: "DYNO_QUIET_FOREGROUND", loosened: true },
      background: { source: "default", loosened: false },
    });
    expect(start.busy_machine).toMatch(/^measured on a busy machine/);
    // The CLI's lines, the completion record and the result all carry it.
    expect(await text("measure", "status", start.handle, "--fake")).toContain(
      "measured on a busy machine",
    );
    expect(status.completion.busy_machine).toBe(start.busy_machine);
    expect(status.completion.quiet_bars.gpu.source).toBe("DYNO_QUIET_GPU");
    const shown = await json("result", "show", status.run_id, "--fake");
    expect(shown.busy_machine).toBe(start.busy_machine);
    expect(shown.run.quiet_bars.gpu.value).toBe(60);
    expect(await text("result", "show", status.run_id, "--fake")).toContain(
      "measured on a busy machine",
    );
  });
});

describe("a stored run", () => {
  let results: string;
  beforeEach(() => {
    results = mkdtempSync(join(tmpdir(), "dyno-busy-results-"));
  });
  afterEach(() => rmSync(results, { recursive: true, force: true }));

  const card = {
    verdict: "pass",
    baseline: "1.x",
    candidate: "2.0",
    primary: {
      metric: "cpuP50",
      label: "CPU per frame",
      geomean: 0.9,
      better: 2,
      worse: 0,
      moved: "improved",
    },
    guardrails: [],
  };
  const store = (id: string, extra: Json) => {
    mkdirSync(results, { recursive: true });
    writeFileSync(
      join(results, `${id}.summary.json`),
      JSON.stringify({
        id,
        purpose: "dev",
        scorecard: card,
        scenes: [],
        ...extra,
      }),
    );
  };

  it("carries the bars and the words from its record into its summary", () => {
    const record = busyMachineFields({ DYNO_QUIET_GPU: "50" });
    const summary = summarize({
      date: "2026-11-25T00:00:00.000Z",
      commit: "abc",
      runs: [],
      ...record,
    });
    expect(summary.quietBars?.gpu.source).toBe("DYNO_QUIET_GPU");
    expect(summary.busyMachine).toMatch(/^measured on a busy machine/);
    // A run on default bars records the bars and no words.
    const plain = summarize({
      date: "2026-11-25T00:00:00.000Z",
      commit: "abc",
      runs: [],
      ...busyMachineFields({}),
    });
    expect(plain.quietBars).toBeDefined();
    expect(plain.busyMachine).toBeUndefined();
  });

  it("says so in the result's verdict and its lines", () => {
    const record = busyMachineFields({ DYNO_QUIET_GPU: "50" });
    store("run-busy", record);
    const shown = showResult({
      id: "run-busy",
      env: { BENCH_RESULTS: results },
    });
    expect(shown.busy_machine).toMatch(/^measured on a busy machine/);
    expect(shown.verdict.busy_machine).toBe(shown.busy_machine);
    expect(shown.verdict.verdict).toBe("pass");
    expect(shown.run.quiet_bars.gpu.loosened).toBe(true);
    expect(
      showLines(
        { id: "run-busy", tags: [] },
        { busyMachine: record.busyMachine },
      ),
    ).toContain(`busy      ${record.busyMachine}`);
  });

  it("says nothing for a run on default bars or one from before the record", () => {
    store("run-plain", busyMachineFields({}));
    store("run-old", {});
    for (const id of ["run-plain", "run-old"]) {
      const shown = showResult({ id, env: { BENCH_RESULTS: results } });
      expect(shown).not.toHaveProperty("busy_machine");
      expect(shown.verdict).not.toHaveProperty("busy_machine");
    }
  });

  it("marks a pinned run in the handbook, with no bar or setting in it", () => {
    store("run-busy", busyMachineFields({ DYNO_QUIET_GPU: "50" }));
    store("run-plain", busyMachineFields({}));
    writeFileSync(
      join(results, "pins.json"),
      JSON.stringify({
        version: 1,
        pins: { "run-busy": { pinned: "x" }, "run-plain": { pinned: "x" } },
      }),
    );
    const runs = readPinnedRuns({ env: { BENCH_RESULTS: results } });
    const verdict = (id: string) =>
      runs.find((r: Json) => r.id === id)!.verdict;
    expect(verdict("run-busy")).toMatch(/; measured on a busy machine$/);
    expect(verdict("run-busy")).not.toMatch(/DYNO_QUIET|50/);
    expect(verdict("run-plain")).not.toContain("busy machine");
  });

  it("shows in the HTML report, escaped, and not at all without the words", () => {
    expect(busyMachineSummary("measured on a busy machine: <x>")).toContain(
      "measured on a busy machine: &lt;x&gt;",
    );
    expect(busyMachineSummary(undefined)).toBe("");
  });
});
