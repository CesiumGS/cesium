// The whole-repository check's turn (scripts/wholeRepoGate.mjs, CS-1521):
// which commands count, who is in front of a gate, and the wait, all on
// fake process lists and a fake clock. No process starts, no lock exists.
import { describe, expect, it } from "vitest";
import {
  isGate,
  main,
  parseArgs,
  parseProcesses,
  standing,
  turn,
  waitForTurn,
  wholeRepoJob,
  type ProcessEntry,
} from "../scripts/wholeRepoGate.mjs";

describe("which command lines are whole-repository jobs", () => {
  const cases: Array<[string, string | null]> = [
    [
      "node /w/node_modules/.pnpm/typescript@6.0.3/node_modules/typescript/bin/tsc --noEmit -p .",
      "tsc -p .",
    ],
    ["node /w/node_modules/typescript/bin/tsc --build", "tsc --build"],
    ["node /w/node_modules/typescript/bin/tsc -b", "tsc --build"],
    ["npm exec tsc --noEmit -p .", "tsc -p ."],
    ["npx tsc --build --verbose", "tsc --build"],
    ["npx --no-install tsc --noEmit --project ./tsconfig.json", "tsc -p ."],
    ["node scripts/build.mjs", "build"],
    ["node /w/scripts/build.mjs", "build"],
    ["npm run build", "build"],
    ["pnpm run typecheck", "tsc --build"],
    // One package, or a build of a part, is not the whole repository.
    ["node /w/node_modules/typescript/bin/tsc --noEmit -p packages/core", null],
    [
      "node /w/node_modules/typescript/bin/tsc --noEmit -p /w/node_modules/.cache/cesium-typecheck/a-1.json",
      null,
    ],
    ["npx tsc --build packages/core", null],
    ["npx tsc --version", null],
    // Programs that only have the words in their text are not jobs.
    [
      "/bin/zsh /o/with-lock.sh cpu-heavy x 7200 zsh -c npx tsc --build && npx tsc --noEmit -p .",
      null,
    ],
    ["sh -c npx tsc --build", null],
    ["npx vitest run", null],
    ["node /w/scripts/wholeRepoGate.mjs -- npx tsc --build", null],
    ["npm run test", null],
  ];
  for (const [command, job] of cases) {
    it(`${command.slice(0, 70)} → ${job}`, () => {
      expect(wholeRepoJob(command)).toBe(job);
    });
  }

  it("knows its own wrapper, and not a status look", () => {
    expect(isGate("node /w/scripts/wholeRepoGate.mjs -- npx tsc --build")).toBe(
      true,
    );
    expect(isGate("node /w/scripts/wholeRepoGate.mjs --status")).toBe(false);
    expect(isGate("node /w/scripts/typecheck.mjs")).toBe(false);
  });
});

/** A process list: [pid, ppid, start in seconds, command]. */
const procs = (rows: Array<[number, number, number, string]>): ProcessEntry[] =>
  rows.map(([pid, ppid, started, command]) => ({
    pid,
    ppid,
    started: started * 1000,
    command,
  }));

const GATE = "node /w/scripts/wholeRepoGate.mjs -- npx tsc --build";
const TSC = "node /x/node_modules/typescript/bin/tsc --noEmit -p .";

