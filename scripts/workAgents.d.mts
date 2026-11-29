// Types for workAgents.mjs: the agent system's records for Dyno's Agents
// view, read through human-in-the-lead's read commands.

import type { UnavailableReason } from "./workBoard.mjs";

export const AGENTS_API: Readonly<{ metrics: 1; ledger: 2 }>;
export const AGENTS_UNAVAILABLE: Record<UnavailableReason, string>;
export const AGENTS_UNREAD: Record<"quotas" | "ledger" | "empty", string>;
export const AGENTS_SOURCES: Record<"quotas" | "ledger", string>;
export const AGENTS_RECENT: number;
export const AGENTS_MAX_AGE_MS: number;
export const GATE_REASON_MAX: number;
export const STALL_REASONS: readonly AgentsStallReason[];
export const STALL_STEPS: readonly AgentsStallStep[];
export const RESUME_REASONS: readonly AgentsResumeReason[];
export function effectiveEvents<T extends Record<string, unknown>>(
  events: readonly T[] | undefined,
): T[];

/** One quota, as the metrics data contract gives it, cut to what the page shows. */
export interface AgentsQuota {
  id: string;
  /** Such as "plan-percent", "tokens" or "usd". */
  unit?: string;
  /** Such as "five-hour", "weekly" or "monthly". */
  window?: string;
  /** "measured" or "declared". */
  source?: string;
  /** Asks the owner before going past it. */
  hard?: boolean;
  limit?: number;
  /** What an autonomous run never spends, in the quota's unit. */
  reserve?: number;
  used?: number;
  /** When its usage was measured. */
  as_of?: string;
  resets_at?: string;
  confidence?: string;
  /** The share of the limit left above the reserve, from 0 to 1. */
  headroom?: number;
  forecast?: {
    burn_per_hour?: number;
    reserve_at?: string;
    limit_at?: string;
    /** It reaches the limit before the window resets. */
    before_reset?: boolean;
  };
}

export interface AgentsGate {
  /** "normal", "economize", "critical_path_only" or "stop". */
  mode?: string;
  allow_ordinary?: boolean;
  allow_critical_path?: boolean;
  reason?: string;
}

/** The board's word for a failed check is "rejected" (foldQueue). */
export type AgentsQueueState = "queued" | "approved" | "rejected";

export interface AgentsQueueEntry {
  item: string;
  state: AgentsQueueState;
  /** When it reached that state. */
  at: string;
  branch?: string;
}

export interface AgentsLanded {
  item: string;
  state: "merged" | "reverted";
  at: string;
}

/** hitld 0.1.0-rc.1's reasons for lifting a pause. */
export type AgentsResumeReason = "reset" | "budget";
/** Its reasons for a stall. */
export type AgentsStallReason = "no_progress" | "deadline" | "limit" | "exited";
/** The watchdog's ladder. */
export type AgentsStallStep = "poke" | "follow-up" | "abandon" | "ask";

/** A `paused` names the limit and its reset; a `resumed` gives a reason. */
export interface AgentsGateStep {
  event: "paused" | "resumed";
  at: string;
  /** On paused: the quota that stopped dispatch, by its ID. */
  limit?: string;
  /** On paused: when that limit resets. */
  resets_at?: string;
  /** On resumed. */
  reason?: AgentsResumeReason;
}

export interface AgentsWatchdogStep {
  event: "stalled";
  at: string;
  item?: string;
  step?: AgentsStallStep;
  reason?: AgentsStallReason;
}

export interface AgentsItemTokens {
  item: string;
  tokens: number;
  /** Its dispatches that reported tokens. */
  reported: number;
  /** Its dispatches. */
  of: number;
}

export interface AgentsFold {
  events: number;
  queue: AgentsQueueEntry[];
  landed: AgentsLanded[];
  gate: AgentsGateStep[];
  watchdog: AgentsWatchdogStep[];
  tokens: AgentsItemTokens[];
}

interface Source {
  /** The command it came from, as the page names it. */
  source: string;
  read_at: string;
}

export type AgentsQuotas = Source &
  (
    | ({ ok: true } & {
        generated_at?: string;
        gate: AgentsGate;
        list: AgentsQuota[];
      })
    | { ok: false; why: string }
  );

export type AgentsLedger = Source &
  ({ ok: true } & AgentsFold | ({ ok: false; why: string } & Partial<AgentsFold>));

export interface AgentsAnswer {
  read_at: string;
  api: { hitld: string; metrics: 1; ledger: 2 };
  quotas: AgentsQuotas;
  ledger: AgentsLedger;
}

export function checkAgentsVersion(answer: unknown): {
  hitld: string;
  ledger: 2;
};
export function checkMetrics(answer: unknown): Record<string, unknown>;
export function quotaOf(q: unknown): AgentsQuota;
export function quotasOf(report: unknown): {
  generated_at?: string;
  gate: AgentsGate;
  list: AgentsQuota[];
};
export function foldAgents(
  events: ReadonlyArray<Record<string, unknown>> | undefined,
): AgentsFold;
export function readAgents(
  root: string,
  options?: {
    run?: (args: string[]) => Promise<Record<string, unknown>>;
    store?: string;
  },
): Promise<AgentsAnswer>;
export function agentsReader(
  root: string,
  options?: {
    run?: (args: string[]) => Promise<Record<string, unknown>>;
    store?: string;
    maxAgeMs?: number;
  },
): { read(options?: { fresh?: boolean }): Promise<AgentsAnswer> };
