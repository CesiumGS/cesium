// Dyno measures a test suite's wall time (CS-1494): the command it builds,
// how it reads Vitest's report, and how repetitions alternate and are judged.
// Hermetic: a fake runner stands in for Vitest, and one real child process
// (node) checks the spawn and the wall clock's use.
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KINDS, parseAnswer } from "../bench/suite/commands/measure.mjs";
import { computeVerdict, kindOf } from "../bench/suite/studyVerdict.mjs";
import { summarizeRun } from "../bench/suite/report.mjs";
import { instrument } from "../bench/suite/instruments.mjs";
import {
  TEST_SUITE_METRICS,
  TEST_TARGETS,
  addConfig,
  outputTail,
  refuseTaken,
  analyzeVitestReport,
  measureTestSuite,
  parseCommits,
  parseTargets,
  repetitionValidity,
  runVitest,
  vitestCommand,
  whileLocked,
} from "../bench/suite/testSuite.mjs";

type SummaryCell = {
  scene: string;
  config: string;
  metrics: { suiteMs: { values: number[] } };
};

const report = (files: Array<[string, number, number, "passed" | "failed"]>) =>
  JSON.stringify({
    numTotalTests: files.length * 2,
    numFailedTests: files.filter((f) => f[3] === "failed").length,
    testResults: files.map(([name, startTime, endTime, status]) => ({
      name: `/work/tree/${name}`,
      startTime,
      endTime,
      status,
    })),
  });

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dyno-test-suite-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("what can be measured", () => {
  it("is each project and the full suite", () => {
    expect(TEST_TARGETS).toEqual([
      "unit",
      "unit-isolated",
      "integration",
      "full",
    ]);
    expect(parseTargets(undefined)).toEqual(["unit", "full"]);
    expect(parseTargets("integration,unit,unit")).toEqual([
      "integration",
      "unit",
    ]);
    expect(() => parseTargets("slow")).toThrow(
      /unit, unit-isolated, integration, full/,
    );
    expect(() => parseTargets("")).toThrow(/--targets/);
  });

  it("runs Vitest at nice with its workers capped and a JSON report", () => {
    expect(
      vitestCommand({
        target: "unit",
        workers: 4,
        nice: 5,
        outputFile: "/o.json",
      }),
    ).toEqual({
      file: "nice",
      args: [
        "-n",
        "5",
        "npx",
        "vitest",
        "run",
        "--project",
        "unit",
        "--maxWorkers=4",
        "--reporter=json",
        "--outputFile=/o.json",
      ],
    });
    // The full suite names no project; nice 0 leaves nice out.
    const full = vitestCommand({
      target: "full",
      workers: 2,
      nice: 0,
      outputFile: "/o.json",
    });
    expect(full.file).toBe("npx");
    expect(full.args).not.toContain("--project");
    expect(() =>
      vitestCommand({
        target: "nope",
        workers: 2,
        nice: 0,
        outputFile: "/o.json",
      }),
    ).toThrow(/unknown target/);
  });

  it("is a measurement kind that runs `suite tests`, and a run kind of its own", () => {
    expect(KINDS.tests).toEqual(["suite", "tests"]);
    expect(kindOf({ tags: ["test-suite"] }, false)).toBe("tests");
    expect(kindOf({ tags: [], testSuite: {} }, false)).toBe("tests");
    expect(instrument("tests")?.runKind).toBe("tests");
    expect(
      instrument("tests")?.metrics.map((m: { key: string }) => m.key),
    ).toEqual(["suiteMs", "testFiles", "testCount", "testsFailed"]);
  });

  it("keeps the test metrics off the browser instruments", () => {
    for (const id of ["suite", "coldstart"]) {
      const keys = instrument(id)?.metrics.map((m: { key: string }) => m.key);
      expect(keys, id).not.toEqual([]);
      for (const key of TEST_SUITE_METRICS) {
        expect(keys, `${id} ${key}`).not.toContain(key);
      }
    }
  });

  it("names each configuration once", () => {
    expect(parseCommits(undefined)).toEqual(["tree"]);
    expect(parseCommits(" tree , abc123 ")).toEqual(["tree", "abc123"]);
    expect(() => parseCommits("abc,def,abc")).toThrow(/abc is named twice/);
    expect(() => parseCommits(true)).toThrow(/tree or revisions/);
    expect(() => parseCommits(" , ")).toThrow(/tree or revisions/);
  });

  it("refuses two revisions whose ids collide, as one commit or two sharing 10 characters", () => {
    const configs: Array<{ id: string; rev: string }> = [];
    // Two names for one commit, and two commits with one 10-character start.
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const other = "0123456789ffffffffffffffffffffffffffffff";
    addConfig(configs, { id: sha.slice(0, 10), rev: "main" });
    expect(() =>
      addConfig(configs, { id: sha.slice(0, 10), rev: "HEAD" }),
    ).toThrow(/HEAD and main are the same commit/);
    expect(() =>
      addConfig(configs, { id: other.slice(0, 10), rev: other }),
    ).toThrow(/share its first 10 characters \(0123456789\)/);
    expect(configs.map((c) => c.rev)).toEqual(["main"]);
    addConfig(configs, { id: "tree", rev: "tree" });
    expect(configs.map((c) => c.id)).toEqual(["0123456789", "tree"]);
  });

  it("refuses a taken id before a snapshot is made, adding nothing", () => {
    const configs = [{ id: "0123456789", rev: "main" }];
    expect(() =>
      refuseTaken(configs, { id: "0123456789", rev: "HEAD" }),
    ).toThrow(/HEAD and main are the same commit/);
    expect(() =>
      refuseTaken(configs, { id: "abcdef0123", rev: "other" }),
    ).not.toThrow();
    expect(configs).toHaveLength(1);
  });

  it("keeps a failed build's last lines for its message", () => {
    const text = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join(
      "\n",
    );
    expect(outputTail(`${text}\n\n`, 3)).toBe("line 28\nline 29\nline 30");
    expect(outputTail(undefined)).toBe("");
  });
});

