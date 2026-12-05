// One copy of the engine per page (CS-1444): the first copy to make an
// engine or a Credential claims the page, and a second copy warns once,
// naming both and the fix. Two engines, or a Credential and an engine, from
// one copy don't warn. Node, on the fake device.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import {
  claimEngineCopy,
  engineCopy,
} from "../packages/core/src/core/engineCopy.ts";
import { fakeEngine } from "./fakeGpu.ts";

const SLOT = Symbol.for("cesium.engineCopy.v2");
const scope = globalThis as unknown as Record<symbol, unknown>;

/** The console warnings about two copies, as they were given. */
function copyWarnings(warn: { mock: { calls: unknown[][] } }): string[] {
  return warn.mock.calls
    .map((call) => String(call[0]))
    .filter((message) => message.includes("Two copies of the engine"));
}

/**
 * Makes a Credential from the module graph the engine was just loaded in
 * (fakeEngine imports it), so both are one copy.
 */
async function credential(): Promise<object> {
  const { Credential } =
    await import("../packages/core/src/io/fetchProvider.ts");
  return new Credential({ headers: { Authorization: "Bearer test" } });
}

const made: Engine[] = [];
afterEach(() => {
  for (const engine of made.splice(0)) {
    engine.destroy();
  }
  delete scope[SLOT];
  vi.restoreAllMocks();
});

describe("one copy of the engine per page", () => {
  it("doesn't warn for one copy, however often it claims the page", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const page = {};
    const copy = engineCopy("cesium 2.0.0", "aaaa");
    claimEngineCopy(copy, page);
    claimEngineCopy(copy, page);
    expect((page as Record<symbol, unknown>)[SLOT]).toBe(copy);
    expect(copyWarnings(warn)).toEqual([]);
  });

  it("warns once when a second copy claims the page, naming both builds and the fix", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const page = {};
    const first = engineCopy("cesium 2.0.0 (browser build)", "aaaa");
    const second = engineCopy("@cesium/core 2.0.0", "bbbb");
    claimEngineCopy(first, page);
    claimEngineCopy(second, page);
    claimEngineCopy(second, page);
    const warnings = copyWarnings(warn);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(first.build);
    expect(warnings[0]).toContain(second.build);
    expect(warnings[0]).toContain(
      "Import cesium's own entry points (cesium/time, cesium/ui and the others)",
    );
    expect(warnings[0]).not.toContain("file:");
    expect(warnings[0]).not.toContain("undefined");
    // The first copy keeps the page.
    expect((page as Record<symbol, unknown>)[SLOT]).toBe(first);
  });

  it("warns for two copies of one version when their tokens differ", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const page = {};
    claimEngineCopy(engineCopy("cesium 2.0.0", "same-version-1"), page);
    claimEngineCopy(engineCopy("cesium 2.0.0", "same-version-2"), page);
    expect(copyWarnings(warn)).toHaveLength(1);
  });

  it("doesn't warn when the same copy claims twice with a record of its own", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const page = {};
    claimEngineCopy(engineCopy("cesium 2.0.0", "aaaa"), page);
    claimEngineCopy(engineCopy("cesium 2.0.0", "aaaa"), page);
    expect(copyWarnings(warn)).toEqual([]);
  });

  it("prints no field as undefined when a record is partial", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const page: Record<symbol, unknown> = { [SLOT]: { format: 2 } };
    claimEngineCopy(engineCopy(undefined, "bbbb"), page);
    const warnings = copyWarnings(warn);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toContain("undefined");
    expect(warnings[0]).toContain("an unknown build");
  });

  it("doesn't throw where the global object is frozen", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const frozen = Object.freeze({});
    expect(() =>
      claimEngineCopy(engineCopy("cesium 2.0.0", "aaaa"), frozen),
    ).not.toThrow();
    expect(copyWarnings(warn)).toEqual([]);
  });

  it("makes two engines and a Credential from one copy without a warning", async () => {
    const warn = vi.spyOn(console, "warn");
    made.push(await fakeEngine());
    made.push(await fakeEngine());
    await credential();
    expect(copyWarnings(warn)).toEqual([]);
  });

  it("warns at Engine.create and at a Credential when another copy holds the page", async () => {
    const warn = vi.spyOn(console, "warn");
    const other = engineCopy("cesium 2.0.0-other", "other-token");
    scope[SLOT] = other;
    made.push(await fakeEngine());
    const atCreate = copyWarnings(warn);
    expect(atCreate).toHaveLength(1);
    expect(atCreate[0]).toContain(other.build);
    expect(atCreate[0]).toMatch(/^\[cesium\/next\] /);
    // Once per other copy: a Credential after it doesn't warn again.
    await credential();
    expect(copyWarnings(warn)).toHaveLength(1);
    // Another copy again (a new record): its own warning, from a Credential.
    scope[SLOT] = engineCopy("cesium 2.0.0-third", "third-token");
    await credential();
    expect(copyWarnings(warn)).toHaveLength(2);
  });
  it("tells two module graphs of the same file apart", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.resetModules();
    const a = await import("../packages/core/src/core/engineCopy.ts");
    vi.resetModules();
    const b = await import("../packages/core/src/core/engineCopy.ts");
    expect(a.claimEngineCopy).not.toBe(b.claimEngineCopy);
    a.claimEngineCopy();
    a.claimEngineCopy();
    expect(copyWarnings(warn)).toEqual([]);
    b.claimEngineCopy();
    expect(copyWarnings(warn)).toHaveLength(1);
  });
});
