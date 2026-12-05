import { Button, LinearProgress, Typography } from "@mui/material";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import "./docs.css";
import { TabBoundary } from "../../../handbook/src/TabBoundary.tsx";
import { DocsNotice } from "./DocsNotice.tsx";
import { figuresNotice, followFigures, type Figures } from "./docsFigures.ts";

/**
 * The Docs page (DESIGN.md, "Docs"). Its tabs read figures that the server
 * builds on the first visit (CS-1705): this page asks for them and says how
 * the build goes, and the tabs (DocsContent.tsx, loaded only then) open when
 * the figures are ready. A fresh clone has none, so it is a wait of a minute
 * or so, with progress. If the build fails, the page says why and offers
 * another try and the command to run by hand. Figures in use that are older
 * than the checkout (a measurement held the build back) show their tabs under
 * a notice, and the page follows them until the server has rebuilt them.
 */
const Content = lazy(() =>
  import("./DocsContent.tsx").then((m) => ({ default: m.DocsContent })),
);

const COMMAND = "node scripts/handbookData.mjs";

function Building({ state }: { state: Figures | undefined }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);
  const lines = state && "lines" in state ? state.lines : [];
  // Before the server's first answer, and while the tabs load, no claim.
  const full = state?.state === "building" ? state.full : undefined;
  return (
    <section className="docs-wait" aria-labelledby="docs-wait-title">
      <h1 id="docs-wait-title" className="docs-wait-title">
        Building the figures
      </h1>
      <Typography variant="body-md" render={<p />}>
        The Docs page reads figures from this checkout: the public API, the
        packages&apos; sizes, the benchmark results and the work items.{" "}
        {full === undefined
          ? "Loading the Docs page."
          : full
            ? "They aren't built yet, so Dyno's server is building them now. The first build includes the packages, and takes a minute or two."
            : "Dyno's server is bringing them up to date. This takes a few seconds."}
      </Typography>
      <LinearProgress aria-label="Building the figures" />
      <Typography
        variant="body-sm"
        color="textSecondary"
        render={<p />}
        role="status"
        aria-live="polite"
      >
        {lines.at(-1) ?? "Starting…"} ({seconds} s)
      </Typography>
    </section>
  );
}

function Failed({
  state,
  retry,
}: {
  state: Extract<Figures, { state: "failed" }>;
  retry: () => void;
}) {
  return (
    <section className="docs-wait" aria-labelledby="docs-wait-title">
      <h1 id="docs-wait-title" className="docs-wait-title">
        The figures couldn&apos;t be built
      </h1>
      <Typography variant="body-md" render={<p />} role="alert">
        {state.error}
      </Typography>
      {state.lines.length > 0 ? (
        <pre className="docs-wait-output" aria-label="The build's last lines">
          {state.lines.join("\n")}
        </pre>
      ) : null}
      <Typography variant="body-md" render={<p />}>
        Try again, or run <code>{state.command ?? COMMAND}</code> in a terminal
        in the repository, then reload this page.
      </Typography>
      <div>
        <Button variant="contained" onClick={retry}>
          Try again
        </Button>
      </div>
    </section>
  );
}

export function Docs() {
  const [state, setState] = useState<Figures>();
  // Bumped by "Try again" (a new build, the page starts over) and "Rebuild
  // now" (the page keeps its content while the figures are brought up to
  // date): the effect asks the server and follows the answer.
  const [attempt, setAttempt] = useState({ n: 0, rebuild: false });
  useEffect(() => {
    let live = true;
    if (!attempt.rebuild) {
      setState(undefined);
    }
    void followFigures(
      (next) => {
        if (live) {
          setState(next);
        }
      },
      { stopped: () => !live, rebuild: attempt.rebuild },
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const retry = useCallback(
    () => setAttempt((a) => ({ n: a.n + 1, rebuild: false })),
    [],
  );
  const rebuild = useCallback(
    () => setAttempt((a) => ({ n: a.n + 1, rebuild: true })),
    [],
  );
  useEffect(() => {
    if (state?.state !== "ready") {
      document.title = "Docs, Dyno";
    }
  }, [state?.state]);
  // The tabs show for ready figures, and while figures already in use are
  // rebuilt (CS-1774): the notice sits in their content column.
  if (
    state?.state === "ready" ||
    (state?.state === "building" && state.refreshing)
  ) {
    const notice = figuresNotice(state);
    return (
      <TabBoundary label="The Docs page">
        <Suspense fallback={<Building state={undefined} />}>
          <Content
            notice={
              notice ? <DocsNotice notice={notice} rebuild={rebuild} /> : null
            }
          />
        </Suspense>
      </TabBoundary>
    );
  }
  return (
    <div className="docs-gate">
      {state?.state === "failed" ? (
        <Failed state={state} retry={retry} />
      ) : (
        <Building state={state} />
      )}
    </div>
  );
}
