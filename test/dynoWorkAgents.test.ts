// Dyno's Agents view (CS-517): the agent system's records read through
// human-in-the-lead's read commands at versions the adapter checks, cut to
// what the page shows, and the view's model and page over them. The ledger
// fixtures are events in the shapes hitld 0.1.0-rc.1 writes: each test file
// run reads them through the installed hitld's own ledger reader, which
// refuses a shape it doesn't write, so a fixture can't drift from it.
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { Root } from "@stratakit/mui";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  AGENTS_API,
  AGENTS_UNAVAILABLE,
  AGENTS_UNREAD,
  GATE_REASON_MAX,
  agentsReader,
  checkAgentsVersion,
  effectiveEvents,
  foldAgents,
  quotasOf,
  readAgents,
} from "../scripts/workAgents.mjs";
import { workApi } from "../scripts/vitePluginWork.ts";
import { HitldUnavailable, hitld, hitldPath } from "../scripts/workBoard.mjs";
import {
  GATE_REASON_LEAD,
  amountText,
  gateReasonText,
  gateStepText,
  milestoneTokensOf,
  queueShownOf,
  quotaViewOf,
  sharedItemsOf,
  tokenCaveatsOf,
  tokensHeadline,
  watchdogText,
} from "../bench/suite/workAgents.ts";
import type { WorkSnapshot } from "../bench/suite/work.ts";

// Every ID on the page is a router link. Node has no window for a router,
// so this file draws a link as a plain anchor.
vi.mock("@tanstack/react-router", async (actual) => ({
  ...(await actual<typeof import("@tanstack/react-router")>()),
  Link: ({
    children,
    className,
    "aria-label": label,
  }: {
    children?: ReactNode;
    className?: string;
    "aria-label"?: string;
  }) => createElement("a", { className, "aria-label": label }, children),
}));

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();

const VERSION = {
  ok: true,
  version: "0.1.0-rc.1",
  schema_versions: { "ledger-entry": 2, "run-state": 2 },
};

const QUOTA = {
  id: "claude-weekly",
  unit: "plan-percent",
  window: "weekly",
  source: "measured",
  hard: false,
  limit: 100,
  reserve_share: 0.05,
  reserve: 5,
  used: 45,
  used_from: "snapshot",
  as_of: "2026-11-24T22:35:21.252Z",
  resets_at: "2026-11-27T19:00:00.000Z",
  confidence: "low",
  headroom: 0.5,
  forecast: {
    burn_per_hour: 0.37,
    burn_basis: "window average",
    reserve_at: "2026-12-01T13:31:37.980Z",
    limit_at: "2026-12-02T03:08:02.084Z",
    before_reset: false,
  },
  notes: ["account 1234"],
  account: "someone@example.com",
};

const REASON =
  "normal dispatch: claude-weekly: 50% of its limit above the 5% reserve";

const DASHBOARD = {
  ok: true,
  mode: "normal",
  text: "the owner's digest, with their questions",
  report: {
    metrics_schema_version: 1,
    generated_at: "2026-11-25T21:29:32.414Z",
    project: "a-project",
    gate: {
      mode: "normal",
      allow_ordinary: true,
      allow_critical_path: true,
      reason: REASON,
      binding: null,
      unread: [],
    },
    quotas: [QUOTA],
  },
};

let n = 0;
/** One ledger event in the shape hitld writes, with a private-looking session and host. */
const ev = (event: string, at: string, more: Record<string, unknown> = {}) => ({
  schema_version: 2,
  id: `e${++n}`,
  event,
  at,
  run: "2026-11-19-1",
  ...more,
});

const dispatched = (at: string, dispatch: string, item: string) =>
  ev("dispatched", at, {
    dispatch,
    item,
    tier: 2,
    role: "executor",
    model: "a-model",
    branch: `hitld/${item}-x`,
    host: "a-device.local",
    notes: "a dispatch note",
  });
const reported = (
  at: string,
  dispatch: string,
  item: string,
  more: Record<string, unknown> = {},
) =>
  ev("reported", at, {
    dispatch,
    item,
    role: "executor",
    result: "done",
    notes: "a report note",
    ...more,
  });

const D1 = dispatched("2026-11-20T01:00:00Z", "D-1", "CS-10");
const R1 = reported("2026-11-20T02:00:00Z", "D-1", "CS-10", { tokens: 1000 });

