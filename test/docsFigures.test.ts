import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { docsPage, type DocsPageParts } from "../scripts/vitePluginDocs.ts";
import {
  followFigures,
  type Figures,
} from "../bench/suite/views/docsFigures.ts";

// The Docs page's data path on a fresh clone (CS-1705): no handbook/generated/,
// so the page asks the server for the figures, shows the build, and reaches
// its content when they are ready. Here the page's side (docsFigures.ts, which
// Docs.tsx drives) runs against the real plugin, with the build faked.

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

/** A checkout with no generated data, as a fresh clone is. */
const freshClone = () => {
  const root = mkdtempSync(join(tmpdir(), "docs-figures-"));
  roots.push(root);
  return root;
};

type Handler = (req: unknown, res: unknown, next: () => void) => void;

/** The page's `fetch`, answered by the plugin's own middleware. */
function server(root: string, parts: Partial<DocsPageParts>) {
  const plugin = docsPage(root, {
    refusal: () => Promise.resolve(undefined),
    ...parts,
  });
  let figures: Handler | undefined;
  (plugin.configureServer as (server: unknown) => void)({
    middlewares: {
      use: (path: string, fn: Handler) => {
        if (path === "/docs-figures") {
          figures = fn;
        }
      },
    },
  });
  const fetcher = (
    input: string,
    init: { method?: string; headers?: Record<string, string> } = {},
  ) =>
    new Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>(
      (done) => {
        const headers = Object.fromEntries(
          Object.entries(init.headers ?? {}).map(([k, v]) => [
            k.toLowerCase(),
            v,
          ]),
        );
        const res = {
          statusCode: 200,
          setHeader() {},
          end(text: string) {
            done({
              ok: res.statusCode < 400,
              status: res.statusCode,
              json: () => Promise.resolve(JSON.parse(text)),
            });
          },
        };
        expect(input).toBe("/docs-figures");
        figures!(
          { method: init.method ?? "GET", url: "/", headers },
          res,
          () => undefined,
        );
      },
    );
  return fetcher;
}

describe("the Docs page with no generated figures", () => {
  it("shows the build, then reaches its content once data.json is there", async () => {
    const root = freshClone();
    const generated = join(root, "handbook", "generated");
    let finish!: () => void;
    const built = new Promise<void>((resolve) => (finish = resolve));
    const regenerate = vi.fn(
      async (
        _root: string,
        _full: boolean,
        onLine?: (line: string) => void,
      ) => {
        onLine?.("building the packages");
        await built;
        mkdirSync(generated, { recursive: true });
        writeFileSync(
          join(generated, "data.json"),
          JSON.stringify({ meta: { commit: "abc1234" } }),
        );
      },
    );
    const seen: Figures[] = [];
    const wait = vi.fn(async () => {
      // Each poll, a moment of the build: it finishes on the second.
      if (wait.mock.calls.length === 2) {
        finish();
        await built;
        await new Promise((r) => setTimeout(r, 0));
      }
    });
    const end = await followFigures((state) => seen.push(state), {
      fetcher: server(root, { regenerate }),
      wait,
    });
    expect(regenerate).toHaveBeenCalledTimes(1);
    expect(regenerate.mock.calls[0]![1]).toBe(true); // in full: no figures yet
    expect(seen[0]).toMatchObject({ state: "building", full: true });
    expect(seen.filter((s) => s.state === "building").length).toBeGreaterThan(
      1,
    );
    expect(end.state).toBe("ready");
    // The state the page mounts its tabs on: the figures can be imported.
    expect(
      JSON.parse(readFileSync(join(generated, "data.json"), "utf8")),
    ).toEqual({ meta: { commit: "abc1234" } });
    expect(seen.map((s) => s.state)).not.toContain("failed");
  });

  it("says why when the build fails, with the command to run by hand, and builds again on retry", async () => {
    const root = freshClone();
    const generated = join(root, "handbook", "generated");
    let attempt = 0;
    const regenerate = vi.fn(
      (_root: string, _full: boolean, onLine?: (line: string) => void) => {
        attempt++;
        onLine?.(`attempt ${attempt}`);
        if (attempt === 1) {
          return Promise.reject(new Error("exited with 1"));
        }
        mkdirSync(generated, { recursive: true });
        writeFileSync(join(generated, "data.json"), "{}");
        return Promise.resolve();
      },
    );
    const fetcher = server(root, { regenerate });
    const wait = () => new Promise<void>((done) => setTimeout(done, 1));
    const failed = await followFigures(() => undefined, { fetcher, wait });
    expect(failed).toMatchObject({
      state: "failed",
      error: "exited with 1",
      lines: ["attempt 1"],
      command: "node scripts/handbookData.mjs",
    });
    // "Try again" is another follow: it starts a new build.
    const again = await followFigures(() => undefined, { fetcher, wait });
    expect(again.state).toBe("ready");
    expect(regenerate).toHaveBeenCalledTimes(2);
  });

  it("ends as a failure that names the reason when the server doesn't answer", async () => {
    const seen: Figures[] = [];
    const end = await followFigures((state) => seen.push(state), {
      fetcher: () => Promise.reject(new Error("fetch failed")),
    });
    expect(end).toMatchObject({
      state: "failed",
      error: expect.stringContaining("fetch failed") as string,
    });
    expect(seen).toEqual([end]);
  });

  it("stops following when the page has gone", async () => {
    const root = freshClone();
    const regenerate = vi.fn(() => new Promise<void>(() => undefined));
    let polls = 0;
    const end = await followFigures(() => undefined, {
      fetcher: server(root, { regenerate }),
      wait: () => Promise.resolve(),
      stopped: () => ++polls > 3,
    });
    expect(end.state).toBe("building");
  });
});

describe("the Docs page's source", () => {
  it("imports the tabs, which read the figures, only after the figures are ready", () => {
    const page = readFileSync(
      join(import.meta.dirname, "../bench/suite/views/Docs.tsx"),
      "utf8",
    );
    // The gate imports no tab, registry or data module statically.
    expect(page).not.toMatch(/from "[^"]*handbook\/src\/(?:data|registry)/);
    expect(page).not.toMatch(/from "\.\/DocsContent/);
    expect(page).toMatch(/import\("\.\/DocsContent\.tsx"\)/);
  });
});
