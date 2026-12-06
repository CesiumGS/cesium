// Results in Dyno's own words (CS-1748): the controller and the target
// machine a result names, how long results are kept and the record a pruned
// one leaves, the `result` words with a stable result ID (and `runs` as an
// alias), and each suite's estimated duration and cost in `capabilities`.
//
// Every store, device and measurement here is made up in a temporary folder
// or on the fake target: nothing measures, nothing touches the network.
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { API_VERSION, dispatch } from "../bench/suite/commands/dispatch.mjs";
import { TABLE } from "../bench/suite/commands/table.mjs";
import { planPrune } from "../bench/suite/studies.mjs";
import {
  BUILT_IN_RETENTION,
  RetentionError,
  planRetention,
  prunedRecord,
  recordPruned,
  retentionPolicy,
  retentionStatement,
} from "../bench/suite/storage/retention.mjs";
import { storeOf } from "../bench/suite/storage/paths.mjs";
import { suiteEstimates } from "../bench/suite/suiteCosts.mjs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const DEVICE = "aaaaaaaaaaaaaaaaaaaaaaaaaa";
const A = "2026-11-10T09-00-00-000Z-mac-apple";
const B = "2026-11-15T12-30-00-000Z-mac-apple";
const NO_MACHINE = "2026-10-01T08-00-00-000Z";
const SECRET_MS = 7.318254;

