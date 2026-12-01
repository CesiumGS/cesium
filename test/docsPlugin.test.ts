import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { docsPage, type DocsPageParts } from "../scripts/vitePluginDocs.ts";

// The Docs page's dev-server plugin (CS-1145): figures built on the first
// request for them, never at start; the export refused while a measurement
// runs; its endpoint only for Dyno's own page.

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});
const makeRoot = (withData: boolean) => {
  const root = mkdtempSync(join(tmpdir(), "docs-plugin-"));
  roots.push(root);
  mkdirSync(join(root, "handbook", "generated"), { recursive: true });
  if (withData) {
    writeFileSync(join(root, "handbook", "generated", "data.json"), "{}");
  }
  return root;
};

type Handler = (req: unknown, res: unknown, next: () => void) => void;
/**
 * The plugin with its costly parts replaced. The machine's own `dyno status`
 * is never read (hermetic, CS-1705): `refusal` says "no measurement" unless a
 * test says otherwise.
 */
function started(root: string, parts: Partial<DocsPageParts>) {
  const plugin = docsPage(root, {
    refusal: () => Promise.resolve(undefined),
    ...parts,
  });
  const handlers = new Map<string, Handler>();
  (plugin.configureServer as (server: unknown) => void)({
    middlewares: { use: (path: string, fn: Handler) => handlers.set(path, fn) },
  });
  const request = (
    mount: string,
    method: string,
    path: string,
    headers: Record<string, string> = {},
  ) =>
    new Promise<{ status: number; body: unknown; passed: boolean }>((done) => {
      const res = {
        statusCode: 200,
        setHeader() {},
        end(text?: string) {
          done({
            status: res.statusCode,
            body: text ? JSON.parse(text) : undefined,
            passed: false,
          });
        },
      };
      handlers.get(mount)!({ method, url: path, headers }, res, () =>
        done({ status: 0, body: undefined, passed: true }),
      );
    });
  const call = (
    method: string,
    path: string,
    headers: Record<string, string> = {},
  ) => request("/docs-export", method, path, headers);
  const figures = (method: string, headers: Record<string, string> = {}) =>
    request("/docs-figures", method, "/", headers);
  return { call, figures, handlers, plugin };
}
const own = { "x-dyno-docs": "1" };

/** A build that writes the figures, as scripts/handbookData.mjs does. */
const writes = (root: string) =>
  vi.fn((_root: string, _full: boolean, onLine?: (line: string) => void) => {
    onLine?.("building");
    writeFileSync(join(root, "handbook", "generated", "data.json"), "{}");
    return Promise.resolve();
  });

describe("the Docs page's figures", () => {
  it("starts no figure build when the server starts (a measurement server loads the plugin too)", () => {
    const regenerate = vi.fn(() => Promise.resolve());
    const refusal = vi.fn(() => Promise.resolve(undefined));
    started(makeRoot(false), { regenerate, refusal });
    expect(regenerate).not.toHaveBeenCalled();
    expect(refusal).not.toHaveBeenCalled();
  });

  it("no longer builds anything when a module is resolved: the page asks for the figures", () => {
    const { plugin } = started(makeRoot(false), {});
    expect(plugin.resolveId).toBeUndefined();
  });

  it("builds them once, on the first request: in full when there are none, else without the library build", async () => {
    const root = makeRoot(false);
    const fresh = writes(root);
    const a = started(root, { regenerate: fresh });
    expect((await a.figures("GET")).body).toMatchObject({ state: "idle" });
    const first = await a.figures("POST", own);
    expect(first.status).toBe(202);
    expect(first.body).toMatchObject({ state: "building", full: true });
    await vi.waitFor(async () =>
      expect((await a.figures("GET")).body).toMatchObject({
        state: "ready",
        lines: ["building"],
      }),
    );
    await a.figures("POST", own);
    expect(fresh).toHaveBeenCalledTimes(1);

    const again = writes(makeRoot(true));
    const b = started(roots.at(-1)!, { regenerate: again });
    await b.figures("POST", own);
    await vi.waitFor(async () =>
      expect((await b.figures("GET")).body).toMatchObject({ state: "ready" }),
    );
    expect(again.mock.calls[0]![1]).toBe(false);
  });

  it("answers a request that isn't from Dyno's own page with 403, and builds nothing", async () => {
    const regenerate = vi.fn(() => Promise.resolve());
    const { figures } = started(makeRoot(false), { regenerate });
    expect((await figures("POST")).status).toBe(403);
    expect(
      (await figures("POST", { ...own, "sec-fetch-site": "cross-site" }))
        .status,
    ).toBe(403);
    expect(regenerate).not.toHaveBeenCalled();
    expect((await figures("DELETE")).status).toBe(405);
  });

  it("while a measurement runs, uses the figures it has, or says why it can't", async () => {
    const waiting = () => Promise.resolve("A measurement is running.");
    const regenerate = vi.fn(() => Promise.resolve());
    const have = started(makeRoot(true), { regenerate, refusal: waiting });
    await have.figures("POST", own);
    await vi.waitFor(async () =>
      expect((await have.figures("GET")).body).toMatchObject({
        state: "ready",
        note: expect.stringContaining("A measurement is running.") as string,
      }),
    );
    expect(regenerate).not.toHaveBeenCalled();

    const none = started(makeRoot(false), { regenerate, refusal: waiting });
    await none.figures("POST", own);
    await vi.waitFor(async () =>
      expect((await none.figures("GET")).body).toMatchObject({
        state: "failed",
        error: expect.stringMatching(
          /aren't generated.*A measurement is running/,
        ) as string,
        command: "node scripts/handbookData.mjs",
      }),
    );
    expect(regenerate).not.toHaveBeenCalled();
  });

  it("says why a build failed, with its last lines, and starts again on the next request", async () => {
    const root = makeRoot(false);
    let fail = true;
    const regenerate = vi.fn(
      (_root: string, _full: boolean, onLine?: (line: string) => void) => {
        onLine?.("api/surface.txt: unexpected header");
        onLine?.(`reading ${root}/api/surface.txt`);
        if (fail) {
          return Promise.reject(
            new Error(`node ${root}/scripts/handbookData.mjs exited with 1`),
          );
        }
        writeFileSync(join(root, "handbook", "generated", "data.json"), "{}");
        return Promise.resolve();
      },
    );
    const { figures } = started(root, { regenerate });
    await figures("POST", own);
    await vi.waitFor(async () =>
      expect((await figures("GET")).body).toMatchObject({
        state: "failed",
        error: "node ./scripts/handbookData.mjs exited with 1",
        // Absolute paths never go out: the page's response is readable from
        // any localhost page.
        lines: [
          "api/surface.txt: unexpected header",
          "reading ./api/surface.txt",
        ],
      }),
    );
    fail = false;
    await figures("POST", own);
    await vi.waitFor(async () =>
      expect((await figures("GET")).body).toMatchObject({ state: "ready" }),
    );
    expect(regenerate).toHaveBeenCalledTimes(2);
  });

  it("fails when a build ends without writing the data", async () => {
    const { figures } = started(makeRoot(false), {
      regenerate: () => Promise.resolve(),
    });
    await figures("POST", own);
    await vi.waitFor(async () =>
      expect((await figures("GET")).body).toMatchObject({
        state: "failed",
        error: expect.stringContaining("wrote no data.json") as string,
      }),
    );
  });
});

