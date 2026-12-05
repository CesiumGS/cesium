/**
 * The Docs page's figures, from the page's side (CS-1705). The handbook's
 * figures (`handbook/generated/data.json`) are git-ignored, so a fresh clone
 * has none: Dyno's server builds them on the first Docs visit
 * (scripts/vitePluginDocs.ts, `/docs-figures`). The page asks for them, says
 * how the build goes, and loads the tabs, which import the figures, only when
 * they are ready. So a tab never imports a file that isn't there yet.
 *
 * No DOM or React here: a test drives it against the plugin without a browser.
 */

/**
 * Figures that are ready but older than the checkout (CS-1774): the server
 * didn't rebuild them because a measurement runs or waits for a quiet machine.
 */
export interface StaleFigures {
  /** When the figures in use were built (ISO), if the server can tell. */
  builtAt?: string;
  /** A measurement runs or waits, so a build is held back. */
  held: boolean;
  /** Why the last rebuild failed, when one did. */
  error?: string;
}

/** What `/docs-figures` answers (scripts/vitePluginDocs.ts's FiguresState). */
export type Figures = (
  | { state: "idle" }
  | {
      state: "building";
      lines: string[];
      since: string;
      full: boolean;
      /** Set while the figures already in use are being brought up to date. */
      refreshing?: { builtAt?: string };
    }
  | { state: "ready"; lines: string[]; stale?: StaleFigures }
  | { state: "failed"; lines: string[]; error: string }
) & { command?: string };

/** What the Docs page shows above its content while its figures aren't current. */
export interface FiguresNotice {
  /** One line: what is the matter. */
  title: string;
  /** Why, and what happens next. */
  detail: string;
  /** A rebuild is under way: no control, and the notice says so. */
  rebuilding: boolean;
  /** "Rebuild now" is offered: a build is allowed and none runs. */
  canRebuild: boolean;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** When the figures were built, as the notice says it: "on 1 December 2026, 14:30 UTC", or "earlier" when the time is unknown. */
export function builtOn(builtAt: string | undefined): string {
  const at = builtAt === undefined ? Number.NaN : Date.parse(builtAt);
  if (Number.isNaN(at)) {
    return "earlier";
  }
  const when = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `on ${when.getUTCDate()} ${MONTHS[when.getUTCMonth()]} ${when.getUTCFullYear()}, ${two(when.getUTCHours())}:${two(when.getUTCMinutes())} UTC`;
}

/**
 * The notice for a state, or none when the figures are current (and for every
 * state the page doesn't show its content in).
 */
export function figuresNotice(state: Figures): FiguresNotice | undefined {
  if (state.state === "building" && state.refreshing) {
    return {
      title: "Updating the figures",
      detail: `The figures on this page were built ${builtOn(state.refreshing.builtAt)}. Dyno's server is rebuilding them now, and this page updates when it is done.`,
      rebuilding: true,
      canRebuild: false,
    };
  }
  if (state.state !== "ready" || !state.stale) {
    return undefined;
  }
  const { builtAt, held, error } = state.stale;
  const from = `The figures on this page were built ${builtOn(builtAt)}, and this checkout may have changed since.`;
  if (held) {
    return {
      title: "The figures are from an earlier build",
      detail: `${from} A measurement is running or waiting for a quiet machine, so the page hasn't rebuilt them. It rebuilds them by itself when the measurement ends.`,
      rebuilding: false,
      canRebuild: false,
    };
  }
  return {
    title: "The figures are from an earlier build",
    detail: error
      ? `${from} The last rebuild failed: ${error}`
      : `${from} A rebuild is about to start.`,
    rebuilding: false,
    canRebuild: true,
  };
}

/** The same-origin header only Dyno's own page sends (CS-1145's DOCS_HEADER). */
const DOCS_HEADER = { "X-Dyno-Docs": "1" };

type Fetch = (
  input: string,
  init?: { method?: string; headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

async function answer(
  fetcher: Fetch,
  init?: Parameters<Fetch>[1],
  query = "",
): Promise<Figures> {
  const response = await fetcher(`/docs-figures${query}`, init);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(
      body.error ?? `the figures' status: ${String(response.status)}`,
    );
  }
  return (await response.json()) as Figures;
}

/** Asks the server to build the figures (once; a failed build starts again). */
export const startFigures = (fetcher: Fetch = fetch): Promise<Figures> =>
  answer(fetcher, { method: "POST", headers: DOCS_HEADER });

/**
 * "Rebuild now": asks the server to bring figures that are in use up to date.
 * It builds only when no measurement runs or waits; else the answer says the
 * build is held.
 */
export const rebuildFigures = (fetcher: Fetch = fetch): Promise<Figures> =>
  answer(fetcher, { method: "POST", headers: DOCS_HEADER }, "?rebuild=1");

/** How the build stands now. */
export const readFigures = (fetcher: Fetch = fetch): Promise<Figures> =>
  answer(fetcher);

/** Whether the figures are still changing, or can change by themselves. */
const following = (state: Figures): boolean =>
  state.state === "building" ||
  state.state === "idle" ||
  // Stale figures rebuild by themselves when the measurement ends, unless the
  // last rebuild failed and none holds them: then the page waits for "Rebuild
  // now".
  (state.state === "ready" &&
    !!state.stale &&
    (state.stale.held || !state.stale.error));

/**
 * Starts the build (or, with `rebuild`, asks to bring the figures in use up to
 * date) and follows it until the figures are current or the build failed,
 * passing each state on. Figures held back for a measurement are followed
 * too, more slowly (`staleEvery`), until the server rebuilds them. A request that can't be made (the server is
 * gone) ends as a failed state naming the reason, never a thrown error.
 */
export async function followFigures(
  onState: (state: Figures) => void,
  {
    fetcher = fetch,
    wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
    every = 1000,
    staleEvery = 5000,
    stopped = () => false,
    rebuild = false,
  }: {
    fetcher?: Fetch;
    wait?: (ms: number) => Promise<void>;
    every?: number;
    staleEvery?: number;
    stopped?: () => boolean;
    rebuild?: boolean;
  } = {},
): Promise<Figures> {
  let state: Figures;
  try {
    state = await (rebuild ? rebuildFigures(fetcher) : startFigures(fetcher));
    onState(state);
    while (following(state) && !stopped()) {
      await wait(state.state === "ready" ? staleEvery : every);
      if (stopped()) {
        break;
      }
      state = await readFigures(fetcher);
      onState(state);
    }
  } catch (error) {
    state = {
      state: "failed",
      lines: [],
      error: `Dyno's server didn't answer (${error instanceof Error ? error.message : String(error)}).`,
    };
    onState(state);
  }
  return state;
}
