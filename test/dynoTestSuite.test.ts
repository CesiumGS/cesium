// Dyno measures a test suite's wall time (CS-1494): the command it builds,
// how it reads Vitest's report, and how repetitions alternate and are judged.
// Hermetic: a fake runner stands in for Vitest, and one real child process
// (node) checks the spawn and the wall clock's use.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KINDS, parseAnswer } from "../bench/suite/commands/measure.mjs";
import { kindOf } from "../bench/suite/studyVerdict.mjs";
import { summarizeRun } from "../bench/suite/report.mjs";
import { instrument } from "../bench/suite/instruments.mjs";
import {
  TEST_TARGETS,
  analyzeVitestReport,
  measureTestSuite,
  parseTargets,
  repetitionValidity,
  runVitest,
  vitestCommand,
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
