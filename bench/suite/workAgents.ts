/**
 * The Agents view's model (CS-517; DESIGN.md, "The Agents view"): the
 * agent system's records from `/work-api/agents.json`
 * (scripts/workAgents.mjs) shaped for the page, in words. Pure: the view
 * draws what this returns.
 */
import type {
  AgentsAnswer,
  AgentsGateStep,
  AgentsItemTokens,
  AgentsQueueEntry,
  AgentsQueueState,
  AgentsQuota,
  AgentsStallReason,
  AgentsStallStep,
  AgentsWatchdogStep,
} from "../../scripts/workAgents.mjs";
import type { WorkSnapshot } from "./work.ts";
import { tokensText } from "./workFlow.ts";

/**
 * The merge queue's states, in the board's words where it has them: the
 * board's own fold (foldQueue) says "turned down by the merge queue" for a
 * failed check.
 */
export const QUEUE_STATE_TEXT: Record<AgentsQueueState, string> = {
  queued: "Queued",
  approved: "Approved",
  rejected: "Turned down",
};

/** What each state means, shown on the card (never in a tooltip alone). */
export const QUEUE_STATE_MEANS: Record<AgentsQueueState, string> = {
  queued: "its checks passed; it waits for the next batch",
  approved: "the owner approved its batch; it waits for the queue to move main",
  rejected: "its checks failed; it went back to its executor",
};

/** The dispatch gate's modes, as hitld's dashboard names them. */
export const GATE_MODE_TEXT: Record<string, string> = {
  normal: "Normal dispatch",
  economize: "Economize",
  critical_path_only: "Critical path only",
  stop: "Stopped at the reserve",
};

/**
 * How hitld 0.1.0-rc.1's gate starts its reason in each mode (gate.mjs's
 * dispatchGate). The page shows the mode already, so the reason loses it.
 */
export const GATE_REASON_LEAD: Record<string, string> = {
  normal: "normal dispatch",
  economize: "economize",
  critical_path_only: "critical path only",
  stop: "stop at the reserve",
};

/**
 * The gate's reason without the mode it starts with:
 * "normal dispatch: claude-weekly: 50% …" → "claude-weekly: 50% …".
 */
export function gateReasonText(mode: string | undefined, reason?: string) {
  if (!reason) {
    return undefined;
  }
  const lead = mode ? GATE_REASON_LEAD[mode] : undefined;
  if (lead && reason.toLowerCase().startsWith(`${lead}:`)) {
    return reason.slice(lead.length + 1).trim() || undefined;
  }
  return reason;
}

/** The watchdog's ladder, as what it did. */
export const WATCHDOG_STEP_TEXT: Record<AgentsStallStep, string> = {
  poke: "poked it",
  "follow-up": "continued it as a follow-up",
  abandon: "abandoned it and started the item afresh",
  ask: "asked the owner",
};

/** Why a dispatch stalled, in words. */
export const STALL_REASON_TEXT: Record<AgentsStallReason, string> = {
  no_progress: "it made no progress",
  deadline: "it ran past its deadline",
  limit: "a usage limit cut it off",
  exited: "its session exited",
};

/** One watchdog step in words: "Stalled (it made no progress), so it poked it". */
export function watchdogText(w: AgentsWatchdogStep): string {
  const why = w.reason ? STALL_REASON_TEXT[w.reason] : undefined;
  const did = w.step ? WATCHDOG_STEP_TEXT[w.step] : undefined;
  return `Stalled${why ? ` (${why})` : ""}${did ? `, so it ${did}` : ""}`;
}

/**
 * One gate step in words, from what hitld 0.1.0-rc.1 records: a pause
 * names the limit that stopped dispatch and when it resets; a resume says
 * why it lifted.
 */
export function gateStepText(g: AgentsGateStep, now = Date.now()): string {
  if (g.event === "paused") {
    const at =
      g.limit && g.limit !== "unknown"
        ? `at the ${g.limit} limit`
        : "at a limit hitld couldn't name";
    return `Paused dispatch ${at}${
      g.resets_at ? `; the limit resets ${whenText(g.resets_at, now)}` : ""
    }`;
  }
  switch (g.reason) {
    case "reset":
      return "Resumed dispatch: the limit reset";
    case "budget":
      return "Resumed dispatch: the budget allows it again";
    default:
      return "Resumed dispatch";
  }
}

const UNIT_TEXT: Record<string, (n: number) => string> = {
  "plan-percent": (n) => `${round(n)}%`,
  percent: (n) => `${round(n)}%`,
  tokens: (n) => tokensText(n),
  usd: (n) => `$${n.toFixed(2)}`,
};

