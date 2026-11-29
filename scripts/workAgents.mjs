// The agent system's records for Dyno's Agents view (CS-517): the merge
// queue with each entry's state, the quotas with what is left of each, the
// controllers' latest steps, and the tokens spent per item. Read through
// human-in-the-lead's read commands, never its files:
//
//   hitld version                       the record versions it answers in
//   hitld dashboard --json --no-write   the metrics data contract (quotas
//                                       and the dispatch gate); writes no
//                                       file and moves no digest cursor
//   hitld ledger tail                   the ledger's events, folded here
//
// It checks the versions first (the metrics data contract, version 1, and
// ledger entries, version 2) and refuses any other, so the page can say so
// plainly. Every figure keeps only the fields named below, so no host,
// session, harness reference, note, logged text, project or account
// detail reaches the page. Reads only: nothing here writes to hitld, and
// hitld runs with fixed arguments only. Nothing read from it is executed.

import { join } from "node:path";
import {
  HitldUnavailable,
  UNAVAILABLE_TEXT,
  fileKey,
  hitld,
  keptRead,
  storeOf,
} from "./workBoard.mjs";

/** The record versions the Agents view reads. */
export const AGENTS_API = Object.freeze({ metrics: 1, ledger: 2 });

/** What the page may be told when hitld can't be read: fixed words. */
export const AGENTS_UNAVAILABLE = {
  missing: UNAVAILABLE_TEXT.missing,
  version: `hitld's records aren't in the versions this page reads (the metrics data contract, version ${AGENTS_API.metrics}, and ledger entries, version ${AGENTS_API.ledger}); install the release package.json pins`,
  failed: "hitld couldn't read its records; see the dev server's log",
};

/** Why one source couldn't be read: fixed words for the page. */
export const AGENTS_UNREAD = {
  quotas: "hitld's quotas couldn't be read",
  ledger: "hitld's ledger couldn't be read",
  empty: "hitld's ledger is empty or wasn't found",
};

/** The sources, as the page names them. */
export const AGENTS_SOURCES = {
  quotas: `hitld dashboard --json --no-write (metrics data contract ${AGENTS_API.metrics})`,
  ledger: `hitld ledger tail (ledger entries ${AGENTS_API.ledger})`,
};

/** The whole ledger: the queue and the tokens are folds over all of it. */
const LEDGER_ALL = "1000000";

/** How many recent merges and controller steps the page gets. */
export const AGENTS_RECENT = 8;

/** How long a read is kept at most: quota snapshots change outside the ledger. */
export const AGENTS_MAX_AGE_MS = 30_000;

const ID = /^[A-Z][A-Z0-9]*-[1-9]\d*$/;
const BRANCH = /^[\w./-]{1,160}$/;

const str = (v, max) => {
  const t = typeof v === "string" ? v.trim() : "";
  return t ? (t.length > max ? `${t.slice(0, max - 1)}…` : t) : undefined;
};
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const bool = (v) => (typeof v === "boolean" ? v : undefined);
const time = (v) =>
  typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? v.slice(0, 40)
    : undefined;
const id = (v) => (typeof v === "string" && ID.test(v) ? v : undefined);
const branch = (v) => (typeof v === "string" && BRANCH.test(v) ? v : undefined);

/** Drop the keys whose value is undefined. */
const defined = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/**
 * hitld's record versions (`hitld version`): its release, and its ledger
 * entries' version, which must be AGENTS_API.ledger.
 */
export function checkAgentsVersion(answer) {
  const ledger = answer?.schema_versions?.["ledger-entry"];
  if (ledger !== AGENTS_API.ledger) {
    throw new HitldUnavailable(
      "version",
      `hitld's ledger entries are version ${String(ledger)}; the Agents view reads version ${AGENTS_API.ledger}`,
    );
  }
  return { hitld: str(answer?.version, 40) ?? "unknown", ledger };
}