describe("who is in front of a gate", () => {
  it("goes at once on a quiet machine", () => {
    const list = procs([
      [10, 1, 100, GATE],
      [11, 10, 101, "npx vitest run"],
    ]);
    expect(turn(list, 10).go).toBe(true);
  });

  it("waits for a job running with no gate, anywhere on the machine", () => {
    const list = procs([
      [10, 1, 100, GATE],
      [50, 1, 90, TSC],
    ]);
    const state = turn(list, 10);
    expect(state.go).toBe(false);
    expect(state.running.map((p) => p.pid)).toEqual([50]);
  });

  it("counts an npm wrapper and its compiler as one job", () => {
    const list = procs([
      [10, 1, 100, GATE],
      [50, 1, 90, "npm exec tsc --noEmit -p ."],
      [51, 50, 90, TSC],
    ]);
    expect(standing(list, 10).running.map((p) => p.pid)).toEqual([50]);
    expect(turn(list, 10, 2).go).toBe(true);
  });

  it("does not count what an earlier gate started as another job", () => {
    const list = procs([
      [5, 1, 80, GATE],
      [6, 5, 81, "npx tsc --build"],
      [7, 6, 81, "node /x/node_modules/typescript/bin/tsc --build"],
      [10, 1, 100, GATE],
    ]);
    const state = standing(list, 10);
    expect(state.running).toEqual([]);
    expect(state.earlier.map((g) => g.pid)).toEqual([5]);
    expect(turn(list, 10).go).toBe(false);
  });

  it("takes turns by start time, then by process id", () => {
    const list = procs([
      [30, 1, 100, GATE],
      [20, 1, 100, GATE],
      [40, 1, 99, GATE],
    ]);
    expect(turn(list, 40).go).toBe(true);
    expect(turn(list, 20).go).toBe(false);
    expect(
      turn(list, 30)
        .earlier.map((g) => g.pid)
        .sort(),
    ).toEqual([20, 40]);
  });

  it("lets exactly one of several waiting gates through, and the earliest", () => {
    const list = procs([
      [31, 1, 103, GATE],
      [32, 1, 101, GATE],
      [33, 1, 102, GATE],
    ]);
    const going = [31, 32, 33].filter((pid) => turn(list, pid).go);
    expect(going).toEqual([32]);
  });

  it("lets the next one through when the first is gone: no turn is lost", () => {
    const list = procs([
      [31, 1, 103, GATE],
      [33, 1, 102, GATE],
    ]);
    expect(turn(list, 33).go).toBe(true);
    expect(turn(list, 31).go).toBe(false);
  });

  it("lets more through when the limit is higher", () => {
    const list = procs([
      [5, 1, 80, GATE],
      [10, 1, 100, GATE],
      [11, 1, 101, GATE],
    ]);
    expect(turn(list, 10, 2).go).toBe(true);
    expect(turn(list, 11, 2).go).toBe(false);
  });

  it("goes at once when its ancestor is a gate, so nesting never deadlocks", () => {
    const list = procs([
      [10, 1, 100, GATE],
      [11, 10, 101, "sh -c node scripts/wholeRepoGate.mjs -- x"],
      [12, 11, 102, "node /w/scripts/wholeRepoGate.mjs -- npx tsc --build"],
    ]);
    expect(turn(list, 12).go).toBe(true);
    expect(turn(list, 10).go).toBe(true);
  });

  it("is not held by a gate that only looks at the status", () => {
    const list = procs([
      [5, 1, 80, "node /w/scripts/wholeRepoGate.mjs --status"],
      [10, 1, 100, GATE],
    ]);
    expect(turn(list, 10).go).toBe(true);
  });

  it("is not held by a type check of one package", () => {
    const list = procs([
      [
        5,
        1,
        80,
        "node /x/node_modules/typescript/bin/tsc -p /x/node_modules/.cache/cesium-typecheck/a.json",
      ],
      [10, 1, 100, GATE],
    ]);
    expect(turn(list, 10).go).toBe(true);
  });
});