const EVENTS = [
  D1,
  R1,
  dispatched("2026-11-20T03:00:00Z", "D-2", "CS-10"),
  reported("2026-11-20T04:00:00Z", "D-2", "CS-10"),
  dispatched("2026-11-20T01:00:00Z", "D-3", "CS-11"),
  reported("2026-11-20T05:00:00Z", "D-3", "CS-11", { tokens: 5000 }),
  ev("verified", "2026-11-20T06:00:00Z", {
    item: "CS-10",
    result: "pass",
    branch: "hitld/CS-10-a",
  }),
  ev("verified", "2026-11-20T06:10:00Z", {
    item: "CS-11",
    result: "pass",
    branch: "hitld/CS-11-b",
  }),
  ev("verified", "2026-11-20T06:20:00Z", {
    item: "CS-12",
    result: "fail",
    branch: "hitld/CS-12-c",
    defects: 1,
  }),
  ev("verified", "2026-11-20T06:30:00Z", {
    item: "CS-13",
    result: "pass",
    branch: "hitld/CS-13-d",
  }),
  ev("merge-approved", "2026-11-20T07:00:00Z", {
    branches: ["hitld/CS-10-a", "hitld/CS-11-b"],
    presented_at: "2026-11-20T06:45:00Z",
    commit: "abc1234",
    by: "the owner's session",
  }),
  ev("merged", "2026-11-20T07:05:00Z", { item: "CS-11" }),
  // hitld's quota controller (pause.mjs's pauseTransition): the limit, its
  // reset, and the gate's reason in notes.
  ev("paused", "2026-11-20T08:00:00Z", {
    limit: "claude-weekly",
    resets_at: "2026-11-27T19:00:00.000Z",
    notes: "stop at the reserve: claude-weekly at its reserve",
  }),
  ev("resumed", "2026-11-20T09:00:00Z", {
    reason: "reset",
    notes: "after the pause at claude-weekly (e13): normal",
  }),
  // The watchdog (watchdog.mjs): the reason and step are codes.
  ev("stalled", "2026-11-20T10:00:00Z", {
    dispatch: "D-2",
    item: "CS-10",
    reason: "no_progress",
    step: "poke",
  }),
  ev("poked", "2026-11-20T10:00:01Z", { dispatch: "D-2", item: "CS-10" }),
  ev("abandoned", "2026-11-20T10:05:30Z", {
    dispatch: "D-9",
    item: "CS-14",
    notes: "an orchestrator abandoned it",
  }),
  ev("logged", "2026-11-20T10:06:00Z", {
    text: "a call, with its words",
    session: "orch-11",
    host: "a-device.local",
  }),
];

/** A throwaway private store holding `events`, as hitld reads it. */
function storeWith(events: readonly Record<string, unknown>[]): string {
  const dir = mkdtempSync(join(tmpdir(), "dyno-agents-"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "ledger.jsonl"),
    `${events.map((e) => JSON.stringify(e)).join("\n")}\n`,
  );
  return dir;
}

