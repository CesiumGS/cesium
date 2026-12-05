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
  figuresNotice,
  followFigures,
  readFigures,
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
        expect(input.split("?")[0]).toBe("/docs-figures");
        figures!(
          {
            method: init.method ?? "GET",
            url: `/${input.includes("?") ? input.slice(input.indexOf("?")) : ""}`,
            headers,
          },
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

describe("figures that aren't current (CS-1774)", () => {
  /** A checkout whose figures were built on 1 December 2026, 14:30 UTC. */
  const builtCheckout = () => {
    const root = freshClone();
    const generated = join(root, "handbook", "generated");
    mkdirSync(generated, { recursive: true });
    writeFileSync(
      join(generated, "data.json"),
      JSON.stringify({ meta: { generatedAt: "2026-12-01T14:30:00.000Z" } }),
    );
    return { root, generated };
  };

  afterEach(() => vi.useRealTimers());

  it("shows no notice for current figures, a notice while a measurement waits, and none after the rebuild", async () => {
    vi.useFakeTimers();
    const { root, generated } = builtCheckout();
    // Dyno's state, faked: a measurement waits for a quiet machine, then ends.
    let measurement: string | undefined = "A measurement is waiting.";
    let finish!: () => void;
    const built = new Promise<void>((done) => (finish = done));
    const regenerate = vi.fn(async (_root: string, _full: boolean) => {
      await built;
      writeFileSync(
        join(generated, "data.json"),
        JSON.stringify({ meta: { generatedAt: "2026-12-04T09:00:00.000Z" } }),
      );
    });
    const seen: Figures[] = [];
    const following = followFigures((state) => seen.push(state), {
      fetcher: server(root, {
        regenerate,
        refusal: () => Promise.resolve(measurement),
      }),
    });
    // The notice, in its second state: stale while the measurement waits (the
    // first answer is the build starting; the second, a second later, the hold).
    await vi.advanceTimersByTimeAsync(1_000);
    const waiting = figuresNotice(seen.at(-1)!);
    expect(waiting).toMatchObject({
      title: "The figures are from an earlier build",
      rebuilding: false,
      canRebuild: false,
    });
    expect(waiting?.detail).toContain("built on 1 December 2026, 14:30 UTC");
    expect(waiting?.detail).toContain("measurement is running or waiting");
    expect(waiting?.detail).toContain("rebuilds them by itself");
    // Polling goes on, slowly, while it waits: nothing is built.
    await vi.advanceTimersByTimeAsync(15_000);
    expect(seen.at(-1)).toMatchObject({
      state: "ready",
      stale: { held: true },
    });
    expect(regenerate).not.toHaveBeenCalled();

    // The measurement ends: the next poll starts the rebuild, and the notice
    // says so while it runs, with the page's content kept.
    measurement = undefined;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(regenerate).toHaveBeenCalledTimes(1);
    expect(regenerate.mock.calls[0]![1]).toBe(false); // not in full: figures exist
    expect(figuresNotice(seen.at(-1)!)).toMatchObject({
      title: "Updating the figures",
      rebuilding: true,
      canRebuild: false,
    });
    expect(figuresNotice(seen.at(-1)!)?.detail).toContain(
      "built on 1 December 2026, 14:30 UTC",
    );

    // The rebuild ends: the figures are current and the notice goes.
    finish();
    await vi.advanceTimersByTimeAsync(1_000);
    const end = await following;
    expect(end).toMatchObject({ state: "ready" });
    expect("stale" in end && end.stale).toBeFalsy();
    expect(figuresNotice(end)).toBeUndefined();
  });

  it("shows no notice when the figures are current", async () => {
    const { root } = builtCheckout();
    const end = await followFigures(() => undefined, {
      fetcher: server(root, { regenerate: () => Promise.resolve() }),
    });
    expect(end.state).toBe("ready");
    expect(figuresNotice(end)).toBeUndefined();
  });

  it("offers Rebuild now only while a build is allowed, and keeps the figures when a rebuild fails", async () => {
    vi.useFakeTimers();
    const { root } = builtCheckout();
    let measurement: string | undefined = "A measurement is running.";
    let fail = true;
    let finish!: () => void;
    const gate = new Promise<void>((done) => (finish = done));
    const regenerate = vi.fn(() =>
      fail ? Promise.reject(new Error("exited with 1")) : gate,
    );
    const fetcher = server(root, {
      regenerate,
      refusal: () => Promise.resolve(measurement),
    });
    const seen: Figures[] = [];
    void followFigures((state) => seen.push(state), { fetcher });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(figuresNotice(seen.at(-1)!)).toMatchObject({ canRebuild: false });

    // The measurement ends and the rebuild fails: the notice says so and offers
    // the control, and the page stops polling (it waits to be asked).
    measurement = undefined;
    const failed = followFigures(() => undefined, { fetcher });
    await vi.advanceTimersByTimeAsync(5_000);
    const afterFailure = await failed;
    expect(regenerate).toHaveBeenCalledTimes(1);
    expect(figuresNotice(afterFailure)).toMatchObject({
      canRebuild: true,
      detail: expect.stringContaining("exited with 1") as string,
    });

    // With no measurement, asking rebuilds, and the rebuild is under way. (A
    // measurement that holds it after a failure is the next test.)
    fail = false;
    const done = await followFigures(() => undefined, {
      fetcher,
      rebuild: true,
      stopped: () => true,
    });
    expect(regenerate).toHaveBeenCalledTimes(2);
    expect(done).toMatchObject({ state: "building" });
    expect(figuresNotice(done)).toMatchObject({ rebuilding: true });
    finish();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(
      figuresNotice(
        await followFigures(() => undefined, { fetcher, stopped: () => true }),
      ),
    ).toBeUndefined();
  });

  it("keeps polling when a rebuild failed and a measurement then holds it, and rebuilds when that ends", async () => {
    vi.useFakeTimers();
    const { root } = builtCheckout();
    let measurement: string | undefined = "A measurement is waiting.";
    let fail = true;
    const regenerate = vi.fn(() =>
      fail ? Promise.reject(new Error("exited with 1")) : Promise.resolve(),
    );
    const fetcher = server(root, {
      regenerate,
      refusal: () => Promise.resolve(measurement),
    });
    // Held at first; the measurement ends and the rebuild fails.
    const failed = followFigures(() => undefined, { fetcher });
    await vi.advanceTimersByTimeAsync(1_000);
    measurement = undefined;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(regenerate).toHaveBeenCalledTimes(1);
    expect(figuresNotice(await failed)).toMatchObject({ canRebuild: true });

    // A measurement starts, and "Rebuild now" is pressed: held, no error left.
    measurement = "A measurement is running.";
    const seen: Figures[] = [];
    const held = followFigures((state) => seen.push(state), {
      fetcher,
      rebuild: true,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.at(-1)).toMatchObject({
      state: "ready",
      stale: { held: true },
    });
    expect(figuresNotice(seen.at(-1)!)).toMatchObject({ canRebuild: false });

    // Polling goes on while it is held, and the rebuild starts by itself.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(regenerate).toHaveBeenCalledTimes(1);
    measurement = undefined;
    fail = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(regenerate).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5_000);
    const end = await held;
    expect(end).toMatchObject({ state: "ready" });
    expect("stale" in end && end.stale).toBeFalsy();
  });

  it("runs one status check for polls inside the cache window", async () => {
    vi.useFakeTimers();
    const { root } = builtCheckout();
    const refusal = vi.fn(() => Promise.resolve<string | undefined>("Busy."));
    const fetcher = server(root, {
      regenerate: () => Promise.resolve(),
      refusal,
    });
    await followFigures(() => undefined, { fetcher, stopped: () => true });
    await Promise.all([readFigures(fetcher), readFigures(fetcher)]);
    await readFigures(fetcher);
    expect(refusal).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_500);
    await readFigures(fetcher);
    expect(refusal).toHaveBeenCalledTimes(2);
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