describe("the run lock", () => {
  it("is released when the run ends and when it throws", async () => {
    const released: string[] = [];
    const lock = { release: () => released.push("released") };
    await expect(whileLocked(lock, async () => 7)).resolves.toBe(7);
    expect(released).toEqual(["released"]);
    await expect(
      whileLocked(lock, async () => {
        throw new Error("a throw after the lock was taken");
      }),
    ).rejects.toThrow(/a throw after/);
    expect(released).toEqual(["released", "released"]);
    // A body that throws before it returns anything is no different.
    await expect(
      whileLocked(lock, () => {
        throw new Error("sync");
      }),
    ).rejects.toThrow(/sync/);
    expect(released).toHaveLength(3);
  });
});

describe("Vitest's report", () => {
  it("gives the files, tests, failures and the slowest files", () => {
    const analysis = analyzeVitestReport(
      report([
        ["test/a.test.ts", 100, 300, "passed"],
        ["test/b.test.ts", 100, 900, "failed"],
        ["packages/core/test/c.test.ts", 200, 500, "passed"],
      ]),
      { slowest: 2 },
    );
    expect(analysis).toEqual({
      files: 3,
      tests: 6,
      failed: 1,
      failedFiles: ["test/b.test.ts"],
      slowest: [
        { file: "test/b.test.ts", ms: 800, failed: true },
        { file: "packages/core/test/c.test.ts", ms: 300, failed: false },
      ],
    });
  });

  it("is undefined for text that isn't a report", () => {
    expect(analyzeVitestReport("not json")).toBeUndefined();
    expect(analyzeVitestReport("{}")).toBeUndefined();
  });
});

