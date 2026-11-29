import "./workAgents.css";
import { Button, CircularProgress, Typography } from "@mui/material";
import { svgRefresh } from "@stratakit/icons/refresh";
import { Icon } from "@stratakit/mui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type {
  AgentsAnswer,
  AgentsItemTokens,
} from "../../../scripts/workAgents.mjs";
import {
  GATE_MODE_TEXT,
  QUEUE_STATE_MEANS,
  QUEUE_STATE_TEXT,
  asOfText,
  gateReasonText,
  gateStepText,
  milestoneTokensOf,
  queueShownOf,
  quotaViewOf,
  tokenCaveatsOf,
  tokensHeadline,
  watchdogText,
  whenText,
} from "../workAgents.ts";
import { tokensText } from "../workFlow.ts";
import { ItemRef, type WorkViewDef, type WorkViewProps } from "./Work.tsx";

// ---------------------------------------------------------------- read

/** What the view shows: the last good read, why the last one failed, and whether one runs. */
export interface AgentsFeed {
  answer?: AgentsAnswer;
  /**
   * Why the last read failed, until one succeeds. A fatal one (hitld
   * missing, or its records in another version) drops the answer: it can't
   * be trusted. Any other keeps the last answer on the page beneath it.
   */
  error?: { text: string; fatal: boolean };
  reading: boolean;
}

/** How often an open page reads again: the server keeps a read 30 s. */
const EVERY_MS = 60_000;

/**
 * The Agents view's read: `/work-api/agents.json`, again whenever the
 * board's snapshot is, every minute while the page shows, and on Read
 * again.
 */
function useAgentsFeed(generated: string, asked: number): AgentsFeed {
  const [feed, setFeed] = useState<AgentsFeed>({ reading: true });
  const [tick, setTick] = useState(0);
  const lastAsked = useRef(asked);
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") {
        setTick((n) => n + 1);
      }
    }, EVERY_MS);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const ctl = new AbortController();
    setFeed((f) => ({ ...f, reading: true }));
    // Only Read again asks the server to read anew; the rest take its kept read.
    const fresh = asked !== lastAsked.current;
    lastAsked.current = asked;
    const failed = (text: string, fatal: boolean) =>
      setFeed((f) => ({
        answer: fatal ? undefined : f.answer,
        error: { text, fatal },
        reading: false,
      }));
    fetch(`/work-api/agents.json${fresh ? "?fresh=1" : ""}`, {
      signal: ctl.signal,
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as
          AgentsAnswer | { error?: string; reason?: string };
        if (!res.ok || !("api" in body)) {
          const b = body as { error?: string; reason?: string };
          failed(
            b.error ??
              `The agents' read answered ${res.status}: see the dev server's log`,
            b.reason === "version" || b.reason === "missing",
          );
          return;
        }
        setFeed({ answer: body, reading: false });
      })
      .catch((e: unknown) => {
        if ((e as Error).name === "AbortError") {
          return;
        }
        failed(
          "The agents' read endpoint can't be reached: it runs on Dyno's dev server only",
          false,
        );
      });
    return () => ctl.abort();
  }, [generated, asked, tick]);
  return feed;
}

// ---------------------------------------------------------------- view

/**
 * The Agents view (CS-517; DESIGN.md, "The Agents view"): the agent
 * system's records as hitld keeps them. The quotas with what is left of
 * each, the merge queue with each entry's state, the controllers' latest
 * steps, and tokens per milestone and per item. Each card names its source
 * and when it was read. Reads only.
 */
export function AgentsView(p: WorkViewProps) {
  const [asked, setAsked] = useState(0);
  const feed = useAgentsFeed(p.s.generated, asked);
  return (
    <AgentsPage
      p={p}
      feed={feed}
      userAsked={asked > 0}
      // Ignored while a read runs: the button stays where focus is.
      onRead={() => !feed.reading && setAsked((n) => n + 1)}
    />
  );
}

