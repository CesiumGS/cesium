import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadImageRuns,
  loadTriage,
  onTriageChange,
  resetAttentionFiles,
  resetImageRuns,
  resetTriage,
  setTriage,
} from "../bench/suite/attentionFiles.ts";

/** A fake fetch that answers from a table and counts each URL. */
function fakeFetch(files: Record<string, unknown>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    return url in files
      ? { ok: true, status: 200, json: async () => files[url] }
      : { ok: false, status: 404, json: async () => ({}) };
  });
  return asked;
}

const count = (asked: string[], url: string) =>
  asked.filter((u) => u === url).length;

describe("the shell's and the Overview's shared reads", () => {
  beforeEach(resetAttentionFiles);
  afterEach(() => vi.unstubAllGlobals());

  it("asks for triage.json and images/index.json once each, however many readers and mounts", async () => {
    const asked = fakeFetch({
      "/bench-results/triage.json": { a: { status: "fixed" } },
      "/bench-results/images/index.json": { runs: ["r2.json", "r1.json"] },
    });
    // The shell mounts twice (StrictMode) and again when its runs arrive;
    // the Overview reads the same files.
    const reads = await Promise.all([
      loadTriage(),
      loadTriage(),
      loadImageRuns(),
      loadImageRuns(),
    ]);
    expect(await loadTriage()).toBe(reads[0]);
    expect(await loadImageRuns()).toEqual(["r2.json", "r1.json"]);
    expect(reads[0]).toEqual({ a: { status: "fixed" } });
    expect(count(asked, "/bench-results/triage.json")).toBe(1);
    expect(count(asked, "/bench-results/images/index.json")).toBe(1);
  });

  it("keeps a 404 (nothing yet) until something invalidates it", async () => {
    const asked = fakeFetch({});
    expect(await loadTriage()).toEqual({});
    expect(await loadTriage()).toEqual({});
    expect(await loadImageRuns()).toEqual([]);
    expect(await loadImageRuns()).toEqual([]);
    expect(asked).toHaveLength(2);
  });

  it("retries a failed read on the next read", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      calls++;
      if (calls === 1) {
        throw new Error("offline");
      }
      if (calls === 2) {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      if (calls === 3) {
        return {
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError("bad JSON");
          },
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () =>
          url.endsWith("triage.json") ? { a: { status: "fixed" } } : {},
      };
    });
    expect(await loadTriage()).toEqual({}); // throw
    expect(await loadTriage()).toEqual({}); // 500
    expect(await loadTriage()).toEqual({}); // bad JSON
    expect(await loadTriage()).toEqual({ a: { status: "fixed" } });
    expect(await loadTriage()).toEqual({ a: { status: "fixed" } });
    expect(calls).toBe(4);
  });

  it("fetches again after an invalidation", async () => {
    const asked = fakeFetch({
      "/bench-results/triage.json": {},
      "/bench-results/images/index.json": { runs: ["r1.json"] },
    });
    await loadTriage();
    await loadImageRuns();
    resetTriage();
    resetImageRuns();
    await loadTriage();
    await loadImageRuns();
    expect(count(asked, "/bench-results/triage.json")).toBe(2);
    expect(count(asked, "/bench-results/images/index.json")).toBe(2);
  });

  it("reads what an Alerts save handed over, without a request, and tells the shell", async () => {
    const asked = fakeFetch({ "/bench-results/triage.json": {} });
    expect(await loadTriage()).toEqual({});
    const heard = vi.fn();
    const off = onTriageChange(heard);
    setTriage({ a: { status: "fixed" } });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(await loadTriage()).toEqual({ a: { status: "fixed" } });
    expect(count(asked, "/bench-results/triage.json")).toBe(1);
    off();
    resetTriage();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("answers with nothing when a read throws", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    expect(await loadTriage()).toEqual({});
    expect(await loadImageRuns()).toEqual([]);
  });
});
