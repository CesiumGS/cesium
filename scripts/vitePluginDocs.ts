import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";
import { fromOwnPage } from "./vitePluginRecord.ts";
import {
  exportDocs,
  exportsDirectory,
  heavyWorkRefusal,
  listExports,
  regenerateFigures,
} from "../bench/suite/docsExport.mjs";

/** The header Dyno's Docs page sends with the export request (fromOwnPage). */
const DOCS_HEADER = "X-Dyno-Docs";

/** What the plugin does that costs something, so a test can stand in for it. */
export interface DocsPageParts {
  /** Regenerates the figures; `full` includes the library build. */
  regenerate(
    root: string,
    full: boolean,
    onLine?: (line: string) => void,
  ): Promise<unknown>;
  /** Why heavy work should wait (a measurement runs or waits), if it should. */
  refusal(): Promise<string | undefined>;
  /** Builds the export. */
  exportPages: typeof exportDocs;
}

/** How long a poll reuses the last status check. */
const STATUS_CACHE_MS = 3000;

const REAL: DocsPageParts = {
  regenerate: (root, full, onLine) => regenerateFigures({ root, full, onLine }),
  refusal: () => heavyWorkRefusal(),
  exportPages: exportDocs,
};

/**
 * How the figures' build stands, as the Docs page reads it (`GET /docs-figures`).
 * `ready` means `handbook/generated/data.json` can be imported.
 */
export type FiguresState =
  | { state: "idle" }
  | {
      state: "building";
      lines: string[];
      since: string;
      full: boolean;
      /** Set while figures already in use are being brought up to date. */
      refreshing?: { builtAt?: string };
    }
  | {
      state: "ready";
      lines: string[];
      /**
       * Set when the figures in use are older than the checkout: `held` while
       * a measurement runs or waits (the build waits, then starts by itself),
       * `error` when the last rebuild failed.
       */
      stale?: { builtAt?: string; held: boolean; error?: string };
    }
  | { state: "failed"; lines: string[]; error: string };

/** What to run by hand when the page can't build the figures. */
export const FIGURES_COMMAND = "node scripts/handbookData.mjs";

/**
 * What Dyno's Docs page needs from the dev server (CS-1145, CS-1705):
 *
 * - The handbook's figures (`handbook/generated/`, from `api/surface.txt`, the
 *   import-boundary test, the library build, `bench/results` and pinned runs)
 *   are git-ignored, so a fresh clone has none. The Docs page asks for them
 *   when it opens (`POST /docs-figures`, the first visit: never when the
 *   server starts, so a measurement server (coldstart, suite, lab, images)
 *   starts no figure build), shows how the build goes (`GET /docs-figures`),
 *   and loads the tabs, which import the figures, only once they are ready.
 *   The build runs under `nice -n 5`, in full when this checkout has none yet
 *   (else without the library build), once per server. It is skipped, using
 *   the figures already there, while `dyno status` says a measurement runs or
 *   waits: they are `ready` and `stale` (with the day they were built), and
 *   each `GET` looks again, so the rebuild starts by itself when the
 *   measurement ends (CS-1774). `POST /docs-figures?rebuild=1` ("Rebuild now")
 *   asks for it at once, and still waits while a measurement runs. With no
 *   figures to use, the build fails and says why, and the page offers another
 *   try.
 * - The export to one self-contained page, on demand: `POST /docs-export`
 *   starts it (refused while a measurement runs or waits), `GET /docs-export`
 *   says how it is going, and `GET /docs-export/file/<name>` hands a checked
 *   page out. One export at a time.
 */
