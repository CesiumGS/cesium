// Failures as data (CS-145): `FetchError`, `isCancel`, `parseRetryAfter`,
// and a failure read back from a worker's message.
import { describe, expect, it } from "vitest";
import {
  FetchError,
  failedReply,
  failureOf,
  httpFailure,
  isCancel,
  parseRetryAfter,
  readFailure,
  requireOk,
} from "../packages/core/src/io/fetchFailure.ts";

describe("isCancel", () => {
  it("is true for an AbortError, and false for a timeout", () => {
    expect(isCancel(new DOMException("Aborted", "AbortError"))).toBe(true);
    expect(isCancel(new DOMException("timed out", "TimeoutError"))).toBe(false);
    expect(
      isCancel(new FetchError({ kind: "timeout", phase: "ttfb" }, "timed out")),
    ).toBe(false);
    expect(isCancel(new Error("boom"))).toBe(false);
    expect(isCancel(undefined)).toBe(false);
    expect(isCancel("AbortError")).toBe(false);
  });

  it("is true for an aborted signal's default reason", () => {
    const controller = new AbortController();
    controller.abort();
    expect(isCancel(controller.signal.reason)).toBe(true);
  });
});

describe("FetchError", () => {
  it("is named TimeoutError for a timeout and FetchError otherwise", () => {
    expect(new FetchError({ kind: "timeout", phase: "stall" }, "m").name).toBe(
      "TimeoutError",
    );
    expect(new FetchError({ kind: "http", status: 404 }, "m").name).toBe(
      "FetchError",
    );
  });

  it("keeps a frozen copy of its failure", () => {
    const failure = { kind: "http" as const, status: 503 };
    const error = new FetchError(failure, "m");
    expect(error.failure).toEqual(failure);
    expect(error.failure).not.toBe(failure);
    expect(Object.isFrozen(error.failure)).toBe(true);
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds", () => {
    expect(parseRetryAfter("3")).toBe(3000);
    expect(parseRetryAfter(" 120 ")).toBe(120_000);
    expect(parseRetryAfter("0")).toBe(0);
  });

  it("reads an HTTP date against now, never negative", () => {
    const now = Date.UTC(2026, 10, 24, 12, 0, 0);
    expect(parseRetryAfter("Tue, 24 Nov 2026 12:00:30 GMT", now)).toBe(30_000);
    expect(parseRetryAfter("Tue, 24 Nov 2026 11:59:00 GMT", now)).toBe(0);
  });

  it("is undefined when absent or unreadable", () => {
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter(undefined)).toBeUndefined();
    expect(parseRetryAfter("")).toBeUndefined();
    expect(parseRetryAfter("soon")).toBeUndefined();
    expect(parseRetryAfter("-3")).toBeUndefined();
    expect(parseRetryAfter("1.5")).toBeUndefined();
  });
});

describe("httpFailure", () => {
  it("carries the status and any Retry-After", () => {
    expect(
      httpFailure({
        status: 429,
        headers: new Headers({ "Retry-After": "7" }),
      }),
    ).toEqual({ kind: "http", status: 429, retryAfterMs: 7000 });
    expect(httpFailure({ status: 404, headers: new Headers() })).toEqual({
      kind: "http",
      status: 404,
    });
  });
});

describe("requireOk", () => {
  it("passes a 2xx through", () => {
    const response = new Response("x");
    expect(requireOk(response, "terrain tile")).toBe(response);
  });

  it("throws http with the status and Retry-After, naming the kind only", () => {
    let error: unknown;
    try {
      requireOk(
        new Response(null, {
          status: 503,
          headers: { "Retry-After": "4" },
        }),
        "terrain tile",
      );
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(FetchError);
    expect((error as FetchError).message).toBe("terrain tile: 503");
    expect((error as FetchError).failure).toEqual({
      kind: "http",
      status: 503,
      retryAfterMs: 4000,
    });
  });
});

describe("failedReply", () => {
  it("carries a request's failure", () => {
    expect(
      failedReply(
        3,
        new FetchError({ kind: "http", status: 503 }, "terrain tile: 503"),
      ),
    ).toEqual({
      id: 3,
      ok: false,
      error: "terrain tile: 503",
      failure: { kind: "http", status: 503 },
    });
  });

  it("keeps a timeout's phase", () => {
    expect(
      failedReply(
        4,
        new FetchError({ kind: "timeout", phase: "deadline" }, "late"),
      ).failure,
    ).toEqual({ kind: "timeout", phase: "deadline" });
  });

  it("carries no failure for a cancel, and decode for anything else", () => {
    const cancel = failedReply(5, new DOMException("Aborted", "AbortError"));
    expect(cancel).toEqual({ id: 5, ok: false, error: "Aborted" });
    expect(cancel).not.toHaveProperty("failure");
    expect(failedReply(6, new Error("bad mesh")).failure).toEqual({
      kind: "decode",
    });
    expect(failedReply(7, "odd")).toEqual({
      id: 7,
      ok: false,
      error: "odd",
      failure: { kind: "decode" },
    });
  });
});

describe("failureOf", () => {
  it("reads a FetchError given as an error's cause", () => {
    const cause = new FetchError({ kind: "timeout", phase: "stall" }, "s");
    expect(failureOf(new Error("sky pack x: fetch", { cause }))).toEqual({
      kind: "timeout",
      phase: "stall",
    });
    expect(failureOf(new Error("x", { cause: new Error("y") }))).toEqual({
      kind: "decode",
    });
  });

  it("is a FetchError's own, none for a cancel, and decode otherwise", () => {
    expect(
      failureOf(new FetchError({ kind: "network" }, "network error")),
    ).toEqual({ kind: "network" });
    expect(
      failureOf(new DOMException("Aborted", "AbortError")),
    ).toBeUndefined();
    expect(failureOf(new Error("bad glTF"))).toEqual({ kind: "decode" });
  });
});

describe("readFailure", () => {
  it("keeps only the known fields, of the right types", () => {
    expect(
      readFailure({
        kind: "timeout",
        phase: "deadline",
        url: "https://x.test/?key=1",
        status: "nope",
        retryAfterMs: -1,
      }),
    ).toEqual({ kind: "timeout", phase: "deadline" });
    expect(
      readFailure({ kind: "http", status: 503, retryAfterMs: 2000 }),
    ).toEqual({ kind: "http", status: 503, retryAfterMs: 2000 });
  });

  it("is undefined for anything that isn't a failure", () => {
    expect(readFailure(undefined)).toBeUndefined();
    expect(readFailure("http")).toBeUndefined();
    expect(readFailure({ kind: "other" })).toBeUndefined();
  });
});