describe("the export's endpoint", () => {
  it("refuses a request that isn't from Dyno's own page (403)", async () => {
    const { call } = started(makeRoot(true), {});
    expect((await call("POST", "/")).status).toBe(403);
    expect(
      (await call("POST", "/", { ...own, "sec-fetch-site": "cross-site" }))
        .status,
    ).toBe(403);
  });

  it("refuses while a measurement runs or waits (503), and starts nothing", async () => {
    const exportPages = vi.fn();
    const { call } = started(makeRoot(true), {
      refusal: () => Promise.resolve("A measurement is running"),
      exportPages: exportPages as unknown as DocsPageParts["exportPages"],
    });
    const out = await call("POST", "/", own);
    expect(out.status).toBe(503);
    expect(out.body).toEqual({ error: "A measurement is running" });
    expect(exportPages).not.toHaveBeenCalled();
    expect((await call("GET", "/")).body).toMatchObject({ state: "idle" });
  });

  it("runs one export at a time (202, then 409)", async () => {
    let finish!: (v: unknown) => void;
    const exportPages = vi.fn(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const { call } = started(makeRoot(true), {
      refusal: () => Promise.resolve(undefined),
      exportPages: exportPages as unknown as DocsPageParts["exportPages"],
    });
    expect((await call("POST", "/", own)).status).toBe(202);
    expect((await call("POST", "/", own)).status).toBe(409);
    expect((await call("GET", "/")).body).toMatchObject({ state: "running" });
    finish({ name: "x.html", bytes: 1, check: { ok: true, message: "ok" } });
    await vi.waitFor(async () =>
      expect((await call("GET", "/")).body).toMatchObject({ state: "done" }),
    );
  });

  it("hands out only a checked page the folder lists (404 otherwise)", async () => {
    const root = makeRoot(true);
    const dist = join(root, "handbook", "dist");
    mkdirSync(join(dist, "unchecked"), { recursive: true });
    writeFileSync(
      join(dist, "unchecked", "cesium-2.0-handbook-2026-12-01-aaaaaaaaaa.html"),
      "u",
    );
    const { call } = started(root, {});
    for (const name of [
      "..%2Fpackage.json",
      "nope.html",
      "cesium-2.0-handbook-2026-12-01-aaaaaaaaaa.html",
      "unchecked%2Fcesium-2.0-handbook-2026-12-01-aaaaaaaaaa.html",
      "%E0%A4%A",
    ]) {
      expect((await call("GET", `/file/${name}`)).status, name).toBe(404);
    }
  });

  it("passes other paths on, and refuses other methods (405)", async () => {
    const { call } = started(makeRoot(true), {});
    expect((await call("GET", "/elsewhere")).passed).toBe(true);
    expect((await call("DELETE", "/")).status).toBe(405);
  });
});
