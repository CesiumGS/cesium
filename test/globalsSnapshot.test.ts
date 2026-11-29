// The `unit` project puts globals back after each file (CS-1479,
// test/unitSetup.ts): on a plain object standing in for globalThis.
import { describe, expect, it } from "vitest";
import {
  putGlobalsBack,
  restoreGlobals,
  snapshotGlobals,
} from "./globalsSnapshot.ts";

describe("putting globals back", () => {
  it("removes what was added, and restores what was changed or removed", () => {
    const g: Record<PropertyKey, unknown> = { kept: 1, changed: 2, gone: 3 };
    const getter = () => "lazy";
    Object.defineProperty(g, "navigator", { get: getter, configurable: true });
    const marker = Symbol("marker");
    const before = snapshotGlobals(g);
    g.added = 4;
    g[marker] = 5;
    g.changed = 20;
    delete g.gone;
    Object.defineProperty(g, "navigator", {
      value: { gpu: {} },
      configurable: true,
    });
    expect(restoreGlobals(g, before)).toEqual([]);
    expect(Reflect.ownKeys(g).sort()).toEqual(
      ["changed", "gone", "kept", "navigator"].sort(),
    );
    expect(g).toMatchObject({ kept: 1, changed: 2, gone: 3 });
    expect(Object.getOwnPropertyDescriptor(g, "navigator")?.get).toBe(getter);
  });

  it("leaves Vitest's own globals alone", () => {
    const g: Record<string, unknown> = { __vitest_worker__: "a" };
    const before = snapshotGlobals(g);
    g.__vitest_worker__ = "b";
    g.__VITEST_MOCKER__ = "c";
    restoreGlobals(g, before);
    expect(g).toEqual({ __vitest_worker__: "b", __VITEST_MOCKER__: "c" });
  });

  it("leaves the fetch dispatcher Node installs on first use alone", () => {
    const g: Record<PropertyKey, unknown> = {};
    const before = snapshotGlobals(g);
    const dispatcher = Symbol.for("undici.globalDispatcher.1");
    Object.defineProperty(g, dispatcher, { value: {}, configurable: false });
    expect(restoreGlobals(g, before)).toEqual([]);
    expect(() => putGlobalsBack(g, before)).not.toThrow();
    expect(Object.getOwnPropertyDescriptor(g, dispatcher)?.value).toEqual({});
  });

  it("names what it can't put back: a property made non-configurable", () => {
    const g: Record<string, unknown> = {};
    const before = snapshotGlobals(g);
    Object.defineProperty(g, "stuck", { value: 1, configurable: false });
    expect(restoreGlobals(g, before)).toEqual(["stuck"]);
  });

  it("putGlobalsBack throws, naming each key it can't put back", () => {
    const g: Record<string, unknown> = { fine: 1 };
    const before = snapshotGlobals(g);
    Object.defineProperty(g, "stuck", { value: 1, configurable: false });
    Object.defineProperty(g, "alsoStuck", { value: 2, configurable: false });
    g.fine = 2;
    expect(() => putGlobalsBack(g, before)).toThrow(/"stuck", "alsoStuck"/);
    // What it could put back it did.
    expect(g.fine).toBe(1);
  });

  it("putGlobalsBack is quiet when everything goes back", () => {
    const g: Record<string, unknown> = { fine: 1 };
    const before = snapshotGlobals(g);
    g.fine = 2;
    g.added = 3;
    expect(() => putGlobalsBack(g, before)).not.toThrow();
    expect(g).toEqual({ fine: 1 });
  });
});