let dir: string;
let results: string;
let state: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "dyno-results-")));
  results = join(dir, "results");
  state = join(dir, "state");
  mkdirSync(results);
  mkdirSync(state);
  env = {
    ...process.env,
    BENCH_RESULTS: results,
    BENCH_DEVICE_DIR: join(dir, "device"),
    DYNO_STATE: state,
    HOME: join(dir, "home"),
    DYNO_FAKE: undefined,
    DYNO_MEASUREMENT: undefined,
    DYNO_VIA: undefined,
    DYNO_CALLER: undefined,
  };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function dyno(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await dispatch(argv, {
    table: TABLE,
    env,
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
  });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

async function json(...argv: string[]): Promise<{ code: number; body: Json }> {
  const { code, out } = await dyno(...argv, "--json");
  return { code, body: JSON.parse(out) };
}

function enroll() {
  mkdirSync(env.BENCH_DEVICE_DIR!, { recursive: true });
  writeFileSync(
    join(env.BENCH_DEVICE_DIR!, "device.json"),
    JSON.stringify({ id: DEVICE, alias: "mac-apple", class: "apple-m-laptop" }),
  );
}

function put(id: string, over: Json = {}) {
  writeFileSync(
    join(results, `${id}.summary.json`),
    JSON.stringify({
      id,
      date: "2026-11-10T09:00:00.000Z",
      purpose: "dev",
      commit: "aaaaaaaaaaaa",
      branch: "main",
      baseline: "1.146.0",
      candidate: "2.0",
      validity: { valid: 1, warning: 0, invalid: 0 },
      tags: [],
      machine: "mac-apple",
      scenes: [
        {
          scene: "tiles",
          scenario: "cold-orbit",
          config: "2.0",
          warnings: 0,
          metrics: { cpuMs: { median: SECRET_MS, values: [SECRET_MS] } },
        },
      ],
      ...over,
    }),
  );
}

const setRetention = (body: unknown) =>
  writeFileSync(join(state, "retention.json"), JSON.stringify(body));

describe("controller and target machine", () => {
  it("names both as opaque strings, here the result's machine", async () => {
    put(A);
    const { code, body } = await json("result", "show", A);
    expect(code).toBe(0);
    expect(body.api_version).toBe(API_VERSION);
    expect(body.run).toMatchObject({
      id: A,
      result_id: A,
      machine: "mac-apple",
      controller: "mac-apple",
      target_machine: "mac-apple",
    });
    // `result` is the same object under the command line's word.
    expect(body.result).toEqual(body.run);
  });

  it("says unknown for a result that names no machine", async () => {
    put(NO_MACHINE, { machine: undefined, date: "2026-10-01T08:00:00.000Z" });
    const { body } = await json("result", "show", NO_MACHINE);
    expect(body.run).toMatchObject({
      controller: "unknown",
      target_machine: "unknown",
    });
    expect(body.run).not.toHaveProperty("machine");
  });

  it("keeps apart what a record says when it names them, and ignores what isn't a short word", async () => {
    put(A, { controller: "driver-1", target_machine: "farm-node-7" });
    put(B, {
      controller: "a host name with spaces and a path /etc",
      target_machine: "x".repeat(200),
    });
    const a = (await json("result", "show", A)).body.run;
    expect(a).toMatchObject({
      controller: "driver-1",
      target_machine: "farm-node-7",
    });
    const b = (await json("result", "show", B)).body.run;
    expect(b).toMatchObject({
      controller: "mac-apple",
      target_machine: "mac-apple",
    });
  });

  it("is in each row of the list, and on the fake target", async () => {
    put(A);
    const list = (await json("results")).body;
    expect(list.runs[0]).toMatchObject({
      id: A,
      controller: "mac-apple",
      target_machine: "mac-apple",
    });
    expect(list.results).toEqual(list.runs);
    await dyno("measure", "start", "suite", "--fake", "--fake-steps", "1");
    await dyno("measure", "status", "fake-0001", "--fake");
    const fake = (await json("result", "show", "fake-run-0001", "--fake")).body;
    expect(fake.run).toMatchObject({
      result_id: "fake-run-0001",
      controller: "fake",
      target_machine: "fake",
    });
    const fakeList = (await json("result", "list", "--fake")).body;
    expect(fakeList.results[0]).toMatchObject({
      result_id: "fake-run-0001",
      controller: "fake",
    });
  });

  it("says them in the text a person reads", async () => {
    put(A);
    expect((await dyno("result", "show", A)).out).toContain(
      "controller mac-apple, target mac-apple",
    );
  });
});

describe("the retention rule", () => {
  it("keeps everything by default, and says so", () => {
    const policy = retentionPolicy(env);
    expect(policy).toEqual({
      keep_days: null,
      keep: ["pinned", "cited"],
      source: "default",
    });
    expect(BUILT_IN_RETENTION.keep_days).toBeNull();
    const text = retentionStatement(policy);
    expect(text).toMatch(/kept without a time limit/);
    expect(text).toMatch(
      /Pinned results and results a study cites are always kept/,
    );
    expect(text).toMatch(/Nothing prunes by itself/);
  });

  it("is data in the store's settings, not code", () => {
    setRetention({ format: 1, keep_days: 90, keep: ["cited", "pinned"] });
    const policy = retentionPolicy(env);
    expect(policy).toEqual({
      keep_days: 90,
      keep: ["pinned", "cited"],
      source: "file",
    });
    expect(retentionStatement(policy)).toMatch(
      /older than 90 days may be pruned/,
    );
    setRetention({ keep_days: 30 });
    expect(retentionPolicy(env).keep).toEqual(["pinned", "cited"]);
  });

  it("refuses a malformed file instead of falling back to a rule that prunes", async () => {
    const policyOf = (body: unknown) => {
      setRetention(body);
      return retentionPolicy(env);
    };
    for (const bad of [
      { keep_days: 0 },
      { keep_days: 1.5 },
      { keep_days: "90" },
      { keep: ["everything"] },
      { keep: ["pinned", "pinned"] },
      { keep: "pinned" },
      [1],
    ]) {
      expect(() => policyOf(bad), JSON.stringify(bad)).toThrow(RetentionError);
    }
    writeFileSync(join(state, "retention.json"), "{ not json");
    expect(() => retentionPolicy(env)).toThrow(/not valid JSON/);
    // A show still works, and reports the problem where the rule would be.
    put(A);
    const { code, body } = await json("result", "show", A);
    expect(code).toBe(0);
    expect(body.retention.problem).toMatch(/not valid JSON/);
  });

  it("is on every result: how long it is kept, and from when it may be pruned", async () => {
    put(A);
    const plain = (await json("result", "show", A)).body;
    expect(plain.status).toBe("kept");
    expect(plain.retention).toMatchObject({
      keep_days: null,
      keep: ["pinned", "cited"],
      source: "default",
      automatic: false,
      prunable_after: null,
    });
    setRetention({ keep_days: 30 });
    const limited = (await json("result", "show", A)).body;
    expect(limited.retention).toMatchObject({
      keep_days: 30,
      source: "file",
      prunable_after: "2026-12-10T09:00:00.000Z",
    });
    expect((await dyno("result", "show", A)).out).toContain(
      "May be pruned after 2026-12-10",
    );
  });

  it("plans a prune that never takes a pinned result or one a study cites", () => {
    const old = (id: string, date: string) => ({ id, date });
    const list = [
      old("old-plain", "2026-01-01T00:00:00.000Z"),
      old("old-pinned", "2026-01-02T00:00:00.000Z"),
      old("old-cited", "2026-01-03T00:00:00.000Z"),
      old("recent", "2026-11-30T00:00:00.000Z"),
    ];
    const cited = new Map([["old-cited", [{ study: "S-1", branch: "main" }]]]);
    const pinned = new Set(["old-pinned"]);
    const now = new Date("2026-12-05T00:00:00.000Z");
    const policy = (days: number | null, keep = ["pinned", "cited"]) => ({
      keep_days: days,
      keep,
      source: "file" as const,
    });
    expect(
      planRetention({ results: list, policy: policy(90), now, cited, pinned }),
    ).toEqual({
      prune: ["old-plain"],
      kept: [
        { id: "old-pinned", reason: "pinned" },
        { id: "old-cited", reason: "cited by S-1 (main)" },
      ],
    });
    // No time limit: nothing is a candidate.
    expect(
      planRetention({
        results: list,
        policy: policy(null),
        now,
        cited,
        pinned,
      }),
    ).toEqual({ prune: [], kept: [] });
    // The rule is data: leaving `cited` out stops protecting those.
    expect(
      planRetention({
        results: list,
        policy: policy(90, ["pinned"]),
        now,
        cited,
        pinned,
      }).prune,
    ).toEqual(["old-plain", "old-cited"]);
  });

  it("keeps planPrune's default: cited and pinned", () => {
    const cited = new Map([["a", [{ study: "S", branch: "main" }]]]);
    expect(
      planPrune(["a", "b", "c"], { cited, pinned: new Set(["b"]) }),
    ).toEqual({
      prune: ["c"],
      kept: [
        { id: "a", reason: "cited by S (main)" },
        { id: "b", reason: "pinned" },
      ],
    });
  });
});

describe("a pruned result", () => {
  it("leaves a record that `result show` reports with its date", async () => {
    enroll();
    const at = new Date("2026-12-01T10:00:00.000Z");
    recordPruned({
      results,
      id: A,
      reason: "older than 90 days, not pinned or cited",
      at,
      env,
    });
    expect(prunedRecord({ results, id: A })).toEqual({
      pruned_at: "2026-12-01T10:00:00.000Z",
      reason: "older than 90 days, not pinned or cited",
      device: DEVICE,
    });
    const { code, body } = await json("result", "show", A);
    expect(code).toBe(0);
    expect(body).toMatchObject({
      ok: true,
      status: "pruned",
      run: { id: A, result_id: A },
      pruned: {
        pruned_at: "2026-12-01T10:00:00.000Z",
        reason: "older than 90 days, not pinned or cited",
      },
    });
    expect(body.retention.statement).toMatch(/Nothing prunes by itself/);
    const text = await dyno("result", "show", A);
    expect(text.out).toContain(`${A}: pruned 2026-12-01T10:00:00.000Z`);
    // `dyno show` says the same; there is nothing left to pin.
    const old = await dyno("show", A);
    expect(old.code).toBe(0);
    expect(old.out).toContain("pruned 2026-12-01");
    expect((await dyno("pin", A)).code).toBe(2);
  });

  it("is still an error for an ID the store never held", async () => {
    enroll();
    recordPruned({ results, id: A, reason: "test", env });
    const { code, body } = await json("result", "show", B);
    expect(code).toBe(1);
    expect(body).toMatchObject({ ok: false, error: "problem" });
    expect(body.message).toMatch(/no result /);
  });

  it("is the record of the newest prune event, written once and never rewritten", () => {
    enroll();
    recordPruned({
      results,
      id: A,
      reason: "first",
      at: new Date("2026-12-01T00:00:00Z"),
      env,
    });
    recordPruned({
      results,
      id: A,
      reason: "second",
      at: new Date("2026-12-02T00:00:00Z"),
      env,
    });
    expect(prunedRecord({ results, id: A })?.reason).toBe("second");
    expect(prunedRecord({ results, id: B })).toBeNull();
  });

  it("needs a reason and an enrolled device", () => {
    expect(() => recordPruned({ results, id: A, reason: "x", env })).toThrow(
      /isn't enrolled/,
    );
    enroll();
    expect(() => recordPruned({ results, id: A, reason: " ", env })).toThrow(
      /reason/,
    );
    expect(() =>
      recordPruned({ results, id: A, reason: "x".repeat(201), env }),
    ).toThrow(/reason/);
  });

  it("is in the store's events, where every device reads it after a sync", () => {
    enroll();
    recordPruned({ results, id: A, reason: "test", env });
    const events = join(storeOf(results), "events", DEVICE);
    const files = readFiles(events).filter(
      (f) => JSON.parse(f).kind === "pruned",
    );
    expect(files).toHaveLength(1);
    expect(JSON.parse(files[0]!)).toMatchObject({
      format: 1,
      kind: "pruned",
      subject: A,
      value: { reason: "test" },
    });
  });
});

const readFiles = (folder: string): string[] =>
  readdirSync(folder).map((f) => readFileSync(join(folder, f), "utf8"));

describe("the words and the aliases", () => {
  it("calls the outcome a result in the command line and keeps `runs` as an alias", async () => {
    put(A);
    put(B, { date: "2026-11-15T12:30:00.000Z" });
    const results_ = await json("results");
    const runs = await json("runs");
    expect(runs.body.runs).toEqual(results_.body.runs);
    expect(runs.body.results).toEqual(results_.body.results);
    expect(results_.body.total).toBe(2);
    expect((await dyno("results", "--tag", "none")).out).toBe(
      "no results match",
    );
    const help = (await dyno("--help")).out;
    expect(help).toMatch(/\n {2}results {2,}list the store's results/);
    expect(help).toMatch(/\n {2}runs {2,}the old name of `dyno results`/);
    expect((await dyno("result", "--help")).out).toMatch(
      /results in the results store/,
    );
    expect((await dyno("result", "list")).out).toContain(A);
    expect((await dyno("show", A)).code).toBe(0);
  });

  it("keeps the fields it had, so api_version stays", async () => {
    put(A);
    const body = (await json("result", "show", A)).body;
    expect(API_VERSION).toBe(1);
    expect(body.api_version).toBe(1);
    for (const key of [
      "run",
      "label",
      "verdict",
      "scenes",
      "values_included",
      "report",
    ]) {
      expect(body, key).toHaveProperty(key);
    }
    for (const key of [
      "id",
      "date",
      "purpose",
      "machine",
      "commit",
      "validity",
      "tags",
    ]) {
      expect(body.run, key).toHaveProperty(key);
    }
    // Measured values stay out without --values.
    expect(JSON.stringify(body)).not.toContain(String(SECRET_MS));
  });
});

/** A finished measurement as the store keeps it. */
function putMeasurement(
  handle: string,
  kind: string,
  durationS: number,
  { state: s = "done", finished = "2026-12-01T00:00:00.000Z" } = {},
) {
  const folder = join(state, "measurements");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, `${handle}.json`),
    JSON.stringify({
      api_version: 1,
      handle,
      kind,
      args: [],
      target: "local",
      requested_by: { via: "cli" },
      requested: finished,
      state: s,
      finished,
      completion: { handle, state: s, kind, duration_s: durationS, finished },
    }),
  );
}