export function docsPage(
  root: string,
  parts: Partial<DocsPageParts> = {},
): Plugin {
  const { regenerate, refusal: check, exportPages } = { ...REAL, ...parts };
  // The status check is synchronous work (ps, ioreg), so tabs and polls that
  // ask at once share one run, and a poll reuses an answer under 3 s old.
  // A request that was asked for ("Rebuild now") shares only a run in flight.
  let shared:
    { answer: Promise<string | undefined>; doneAt?: number } | undefined;
  const refusal = (fresh = true): Promise<string | undefined> => {
    if (
      shared &&
      (shared.doneAt === undefined ||
        (!fresh && Date.now() - shared.doneAt < STATUS_CACHE_MS))
    ) {
      return shared.answer;
    }
    const entry: NonNullable<typeof shared> = { answer: check() };
    shared = entry;
    const done = () => {
      entry.doneAt = Date.now();
    };
    entry.answer.then(done, done);
    return entry.answer;
  };
  const generated = join(root, "handbook", "generated");
  let figures: FiguresState = { state: "idle" };
  // Any localhost page can read /docs-figures, so no absolute path goes out.
  const scrub = (text: string) =>
    text.replaceAll(root, ".").replaceAll(homedir(), "~");
  const lastLines = (lines: string[]) => lines.slice(-8);
  /** When the figures now in `handbook/generated` were built, if it can tell. */
  const builtAt = (): string | undefined => {
    const file = join(generated, "data.json");
    try {
      const stamp = (
        JSON.parse(readFileSync(file, "utf8")) as {
          meta?: { generatedAt?: unknown };
        }
      ).meta?.generatedAt;
      if (typeof stamp === "string" && !Number.isNaN(Date.parse(stamp))) {
        return stamp;
      }
      return statSync(file).mtime.toISOString();
    } catch {
      return undefined;
    }
  };
  const record = (lines: string[]) => (line: string) => {
    lines.push(scrub(line));
    if (lines.length > 200) {
      lines.shift();
    }
  };
  /** Brings the figures in use up to date (no measurement runs or waits). */
  const refresh = (): void => {
    const was = figures;
    if (was.state !== "ready" || !was.stale) {
      return;
    }
    const lines: string[] = [];
    figures = {
      state: "building",
      lines,
      since: new Date().toISOString(),
      full: false,
      refreshing: { builtAt: was.stale.builtAt },
    };
    void (async () => {
      try {
        await regenerate(root, false, record(lines));
        if (!existsSync(join(generated, "data.json"))) {
          throw new Error("The build finished but wrote no data.json.");
        }
        figures = { state: "ready", lines: lastLines(lines) };
      } catch (error) {
        // The figures in use still serve: the page keeps its content and
        // offers "Rebuild now", it doesn't fail.
        figures = {
          state: "ready",
          lines: lastLines(lines),
          stale: {
            builtAt: was.stale?.builtAt,
            held: false,
            error: scrub(
              error instanceof Error ? error.message : String(error),
            ),
          },
        };
      }
    })();
  };
  /**
   * Looks again at stale figures. A measurement still running or waiting
   * keeps them held; else the rebuild starts, by itself unless the last one
   * failed (then only when asked: `asked`).
   */
  const settle = async (asked: boolean): Promise<void> => {
    const was = figures;
    if (was.state !== "ready" || !was.stale) {
      return;
    }
    const waiting = await refusal(asked);
    if (figures !== was) {
      return;
    }
    if (waiting) {
      // Held again: the earlier failure is over, so the page polls and
      // rebuilds by itself when the measurement ends.
      figures = {
        ...was,
        stale: { builtAt: was.stale.builtAt, held: true },
      };
    } else if (asked || !was.stale.error) {
      refresh();
    } else {
      figures = { ...was, stale: { ...was.stale, held: false } };
    }
  };
  /** Starts the build unless one has run or runs: a failed one starts again. */
  const ensureFigures = (): void => {
    if (figures.state !== "idle" && figures.state !== "failed") {
      return;
    }
    const present = existsSync(join(generated, "data.json"));
    const lines: string[] = [];
    const building: FiguresState = {
      state: "building",
      lines,
      since: new Date().toISOString(),
      full: !present,
    };
    figures = building;
    const fail = (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      figures = {
        state: "failed",
        lines: lastLines(lines),
        error: scrub(message),
      };
    };
    void (async () => {
      const waiting = await refusal();
      if (waiting) {
        if (present) {
          figures = {
            state: "ready",
            lines: [],
            stale: { builtAt: builtAt(), held: true },
          };
          return;
        }
        throw new Error(
          `The Docs page's figures aren't generated in this checkout yet. ${waiting}`,
        );
      }
      await regenerate(root, !present, record(lines));
      if (!existsSync(join(generated, "data.json"))) {
        throw new Error("The build finished but wrote no data.json.");
      }
      figures = { state: "ready", lines: lastLines(lines) };
    })().catch(fail);
  };

  type Job =
    | { state: "idle" }
    | { state: "running"; lines: string[]; since: string }
    | {
        state: "done";
        lines: string[];
        name: string;
        bytes: number;
        message?: string;
      }
    | { state: "failed"; lines: string[]; error: string };
  let job: Job = { state: "idle" };

  return {
    name: "docs-page",
    enforce: "pre",
    configureServer(server) {
      server.middlewares.use("/docs-figures", async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (url.pathname !== "/") {
          next();
          return;
        }
        const json = (body: unknown, status = 200) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(body));
        };
        if (req.method === "POST") {
          // Starting a build is a write: only from Dyno's own page.
          if (!fromOwnPage(req.headers, DOCS_HEADER)) {
            json({ error: "not from this dev server's pages" }, 403);
            return;
          }
          ensureFigures();
          if (url.searchParams.has("rebuild")) {
            await settle(true);
          }
          json({ ...figures, command: FIGURES_COMMAND }, 202);
          return;
        }
        if (req.method === "GET") {
          await settle(false);
          json({ ...figures, command: FIGURES_COMMAND });
          return;
        }
        json({ error: "GET or POST" }, 405);
      });
      server.middlewares.use("/docs-export", (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const json = (body: unknown, status = 200) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(body));
        };
        const file = /^\/file\/([^/]+)$/.exec(url.pathname)?.[1];
        if (file !== undefined) {
          let name = "";
          try {
            name = decodeURIComponent(file);
          } catch {
            // Not a name: refused below.
          }
          // Only a page the export folder lists: the file served is the
          // listing's own entry, never a path made from the request.
          const page = listExports(root).find((e) => e.name === name);
          if (req.method !== "GET" || !page) {
            json({ error: "no such page" }, 404);
            return;
          }
          const path = join(exportsDirectory(root), page.name);
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="${page.name}"`,
          );
          createReadStream(path).pipe(res);
          return;
        }
        if (url.pathname !== "/") {
          next();
          return;
        }
        if (req.method === "POST") {
          // Starting a build is a write: only from Dyno's own page.
          if (!fromOwnPage(req.headers, DOCS_HEADER)) {
            json({ error: "not from this dev server's pages" }, 403);
            return;
          }
          if (job.state === "running") {
            json({ error: "an export is running" }, 409);
            return;
          }
          const lines: string[] = [];
          // Taken before the check, so two requests can't both pass it.
          job = { state: "running", lines, since: new Date().toISOString() };
          void refusal().then((waiting) => {
            if (waiting) {
              job = { state: "idle" };
              json({ error: waiting }, 503);
              return;
            }
            void exportPages({
              root,
              onLine: (line) => {
                lines.push(line);
                if (lines.length > 200) {
                  lines.shift();
                }
              },
            }).then(
              (out) => {
                job = {
                  state: "done",
                  lines,
                  name: out.name,
                  bytes: out.bytes,
                  message: out.check?.message,
                };
              },
              (error: unknown) => {
                job = {
                  state: "failed",
                  lines,
                  // The first line: the step that failed, not its whole output.
                  error: (error instanceof Error
                    ? error.message
                    : String(error)
                  ).split("\n")[0]!,
                };
              },
            );
            json(job, 202);
          });
          return;
        }
        if (req.method === "GET") {
          json({ ...job, exports: listExports(root) });
          return;
        }
        json({ error: "GET or POST" }, 405);
      });
    },
  };
}