describe("a repetition's validity", () => {
  const ok = { files: 1, tests: 2, failed: 0, failedFiles: [], slowest: [] };

  it("is valid for a clean pass", () => {
    expect(repetitionValidity({ code: 0, analysis: ok })).toEqual({
      verdict: "valid",
      reasons: [],
    });
  });

  it("is a warning for failed tests, an exit with none failed, or a changed failure count", () => {
    expect(
      repetitionValidity({
        code: 1,
        analysis: { ...ok, failed: 2, failedFiles: ["a", "b"] },
      }),
    ).toEqual({ verdict: "warning", reasons: ["2 tests failed in 2 files"] });
    expect(repetitionValidity({ code: 1, analysis: ok }).reasons).toEqual([
      "Vitest exited 1 with no failed test",
    ]);
    expect(
      repetitionValidity({ code: 0, analysis: ok, failedBefore: 3 }).reasons[0],
    ).toMatch(/failed count changed/);
  });

  it("is invalid for a Vitest killed at its time limit, whatever it wrote", () => {
    const killed = repetitionValidity({
      code: 1,
      analysis: ok,
      timedOut: true,
      timeoutMs: 90 * 60_000,
    });
    expect(killed.verdict).toBe("invalid");
    expect(killed.reasons).toEqual([
      "Vitest ran past 90 minutes and was killed",
    ]);
  });

  it("is invalid with no report: nothing was timed", () => {
    expect(repetitionValidity({ code: 1, analysis: undefined }).verdict).toBe(
      "invalid",
    );
  });
});