/** The metrics data contract (`hitld dashboard --json --no-write`), checked. */
export function checkMetrics(answer) {
  const v = answer?.report?.metrics_schema_version;
  if (v !== AGENTS_API.metrics) {
    throw new HitldUnavailable(
      "version",
      `hitld's metrics data contract is version ${String(v)}; the Agents view reads version ${AGENTS_API.metrics}`,
    );
  }
  return answer.report;
}

/** One quota, cut to what the page shows. */
export function quotaOf(q) {
  const f = q?.forecast;
  return defined({
    id: str(q?.id, 60) ?? "unnamed",
    unit: str(q?.unit, 40),
    window: str(q?.window, 40),
    source: str(q?.source, 40),
    hard: bool(q?.hard),
    limit: num(q?.limit),
    reserve: num(q?.reserve),
    used: num(q?.used),
    as_of: time(q?.as_of),
    resets_at: time(q?.resets_at),
    confidence: str(q?.confidence, 40),
    headroom: num(q?.headroom),
    forecast:
      f && typeof f === "object"
        ? defined({
            burn_per_hour: num(f.burn_per_hour),
            reserve_at: time(f.reserve_at),
            limit_at: time(f.limit_at),
            before_reset: bool(f.before_reset),
          })
        : undefined,
  });
}

/**
 * The gate's reason can carry each limit's reading and a list of limits
 * with none, so it is cut long, with an ellipsis, never mid-word.
 */
export const GATE_REASON_MAX = 600;

/** The quotas and the dispatch gate from the metrics data contract. */
export function quotasOf(report) {
  const g = report?.gate ?? {};
  return {
    generated_at: time(report?.generated_at),
    gate: defined({
      mode: str(g.mode, 40),
      allow_ordinary: bool(g.allow_ordinary),
      allow_critical_path: bool(g.allow_critical_path),
      reason: str(g.reason, GATE_REASON_MAX),
    }),
    list: (Array.isArray(report?.quotas) ? report.quotas : []).map(quotaOf),
  };
}

/** The dispatch gate's events: the quota controller pausing and resuming dispatch. */
const GATE_EVENTS = new Set(["paused", "resumed"]);

/**
 * The watchdog's events: it records each step it takes as `stalled`, with
 * the ladder's step and why. The `poked`, `interrupted` and `abandoned`
 * that follow are consequences, and an orchestrator records the last two
 * by hand too, so they aren't its.
 */
const WATCHDOG_EVENTS = new Set(["stalled"]);

/**
 * The codes hitld 0.1.0-rc.1's ledger allows (its checkEventRules and
 * schema): a `stalled` event's reason and step, and a `resumed` event's
 * reason. Any other value is dropped, never shown as hitld wrote it.
 */
export const STALL_REASONS = ["no_progress", "deadline", "limit", "exited"];
export const STALL_STEPS = ["poke", "follow-up", "abandon", "ask"];
export const RESUME_REASONS = ["reset", "budget"];
const oneOf = (list, v) => (list.includes(v) ? v : undefined);

const newestFirst = (a, b) => Date.parse(b.at) - Date.parse(a.at);

/**
 * The events as they stand after corrections, as hitld's own folds read
 * them (usage.mjs's effectiveEntries): an entry that a later one
 * `corrects` is hidden, when the later one names the same item or
 * dispatch; a duplicate ID is dropped; a stray `corrects` hides nothing.
 */
export function effectiveEvents(events) {
  const list = Array.isArray(events) ? events : [];
  const firstAt = new Map();
  list.forEach((e, i) => {
    if (typeof e?.id === "string" && !firstAt.has(e.id)) {
      firstAt.set(e.id, i);
    }
  });
  const hidden = new Set();
  list.forEach((e, i) => {
    if (typeof e?.id === "string" && firstAt.get(e.id) !== i) {
      hidden.add(i);
      return;
    }
    if (typeof e?.corrects !== "string") {
      return;
    }
    const at = firstAt.get(e.corrects);
    if (at === undefined || at >= i) {
      return;
    }
    const t = list[at];
    const sameItem = e.item !== undefined && e.item === t.item;
    const sameDispatch = e.dispatch !== undefined && e.dispatch === t.dispatch;
    if (sameItem || sameDispatch) {
      hidden.add(at);
    }
  });
  return list.filter((e, i) => e !== undefined && !hidden.has(i));
}

