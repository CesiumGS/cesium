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

/** What `/docs-figures` answers (scripts/vitePluginDocs.ts's FiguresState). */
export type Figures = (
  | { state: "idle" }
  | { state: "building"; lines: string[]; since: string; full: boolean }
  | { state: "ready"; lines: string[]; note?: string }
  | { state: "failed"; lines: string[]; error: string }
) & { command?: string };

/** The same-origin header only Dyno's own page sends (CS-1145's DOCS_HEADER). */
const DOCS_HEADER = { "X-Dyno-Docs": "1" };

type Fetch = (
  input: string,
  init?: { method?: string; headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

async function answer(
  fetcher: Fetch,
  init?: Parameters<Fetch>[1],
): Promise<Figures> {
  const response = await fetcher("/docs-figures", init);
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

/** How the build stands now. */
export const readFigures = (fetcher: Fetch = fetch): Promise<Figures> =>
  answer(fetcher);

/**
 * Starts the build and follows it until the figures are ready or the build
 * failed, passing each state on. A request that can't be made (the server is
 * gone) ends as a failed state naming the reason, never a thrown error.
 */
export async function followFigures(
  onState: (state: Figures) => void,
  {
    fetcher = fetch,
    wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
    every = 1000,
    stopped = () => false,
  }: {
    fetcher?: Fetch;
    wait?: (ms: number) => Promise<void>;
    every?: number;
    stopped?: () => boolean;
  } = {},
): Promise<Figures> {
  let state: Figures;
  try {
    state = await startFigures(fetcher);
    onState(state);
    while (
      (state.state === "building" || state.state === "idle") &&
      !stopped()
    ) {
      await wait(every);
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