describe("measureTestSuite", () => {
  const configs = [
    { id: "aaa", root: "/a" },
    { id: "bbb", root: "/b" },
  ];

  it("alternates the configurations, swapping their order every other repetition", async () => {
    const seen: string[] = [];
    const runs = await measureTestSuite({
      configs,
      targets: ["unit"],
      reps: 2,
      workers: 2,
      nice: 5,
      workDir: dir,
      run: async ({ cwd }: { cwd: string }) => {
        seen.push(cwd);
        return {
          code: 0,
          wallMs: cwd === "/a" ? 1000.4 : 2000.6,
          report: report([["test/a.test.ts", 0, 10, "passed"]]),
        };
      },
    });
    expect(seen).toEqual(["/a", "/b", "/b", "/a"]);
    expect(runs.map((r) => [r.config, r.rep, r.metrics.suiteMs])).toEqual([
      ["aaa", 0, 1000],
      ["bbb", 0, 2001],
      ["bbb", 1, 2001],
      ["aaa", 1, 1000],
    ]);
    expect(runs[0]).toMatchObject({
      scene: "tests-unit",
      scenario: "vitest-run",
      metrics: { status: "ok", testFiles: 1, testCount: 2, testsFailed: 0 },
      validity: { verdict: "valid" },
      tests: { target: "unit", workers: 2, nice: 5, exitCode: 0 },
    });
  });

  it("records a run without a report as failed and never times it", async () => {
    const runs = await measureTestSuite({
      configs: [{ id: "aaa", root: "/a" }],
      targets: ["full"],
      reps: 1,
      workers: 4,
      nice: 0,
      workDir: dir,
      run: async () => ({ code: 1, wallMs: 5, report: undefined }),
    });
    expect(runs[0]?.metrics).toEqual({ status: "failed" });
    expect(runs[0]?.validity.verdict).toBe("invalid");
  });

  it("counts a repetition with failed tests and never times it", async () => {
    let n = 0;
    const runs = await measureTestSuite({
      configs: [{ id: "aaa", root: "/a" }],
      targets: ["unit"],
      reps: 3,
      workers: 2,
      nice: 0,
      workDir: dir,
      run: async () => ({
        code: n++ === 1 ? 1 : 0,
        // The failing repetition stopped early: it is the fastest.
        wallMs: n === 2 ? 100 : 1000,
        report: report([
          ["test/a.test.ts", 0, 10, n === 2 ? "failed" : "passed"],
        ]),
      }),
    });
    expect(runs.map((r) => r.validity.verdict)).toEqual([
      "valid",
      "warning",
      "valid",
    ]);
    expect(runs.map((r) => r.metrics.suiteMs)).toEqual([1000, undefined, 1000]);
    expect(runs[1]?.metrics).toMatchObject({
      status: "ok",
      testsFailed: 1,
      testFiles: 1,
    });
    // So the summary a verdict reads has one wall time, not the short one.
    const summary = summarizeRun({
      date: "2026-11-29T10:00:00.000Z",
      id: "2026-11-29T10-00-00-000Z-test",
      commit: "abc",
      subject: "s",
      baseline: "aaa",
      candidate: "aaa",
      tags: ["test-suite"],
      plan: { primary: "suiteMs", guardrails: ["testsFailed"] },
      environment: {},
      runs,
    } as never) as {
      scenes: Array<{
        metrics: {
          suiteMs: { values: number[] };
          testsFailed: { values: number[] };
        };
      }>;
    };
    expect(summary.scenes[0]?.metrics.suiteMs.values).toEqual([1000, 1000]);
    expect(summary.scenes[0]?.metrics.testsFailed.values).toEqual([0, 1, 0]);
  });

  it("records a repetition past its time limit as invalid and untimed", async () => {
    const seen: number[] = [];
    const runs = await measureTestSuite({
      configs: [{ id: "aaa", root: "/a" }],
      targets: ["unit"],
      reps: 1,
      workers: 2,
      nice: 0,
      workDir: dir,
      timeoutMs: 120_000,
      run: async ({ timeoutMs }: { timeoutMs?: number }) => {
        seen.push(timeoutMs as number);
        return { code: 1, wallMs: 120_000, report: undefined, timedOut: true };
      },
    });
    expect(seen).toEqual([120_000]);
    expect(runs[0]?.metrics).toEqual({ status: "failed" });
    expect(runs[0]?.validity).toEqual({
      verdict: "invalid",
      reasons: ["Vitest ran past 2 minutes and was killed"],
    });
  });

  it("makes a record the run summary and scorecard can read", async () => {
    const runs = await measureTestSuite({
      configs,
      targets: ["unit", "full"],
      reps: 3,
      workers: 4,
      nice: 5,
      workDir: dir,
      run: async ({ cwd }: { cwd: string }) => ({
        code: 0,
        wallMs: cwd === "/a" ? 10000 : 8000,
        report: report([["test/a.test.ts", 0, 10, "passed"]]),
      }),
    });
    const results = {
      date: "2026-11-29T10:00:00.000Z",
      id: "2026-11-29T10-00-00-000Z-test",
      commit: "abc",
      subject: "s",
      baseline: "aaa",
      candidate: "bbb",
      tags: ["test-suite"],
      plan: { primary: "suiteMs", guardrails: ["testsFailed"] },
      environment: {},
      runs,
    };
    const summary = summarizeRun(results as never) as {
      scenes: SummaryCell[];
      validity: unknown;
    };
    const cell = summary.scenes.find(
      (s) => s.scene === "tests-unit" && s.config === "bbb",
    );
    expect(cell?.metrics.suiteMs.values).toEqual([8000, 8000, 8000]);
    expect(summary.validity).toEqual({ valid: 12, warning: 0, invalid: 0 });
  });
});