/** The view over what it read (its tests render this). */
export function AgentsPage({
  p,
  feed,
  userAsked,
  onRead,
}: {
  p: WorkViewProps;
  feed: AgentsFeed;
  /** Read again was pressed: its result is announced. */
  userAsked: boolean;
  onRead: () => void;
}) {
  const { answer, error, reading } = feed;
  return (
    <div className={`work-agents${reading && answer ? " reading" : ""}`}>
      <div className="work-agents-head">
        <Typography
          variant="body-sm"
          color="textSecondary"
          render={<p />}
          className="work-agents-asof"
        >
          {answer
            ? `${asOfText(answer)}. Reads only: nothing here changes hitld's records.`
            : reading
              ? "Reading hitld's records"
              : "hitld's records weren't read"}
        </Typography>
        <div className="work-agents-read">
          <span className="work-agents-status" role="status" aria-live="polite">
            {userAsked
              ? reading
                ? "Reading again"
                : answer
                  ? `Read again at ${whenText(answer.read_at)}`
                  : ""
              : ""}
          </span>
          {/* Never disabled: a disabled button drops the keyboard's focus. */}
          <Button
            variant="outlined"
            size="small"
            startIcon={<Icon href={svgRefresh} />}
            onClick={onRead}
            aria-busy={reading}
          >
            Read again
          </Button>
        </div>
      </div>

      {error && (
        <div className="work-agents-unavailable" role="alert">
          <Typography variant="subtitle-md" render={<h2 />}>
            {error.fatal
              ? "hitld's records can't be shown"
              : "hitld's records couldn't be read again"}
          </Typography>
          <Typography variant="body-md" render={<p />}>
            {error.text}.
            {answer
              ? ` Showing the last read, from ${whenText(answer.read_at)}.`
              : ""}
          </Typography>
          <Typography variant="body-sm" color="textSecondary" render={<p />}>
            This page reads hitld's metrics data contract, version 1, and its
            ledger entries, version 2, through Dyno's dev server.
          </Typography>
        </div>
      )}
      {!answer && !error && reading && (
        <div className="work-agents-loading" role="status">
          <CircularProgress size={18} />
          <Typography variant="body-sm" color="textSecondary">
            Reading hitld's quotas and ledger
          </Typography>
        </div>
      )}

      {answer && (
        <>
          <QuotasCard a={answer} scoped={p.scoped} />
          <QueueCard a={answer} p={p} />
          <ControllersCard a={answer} scoped={p.scoped} />
          <TokensCard a={answer} p={p} />
        </>
      )}
    </div>
  );
}

/** A card: its title, its question, its body and its source line. */
function Card({
  id,
  title,
  question,
  answer,
  source,
  readAt,
  extra,
  runWide,
  children,
}: {
  id: string;
  title: string;
  question: string;
  /** The card's answer in one line, under its title. */
  answer?: ReactNode;
  source: string;
  readAt: string;
  /** More on the source line, as a sentence of its own. */
  extra?: string;
  /** A scope is set and this card isn't narrowed by it. */
  runWide?: boolean;
  children: ReactNode;
}) {
  const hId = `work-agents-${id}-h`;
  return (
    <section className="work-card work-agents-card" aria-labelledby={hId}>
      <header className="work-card-head">
        <span className="work-card-titles">
          <Typography variant="subtitle-md" render={<h2 />} id={hId}>
            {title}
          </Typography>
          <Typography variant="caption-md" color="textSecondary">
            {question}
            {runWide ? " Run-wide: the scope doesn't narrow it." : ""}
          </Typography>
        </span>
      </header>
      {answer && (
        <Typography
          variant="body-md"
          render={<p />}
          className="work-agents-answer"
        >
          {answer}
        </Typography>
      )}
      {children}
      <Typography
        variant="caption-md"
        color="textSecondary"
        render={<p />}
        className="work-agents-source"
      >
        Source: <code>{source}</code>, read {whenText(readAt)}.
        {extra ? ` ${extra}` : ""}
      </Typography>
    </section>
  );
}

/** A source that couldn't be read: its fixed words. */
function Unread({ why }: { why: string }) {
  return (
    <Typography variant="body-sm" color="textSecondary" render={<p />}>
      {why.charAt(0).toUpperCase() + why.slice(1)}.
    </Typography>
  );
}

// --------------------------------------------------------------- quotas

