// 2.0 has no `requestRender()` (CS-1775): every change that shows wakes the
// on-demand loop itself (test/onDemandSetters.test.ts), so there is nothing to
// request. This fails if the name comes back as a public export, or as a
// public member of any public class, interface or type, as the TypeScript
// checker lists them from the umbrella's entries (scripts/surfaceMap.mjs).
import { describe, expect, it } from "vitest";
import { memberRows, surfaceLines } from "../scripts/surfaceMap.mjs";
import { Engine } from "../packages/core/src/scene/Engine.ts";
import { View } from "../packages/core/src/scene/View.ts";

/** Names that would bring the request back. */
const GONE = /^(?:static\.)?requestRender$/;

const exports = surfaceLines()
  .slice(1)
  .map((line) => {
    const [entry, name, kind] = line.split("\t") as [string, string, string];
    return { entry, name, kinds: kind.split("+") };
  });

describe("requestRender is not public (CS-1775)", () => {
  it("is no public export", () => {
    expect(
      exports
        .filter((e) => GONE.test(e.name.split(".").at(-1)!))
        .map((e) => `${e.entry} ${e.name}`),
    ).toEqual([]);
  });

  it("is no public member of a public class, interface or type", () => {
    const owners = exports.filter((e) =>
      e.kinds.some((k) => k === "class" || k === "interface" || k === "type"),
    );
    expect(owners.length).toBeGreaterThan(100);
    const rows = memberRows(owners);
    expect(rows.length).toBeGreaterThan(1000);
    expect(
      rows
        .filter((row) => GONE.test(row.name))
        .map((row) => `${row.entry} ${row.owner}.${row.name}`),
    ).toEqual([]);
  });

  it("is no member of an engine or a view at run time either", () => {
    expect("requestRender" in Engine.prototype).toBe(false);
    expect("requestRender" in View.prototype).toBe(false);
  });
});