/** The events as the installed hitld reads them, and the problems it finds. */
async function tailOf(events: readonly Record<string, unknown>[]) {
  const dir = storeWith(events);
  try {
    const a = (await hitld(root, [
      "ledger",
      "tail",
      "--limit",
      "1000000",
      "--store",
      dir,
    ])) as {
      events: Record<string, unknown>[];
      ledger_problems: Array<{ line: number; message: string }>;
    };
    return a;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type Run = (args: string[]) => Promise<Record<string, unknown>>;

/** A hitld runner that answers each command by its exact arguments, and records them. */
const fake = (
  answers: Record<string, unknown>,
  calls: string[][] = [],
): Run => {
  return async (args) => {
    calls.push(args);
    const a = answers[args[0]!];
    if (a instanceof Error) {
      throw a;
    }
    return a as Record<string, unknown>;
  };
};

const TAIL = { ok: true, total: EVENTS.length, events: EVENTS };
const OK = { version: VERSION, dashboard: DASHBOARD, ledger: TAIL };

describe("the fixtures are what hitld 0.1.0-rc.1 writes", () => {
  it("are read by the installed hitld without a problem, and its checks are live", async () => {
    const real = await tailOf(EVENTS);
    expect(real.ledger_problems).toEqual([]);
    expect(real.events).toHaveLength(EVENTS.length);
    // The shapes this view first assumed are refused by hitld itself.
    const old = await tailOf([
      ev("paused", "2026-11-20T08:00:00Z", {
        mode: "stop",
        reason: "claude-weekly reached its reserve",
      }),
      ev("stalled", "2026-11-20T10:00:00Z", {
        dispatch: "D-2",
        item: "CS-10",
        step: "poke",
        reason: "no progress for 20 min",
      }),
    ]);
    expect(old.ledger_problems).toHaveLength(2);
    expect(old.events).toEqual([]);
  }, 120_000);

  it("start the gate's reason as the model strips it", () => {
    // The model's prefixes are hitld's own words (gate.mjs's dispatchGate).
    const gate = readFileSync(
      join(hitldPath(), "..", "..", "lib", "quota", "gate.mjs"),
      "utf8",
    );
    for (const lead of Object.values(GATE_REASON_LEAD)) {
      expect(gate).toContain(`\`${lead}: `);
    }
  });
});

describe("the Agents view's adapter (scripts/workAgents.mjs)", () => {
  it("runs hitld with exactly the arguments it means to, and never one that writes", async () => {
    const calls: string[][] = [];
    await readAgents(root, { run: fake(OK, calls) });
    expect(calls).toEqual([
      ["version"],
      ["dashboard", "--json", "--no-write"],
      ["ledger", "tail", "--limit", "1000000"],
    ]);
    const withStore: string[][] = [];
    await readAgents(root, { run: fake(OK, withStore), store: "/a/store" });
    expect(withStore[2]).toEqual([
      "ledger",
      "tail",
      "--limit",
      "1000000",
      "--store",
      "/a/store",
    ]);
  });

  it("reads the versions it checks and names each source with when it was read", async () => {
    const a = await readAgents(root, { run: fake(OK) });
    expect(a.api).toEqual({
      hitld: "0.1.0-rc.1",
      ledger: AGENTS_API.ledger,
      metrics: AGENTS_API.metrics,
    });
    expect(a.quotas.source).toMatch(/hitld dashboard --json --no-write/);
    expect(a.ledger.source).toMatch(/hitld ledger tail/);
    for (const s of [a.quotas, a.ledger]) {
      expect(Number.isNaN(Date.parse(s.read_at))).toBe(false);
    }
  });

  it("refuses other ledger entry versions, and another metrics contract, saying so", async () => {
    const other = {
      ...OK,
      version: { ...VERSION, schema_versions: { "ledger-entry": 3 } },
    };
    await expect(readAgents(root, { run: fake(other) })).rejects.toMatchObject({
      reason: "version",
    });
    expect(() => checkAgentsVersion({ version: "x" })).toThrow(
      HitldUnavailable,
    );
    const metrics = {
      ...OK,
      dashboard: {
        ...DASHBOARD,
        report: { ...DASHBOARD.report, metrics_schema_version: 2 },
      },
    };
    await expect(
      readAgents(root, { run: fake(metrics) }),
    ).rejects.toMatchObject({ reason: "version" });
  });

  it("says hitld is missing when it is", async () => {
    const missing = {
      version: new HitldUnavailable("missing", "not installed"),
    };
    await expect(
      readAgents(root, { run: fake(missing) }),
    ).rejects.toMatchObject({ reason: "missing" });
  });

  it("keeps one failing source to itself, with fixed words", async () => {
    const broken = {
      ...OK,
      dashboard: new HitldUnavailable("failed", "boom"),
    };
    const a = await readAgents(root, { run: fake(broken) });
    expect(a.quotas).toMatchObject({ ok: false, why: AGENTS_UNREAD.quotas });
    expect(a.ledger.ok).toBe(true);
    const empty = { ...OK, ledger: { ok: true, total: 0, events: [] } };
    const b = await readAgents(root, { run: fake(empty) });
    expect(b.ledger).toMatchObject({ ok: false, why: AGENTS_UNREAD.empty });
  });

  it("shows only display fields: no account, note, project, digest, host or session", async () => {
    const a = await readAgents(root, { run: fake(OK) });
    const text = JSON.stringify(a);
    for (const leak of [
      "someone@example.com",
      "account 1234",
      "a-project",
      "the owner's digest",
      "a-device.local",
      "orch-11",
      "a dispatch note",
      "a report note",
      "an orchestrator abandoned it",
      "a call, with its words",
      "the owner's session",
      "claude-weekly at its reserve",
      "after the pause at",
    ]) {
      expect(text).not.toContain(leak);
    }
    expect(quotasOf(DASHBOARD.report)).toEqual({
      generated_at: "2026-11-25T21:29:32.414Z",
      gate: {
        mode: "normal",
        allow_ordinary: true,
        allow_critical_path: true,
        reason: REASON,
      },
      list: [
        {
          id: "claude-weekly",
          unit: "plan-percent",
          window: "weekly",
          source: "measured",
          hard: false,
          limit: 100,
          reserve: 5,
          used: 45,
          as_of: "2026-11-24T22:35:21.252Z",
          resets_at: "2026-11-27T19:00:00.000Z",
          confidence: "low",
          headroom: 0.5,
          forecast: {
            burn_per_hour: 0.37,
            reserve_at: "2026-12-01T13:31:37.980Z",
            limit_at: "2026-12-02T03:08:02.084Z",
            before_reset: false,
          },
        },
      ],
    });
  });

  it("cuts the gate's reason, the one free text from hitld, with an ellipsis", () => {
    // hitld copies a quota's last note into the reason (gate.mjs), so the
    // page takes it capped, never whole.
    const long = `stop at the reserve: ${"claude-weekly is at its reserve; ".repeat(40)}`;
    const q = quotasOf({
      ...DASHBOARD.report,
      gate: { ...DASHBOARD.report.gate, mode: "stop", reason: long },
    });
    expect(q.gate.reason).toHaveLength(GATE_REASON_MAX);
    expect(q.gate.reason!.endsWith("…")).toBe(true);
    expect(
      quotasOf({ ...DASHBOARD.report, gate: { mode: "stop", reason: "short" } })
        .gate.reason,
    ).toBe("short");
  });

  it("folds the merge queue in the board's words: queued, approved, rejected, gone once merged", () => {
    const f = foldAgents(EVENTS);
    expect(f.queue).toEqual([
      {
        item: "CS-12",
        state: "rejected",
        at: "2026-11-20T06:20:00Z",
        branch: "hitld/CS-12-c",
      },
      {
        item: "CS-13",
        state: "queued",
        at: "2026-11-20T06:30:00Z",
        branch: "hitld/CS-13-d",
      },
      {
        item: "CS-10",
        state: "approved",
        at: "2026-11-20T07:00:00Z",
        branch: "hitld/CS-10-a",
      },
    ]);
    expect(f.landed).toEqual([
      { item: "CS-11", state: "merged", at: "2026-11-20T07:05:00Z" },
    ]);
  });

  it("gives the gate's steps in the shapes hitld writes: the limit and its reset, a coded reason", async () => {
    const real = await tailOf(EVENTS);
    expect(real.ledger_problems).toEqual([]);
    const f = foldAgents(real.events);
    expect(f.gate).toEqual([
      { event: "resumed", at: "2026-11-20T09:00:00Z", reason: "reset" },
      {
        event: "paused",
        at: "2026-11-20T08:00:00Z",
        limit: "claude-weekly",
        resets_at: "2026-11-27T19:00:00.000Z",
      },
    ]);
  }, 120_000);

  it("gives only the watchdog's own record, its step and reason as codes", () => {
    const f = foldAgents(EVENTS);
    // `poked` follows `stalled`, and an orchestrator records `abandoned` by
    // hand too, so neither is a watchdog step.
    expect(f.watchdog).toEqual([
      {
        event: "stalled",
        at: "2026-11-20T10:00:00Z",
        item: "CS-10",
        step: "poke",
        reason: "no_progress",
      },
    ]);
    // A code hitld doesn't write isn't passed on as words.
    const odd = foldAgents([
      ev("stalled", "2026-11-20T10:00:00Z", {
        dispatch: "D-2",
        item: "CS-10",
        reason: "no progress for 20 min",
        step: "shout",
      }),
    ]);
    expect(odd.watchdog).toEqual([
      { event: "stalled", at: "2026-11-20T10:00:00Z", item: "CS-10" },
    ]);
  });

  it("sums tokens per item, counting the dispatches that reported them", () => {
    expect(foldAgents(EVENTS).tokens).toEqual([
      { item: "CS-11", tokens: 5000, reported: 1, of: 1 },
      { item: "CS-10", tokens: 1000, reported: 1, of: 2 },
    ]);
  });

  it("reads after corrections, as hitld's own folds do", () => {
    // A correction names an earlier entry of the same item or dispatch.
    const fixed = reported("2026-11-20T02:30:00Z", "D-1", "CS-10", {
      tokens: 1200,
      corrects: R1.id,
    });
    const f = foldAgents([...EVENTS, fixed]);
    expect(f.tokens.find((t) => t.item === "CS-10")).toEqual({
      item: "CS-10",
      tokens: 1200,
      reported: 1,
      of: 2,
    });
    // One that names another item's entry hides nothing.
    const stray = reported("2026-11-20T02:40:00Z", "D-8", "CS-99", {
      tokens: 7,
      corrects: R1.id,
    });
    expect(effectiveEvents([...EVENTS, stray])).toHaveLength(EVENTS.length + 1);
    // A corrected check leaves the queue: the failed one was wrong.
    const bad = ev("verified", "2026-11-20T06:25:00Z", {
      item: "CS-12",
      result: "fail",
      branch: "hitld/CS-12-c",
    });
    const redo = ev("verified", "2026-11-20T06:26:00Z", {
      item: "CS-12",
      result: "pass",
      branch: "hitld/CS-12-c",
      corrects: bad.id,
    });
    const q = foldAgents([bad, redo]).queue;
    expect(q).toEqual([
      {
        item: "CS-12",
        state: "queued",
        at: "2026-11-20T06:26:00Z",
        branch: "hitld/CS-12-c",
      },
    ]);
    // An entry with an ID seen before is a duplicate, and dropped.
    expect(effectiveEvents([R1, R1])).toEqual([R1]);
  });

  it("keeps a read while the ledger holds, and reads again once it ages", async () => {
    let reads = 0;
    const run: Run = async (args) => {
      if (args[0] === "version") {
        reads++;
      }
      return fake(OK)(args);
    };
    const dir = mkdtempSync(join(tmpdir(), "dyno-agents-"));
    try {
      const r = agentsReader(root, { run, store: dir, maxAgeMs: 200 });
      await r.read();
      await r.read();
      expect(reads).toBe(1);
      await new Promise((ok) => setTimeout(ok, 260));
      await r.read();
      expect(reads).toBe(2);
      // Read again reads anew, whatever is kept.
      await r.read({ fresh: true });
      expect(reads).toBe(3);
      await r.read();
      expect(reads).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads the pinned hitld at the versions it checks, quotas and ledger both", async () => {
    // The real hitld: `dashboard --no-write` reads this project's store and
    // writes nothing; the ledger is a store of its own with the fixtures.
    const dir = storeWith(EVENTS);
    try {
      const a = await readAgents(root, { store: dir });
      expect(a.api.ledger).toBe(AGENTS_API.ledger);
      expect(a.quotas.ok).toBe(true);
      expect(a.ledger.ok).toBe(true);
      expect(a.ledger.ok && a.ledger.queue.map((q) => q.item)).toContain(
        "CS-13",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("the Agents endpoint (scripts/vitePluginWork.ts)", () => {
  type Handler = (
    req: unknown,
    res: unknown,
    next: () => void,
  ) => Promise<void>;
  /** The plugin's middleware on a stand-in server, and a response to read. */
  function serve(run: Run) {
    let handler: Handler | undefined;
    const logged: string[] = [];
    const plugin = workApi("/work-api", { run, store: "/a/store" });
    (plugin.configureServer as unknown as (server: unknown) => void)({
      config: { root, logger: { error: (m: string) => logged.push(m) } },
      watcher: { add: () => {}, on: () => {} },
      ws: { send: () => {} },
      middlewares: {
        use: (_prefix: string, h: Handler) => {
          handler = h;
        },
      },
    });
    const get = async (url: string, headers: Record<string, string> = {}) => {
      const res = {
        statusCode: 0,
        body: "",
        setHeader: () => {},
        end(b: string) {
          this.body = b;
        },
      };
      let passed = false;
      await handler!(
        { method: "GET", url, headers },
        res,
        () => (passed = true),
      );
      return { status: res.statusCode, body: res.body, passed, logged };
    };
    return get;
  }

  it("answers the page's own reads, and refuses another site's", async () => {
    const calls: string[][] = [];
    const get = serve(fake(OK, calls));
    const own = await get("/agents.json", { "sec-fetch-site": "same-origin" });
    expect(own.status).toBe(200);
    expect(JSON.parse(own.body).api.ledger).toBe(AGENTS_API.ledger);
    const cross = await get("/agents.json", { "sec-fetch-site": "cross-site" });
    expect(cross.status).toBe(403);
    expect(cross.body).not.toContain("claude-weekly");
  });

  it("says hitld is in another version in fixed words, and logs the detail only", async () => {
    const other = {
      ...OK,
      version: { ...VERSION, schema_versions: { "ledger-entry": 9 } },
    };
    const get = serve(fake(other));
    const r = await get("/agents.json", { "sec-fetch-site": "same-origin" });
    expect(r.status).toBe(503);
    expect(JSON.parse(r.body)).toEqual({
      error: AGENTS_UNAVAILABLE.version,
      reason: "version",
      hitld: false,
    });
    expect(r.body).not.toMatch(/version 9/);
    expect(r.logged.join(" ")).toMatch(/version 9/);
  });

  it("reads anew only for ?fresh=1", async () => {
    let versions = 0;
    const get = serve(async (args) => {
      if (args[0] === "version") {
        versions++;
      }
      return fake(OK)(args);
    });
    const h = { "sec-fetch-site": "same-origin" };
    await get("/agents.json", h);
    await get("/agents.json", h);
    expect(versions).toBe(1);
    await get("/agents.json?fresh=1", h);
    expect(versions).toBe(2);
    await get("/agents.json?fresh=yes", h);
    expect(versions).toBe(2);
  });
});

// A snapshot with just what the Agents view reads.
const snap = (
  items: Array<{ id: string; state?: string }>,
  milestones: Array<{ id: string; constraints: string[] }>,
): WorkSnapshot =>
  ({
    generated: "2026-11-25T12:00:00Z",
    items: items.map((i) => ({
      title: `Item ${i.id}`,
      state: "planned",
      ...i,
    })),
    milestones: milestones.map((m) => ({
      id: m.id,
      title: `Milestone ${m.id}`,
      constraints: m.constraints.map((c) => ({ id: c, clause: "c1" })),
    })),
    projects: [],
  }) as unknown as WorkSnapshot;

describe("the Agents view's model (bench/suite/workAgents.ts)", () => {
  const now = Date.parse("2026-11-25T12:00:00Z");

  it("says what is left of a quota above its reserve, and where it is headed", () => {
    const v = quotaViewOf(quotasOf(DASHBOARD.report).list[0]!, now);
    expect(v.used).toBe("45% of 100% used");
    expect(v.left).toBe("50% of the limit left above the 5% reserve");
    expect(v.usedShare).toBeCloseTo(0.45);
    expect(v.reserveShare).toBeCloseTo(0.05);
    expect(v.low).toBe(false);
    expect(v.kind).toBe("Weekly · measured · low confidence");
    expect(v.forecast).toMatch(/reaches the reserve .*, after the reset$/);
  });

  it("leaves out the mode the gate's reason starts with, as hitld words each one", () => {
    // The reasons gate.mjs writes for each mode (its prefixes are pinned above).
    expect(gateReasonText("normal", REASON)).toBe(
      "claude-weekly: 50% of its limit above the 5% reserve",
    );
    expect(
      gateReasonText(
        "stop",
        "stop at the reserve: claude-weekly: 100% of its limit above the 5% reserve; autonomous dispatch has stopped",
      ),
    ).toBe(
      "claude-weekly: 100% of its limit above the 5% reserve; autonomous dispatch has stopped",
    );
    expect(
      gateReasonText(
        "economize",
        "economize: claude-weekly: low; prefer cheaper models",
      ),
    ).toBe("claude-weekly: low; prefer cheaper models");
    expect(
      gateReasonText(
        "critical_path_only",
        "critical path only: claude-weekly: low",
      ),
    ).toBe("claude-weekly: low");
    // No prefix, no change; and nothing without a reason.
    expect(
      gateReasonText(
        "normal",
        "no quota has a reading yet, so nothing limits dispatch",
      ),
    ).toBe("no quota has a reading yet, so nothing limits dispatch");
    expect(gateReasonText("normal", undefined)).toBeUndefined();
  });

  it("names the limit that stopped dispatch, and why each step happened, in words", () => {
    expect(
      gateStepText(
        {
          event: "paused",
          at: "2026-11-20T08:00:00Z",
          limit: "claude-weekly",
          resets_at: "2026-11-27T19:00:00.000Z",
        },
        now,
      ),
    ).toMatch(/^Paused dispatch at the claude-weekly limit; the limit resets /);
    expect(
      gateStepText({
        event: "paused",
        at: "2026-11-20T08:00:00Z",
        limit: "unknown",
      }),
    ).toBe("Paused dispatch at a limit hitld couldn't name");
    expect(gateStepText({ event: "resumed", at: "x", reason: "reset" })).toBe(
      "Resumed dispatch: the limit reset",
    );
    expect(gateStepText({ event: "resumed", at: "x", reason: "budget" })).toBe(
      "Resumed dispatch: the budget allows it again",
    );
    for (const [reason, words] of [
      ["no_progress", "it made no progress"],
      ["deadline", "it ran past its deadline"],
      ["limit", "a usage limit cut it off"],
      ["exited", "its session exited"],
    ] as const) {
      const text = watchdogText({
        event: "stalled",
        at: "x",
        reason,
        step: "poke",
      });
      expect(text).toBe(`Stalled (${words}), so it poked it`);
      expect(text).not.toMatch(/_/);
    }
    expect(
      watchdogText({
        event: "stalled",
        at: "x",
        reason: "limit",
        step: "follow-up",
      }),
    ).toBe(
      "Stalled (a usage limit cut it off), so it continued it as a follow-up",
    );
  });

  it("says a quota without measured use can't be told, and one at its reserve is low", () => {
    expect(quotaViewOf({ id: "q", limit: 10 }, now)).toMatchObject({
      used: "Use not measured yet",
      left: "Can't be told: no usage measured yet",
      low: false,
    });
    expect(
      quotaViewOf(
        { id: "q", limit: 10, used: 10, headroom: 0, unit: "usd" },
        now,
      ),
    ).toMatchObject({ used: "$10.00 of $10.00 used", low: true });
    expect(amountText(1_250_000, "tokens")).toBe("1.3M tokens");
  });

  it("drops a branch once its item is closed, whatever its state, and keeps open ones", () => {
    const queue = foldAgents(EVENTS).queue;
    const s = snap(
      [
        { id: "CS-10", state: "done" },
        { id: "CS-12", state: "done" },
        { id: "CS-13", state: "in-progress" },
      ],
      [],
    );
    // CS-10 was approved and merged by hand (no `merged` event), CS-12 was
    // turned down and fixed on a new branch: both are done now.
    expect(queueShownOf(queue, s).map((q) => q.item)).toEqual(["CS-13"]);
    expect(queueShownOf(queue, snap([], []))).toHaveLength(3);
  });

  it("sums tokens per milestone over its items, largest first, with how many are recorded", () => {
    const s = snap(
      [{ id: "CS-10" }, { id: "CS-11" }, { id: "CS-12" }],
      [
        { id: "CS-1", constraints: ["CS-10", "CS-12", "CS-12"] },
        { id: "CS-2", constraints: ["CS-11"] },
        { id: "CS-3", constraints: ["CS-12"] },
      ],
    );
    const tokens = foldAgents(EVENTS).tokens;
    expect(milestoneTokensOf(s, tokens)).toEqual([
      { id: "CS-2", tokens: 5000, known: 1, items: 1 },
      { id: "CS-1", tokens: 1000, known: 1, items: 2 },
    ]);
    expect(milestoneTokensOf(s, tokens, (id) => id === "CS-1")).toEqual([
      { id: "CS-1", tokens: 1000, known: 1, items: 2 },
    ]);
    expect(tokensHeadline(tokens)).toBe("6k tokens recorded on 2 items");
    expect(tokensHeadline([])).toBe("No tokens recorded yet");
  });

  it("owes the lower-bound caveat always, and the double count whenever an item is shared", () => {
    const everyOneReported = [
      { item: "CS-10", tokens: 1000, reported: 1, of: 1 },
      { item: "CS-11", tokens: 5000, reported: 2, of: 2 },
    ];
    const alone = snap(
      [{ id: "CS-10" }, { id: "CS-11" }],
      [
        { id: "CS-1", constraints: ["CS-10"] },
        { id: "CS-2", constraints: ["CS-11"] },
      ],
    );
    // Every dispatch reported: still lower bounds (hand-started executors
    // never reach the ledger), and nothing is shared.
    expect(tokenCaveatsOf(alone, everyOneReported)).toEqual([
      "These figures are lower bounds: executors started by hand don't reach the ledger.",
    ]);
    const shared = snap(
      [{ id: "CS-10" }, { id: "CS-11" }],
      [
        { id: "CS-1", constraints: ["CS-10", "CS-11"] },
        { id: "CS-2", constraints: ["CS-11"] },
      ],
    );
    expect([...sharedItemsOf(shared, everyOneReported)]).toEqual([
      ["CS-11", ["CS-1", "CS-2"]],
    ]);
    const caveats = tokenCaveatsOf(shared, everyOneReported);
    expect(caveats).toHaveLength(2);
    expect(caveats[1]).toMatch(/^1 item sits under more than one milestone/);
    // The scope narrows what is shared: CS-2 is out, so nothing is.
    expect(
      tokenCaveatsOf(shared, everyOneReported, (id) => id !== "CS-2"),
    ).toHaveLength(1);
    // Dispatches that reported no count are named, once some do.
    const some = [{ item: "CS-10", tokens: 1000, reported: 1, of: 3 }];
    expect(tokenCaveatsOf(alone, some)[0]).toMatch(
      /^These figures are lower bounds: 2 dispatches reported no token count, and executors started/,
    );
  });
});

describe("the Agents view as it renders (views/workAgents.tsx)", () => {
  const render = (el: ReturnType<typeof createElement>) =>
    renderToString(createElement(Root, { colorScheme: "light" }, el));
  // The page's modules add a style element to the document when loaded;
  // in Node there is none, so these tests lend them a stand-in.
  let lent = false;
  beforeAll(() => {
    if (typeof document === "undefined") {
      Object.assign(globalThis, {
        document: {
          createElement: () => ({}),
          head: { append: () => {} },
        },
      });
      lent = true;
    }
  });
  afterAll(() => {
    if (lent) {
      delete (globalThis as { document?: unknown }).document;
    }
  });
  const plain = (html: string) =>
    html
      .replace(/<[^>]+>/g, " ")
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, " ");
  const props = (s: WorkSnapshot, over: Record<string, unknown> = {}) => ({
    s,
    flight: new Map(),
    items: s.items,
    scoped: false,
    msInScope: () => true,
    search: { view: "agents" },
    set: () => {},
    proposals: false,
    releases: [],
    onRelease: () => {},
    openItem: () => {},
    openList: () => {},
    hasView: () => true,
    goView: () => {},
    ...over,
  });
  const answerOf = async (events: Record<string, unknown>[] = EVENTS) => {
    const a = await readAgents(root, {
      run: fake({ ...OK, ledger: { ok: true, total: events.length, events } }),
    });
    return a;
  };
  const sharedSnap = snap(
    [{ id: "CS-10" }, { id: "CS-11" }, { id: "CS-13" }],
    [
      { id: "CS-1", constraints: ["CS-10", "CS-11"] },
      { id: "CS-2", constraints: ["CS-11"] },
    ],
  );

  it("mounts as the page's Agents tab", async () => {
    const { workView } = await import("../bench/suite/views/workAgents.tsx");
    expect(workView).toMatchObject({
      id: "agents",
      place: "page",
      label: "Agents",
    });
  });

  it("keeps Read again enabled while a read runs, so the keyboard keeps its place", async () => {
    const { AgentsPage } = await import("../bench/suite/views/workAgents.tsx");
    const html = render(
      createElement(AgentsPage, {
        p: props(sharedSnap),
        feed: { answer: await answerOf(), reading: true },
        userAsked: true,
        onRead: () => {},
      }),
    );
    const button =
      /<button[^>]*>[^<]*(?:<[^>]+>[^<]*)*?Read again<\/button>/.exec(
        html,
      )?.[0];
    expect(button).toBeDefined();
    expect(button).not.toMatch(/\bdisabled\b/);
    expect(button).toMatch(/aria-busy="true"/);
    // The result is announced in a polite status, not by the button.
    expect(html).toMatch(/role="status"[^>]*aria-live="polite"/);
    expect(plain(html)).toMatch(/Reading again/);
  });

  it("gives every state's meaning in the page, never in a tooltip alone", async () => {
    const { AgentsPage } = await import("../bench/suite/views/workAgents.tsx");
    const html = render(
      createElement(AgentsPage, {
        p: props(sharedSnap),
        feed: { answer: await answerOf(), reading: false },
        userAsked: false,
        onRead: () => {},
      }),
    );
    const text = plain(html);
    expect(text).toMatch(
      /Queued: its checks passed; it waits for the next batch/,
    );
    expect(text).toMatch(/Approved: the owner approved its batch/);
    expect(text).toMatch(/Turned down: its checks failed/);
    expect(text).toMatch(/hatched end is the reserve/);
    expect(html).not.toMatch(/title="/);
    expect(text).toMatch(/Recently merged/);
  });

  it("names the limit that stopped dispatch and says why in words, not codes", async () => {
    const { AgentsPage } = await import("../bench/suite/views/workAgents.tsx");
    const real = await tailOf(EVENTS);
    expect(real.ledger_problems).toEqual([]);
    const html = render(
      createElement(AgentsPage, {
        p: props(sharedSnap),
        feed: { answer: await answerOf(real.events), reading: false },
        userAsked: false,
        onRead: () => {},
      }),
    );
    const text = plain(html);
    expect(text).toMatch(
      /Paused dispatch at the claude-weekly limit; the limit resets/,
    );
    expect(text).toMatch(/Resumed dispatch: the limit reset/);
    expect(text).toMatch(/Stalled \(it made no progress\), so it poked it/);
    expect(text).not.toMatch(/no_progress|budget\b.*:/);
    expect(text).toMatch(
      /The gate's mode now comes from the Quotas card's source\./,
    );
  }, 120_000);

  it("shows the token caveats when every dispatch reported, and the double count when an item is shared", async () => {
    const { AgentsPage } = await import("../bench/suite/views/workAgents.tsx");
    // Every dispatch reports tokens.
    const all = [
      D1,
      R1,
      dispatched("2026-11-20T01:00:00Z", "D-3", "CS-11"),
      reported("2026-11-20T05:00:00Z", "D-3", "CS-11", { tokens: 5000 }),
    ];
    const draw = async (s: WorkSnapshot) =>
      plain(
        render(
          createElement(AgentsPage, {
            p: props(s),
            feed: { answer: await answerOf(all), reading: false },
            userAsked: false,
            onRead: () => {},
          }),
        ),
      );
    const shared = await draw(sharedSnap);
    expect(shared).toMatch(
      /These figures are lower bounds: executors started by hand/,
    );
    expect(shared).not.toMatch(/reported no token count/);
    expect(shared).toMatch(
      /1 item sits under more than one milestone and counts in each/,
    );
    expect(shared).toMatch(/Flow's Cost card shows the same sums/);
    const alone = await draw(
      snap(
        [{ id: "CS-10" }, { id: "CS-11" }],
        [
          { id: "CS-1", constraints: ["CS-10"] },
          { id: "CS-2", constraints: ["CS-11"] },
        ],
      ),
    );
    expect(alone).toMatch(/These figures are lower bounds/);
    expect(alone).not.toMatch(/more than one milestone/);
  });

  it("keeps the last read under an error that isn't fatal, and drops it when it is", async () => {
    const { AgentsPage } = await import("../bench/suite/views/workAgents.tsx");
    const answer = await answerOf();
    const draw = (feed: Parameters<typeof AgentsPage>[0]["feed"]) =>
      render(
        createElement(AgentsPage, {
          p: props(sharedSnap),
          feed,
          userAsked: false,
          onRead: () => {},
        }),
      );
    const soft = draw({
      answer,
      error: { text: "The board's read answered 500", fatal: false },
      reading: true,
    });
    // The alert stays mounted while a read runs, with the cards beneath it.
    expect(soft).toMatch(/role="alert"/);
    expect(plain(soft)).toMatch(/couldn't be read again/);
    expect(plain(soft)).toMatch(/Showing the last read, from/);
    expect(plain(soft)).toMatch(/Merge queue/);
    const fatal = draw({
      error: { text: AGENTS_UNAVAILABLE.version, fatal: true },
      reading: false,
    });
    expect(plain(fatal)).toMatch(/records can't be shown/);
    expect(plain(fatal)).not.toMatch(/Merge queue/);
  });
});
