// The quarantine and the nightly stress lane (CS-1478): AGENTS.md and
// test/quarantine.ts name the same files, each real and with its item, and
// the stress lane's record says which failures are new.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUARANTINE, QUARANTINED_FILES, quarantineMode } from "./quarantine.ts";
import {
  STRESS_SCHEMA,
  dynoLets,
  exitOf,
  parseArgs,
  recordOf,
  type StressRecord,
} from "../scripts/stressLane.mjs";

const root = join(import.meta.dirname, "..");

/** The files AGENTS.md's "Quarantine" section lists, in its order. */
function agentsList(text: string): string[] {
  const at = text.indexOf("\n### Quarantine\n");
  expect(at, "AGENTS.md has a Quarantine section").toBeGreaterThan(0);
  const rest = text.slice(at + 1);
  const end = rest.slice(1).search(/\n#{2,3} /);
  const section = end < 0 ? rest : rest.slice(0, end + 1);
  return [...section.matchAll(/^- `(test\/[^`]+\.test\.ts)`/gm)].map(
    (m) => m[1]!,
  );
}

describe("the quarantine", () => {
  it("is the same list in AGENTS.md and test/quarantine.ts", () => {
    const text = readFileSync(join(root, "AGENTS.md"), "utf8");
    expect(agentsList(text)).toEqual([...QUARANTINED_FILES]);
  });

  it("names real test files, once each, each with an item and a reason", () => {
    expect(new Set(QUARANTINED_FILES).size).toBe(QUARANTINED_FILES.length);
    for (const q of QUARANTINE) {
      expect(existsSync(join(root, q.file)), q.file).toBe(true);
      expect(q.file).toMatch(/^test\/.+\.test\.ts$/);
      // The data tests run only with the store (FRAMES_DATA), in
      // `integration`; the quarantine project has no such gate.
      expect(q.file, `${q.file} reads the store`).not.toMatch(/^test\/data\//);
      expect(q.item, q.file).toMatch(/^CS-\d+$/);
      expect(q.why.length, q.file).toBeGreaterThan(0);
    }
  });

  it("reads TEST_QUARANTINE, and refuses a value it doesn't know", () => {
    expect(quarantineMode(undefined)).toBe("without");
    expect(quarantineMode("")).toBe("without");
    expect(quarantineMode("0")).toBe("without");
    expect(quarantineMode("only")).toBe("only");
    expect(quarantineMode("with")).toBe("with");
    expect(() => quarantineMode("1")).toThrow(
      /TEST_QUARANTINE is "1": use "only" .* or "with"/,
    );
  });
});

describe("the stress lane's options", () => {
  const fixed = { cores: 8, random: () => 0.5 };

  it("takes a seed, the load threads, a folder and Vitest's arguments", () => {
    expect(
      parseArgs(
        ["--seed", "42", "--load", "3", "--out", "/r", "--", "test/a.test.ts"],
        fixed,
      ),
    ).toEqual({ seed: 42, load: 3, out: "/r", vitest: ["test/a.test.ts"] });
  });

  it("draws a seed it records when none is given, and loads every core", () => {
    const o = parseArgs([], fixed);
    expect(o.seed).toBe(2 ** 30);
    expect(o.load).toBe(8);
    expect(o.out).toMatch(/\.cesium-bench[/\\]stress$/);
    expect(o.vitest).toEqual([]);
  });

  it("refuses what it doesn't take, saying how it is used", () => {
    expect(() => parseArgs(["--seed", "x"], fixed)).toThrow(
      /--seed takes a whole number, not "x"; usage:/,
    );
    expect(() => parseArgs(["--load"], fixed)).toThrow(
      /--load takes a whole number, not ""/,
    );
    expect(() => parseArgs(["--out"], fixed)).toThrow(/--out takes a folder/);
    expect(() => parseArgs(["--shuffle"], fixed)).toThrow(
      /unknown argument "--shuffle"; usage:/,
    );
  });
});

describe("the stress lane's record", () => {
  const at = (file: string) => join("/repo", ...file.split("/"));
  const report = {
    numTotalTests: 5,
    numFailedTests: 2,
    testResults: [
      {
        name: at("test/a.test.ts"),
        status: "passed",
        assertionResults: [{ fullName: "a works", status: "passed" }],
      },
      {
        name: at("test/b.test.ts"),
        status: "failed",
        assertionResults: [
          { fullName: "b holds", status: "passed" },
          {
            fullName: "b times out",
            status: "failed",
            failureMessages: ["Error: Test timed out in 30000ms.\n    at …"],
          },
        ],
      },
      {
        name: at("test/q.test.ts"),
        status: "failed",
        assertionResults: [
          {
            fullName: "q is slow",
            status: "failed",
            failureMessages: [
              "AssertionError: expected 3100 to be less than 3000",
            ],
          },
        ],
      },
      {
        name: at("test/p.test.ts"),
        status: "passed",
        assertionResults: [{ fullName: "p is fixed", status: "passed" }],
      },
      {
        name: at("test/c.test.ts"),
        status: "failed",
        message: "Error: Cannot find module './gone.ts'\n    at …",
        assertionResults: [],
      },
    ],
  };
  const record = recordOf(report, {
    root: "/repo",
    quarantined: ["test/q.test.ts", "test/p.test.ts"],
    seed: 7,
  });

  it("keeps the run's fields beside its own, in its schema", () => {
    expect(record.schema).toBe(STRESS_SCHEMA);
    expect(record.seed).toBe(7);
    expect(record).toMatchObject({ files: 5, tests: 5, failed_tests: 2 });
  });

  it("names each failure with its first line, a file that didn't load too", () => {
    expect(record.failed.map((f) => f.file)).toEqual([
      "test/b.test.ts",
      "test/q.test.ts",
      "test/c.test.ts",
    ]);
    expect(record.failed[0]!.failed).toEqual([
      { test: "b times out", message: "Error: Test timed out in 30000ms." },
    ]);
    expect(record.failed[2]!.message).toBe(
      "Error: Cannot find module './gone.ts'",
    );
  });

  it("splits new failures from the quarantine's, and lists what passed in it", () => {
    expect(record.new_failures).toEqual(["test/b.test.ts", "test/c.test.ts"]);
    expect(record.quarantine_failed).toEqual(["test/q.test.ts"]);
    expect(record.quarantine_passed).toEqual(["test/p.test.ts"]);
  });
});

describe("the stress lane's exit", () => {
  const record = (fields: Partial<StressRecord>): StressRecord => ({
    schema: STRESS_SCHEMA,
    files: 3,
    tests: 9,
    failed_tests: 0,
    failed: [],
    new_failures: [],
    quarantine_passed: [],
    quarantine_failed: [],
    run: { reason: "passed", unhandled: [] },
    ...fields,
  });
  const quarantineOnly = {
    failed_tests: 1,
    quarantine_failed: ["test/q.test.ts"],
    run: { reason: "failed", unhandled: [] },
  };

  it("passes a clean run, and one where only quarantined files failed", () => {
    expect(exitOf(record({}), 0)).toBe(0);
    expect(exitOf(record(quarantineOnly), 1)).toBe(0);
  });

  it("fails a new failure, whatever Vitest's exit", () => {
    expect(exitOf(record({ new_failures: ["test/b.test.ts"] }), 1)).toBe(1);
    expect(exitOf(record({ new_failures: ["test/b.test.ts"] }), 0)).toBe(1);
  });

  it("fails an unhandled error, even beside a quarantined file's failure", () => {
    const crashed = { reason: "failed", unhandled: ["Error: worker exited"] };
    expect(exitOf(record({ ...quarantineOnly, run: crashed }), 1)).toBe(1);
    expect(
      exitOf(record({ run: { reason: "passed", unhandled: ["x"] } }), 1),
    ).toBe(1);
  });

  it("fails a file that didn't load, beside a quarantined file's failure", () => {
    // Vitest's JSON report lists a file that fails to collect as failed,
    // with its message and no tests, so it is a new failure (CS-1478's
    // review, Minor 2).
    const at = (file: string) => join("/repo", ...file.split("/"));
    const loaded = recordOf(
      {
        numFailedTests: 1,
        testResults: [
          {
            name: at("test/q.test.ts"),
            status: "failed",
            assertionResults: [{ fullName: "q is slow", status: "failed" }],
          },
          {
            name: at("test/c.test.ts"),
            status: "failed",
            message: "Error: Cannot find module './gone.ts'",
            assertionResults: [],
          },
        ],
      },
      {
        root: "/repo",
        quarantined: ["test/q.test.ts"],
        run: { reason: "failed", unhandled: [] },
      },
    );
    expect(loaded.new_failures).toEqual(["test/c.test.ts"]);
    expect(exitOf(loaded, 1)).toBe(1);
  });

  it("fails a run that didn't finish, gave no reporter answer, or exited for no failure", () => {
    expect(
      exitOf(record({ run: { reason: "interrupted", unhandled: [] } }), 1),
    ).toBe(1);
    expect(exitOf(record({ ...quarantineOnly, run: undefined }), 1)).toBe(1);
    expect(exitOf(record({}), 1)).toBe(1);
  });
});

describe("the stress lane's wait for Dyno", () => {
  it("starts only when Dyno says quiet, and holds on what it can't read", () => {
    expect(dynoLets({ ok: true, state: "quiet" })).toBe(true);
    expect(dynoLets({ ok: true, state: "busy" })).toBe(false);
    expect(dynoLets({ ok: true, state: "waiting-for-quiet" })).toBe(false);
    expect(dynoLets({ ok: false, state: "quiet" })).toBe(false);
    expect(dynoLets(undefined)).toBe(false);
  });
});