describe("the wait", () => {
  it("polls until the job ends, saying so once, and never takes a lock", async () => {
    const lists = [
      procs([
        [10, 1, 100, GATE],
        [50, 1, 90, TSC],
      ]),
      procs([
        [10, 1, 100, GATE],
        [50, 1, 90, TSC],
      ]),
      procs([[10, 1, 100, GATE]]),
    ];
    const said: string[] = [];
    const slept: number[] = [];
    const waited = await waitForTurn({
      self: 10,
      list: () => lists.shift()!,
      sleep: async (s) => {
        slept.push(s);
      },
      say: (l) => said.push(l),
      pollSeconds: 15,
    });
    expect(waited).toBe(30);
    expect(slept).toEqual([15, 15]);
    expect(said).toEqual([
      "whole-repository check: waiting (1 running, 0 waiting ahead; at most 1 at once)",
      "whole-repository check: my turn after 30 s",
    ]);
  });

  it("two gates and a running job finish in order without a deadlock", async () => {
    // A runs first (earlier), B waits for A; the bare job ends at tick 2.
    let tick = 0;
    const list = (): ProcessEntry[] => {
      const job =
        tick < 2 ? [[50, 1, 90, TSC] as [number, number, number, string]] : [];
      const a =
        tick < 4
          ? [[10, 1, 100, GATE] as [number, number, number, string]]
          : [];
      return procs([...job, ...a, [11, 1, 101, GATE]]);
    };
    const startOf: Record<number, number> = {};
    for (const self of [10, 11]) {
      // Each gate's own loop, stepping the shared clock by hand.
      let t = 0;
      for (; t < 10; t++) {
        tick = t;
        if (turn(list(), self).go) {
          startOf[self] = t;
          break;
        }
      }
    }
    expect(startOf[10]).toBe(2);
    expect(startOf[11]).toBe(4);
  });

  it("main waits, runs the command and returns its exit code", async () => {
    const order: string[] = [];
    const lists = [
      procs([
        [10, 1, 100, GATE],
        [50, 1, 90, TSC],
      ]),
      procs([[10, 1, 100, GATE]]),
    ];
    const code = await main(["--", "npx", "tsc", "--build"], {
      self: 10,
      list: () => lists.shift() ?? procs([[10, 1, 100, GATE]]),
      sleep: async () => {
        order.push("slept");
      },
      say: () => {},
      start: async (command: string[]) => {
        order.push(command.join(" "));
        return 3;
      },
    });
    expect(code).toBe(3);
    expect(order).toEqual(["slept", "npx tsc --build"]);
  });

  it("prints a status and runs nothing", async () => {
    const said: string[] = [];
    const code = await main(["--status"], {
      list: () => procs([[50, 1, 90, TSC]]),
      say: (l) => said.push(l),
      start: async () => {
        throw new Error("must not run");
      },
    });
    expect(code).toBe(0);
    expect(said[0]).toMatch(/1 running without a gate/);
    expect(said).toContain("  running: pid 50 tsc -p .");
  });
});

describe("the process list", () => {
  it("reads ps's lines", () => {
    const text = [
      "  101     1 Thu Dec  4 17:04:20 2026 node /w/scripts/wholeRepoGate.mjs -- npx tsc --build",
      "  102   101 Thu Dec  4 17:04:21 2026 npx tsc --build",
      "garbage",
    ].join("\n");
    const list = parseProcesses(text);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ pid: 101, ppid: 1 });
    expect(list[0]!.command).toBe(
      "node /w/scripts/wholeRepoGate.mjs -- npx tsc --build",
    );
    expect(list[1]!.started - list[0]!.started).toBe(1000);
  });
});

describe("the arguments", () => {
  it("takes a limit and the command after --", () => {
    expect(parseArgs(["--limit", "2", "--", "sh", "-c", "a && b"])).toEqual({
      limit: 2,
      status: false,
      command: ["sh", "-c", "a && b"],
    });
  });
  it("refuses no command, a bad limit and an unknown flag", () => {
    expect(() => parseArgs([])).toThrow(/no command/);
    expect(() => parseArgs(["--limit", "0", "--", "npx"])).toThrow(
      /whole number/,
    );
    expect(() => parseArgs(["--wat", "--", "npx"])).toThrow(/unknown argument/);
    expect(() => parseArgs(["--", "curl", "example.test"])).toThrow(
      /not one of node, npx/,
    );
  });
});