describe("what each suite costs", () => {
  it("says unknown where nothing is on record, with what each costs the machine", async () => {
    const { code, body } = await json("capabilities");
    expect(code).toBe(0);
    expect(body.suites.map((s: Json) => s.id)).toEqual(body.measurement_kinds);
    for (const suite of body.suites) {
      expect(suite).toMatchObject({
        estimated_duration_s: "unknown",
        basis: null,
        cost: { machine_time_s: "unknown", exclusive: true, needs_quiet: true },
      });
    }
    const byId = Object.fromEntries(body.suites.map((s: Json) => [s.id, s]));
    expect(byId.suite.cost).toMatchObject({ lock: "benchmark", gpu: true });
    expect(byId.tests.cost).toMatchObject({ lock: "benchmark", gpu: false });
    expect(byId.lab.cost).toMatchObject({ lock: null, gpu: true });
    expect(byId.suite.command).toBe("dyno suite run");
  });

  it("estimates from the finished measurements on record: the median, with the range", () => {
    putMeasurement("m-1", "suite", 600, {
      finished: "2026-12-01T00:00:00.000Z",
    });
    putMeasurement("m-2", "suite", 300, {
      finished: "2026-12-02T00:00:00.000Z",
    });
    putMeasurement("m-3", "suite", 1200, {
      finished: "2026-12-03T00:00:00.000Z",
    });
    putMeasurement("m-4", "images", 90);
    // Not finished well, or not at all: never counted.
    putMeasurement("m-5", "suite", 9999, { state: "failed" });
    putMeasurement("m-6", "suite", 9999, { state: "canceled" });
    putMeasurement("m-7", "coldstart", 0);
    const byId = Object.fromEntries(
      suiteEstimates({ env }).map((s) => [s.id, s]),
    );
    expect(byId.suite).toMatchObject({
      estimated_duration_s: 600,
      cost: { machine_time_s: 600 },
      basis: {
        from: "recorded measurements",
        measurements: 3,
        shortest_s: 300,
        longest_s: 1200,
        latest: "2026-12-03T00:00:00.000Z",
      },
    });
    expect(byId.images?.estimated_duration_s).toBe(90);
    expect(byId.coldstart?.estimated_duration_s).toBe("unknown");
    expect(byId.lab?.estimated_duration_s).toBe("unknown");
  });

  it("takes the median of two as their mean, and reads only the latest twenty", () => {
    putMeasurement("a", "tests", 100, { finished: "2026-11-01T00:00:00.000Z" });
    putMeasurement("b", "tests", 201, { finished: "2026-11-02T00:00:00.000Z" });
    expect(
      suiteEstimates({ env }).find((s) => s.id === "tests")
        ?.estimated_duration_s,
    ).toBe(151);
    for (let i = 0; i < 20; i++) {
      putMeasurement(`n-${String(i).padStart(2, "0")}`, "tests", 50, {
        finished: `2026-12-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
      });
    }
    const tests = suiteEstimates({ env }).find((s) => s.id === "tests");
    expect(tests?.estimated_duration_s).toBe(50);
    expect(tests?.basis?.measurements).toBe(20);
  });

  it("covers the fake target: unknown, then what its simulated measurements took", async () => {
    const before = (await json("capabilities", "--fake")).body;
    expect(
      before.suites.every((s: Json) => s.estimated_duration_s === "unknown"),
    ).toBe(true);
    await dyno("measure", "start", "suite", "--fake", "--fake-steps", "3");
    for (let i = 0; i < 4; i++) {
      await dyno("measure", "status", "fake-0001", "--fake");
    }
    const status = (await json("measure", "status", "fake-0001", "--fake"))
      .body;
    expect(status.completion).toMatchObject({
      state: "done",
      run_id: "fake-run-0001",
      result_id: "fake-run-0001",
    });
    expect(status).toMatchObject({
      run_id: "fake-run-0001",
      result_id: "fake-run-0001",
    });
    const after = (await json("capabilities", "--fake")).body;
    const suite = after.suites.find((s: Json) => s.id === "suite");
    expect(suite.estimated_duration_s).toBe(status.completion.duration_s);
    expect(suite.basis.measurements).toBe(1);
    expect(
      after.suites.find((s: Json) => s.id === "images").estimated_duration_s,
    ).toBe("unknown");
    expect(after.completion_record.fields).toContain("result_id");
    // The same sequence gives the same answer.
    expect((await json("capabilities", "--fake")).body.suites).toEqual(
      after.suites,
    );
  });

  it("states the retention rule too, and says what is in the text a person reads", async () => {
    setRetention({ keep_days: 180 });
    const { body } = await json("capabilities");
    expect(body.retention).toMatchObject({ keep_days: 180, source: "file" });
    const text = (await dyno("capabilities")).out;
    expect(text).toMatch(/duration unknown \(none on record\)/);
    expect(text).toMatch(
      /retention: Results older than 180 days may be pruned/,
    );
    writeFileSync(join(state, "retention.json"), "nope");
    expect((await json("capabilities")).body.retention.problem).toMatch(
      /not valid JSON/,
    );
  });
});
