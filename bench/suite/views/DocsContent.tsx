// First: the handbook's links take the Docs page's base before any tab builds one.
import "../../../handbook/src/dynoBase.ts";
import { setLiveViewer } from "../../../handbook/src/hostSlots.ts";
import "./docs.css";
import "../../../handbook/src/handbook.css";
import { Button, Typography } from "@mui/material";
import { svgDownload } from "@stratakit/icons/download";
import { Icon } from "@stratakit/mui";
import { unstable_NavigationList as NavigationList } from "@stratakit/structures";
import { useRouterState } from "@tanstack/react-router";
import {
  type ReactNode,
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { data, day } from "../../../handbook/src/data.ts";
import {
  FIRST,
  GROUPS,
  TABS,
  knownTab,
} from "../../../handbook/src/registry.ts";
import { TabBoundary } from "../../../handbook/src/TabBoundary.tsx";
import { DYNO_BASE } from "../../../handbook/src/nav.ts";
import { toast } from "./common.tsx";

/**
 * The Docs page (DESIGN.md, "Docs"): the engine handbook's tabs inside Dyno,
 * for the people who build 2.0 and the stakeholders who read about it. The
 * tabs and their generated figures are the handbook's own
 * (handbook/src/registry.ts, handbook/DESIGN.md); this file is their frame:
 * a list of tabs beside the page (a strip on a phone), and the export to one
 * self-contained page for readers outside Dyno.
 *
 * The address is `#/docs/<tab>/<what the tab names>`, so a link goes
 * straight to a tab, a section, a scene or an API symbol.
 */

// The live viewer for Overview's "See it run", before any tab draws.
// Lazy: the engine is another chunk, fetched when Overview draws it.
const LazyViewer = lazy(() =>
  import("./DocsViewer.tsx").then((m) => ({ default: m.DocsViewer })),
);
setLiveViewer(() => (
  <Suspense fallback={<p role="status">Loading the viewer…</p>}>
    <LazyViewer />
  </Suspense>
));

/** The docs path in the router's path: `/docs/reference/Engine` is `reference/Engine`. */
const pathIn = (pathname: string) =>
  decodeURIComponent(pathname.replace(/^\/docs\/?/, ""));

interface ExportState {
  state: "idle" | "running" | "done" | "failed";
  lines?: string[];
  name?: string;
  bytes?: number;
  message?: string;
  error?: string;
  exports?: { name: string; bytes: number; at: string }[];
}

/** The export's progress, polled while one runs. */
function useExport() {
  const [status, setStatus] = useState<ExportState>({ state: "idle" });
  /** Why the last request was refused (a measurement runs), until the next. */
  const [refused, setRefused] = useState<string>();
  const read = async () => {
    const response = await fetch("/docs-export");
    if (!response.ok) {
      throw new Error(`the export's status: ${response.status}`);
    }
    const next = (await response.json()) as ExportState;
    setStatus(next);
    return next;
  };
  useEffect(() => {
    void read().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (status.state !== "running") {
      return;
    }
    const timer = setInterval(() => {
      void read()
        .then((next) => {
          if (next.state === "done") {
            toast("The page is ready to download");
          } else if (next.state === "failed") {
            toast("The export failed", "bad");
          }
        })
        .catch(() => undefined);
    }, 1500);
    return () => clearInterval(timer);
  }, [status.state]);
  const start = async () => {
    setRefused(undefined);
    const response = await fetch("/docs-export", {
      method: "POST",
      headers: { "X-Dyno-Docs": "1" },
    });
    if (!response.ok && response.status !== 409) {
      // The server says why: a measurement runs, so the build waits.
      const why = await response
        .json()
        .then((body: { error?: string }) => body.error)
        .catch(() => undefined);
      setRefused(why ?? `The export didn't start (${response.status}).`);
      return;
    }
    setStatus({ state: "running", lines: [] });
  };
  return { status, refused, start };
}

const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const shortDay = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

type ExportControl = ReturnType<typeof useExport>;

/**
 * The export, as a quiet panel at the foot of the topic list (and of the page on
 * a narrow screen, where the list is a strip): one button, and one line that
 * says what it did last. The file's own name is its download's, never the text.
 */
function ExportPanel({
  control: { status, refused, start },
  className,
}: {
  control: ExportControl;
  className: string;
}) {
  const latest = status.exports?.[0];
  return (
    <section className={`docs-export ${className}`} aria-label="Export">
      <Button
        variant="outlined"
        size="small"
        disabled={status.state === "running"}
        onClick={() => void start()}
        endIcon={<Icon href={svgDownload} />}
      >
        {status.state === "running" ? "Building the page…" : "Export one page"}
      </Button>
      <Typography
        variant="body-sm"
        color="textSecondary"
        render={<p />}
        role="status"
        aria-live="polite"
      >
        {refused ? (
          refused
        ) : status.state === "running" ? (
          (status.lines?.at(-1) ?? "Starting…")
        ) : status.state === "failed" ? (
          <>The export failed: {status.error}</>
        ) : latest ? (
          <>
            <a
              href={`/docs-export/file/${encodeURIComponent(latest.name)}`}
              download
              title={latest.name}
            >
              Download
            </a>{" "}
            ({mb(latest.bytes)}, {shortDay.format(new Date(latest.at))}),
            checked for anything private.
          </>
        ) : (
          "One self-contained page of these tabs, checked for anything private."
        )}
      </Typography>
    </section>
  );
}

/** A path that names no topic: said plainly, with the way back, not another page in its place. */
function NoTopic({ path }: { path: string }) {
  const asked = path.split("/")[0];
  return (
    <article className="page">
      <header className="page-head">
        <h1 tabIndex={-1} id="page-title">
          No topic named &ldquo;{asked}&rdquo;
        </h1>
      </header>
      <section className="section">
        <p>
          The list has every topic in Docs. The first,{" "}
          <a href={`${DYNO_BASE}${FIRST.id}`}>{FIRST.label}</a>, is a good place
          to begin.
        </p>
      </section>
    </article>
  );
}

export function DocsContent({ notice }: { notice?: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const path = pathIn(pathname);
  const tab = knownTab(path);
  const View = tab?.view;
  // The topic's id, or "none" for a path that names none.
  const drawnId = tab?.id ?? "none";
  const exportControl = useExport();
  const top = useRef<HTMLDivElement>(null);
  // The tab last drawn, so the first draw (and a strict-mode repeat of it) moves nothing.
  const drawn = useRef<string>(undefined);
  // A layout effect, so it runs before the tab's own effects: a link to a
  // section scrolls there after this has scrolled to the top, not before.
  useLayoutEffect(() => {
    document.title = `${tab?.label ?? "No such topic"}: Docs, Dyno`;
    const before = drawn.current;
    drawn.current = drawnId;
    if (before === undefined || before === drawnId) {
      return;
    }
    // Dyno's content area scrolls, not the window. A new tab reads from its
    // top, and a keyboard or screen-reader user lands on its title.
    top.current?.closest(".content")?.scrollTo({ top: 0 });
    document.getElementById("page-title")?.focus({ preventScroll: true });
    document
      .querySelector('.docs-strip a[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest", inline: "center" });
    // Only when the tab changes.
  }, [drawnId]);
  return (
    <div className="docs docs-root" ref={top}>
      <button
        type="button"
        className="docs-skip"
        onClick={() =>
          document.getElementById("page-title")?.focus({ preventScroll: false })
        }
      >
        Skip the list of topics
      </button>
      <nav className="docs-nav" aria-label="Docs, by topic">
        {GROUPS.map((group) => (
          <div
            className="docs-nav-group"
            key={group.title}
            role="group"
            aria-labelledby={`docs-group-${group.title}`}
          >
            {/* Not a heading: the page's own title is the first heading. */}
            <p className="docs-nav-heading" id={`docs-group-${group.title}`}>
              {group.title}
            </p>
            <NavigationList.Root
              items={group.tabs.map((t) => (
                <NavigationList.Anchor
                  key={t.id}
                  href={`${DYNO_BASE}${t.id}`}
                  label={t.label}
                  active={t.id === tab?.id}
                />
              ))}
            />
          </div>
        ))}
        <ExportPanel control={exportControl} className="docs-export-list" />
      </nav>
      <nav className="docs-strip" aria-label="Docs, as a strip">
        {TABS.map((t) => (
          <a
            key={t.id}
            href={`${DYNO_BASE}${t.id}`}
            aria-current={t.id === tab?.id ? "page" : undefined}
          >
            {t.label}
          </a>
        ))}
      </nav>
      {/* Dyno's own <main> holds this page: the handbook's styles want the class. */}
      <div className="docs-body main">
        {notice}
        <TabBoundary key={drawnId} label={tab?.label ?? "No such topic"}>
          {View ? <View /> : <NoTopic path={path} />}
        </TabBoundary>
        <ExportPanel control={exportControl} className="docs-export-foot" />
        <footer className="stamp">
          <p>
            Figures from commit {data.meta.commit}, {day(data.meta.commitDate)}
            {data.meta.dirty ? ", plus uncommitted changes" : ""}. They were
            made when this page was first opened after Dyno&apos;s server
            started.
          </p>
        </footer>
      </div>
    </div>
  );
}
