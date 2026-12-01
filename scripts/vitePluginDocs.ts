import { createReadStream, existsSync } from "node:fs";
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
  regenerate(root: string, full: boolean): Promise<unknown>;
  /** Why heavy work should wait (a measurement runs or waits), if it should. */
  refusal(): Promise<string | undefined>;
  /** Builds the export. */
  exportPages: typeof exportDocs;
}

const REAL: DocsPageParts = {
  regenerate: (root, full) => regenerateFigures({ root, full }),
  refusal: () => heavyWorkRefusal(),
  exportPages: exportDocs,
};

/**
 * What Dyno's Docs page needs from the dev server (CS-1145):
 *
 * - The handbook's figures (`handbook/generated/`, from `api/surface.txt`, the
 *   import-boundary test, the library build, `bench/results` and pinned runs)
 *   are regenerated on the first request for one of them, which is the first
 *   visit to the Docs page: never when the server starts, so a measurement
 *   server (coldstart, suite, lab, images) starts no figure build. The build
 *   runs under `nice -n 5`, in full when this checkout has none yet (else
 *   without the library build), and is skipped, using the figures already
 *   there, while `dyno status` says a measurement runs or waits. With none to
 *   use, the request fails and says why.
 * - The export to one self-contained page, on demand: `POST /docs-export`
 *   starts it (refused while a measurement runs or waits), `GET /docs-export`
 *   says how it is going, and `GET /docs-export/file/<name>` hands a checked
 *   page out. One export at a time.
 */
export function docsPage(
  root: string,
  parts: Partial<DocsPageParts> = {},
): Plugin {
  const { regenerate, refusal, exportPages } = { ...REAL, ...parts };
  const generated = join(root, "handbook", "generated");
  let figures: Promise<void> | undefined;
  const ensureFigures = (): Promise<void> => {
    figures ??= (async () => {
      const present = existsSync(join(generated, "data.json"));
      const waiting = await refusal();
      if (waiting) {
        if (present) {
          return;
        }
        throw new Error(
          `The Docs page's figures aren't generated in this checkout yet. ${waiting}`,
        );
      }
      await regenerate(root, !present);
    })().catch((error: unknown) => {
      // Try again on the next request, not never.
      figures = undefined;
      throw error;
    });
    return figures;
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
    // The page imports `data.json` and `reference.json`. Resolving one is the
    // first request for it, and it may not exist yet.
    async resolveId(source) {
      if (
        /handbook\/generated\/|\.\.\/generated\/(data|reference)\.json/.test(
          source.replaceAll("\\", "/"),
        )
      ) {
        await ensureFigures();
      }
      return null;
    },
    configureServer(server) {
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