describe("runVitest", () => {
  it("times the whole process and reads the report it wrote", async () => {
    const outputFile = join(dir, "r.json");
    const script = join(dir, "fake-vitest.mjs");
    writeFileSync(
      script,
      `import { writeFileSync } from "node:fs";
       writeFileSync(process.argv[2], ${JSON.stringify(report([["test/a.test.ts", 0, 5, "passed"]]))});
       process.exit(3);`,
    );
    const result = await runVitest({
      command: { file: process.execPath, args: [script, outputFile] },
      cwd: dir,
      outputFile,
    });
    expect(result.code).toBe(3);
    expect(result.wallMs).toBeGreaterThan(0);
    expect(analyzeVitestReport(result.report as string)?.files).toBe(1);
  });

  it("kills a Vitest that outlasts its limit, workers and all, and reads no report", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const outputFile = join(dir, "hung.json");
      const workerPid = join(dir, "worker.pid");
      const script = join(dir, "hung-vitest.mjs");
      // Writes a report, then hangs with a worker of its own that hangs too.
      writeFileSync(
        script,
        `import { spawn } from "node:child_process";
         import { writeFileSync } from "node:fs";
         writeFileSync(process.argv[2], ${JSON.stringify(report([["test/a.test.ts", 0, 5, "passed"]]))});
         const worker = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
         writeFileSync(process.argv[3], String(worker.pid));
         setInterval(() => {}, 1000);`,
      );
      const finished = runVitest({
        command: {
          file: process.execPath,
          args: [script, outputFile, workerPid],
        },
        cwd: dir,
        outputFile,
        timeoutMs: 5000,
      });
      // The worker's pid is written once the hung process is running.
      await vi.waitFor(() => {
        expect(existsSync(workerPid)).toBe(true);
        expect(readFileSync(workerPid, "utf8")).not.toBe("");
      });
      vi.advanceTimersByTime(5000);
      const result = await finished;
      expect(result.timedOut).toBe(true);
      expect(result.report).toBeUndefined();
      const worker = Number(readFileSync(workerPid, "utf8"));
      await vi.waitFor(() => {
        expect(() => process.kill(worker, 0)).toThrow(/ESRCH/);
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not timed out when it ends in time", async () => {
    const outputFile = join(dir, "quick.json");
    const script = join(dir, "quick-vitest.mjs");
    writeFileSync(
      script,
      `import { writeFileSync } from "node:fs";
       writeFileSync(process.argv[2], ${JSON.stringify(report([["test/a.test.ts", 0, 5, "passed"]]))});`,
    );
    const result = await runVitest({
      command: { file: process.execPath, args: [script, outputFile] },
      cwd: dir,
      outputFile,
      timeoutMs: 60_000,
    });
    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(0);
    expect(result.report).toBeDefined();
  });

  it("reports a command that can't start as a failure with no report", async () => {
    const result = await runVitest({
      command: { file: join(dir, "no-such-command"), args: [] },
      cwd: dir,
      outputFile: join(dir, "none.json"),
    });
    expect(result.code).toBe(1);
    expect(result.report).toBeUndefined();
  });
});

describe("a test run in a study's verdict", () => {
  it("is left out when its repetitions had failed tests, so its wall times can't win", () => {
    const fm = { kind: "comparison", baseline: "aaa", candidate: "bbb" };
    const evidence = (validity: string) => [
      {
        id: "r1",
        inStore: true,
        machine: "mac",
        kind: "tests",
        instrument: "tests",
        validity,
        health: { ok: true, reasons: [], unknown: [] },
        record: { baseline: "aaa", candidate: "bbb" },
      },
    ];
    const warned = computeVerdict(fm as never, evidence("warning") as never);
    expect(warned.excluded).toHaveLength(1);
    expect(warned.excluded[0]?.reasons.join(" ")).toMatch(/failed tests/);
    expect(warned.outcome).toBe("inconclusive");
    // A clean run is not left out.
    expect(
      computeVerdict(fm as never, evidence("valid") as never).excluded,
    ).toEqual([]);
  });
});

describe("a measurement's answer", () => {
  it("is read after output a command printed first", () => {
    const answer = '{\n  "ok": true,\n  "run_id": "r1"\n}\n';
    expect(parseAnswer(answer)).toEqual({ ok: true, run_id: "r1" });
    expect(
      parseAnswer(`Progress: resolved 1\nDone in 6.8s\n${answer}`),
    ).toEqual({ ok: true, run_id: "r1" });
    expect(parseAnswer("no answer here")).toBeUndefined();
    expect(parseAnswer("noise\n{\n not json")).toBeUndefined();
  });
});