function QuotasCard({ a, scoped }: { a: AgentsAnswer; scoped: boolean }) {
  const q = a.quotas;
  const views = useMemo(
    () => (q.ok ? q.list.map((x) => quotaViewOf(x)) : []),
    [q],
  );
  const mode = q.ok ? q.gate.mode : undefined;
  return (
    <Card
      id="quotas"
      title="Quotas"
      question="What is left of each limit, and whether the dispatch gate lets work start."
      answer={
        q.ok && mode ? (
          <>
            <span className={`work-agents-mode mode-${mode}`}>
              {GATE_MODE_TEXT[mode] ?? mode}
            </span>
            {gateReasonText(mode, q.gate.reason)
              ? ` · ${gateReasonText(mode, q.gate.reason)}`
              : ""}
          </>
        ) : undefined
      }
      source={q.source}
      readAt={q.read_at}
      extra={
        q.ok && q.generated_at
          ? `hitld reported it ${whenText(q.generated_at)}.`
          : undefined
      }
      runWide={scoped}
    >
      {!q.ok ? (
        <Unread why={q.why} />
      ) : !views.length ? (
        <Typography variant="body-sm" color="textSecondary" render={<p />}>
          No quota is declared in the project's hitld policy.
        </Typography>
      ) : (
        <>
          <ul className="work-agents-quotas">
            {views.map((v) => (
              <li key={v.id} className="work-agents-quota">
                <div className="work-agents-quota-name">
                  <span className="work-agents-quota-id">{v.id}</span>
                  <span className="work-agents-quota-kind">{v.kind}</span>
                </div>
                <Meter
                  used={v.usedShare}
                  reserve={v.reserveShare}
                  label={`${v.id}: ${v.used}`}
                />
                <div className="work-agents-quota-figures">
                  <span className={v.low ? "work-agents-low" : undefined}>
                    {v.left}
                  </span>
                  <span>{v.used}</span>
                  {v.measured && <span>{v.measured}</span>}
                  {v.resets && <span>{v.resets}</span>}
                  {v.forecast && <span>{v.forecast}</span>}
                </div>
              </li>
            ))}
          </ul>
          {views.some((v) => v.reserveShare) && (
            <Typography
              variant="caption-md"
              color="textSecondary"
              render={<p />}
              className="work-agents-note"
            >
              Each bar is the use of its limit. The hatched end is the reserve,
              which an autonomous run never spends.
            </Typography>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * A quota's use as a bar: used from the start, the reserve at the end.
 * Drawn only, so its words carry it for a screen reader.
 */
function Meter({
  used,
  reserve,
  label,
}: {
  used?: number;
  reserve?: number;
  label: string;
}) {
  if (used === undefined) {
    return null;
  }
  return (
    <div className="work-agents-meter" role="img" aria-label={label}>
      <span
        className="work-agents-meter-used"
        style={{ inlineSize: `${used * 100}%` }}
      />
      {reserve !== undefined && reserve > 0 && (
        <span
          className="work-agents-meter-reserve"
          style={{ inlineSize: `${reserve * 100}%` }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------- merge queue

/** The queue's states, in the order they read: what is closest to landing first. */
const QUEUE_STATES = ["approved", "queued", "rejected"] as const;

function QueueCard({ a, p }: { a: AgentsAnswer; p: WorkViewProps }) {
  const l = a.ledger;
  const inScope = useInScope(p);
  const queue = queueShownOf(l.queue ?? [], p.s).filter((q) => inScope(q.item));
  const landed = (l.landed ?? []).filter((q) => inScope(q.item));
  const counts = queue.reduce<Record<string, number>>((acc, q) => {
    acc[q.state] = (acc[q.state] ?? 0) + 1;
    return acc;
  }, {});
  const answer = !l.ok
    ? undefined
    : queue.length
      ? QUEUE_STATES.filter((k) => counts[k])
          .map((k) => `${counts[k]} ${QUEUE_STATE_TEXT[k].toLowerCase()}`)
          .join(", ")
      : `Nothing waits in hitld's merge queue${p.scoped ? " in the scope" : ""}.`;
  return (
    <Card
      id="queue"
      title="Merge queue"
      question="Each finished branch hitld checked, and where it stands."
      answer={answer}
      source={l.source}
      readAt={l.read_at}
    >
      {!l.ok ? (
        <Unread why={l.why} />
      ) : (
        <>
          {queue.length > 0 && (
            <ul className="work-agents-rows">
              {queue.map((q) => (
                <li key={q.item} className="work-agents-row">
                  <ItemRef id={q.item} className="work-agents-ref" />
                  <span className={`work-agents-state state-${q.state}`}>
                    {QUEUE_STATE_TEXT[q.state]}
                  </span>
                  <span className="work-agents-when">
                    since {whenText(q.at)}
                  </span>
                  {q.branch && (
                    <code className="work-agents-branch">{q.branch}</code>
                  )}
                </li>
              ))}
            </ul>
          )}
          {landed.length > 0 && (
            <>
              <Typography
                variant="body-sm"
                render={<h3 />}
                className="work-agents-sub"
              >
                Recently merged
              </Typography>
              <ul className="work-agents-rows">
                {landed.map((q) => (
                  <li key={`${q.item}-${q.at}`} className="work-agents-row">
                    <ItemRef id={q.item} className="work-agents-ref" />
                    <span className={`work-agents-state state-${q.state}`}>
                      {q.state === "merged" ? "Merged" : "Reverted"}
                    </span>
                    <span className="work-agents-when">{whenText(q.at)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <Typography
            variant="caption-md"
            color="textSecondary"
            render={<p />}
            className="work-agents-note"
          >
            {queue.length > 0 &&
              `${QUEUE_STATES.filter((k) => counts[k])
                .map((k) => `${QUEUE_STATE_TEXT[k]}: ${QUEUE_STATE_MEANS[k]}`)
                .join(". ")}. `}
            Only branches hitld's queue checked are here. A merge done by hand
            isn't in hitld's ledger, so a branch drops off once its item is
            done, and the board's Your move shows it.
          </Typography>
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------- controllers

function ControllersCard({ a, scoped }: { a: AgentsAnswer; scoped: boolean }) {
  const l = a.ledger;
  const q = a.quotas;
  const gate = l.gate ?? [];
  const watchdog = l.watchdog ?? [];
  const last = gate[0];
  return (
    <Card
      id="controllers"
      title="Controllers"
      question="The latest steps of the loops that act on hitld's measurements, and why."
      source={l.source}
      readAt={l.read_at}
      extra={
        q.ok
          ? "The gate's mode now comes from the Quotas card's source."
          : undefined
      }
      runWide={scoped}
    >
      {!l.ok ? (
        <Unread why={l.why} />
      ) : (
        <dl className="work-agents-controllers">
          <div className="work-agents-controller">
            <dt>Dispatch gate</dt>
            <dd>
              <p className="work-agents-controller-now">
                {q.ok && q.gate.mode
                  ? `Now: ${GATE_MODE_TEXT[q.gate.mode] ?? q.gate.mode}.`
                  : "Its mode now couldn't be read."}{" "}
                {last
                  ? `Last step, ${whenText(last.at)}: ${gateStepText(last)}.`
                  : "It hasn't paused or resumed dispatch since the ledger began."}
              </p>
              {gate.length > 1 && (
                <ul className="work-agents-steps">
                  {gate.slice(1).map((g) => (
                    <li key={`${g.event}-${g.at}`}>
                      <span className="work-agents-when">{whenText(g.at)}</span>
                      <span>{gateStepText(g)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
          <div className="work-agents-controller">
            <dt>Watchdog</dt>
            <dd>
              {watchdog.length ? (
                <ul className="work-agents-steps">
                  {watchdog.map((w) => (
                    <li key={`${w.event}-${w.at}-${w.item ?? ""}`}>
                      <span className="work-agents-when">{whenText(w.at)}</span>
                      <span>
                        {watchdogText(w)}
                        {w.item ? " " : ""}
                        {w.item && (
                          <ItemRef id={w.item} className="work-agents-ref" />
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="work-agents-controller-now">
                  No dispatch has stalled since the ledger began, so it has
                  taken no step.
                </p>
              )}
            </dd>
          </div>
        </dl>
      )}
      <Typography
        variant="caption-md"
        color="textSecondary"
        render={<p />}
        className="work-agents-note"
      >
        {a.api.hitld === "0.1.0-rc.1"
          ? "hitld 0.1.0-rc.1 records steps from these two controllers only. The others, and replaying them with other settings, come with its Controllers milestone (hitld control evaluate isn't built yet)."
          : `This page reads the dispatch gate's and the watchdog's steps; hitld ${a.api.hitld} may record more that it doesn't show yet.`}
      </Typography>
    </Card>
  );
}

// --------------------------------------------------------------- tokens

/** How many items the by-item list shows before "Show all". */
const FEW_ITEMS = 10;

function TokensCard({ a, p }: { a: AgentsAnswer; p: WorkViewProps }) {
  const l = a.ledger;
  const inScope = useInScope(p);
  const [all, setAll] = useState(false);
  const tokens: AgentsItemTokens[] = useMemo(
    () => (l.tokens ?? []).filter((t) => inScope(t.item)),
    [l.tokens, inScope],
  );
  const withTokens = tokens.filter((t) => t.tokens > 0);
  const byMilestone = useMemo(
    () => milestoneTokensOf(p.s, tokens, (id) => !p.scoped || p.msInScope(id)),
    [p.s, tokens, p.scoped, p.msInScope],
  );
  const caveats = useMemo(
    () => tokenCaveatsOf(p.s, tokens, (id) => !p.scoped || p.msInScope(id)),
    [p.s, tokens, p.scoped, p.msInScope],
  );
  const shown = all ? withTokens : withTokens.slice(0, FEW_ITEMS);
  return (
    <Card
      id="tokens"
      title="Tokens"
      question="What the agents spent, per milestone and per item, as their reports recorded it."
      answer={
        l.ok
          ? `${tokensHeadline(tokens)}${p.scoped ? " in the scope" : ""}.`
          : undefined
      }
      source={l.source}
      readAt={l.read_at}
    >
      {!l.ok ? (
        <Unread why={l.why} />
      ) : !withTokens.length ? (
        <Typography variant="body-sm" color="textSecondary" render={<p />}>
          Can't be told yet: an executor's report records its tokens in hitld's
          ledger, and executors started by hand don't yet.
        </Typography>
      ) : (
        <div className="work-agents-tokens">
          <div className="work-agents-tokens-col">
            <Typography
              variant="body-sm"
              render={<h3 />}
              className="work-agents-sub"
            >
              By milestone
            </Typography>
            {byMilestone.length ? (
              <ul className="work-agents-rows">
                {byMilestone.map((m) => (
                  <li key={m.id} className="work-agents-row tokens">
                    <ItemRef id={m.id} className="work-agents-ref" />
                    <span className="work-agents-num">
                      {tokensText(m.tokens, false)}
                    </span>
                    <span className="work-agents-known">
                      {m.known} of {m.items} {m.items === 1 ? "item" : "items"}{" "}
                      recorded
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Typography
                variant="body-sm"
                color="textSecondary"
                render={<p />}
              >
                None of the items with tokens is under a milestone.
              </Typography>
            )}
          </div>
          <div className="work-agents-tokens-col">
            <Typography
              variant="body-sm"
              render={<h3 />}
              className="work-agents-sub"
            >
              By item
            </Typography>
            <ul className="work-agents-rows">
              {shown.map((t) => (
                <li key={t.item} className="work-agents-row tokens">
                  <ItemRef id={t.item} className="work-agents-ref" />
                  <span className="work-agents-num">
                    {tokensText(t.tokens, false)}
                  </span>
                  <span className="work-agents-known">
                    {t.reported} of {t.of}{" "}
                    {t.of === 1 ? "dispatch" : "dispatches"} reported
                  </span>
                </li>
              ))}
            </ul>
            {withTokens.length > FEW_ITEMS && (
              <Button
                variant="text"
                size="small"
                onClick={() => setAll((x) => !x)}
                aria-expanded={all}
              >
                {all ? "Show fewer" : `Show all ${withTokens.length}`}
              </Button>
            )}
          </div>
        </div>
      )}
      {l.ok && withTokens.length > 0 && (
        <div className="work-agents-note">
          {caveats.map((c) => (
            <Typography
              key={c}
              variant="caption-md"
              color="textSecondary"
              render={<p />}
              className="work-agents-caveat"
            >
              {c}
            </Typography>
          ))}
          <Typography
            variant="caption-md"
            color="textSecondary"
            render={<p />}
            className="work-agents-caveat"
          >
            {
              "Flow's Cost card shows the same sums for the release picked, beside each milestone's appetite. "
            }
            {p.hasView("flow") && (
              <Button
                variant="text"
                size="small"
                onClick={() => p.goView("flow")}
              >
                Open Flow
              </Button>
            )}
          </Typography>
        </div>
      )}
    </Card>
  );
}

/** Whether an item is in the shell's scope (every item when none is set). */
function useInScope(p: WorkViewProps): (id: string) => boolean {
  const { scoped, items } = p;
  return useMemo(() => {
    if (!scoped) {
      return () => true;
    }
    const ids = new Set(items.map((i) => i.id));
    return (id: string) => ids.has(id);
  }, [scoped, items]);
}

/** Mounted by the shell (DESIGN.md, "The view shell"). */
export const workView: WorkViewDef = {
  id: "agents",
  label: "Agents",
  question:
    "The merge queue, the quotas, the controllers' latest steps and the tokens spent, from hitld's records",
  place: "page",
  order: 80,
  proposals: false,
  Component: AgentsView,
};