const round = (n: number) =>
  Math.abs(n) >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);

/** A quantity in its quota's unit: "45%", "1.2M tokens", "$12.50". */
export function amountText(n: number, unit?: string): string {
  const f = unit ? UNIT_TEXT[unit] : undefined;
  return f ? f(n) : `${round(n)}${unit ? ` ${unit}` : ""}`;
}

/** A time in words, against `now`: "14:03", "yesterday 22:35", "Thu 27 Nov 19:00". */
export function whenText(iso: string | undefined, now = Date.now()): string {
  if (!iso) {
    return "unknown";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  const clock = d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const day = (x: Date) => new Date(x).setHours(0, 0, 0, 0);
  const days = Math.round((day(new Date(now)) - day(d)) / 86_400_000);
  if (days === 0) {
    return clock;
  }
  if (days === 1) {
    return `yesterday ${clock}`;
  }
  if (days === -1) {
    return `tomorrow ${clock}`;
  }
  return `${d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  })} ${clock}`;
}

/** One quota, in words. */
export interface QuotaView {
  id: string;
  /** "Weekly · measured · low confidence". */
  kind: string;
  /** Used, the reserve and the limit as shares of the limit, from 0 to 1. */
  usedShare?: number;
  reserveShare?: number;
  /** "45% of 100% used". */
  used: string;
  /** "50% of the limit left above the 5% reserve", or why it can't be told. */
  left: string;
  /** Under the reserve's line: the gate stops ordinary dispatch. */
  low: boolean;
  /** "Resets Thu Nov 27 19:00". */
  resets?: string;
  /** "At this rate it reaches the reserve Dec 1 13:31, after the reset". */
  forecast?: string;
  measured?: string;
  hard: boolean;
}

export function quotaViewOf(q: AgentsQuota, now = Date.now()): QuotaView {
  const limit = q.limit && q.limit > 0 ? q.limit : undefined;
  const usedShare =
    limit !== undefined && q.used !== undefined
      ? Math.min(1, Math.max(0, q.used / limit))
      : undefined;
  const reserveShare =
    limit !== undefined && q.reserve !== undefined
      ? Math.min(1, Math.max(0, q.reserve / limit))
      : undefined;
  const kind = [
    q.window ? q.window[0]!.toUpperCase() + q.window.slice(1) : undefined,
    q.source,
    q.confidence ? `${q.confidence} confidence` : undefined,
    q.hard ? "hard limit: asks the owner before passing it" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  const used =
    q.used !== undefined && limit !== undefined
      ? `${amountText(q.used, q.unit)} of ${amountText(limit, q.unit)} used`
      : "Use not measured yet";
  const reserve =
    q.reserve !== undefined ? amountText(q.reserve, q.unit) : undefined;
  const left =
    q.headroom === undefined
      ? "Can't be told: no usage measured yet"
      : `${Math.round(q.headroom * 100)}% of the limit left${
          reserve ? ` above the ${reserve} reserve` : ""
        }`;
  const f = q.forecast;
  let forecast: string | undefined;
  if (f?.reserve_at) {
    const reset = q.resets_at ? Date.parse(q.resets_at) : undefined;
    const after =
      reset !== undefined && Date.parse(f.reserve_at) > reset
        ? ", after the reset"
        : "";
    forecast = `At this rate it reaches the reserve ${whenText(f.reserve_at, now)}${after}`;
  } else if (f?.limit_at) {
    forecast = `At this rate it reaches the limit ${whenText(f.limit_at, now)}`;
  }
  return {
    id: q.id,
    kind,
    usedShare,
    reserveShare,
    used,
    left,
    low: q.headroom !== undefined && q.headroom <= 0,
    resets: q.resets_at ? `Resets ${whenText(q.resets_at, now)}` : undefined,
    forecast,
    measured: q.as_of ? `measured ${whenText(q.as_of, now)}` : undefined,
    hard: Boolean(q.hard),
  };
}

/**
 * The queue entries the page shows: hitld's fold, less an entry whose item
 * is done or dropped since. A merge done by hand records no `merged` event
 * in hitld's ledger (merge-item.sh), so a verified branch would stay
 * "Queued" for good; and a turned-down branch is hitld's to drop at once.
 * The page keeps both while their item is open, and so keeps what went back
 * to its executor.
 */
export function queueShownOf(
  queue: readonly AgentsQueueEntry[],
  s: Pick<WorkSnapshot, "items">,
): AgentsQueueEntry[] {
  const closed = new Set(
    s.items
      .filter((i) => i.state === "done" || i.state === "dropped")
      .map((i) => i.id),
  );
  return queue.filter((q) => !closed.has(q.item));
}

/** Tokens spent on a milestone's items. */
export interface MilestoneTokens {
  id: string;
  tokens: number;
  /** Its items with tokens recorded, of its items. */
  known: number;
  items: number;
}

/**
 * Tokens per milestone: the tokens recorded on each milestone's items (its
 * constraints that are items), largest first; milestones with none are
 * left out. An item under two milestones counts in each.
 */
export function milestoneTokensOf(
  s: Pick<WorkSnapshot, "milestones" | "items">,
  tokens: readonly AgentsItemTokens[],
  inScope: (id: string) => boolean = () => true,
): MilestoneTokens[] {
  const byItem = new Map(tokens.map((t) => [t.item, t.tokens]));
  const isItem = new Set(s.items.map((i) => i.id));
  return s.milestones
    .filter((m) => inScope(m.id))
    .map((m) => {
      const items = [
        ...new Set(
          m.constraints.map((c) => c.id).filter((id) => isItem.has(id)),
        ),
      ];
      const known = items.filter((id) => (byItem.get(id) ?? 0) > 0);
      return {
        id: m.id,
        tokens: known.reduce((a, id) => a + byItem.get(id)!, 0),
        known: known.length,
        items: items.length,
      };
    })
    .filter((r) => r.known > 0)
    .sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id));
}

