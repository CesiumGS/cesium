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
function started(root: string, parts: Partial<DocsPageParts>) {
  const plugin = docsPage(root, parts);
  const handlers = new Map<string, Handler>();
  (plugin.configureServer as (server: unknown) => void)({
    middlewares: { use: (path: string, fn: Handler) => handlers.set(path, fn) },
  });
  const resolve = plugin.resolveId as (source: string) => Promise<unknown>;
  const call = (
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
      handlers.get("/docs-export")!({ method, url: path, headers }, res, () =>
        done({ status: 0, body: undefined, passed: true }),
      );
    });
  return { resolve, call, handlers };
}
const own = { "x-dyno-docs": "1" };

describe("the Docs page's figures", () => {
  it("starts no figure build when the server starts (a measurement server loads the plugin too)", () => {
    const regenerate = vi.fn(() => Promise.resolve());
    const refusal = vi.fn(() => Promise.resolve(undefined));
    started(makeRoot(false), { regenerate, refusal });
    expect(regenerate).not.toHaveBeenCalled();
    expect(refusal).not.toHaveBeenCalled();
  });

  it("builds them once, on the first request for one: in full when there are none, else without the library build", async () => {
    const fresh = vi.fn((_root: string, _full: boolean) => Promise.resolve());
    const a = started(makeRoot(false), { regenerate: fresh });
    await Promise.all([
      a.resolve("../generated/data.json"),
      a.resolve("../../generated/reference.json?raw"),
    ]);
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(fresh.mock.calls[0]![1]).toBe(true);
    await a.resolve("../generated/data.json");
    expect(fresh).toHaveBeenCalledTimes(1);

    const again = vi.fn((_root: string, _full: boolean) => Promise.resolve());
    await started(makeRoot(true), { regenerate: again }).resolve(
      "../generated/data.json",
    );
    expect(again.mock.calls[0]![1]).toBe(false);
  });

  it("leaves other imports alone", async () => {
    const regenerate = vi.fn(() => Promise.resolve());
    await started(makeRoot(false), { regenerate }).resolve("./tabs/api.tsx");
    expect(regenerate).not.toHaveBeenCalled();
  });

  it("while a measurement runs, uses the figures it has, or says why it can't", async () => {
    const regenerate = vi.fn(() => Promise.resolve());
    const refusal = () => Promise.resolve("A measurement is running");
    await started(makeRoot(true), { regenerate, refusal }).resolve(
      "../generated/data.json",
    );
    expect(regenerate).not.toHaveBeenCalled();
    await expect(
      started(makeRoot(false), { regenerate, refusal }).resolve(
        "../generated/data.json",
      ),
    ).rejects.toThrow(/aren't generated.*A measurement is running/);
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
