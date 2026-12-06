// `dyno measure start workapi` (CS-1193): the Work board's API run is a
// measurement kind, so it queues behind other measurements, waits for quiet
// and the run lock, and ends with a completion record that names its run.
// Hermetic: the fake target and a fake command stand in for the machine and
// the dev servers, the state is a temporary folder, and nothing is measured.
import { EventEmitter } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXIT, dispatch } from "../bench/suite/commands/dispatch.mjs";
import {
  KINDS,
  TAKES_RUN_LOCK,
  readMeasurement,
  storeDirectory,
  work,
} from "../bench/suite/commands/measure.mjs";
import { TABLE } from "../bench/suite/commands/table.mjs";
import {
  runIdFrom,
  runWorkApi,
  workApiArgs,
} from "../bench/suite/commands/workapi.mjs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let state: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  state = mkdtempSync(join(tmpdir(), "dyno-workapi-"));
  env = {
    ...process.env,
    DYNO_STATE: state,
    BENCH_DEVICE_DIR: join(state, "device"),
    DYNO_FAKE: undefined,
    DYNO_FAKE_STALE: undefined,
    // Never the measurement this suite may run inside (CS-1615).
    DYNO_MEASUREMENT: undefined,
    DYNO_VIA: undefined,
    DYNO_CALLER: undefined,
  };
});

afterEach(() => {
  rmSync(state, { recursive: true, force: true });
});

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

describe("the workapi measurement kind", () => {
  it("runs `suite workapi` under the benchmark run lock, like the other run kinds", () => {
    expect(KINDS.workapi).toEqual(["suite", "workapi"]);
    expect(TAKES_RUN_LOCK.has("workapi")).toBe(true);
  });

  it("is listed as a measurement kind, and `measure start` takes its options", async () => {
    const { body } = await json("capabilities");
    expect(body.measurement_kinds).toContain("workapi");
    const started = await json(
      "measure",
      "start",
      "workapi",
      "--configs",
      "today",
      "--cold",
      "1",
      "--fake",
    );
    expect(started.code).toBe(EXIT.ok);
    expect(started.body).toMatchObject({
      kind: "workapi",
      args: ["--configs", "today", "--cold", "1"],
    });
    // An option the kind doesn't take is refused, as for any kind.
    expect(
      (await dyno("measure", "start", "workapi", "--tier", "quick", "--fake"))
        .code,
    ).toBe(EXIT.usage);
  });

  it("queues behind another measurement, waits for the lock and records its run", async () => {
    await dyno("measure", "start", "suite", "--fake", "--fake-steps", "3");
    const queued = await json("measure", "start", "workapi", "--fake");
    expect(queued.body.state).toBe("queued");
    // It never runs beside the other one.
    let ended: Json | undefined;
    for (let i = 0; i < 12 && !ended; i++) {
      const first = (await json("measure", "status", "fake-0001", "--fake"))
        .body;
      const second = (await json("measure", "status", "fake-0002", "--fake"))
        .body;
      expect(
        [first.state, second.state].filter((s) => s === "running").length,
      ).toBeLessThanOrEqual(1);
      if (second.state === "done") {
        ended = second;
      }
    }
    expect(ended?.completion).toMatchObject({
      event: "measurement-finished",
      handle: "fake-0002",
      state: "done",
      run_id: "fake-run-0002",
      exit_code: 0,
    });
    const events = readFileSync(
      join(storeDirectory({ env, fake: true }), "events.jsonl"),
      "utf8",
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(events.map((e: Json) => e.handle)).toEqual([
      "fake-0001",
      "fake-0002",
    ]);
    expect(Date.parse(events[1].started)).toBeGreaterThanOrEqual(
      Date.parse(events[0].finished),
    );
  });

  it("waits for quiet, then for the lock, and writes the run the command printed", async () => {
    const dir = join(state, "measurements");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "m-api.json"),
      JSON.stringify({
        api_version: 1,
        handle: "m-api",
        kind: "workapi",
        args: ["--configs", "today"],
        target: "local",
        requested_by: { via: "caller", caller: "hitld" },
        requested: new Date().toISOString(),
        state: "queued",
      }),
    );
    let polls = 0;
    const seen: string[] = [];
    const done = await work({
      handle: "m-api",
      env,
      pollMs: 1,
      log: () => {},
      quiet: () => {
        seen.push(readMeasurement(state, "m-api").state);
        return ++polls < 3
          ? { quiet: false, reasons: ["load 9 on 8 cores"] }
          : { quiet: true, reasons: [] };
      },
      runCommand: async (r: Json) => {
        // Its command hasn't taken the run lock yet.
        expect(r.state).toBe("waiting-for-lock");
        return {
          code: 0,
          answer: { ok: true, run_id: "2026-12-05T00-00-00-000Z" },
        };
      },
    });
    expect(seen).toEqual(["queued", "waiting-for-quiet", "waiting-for-quiet"]);
    expect(done.state).toBe("done");
    expect(done.completion).toMatchObject({
      state: "done",
      run_id: "2026-12-05T00-00-00-000Z",
    });
    expect(readFileSync(join(state, "events.jsonl"), "utf8")).toContain(
      '"handle":"m-api"',
    );
  });
});