/** The view's headline for tokens: "1.7M tokens recorded on 6 items". */
export function tokensHeadline(tokens: readonly AgentsItemTokens[]): string {
  const withTokens = tokens.filter((t) => t.tokens > 0);
  if (!withTokens.length) {
    return "No tokens recorded yet";
  }
  const total = withTokens.reduce((a, t) => a + t.tokens, 0);
  return `${tokensText(total)} recorded on ${withTokens.length} ${
    withTokens.length === 1 ? "item" : "items"
  }`;
}

/** Dispatches the ledger has without a token count: their tokens can't be told. */
export function dispatchesWithoutTokens(
  tokens: readonly AgentsItemTokens[],
): number {
  return tokens.reduce((a, t) => a + (t.of - t.reported), 0);
}

/**
 * The milestones under which one item with tokens sits, when it sits under
 * more than one: its tokens count in each, so adding the milestone figures
 * counts it twice.
 */
export function sharedItemsOf(
  s: Pick<WorkSnapshot, "milestones" | "items">,
  tokens: readonly AgentsItemTokens[],
  inScope: (id: string) => boolean = () => true,
): Map<string, string[]> {
  const withTokens = new Set(
    tokens.filter((t) => t.tokens > 0).map((t) => t.item),
  );
  const isItem = new Set(s.items.map((i) => i.id));
  const under = new Map<string, Set<string>>();
  for (const m of s.milestones) {
    if (!inScope(m.id)) {
      continue;
    }
    for (const c of m.constraints) {
      if (isItem.has(c.id) && withTokens.has(c.id)) {
        under.set(c.id, (under.get(c.id) ?? new Set()).add(m.id));
      }
    }
  }
  return new Map(
    [...under]
      .filter(([, ms]) => ms.size > 1)
      .map(([id, ms]) => [id, [...ms]] as [string, string[]]),
  );
}

/**
 * The caveats the tokens card owes its figures, each only when it applies:
 * they are lower bounds always (an executor started by hand never reaches
 * the ledger), and name the dispatches that reported no count when some
 * did; and an item under two milestones counts in each.
 */
export function tokenCaveatsOf(
  s: Pick<WorkSnapshot, "milestones" | "items">,
  tokens: readonly AgentsItemTokens[],
  inScope: (id: string) => boolean = () => true,
): string[] {
  const out: string[] = [];
  const missing = dispatchesWithoutTokens(tokens);
  out.push(
    missing > 0
      ? `These figures are lower bounds: ${missing} ${missing === 1 ? "dispatch" : "dispatches"} reported no token count, and executors started by hand don't reach the ledger.`
      : "These figures are lower bounds: executors started by hand don't reach the ledger.",
  );
  const shared = sharedItemsOf(s, tokens, inScope);
  if (shared.size) {
    out.push(
      `${shared.size} ${shared.size === 1 ? "item sits" : "items sit"} under more than one milestone and counts in each, so the milestone figures add up to more than the items' total.`,
    );
  }
  return out;
}

/** The line under the page's title: which hitld, which versions, read when. */
export function asOfText(a: AgentsAnswer, now = Date.now()): string {
  return `Read from hitld ${a.api.hitld} (metrics data contract ${a.api.metrics}, ledger entries ${a.api.ledger}) at ${whenText(a.read_at, now)}`;
}