/**
 * Fold the ledger's events into what the page shows:
 *
 * - `queue`: each item's place in the merge queue, "queued" after a
 *   passing `verified`, "rejected" after a failing one (the board's word,
 *   foldQueue), "approved" once a `merge-approved` names its branch, gone
 *   after `merged` or `reverted`, oldest first. hitld's run state has no
 *   approved state and drops a failed entry at once; the board's fold has
 *   no approved state;
 * - `landed`: the latest merges and reverts, newest first;
 * - `gate` and `watchdog`: the controllers' latest steps, newest first,
 *   in the shapes hitld writes: a `paused` names the `limit` that stopped
 *   dispatch and when it resets; a `resumed` and a `stalled` give a coded
 *   reason;
 * - everything is read after corrections (effectiveEvents);
 * - `tokens`: per item, the tokens its dispatches reported, how many of
 *   its dispatches reported tokens, and of how many.
 */
export function foldAgents(allEvents) {
  const events = effectiveEvents(allEvents);
  const queue = new Map();
  const landed = [];
  const gate = [];
  const watchdog = [];
  const tokens = new Map();
  const dispatchItem = new Map();
  const reportedTokens = new Set();
  for (const e of events ?? []) {
    const at = time(e?.at);
    if (!at || typeof e.event !== "string") {
      continue;
    }
    const item = id(e.item);
    switch (e.event) {
      case "verified":
        if (item) {
          queue.set(
            item,
            defined({
              item,
              state: e.result === "pass" ? "queued" : "rejected",
              at,
              branch: branch(e.branch),
            }),
          );
        }
        break;
      case "merge-approved":
        for (const b of Array.isArray(e.branches) ? e.branches : []) {
          for (const q of queue.values()) {
            if (q.branch === b && q.state === "queued") {
              q.state = "approved";
              q.at = at;
            }
          }
        }
        break;
      case "merged":
      case "reverted":
        if (item) {
          queue.delete(item);
          landed.push({ item, state: e.event, at });
        }
        break;
      case "dispatched": {
        const d = str(e.dispatch, 120);
        if (item && d) {
          dispatchItem.set(d, item);
          const t = tokens.get(item) ?? { item, tokens: 0, reported: 0, of: 0 };
          t.of++;
          tokens.set(item, t);
        }
        break;
      }
      case "reported": {
        const d = str(e.dispatch, 120);
        const n = num(e.tokens);
        const owner = item ?? (d ? dispatchItem.get(d) : undefined);
        if (owner && n && n > 0) {
          const t = tokens.get(owner) ?? {
            item: owner,
            tokens: 0,
            reported: 0,
            of: 0,
          };
          t.tokens += n;
          if (!d || !reportedTokens.has(d)) {
            t.reported++;
          }
          if (d) {
            reportedTokens.add(d);
          }
          tokens.set(owner, t);
        }
        break;
      }
      default:
        if (GATE_EVENTS.has(e.event)) {
          gate.push(
            defined({
              event: e.event,
              at,
              // On paused: the quota that stopped dispatch, by the policy's name.
              limit: e.event === "paused" ? str(e.limit, 60) : undefined,
              resets_at: e.event === "paused" ? time(e.resets_at) : undefined,
              // On resumed: why it lifted.
              reason:
                e.event === "resumed" ? oneOf(RESUME_REASONS, e.reason) : undefined,
            }),
          );
        } else if (WATCHDOG_EVENTS.has(e.event)) {
          watchdog.push(
            defined({
              event: e.event,
              at,
              item,
              step: oneOf(STALL_STEPS, e.step),
              reason: oneOf(STALL_REASONS, e.reason),
            }),
          );
        }
    }
  }
  const recent = (list) => list.sort(newestFirst).slice(0, AGENTS_RECENT);
  return {
    events: Array.isArray(allEvents) ? allEvents.length : 0,
    queue: [...queue.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    landed: recent(landed),
    gate: recent(gate),
    watchdog: recent(watchdog),
    tokens: [...tokens.values()]
      .map((t) => ({ ...t, of: Math.max(t.of, t.reported) }))
      .filter((t) => t.of > 0)
      .sort((a, b) => b.tokens - a.tokens || a.item.localeCompare(b.item)),
  };
}

/** One source, with when it was read, or why it couldn't be. */
async function attempt(source, why, read) {
  const at = () => new Date().toISOString();
  try {
    return { source, read_at: at(), ok: true, ...(await read()) };
  } catch (e) {
    if (e instanceof HitldUnavailable && e.reason !== "failed") {
      throw e; // hitld missing or in another version: the page says so
    }
    return { source, read_at: at(), ok: false, why };
  }
}

/**
 * The agent system's records, each source with when it was read. `run`
 * runs one hitld command with fixed arguments and answers its JSON (tests
 * give their own); `store` points the ledger's read at another private
 * store. Throws HitldUnavailable when hitld is missing or answers in
 * another version.
 */
export async function readAgents(
  root,
  { run = (args) => hitld(root, args), store } = {},
) {
  const api = checkAgentsVersion(await run(["version"]));
  const [quotas, ledger] = await Promise.all([
    attempt(AGENTS_SOURCES.quotas, AGENTS_UNREAD.quotas, async () => {
      const a = await run(["dashboard", "--json", "--no-write"]);
      if (!a?.ok) {
        throw new Error("quotas");
      }
      return quotasOf(checkMetrics(a));
    }),
    attempt(AGENTS_SOURCES.ledger, AGENTS_UNREAD.ledger, async () => {
      const a = await run([
        "ledger",
        "tail",
        "--limit",
        LEDGER_ALL,
        ...(store ? ["--store", store] : []),
      ]);
      if (!a?.ok) {
        throw new Error("ledger");
      }
      return foldAgents(Array.isArray(a.events) ? a.events : []);
    }),
  ]);
  if (ledger.ok && ledger.events === 0) {
    Object.assign(ledger, { ok: false, why: AGENTS_UNREAD.empty });
  }
  return {
    read_at: new Date().toISOString(),
    api: { ...api, metrics: AGENTS_API.metrics },
    quotas,
    ledger,
  };
}

/**
 * The dev server's reader for `/work-api/agents.json`: a read is kept
 * while the ledger file holds, and for AGENTS_MAX_AGE_MS at most, since
 * quota snapshots are written outside the ledger. `read({ fresh: true })`
 * reads anew.
 */
export function agentsReader(
  root,
  { run, store: storeOption, maxAgeMs = AGENTS_MAX_AGE_MS } = {},
) {
  let store = storeOption;
  // A read asked for again (the page's Read again) reads anew.
  let asked = 0;
  const storeReady = storeOption
    ? Promise.resolve()
    : storeOf(root).then(
        (s) => {
          store = s;
        },
        () => {},
      );
  const kept = keptRead({
    key: () =>
      `${asked} ${store ? fileKey(join(store, "ledger.jsonl")) : ""}`,
    read: () => readAgents(root, { run, store: storeOption }),
    maxAgeMs,
    wait: true,
  });
  return {
    async read({ fresh = false } = {}) {
      await storeReady;
      if (fresh) {
        asked++;
      }
      const got = kept.get();
      return "promise" in got ? got.promise : got.value;
    },
  };
}
