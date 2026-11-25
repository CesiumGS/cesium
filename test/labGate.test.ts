// CS-581: the irWgsl browser suite joins the gate for changes under
// packages/core/src/ir, and a failing case blocks it with its size.
import { describe, expect, it } from "vitest";
import {
  gateOutcome,
  gateReport,
  gatedSuites,
  suitesToRun,
  LAB_GATES,
} from "../bench/suite/labGate.mjs";

const row = (over: Record<string, unknown> = {}) => ({
  name: "add",
  rows: 4,
  compared: 4,
  skipped: 0,
  tolerance: { abs: 1e-6, rel: 1e-6 },
  maxAbs: 1e-7,
  maxRel: 1e-7,
  worstRatio: 0.1,
  worst: null,
  compileMessages: [],
  pass: true,
  ...over,
});

describe("which gated suites a change runs", () => {
  it("a path under packages/core/src/ir selects irWgsl", () => {
    expect(gatedSuites(["packages/core/src/ir/emitWgsl.ts"])).toEqual([
      "irWgsl",
    ]);
    expect(
      gatedSuites(["README.md", "packages/core/src/ir/wgslCases.ts"]),
    ).toEqual(["irWgsl"]);
  });

  it("a path outside it, or one that only shares its prefix, selects none", () => {
    expect(gatedSuites(["packages/core/src/scene/World.ts"])).toEqual([]);
    expect(gatedSuites(["packages/core/src/irx/other.ts"])).toEqual([]);
    expect(gatedSuites(["packages/core/src/ir.ts"])).toEqual([]);
    expect(gatedSuites([])).toEqual([]);
  });

  it("--changed adds the gated suites to those named, once, and runs none when none apply", () => {
    expect(suitesToRun([], ["packages/core/src/ir/Builder.ts"])).toEqual([
      "irWgsl",
    ]);
    expect(
      suitesToRun(["irWgsl", "parity"], ["packages/core/src/ir/Builder.ts"]),
    ).toEqual(["irWgsl", "parity"]);
    expect(suitesToRun(["parity"], ["docs/x.md"])).toEqual(["parity"]);
    expect(suitesToRun([], ["docs/x.md"])).toEqual([]);
  });

  it("names a suite the Lab has", async () => {
    const { LAB_SUITES } = await import("../bench/suite/commands/lab.mjs");
    for (const g of LAB_GATES) {
      expect(LAB_SUITES).toContain(g.id);
    }
  });
});

describe("a failing case blocks, naming the case and by how much", () => {
  it("exits 0 and reports the worst error ratio when every case passes", () => {
    const out = gateOutcome(
      { irWgsl: [row(), row({ name: "mul", worstRatio: 0.497 })] },
      { vendor: "apple", architecture: "metal-3" },
    );
    expect(out.exitCode).toBe(0);
    expect(out.gates[0]).toMatchObject({
      cases: 2,
      worstRatio: 0.497,
      worstCase: "mul",
    });
    expect(out.lines[0]).toMatch(/2 of 2 cases pass on apple metal-3/);
    expect(out.lines[0]).toMatch(/worst error ratio 0\.497 \(mul\)/);
  });

  it("exits 1 for an op case over its tolerance, with ratio, tolerance and values", () => {
    const out = gateOutcome({
      irWgsl: [
        row(),
        row({
          name: "sin",
          pass: false,
          worstRatio: 1.75,
          maxAbs: 3e-6,
          worst: { row: 2, lane: 1, gpu: 0.5, cpu: 0.4999 },
        }),
      ],
    });
    expect(out.exitCode).toBe(1);
    const fail = out.lines.find((l) => l.includes("FAIL"));
    expect(fail).toContain("FAIL irWgsl sin");
    expect(fail).toContain("worst error ratio 1.75");
    expect(fail).toContain("row 2, lane 1");
    expect(fail).toContain("GPU 0.5");
  });

  it("names the worst bound of a failing route case", () => {
    const bound = (worstRatio: number) => ({
      bound: { abs: 1e-3, rel: 0 },
      compared: 8,
      maxAbs: 1e-3 * worstRatio,
      worstRatio,
      worst: { row: 0, lane: 2, gpu: 1, cpu: 2 },
    });
    const r = gateReport("irWgsl", [
      {
        name: "route enu",
        pass: false,
        compared: 8,
        compileMessages: [],
        worstRatio: 3,
        position: bound(0.5),
        center: bound(3),
        inputs: bound(0.1),
        jacobian: bound(0.2),
        drawn: null,
      },
    ]);
    expect(r.failed[0]?.why).toMatch(
      /^center worst error ratio 3 of its bound/,
    );
  });

  it("fails a case that did not compile, one that compared nothing, and a suite with no cases", () => {
    const compile = gateReport("irWgsl", [
      row({ pass: false, compileMessages: ["3:1 bad"] }),
    ]);
    expect(compile.failed[0]?.why).toBe("did not compile: 3:1 bad");
    const none = gateReport("irWgsl", [row({ pass: false, compared: 0 })]);
    expect(none.failed[0]?.why).toBe("compared no values");
    expect(gateOutcome({ irWgsl: [] }).exitCode).toBe(1);
    expect(gateOutcome({ irWgsl: undefined }).exitCode).toBe(1);
  });

  it("treats a NaN ratio as infinitely bad, never as passing", () => {
    const out = gateOutcome({
      irWgsl: [row({ pass: false, worstRatio: Number.NaN })],
    });
    expect(out.exitCode).toBe(1);
    expect(out.gates[0]?.worstRatio).toBe(Infinity);
  });

  it("ignores suites that are not gated", () => {
    expect(gateOutcome({ parity: [{ pass: false }] })).toMatchObject({
      exitCode: 0,
      lines: [],
    });
  });
});