describe("the command", () => {
  it("passes its options to the script, and refuses a bad one before anything runs", () => {
    expect(workApiArgs({})).toEqual([]);
    expect(
      workApiArgs({
        configs: "live,today",
        cold: "2",
        warm: "0",
        note: "after the cache",
        tag: "a,b",
        keep: true,
      }),
    ).toEqual([
      "--configs",
      "live,today",
      "--cold",
      "2",
      "--warm",
      "0",
      "--note",
      "after the cache",
      "--tag",
      "a,b",
      "--keep",
    ]);
    expect(() => workApiArgs({ configs: "live,huge" })).toThrow(/huge/);
    expect(() => workApiArgs({ cold: "0" })).toThrow(/--cold/);
    expect(() => workApiArgs({ warm: "1.5" })).toThrow(/--warm/);
    expect(() => workApiArgs({ note: true })).toThrow(/--note needs a value/);
  });

  it("is a usage error from the dispatcher, before the run lock is touched", async () => {
    const { code, err } = await dyno("suite", "workapi", "--configs", "huge");
    expect(code).toBe(EXIT.usage);
    expect(err).toMatch(/huge/);
  });

  it("reads the run's id from the last `run` line the script printed", () => {
    expect(
      runIdFrom(
        "live first-request #0 200 40 ms\nrun 2026-12-05T10-00-00-000Z\nlive warm median 5 ms, max 9 ms (n=20)\n",
      ),
    ).toBe("2026-12-05T10-00-00-000Z");
    expect(runIdFrom("run a\nrun b\n")).toBe("b");
    expect(runIdFrom("live warm median 5 ms\n")).toBeUndefined();
    expect(runIdFrom("")).toBeUndefined();
  });

  it("runs the script and gives back its exit code and run id", async () => {
    const calls: string[][] = [];
    const logged: string[] = [];
    const fakeSpawn = (_node: string, argv: string[]) => {
      calls.push(argv);
      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter;
      };
      child.stdout = new EventEmitter();
      queueMicrotask(() => {
        child.stdout.emit("data", "live warm #0 200 5 ms\n");
        child.stdout.emit("data", "run 2026-12-05T11-00-00-000Z\n");
        child.emit("close", 0);
      });
      return child;
    };
    const result = await runWorkApi({
      args: ["--configs", "today"],
      env: {},
      log: (text) => logged.push(text),
      spawnFn: fakeSpawn,
    });
    expect(result).toEqual({ code: 0, run_id: "2026-12-05T11-00-00-000Z" });
    const [script, ...scriptArgs] = calls[0] ?? [];
    expect(scriptArgs).toEqual(["--configs", "today"]);
    expect(script).toMatch(/workApiRun\.mjs$/);
    expect(logged.join("")).toContain("run 2026-12-05T11-00-00-000Z");

    // A script that can't start is a failure with no run.
    const broken = await runWorkApi({
      args: [],
      env: {},
      log: () => {},
      spawnFn: () => {
        const child = new EventEmitter() as EventEmitter & {
          stdout: EventEmitter;
        };
        child.stdout = new EventEmitter();
        queueMicrotask(() => child.emit("error", new Error("spawn failed")));
        return child;
      },
    });
    expect(broken).toEqual({ code: 1, run_id: undefined });
  });
});
