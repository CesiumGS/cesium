// The route compiler's tables (CS-56): a column is a uniform input of type `column`,
// `cesium/search` finds a key's row and `cesium/tableGet` reads a row. Each
// pass interprets them: the float64 evaluator, autodiff (a piecewise constant
// read has a zero tangent), intervals (a key range to a row range, then the
// hull), rates, kinks, scalarize and the shape key. The two ops are internal
// to the builder: no format carries them, and the generic emitters refuse a
// column until they bind one.
import { describe, expect, it } from "vitest";
import {
  Builder,
  emitGlsl,
  emitWgsl,
  evaluate,
  evaluateInterval,
  evaluateIntervalSplit,
  hoistUniforms,
  jvp,
  kinks,
  rates,
  scalarize,
  shapeKey,
  writeProgram,
  type Program,
} from "../packages/core/src/ir/index.ts";
import { searchRows } from "../packages/core/src/ir/tableOps.ts";
import { tableBreakpoints } from "../packages/core/src/ir/interval.ts";

/** y = h[row] + g[row] · (x - s[row]), row = search(s, x): a piecewise linear profile. */
function profile(): Program {
  const b = new Builder();
  const x = b.input("x", "float", "vertex");
  const s = b.column("profile", "s");
  const h = b.column("profile", "h");
  const g = b.column("profile", "g");
  const row = b.search(s, x);
  const y = b.op("math/add", [
    b.tableGet(h, row),
    b.op("math/mul", [
      b.tableGet(g, row),
      b.op("math/sub", [x, b.tableGet(s, row)]),
    ]),
  ]);
  const next = b.tableGet(s, row, 1);
  return b.program({ y, next });
}

const S = [0, 100, 250, 400];
const H = [10, 30, 15, 15];
const G = [0.2, -0.1, 0, 0.05];
const data = { "profile.s": S, "profile.h": H, "profile.g": G };

describe("cesium/search and cesium/tableGet", () => {
  it("search finds the last row at most the key, row 0 below the first or for NaN", () => {
    expect(searchRows(S, -5)).toBe(0);
    expect(searchRows(S, 0)).toBe(0);
    expect(searchRows(S, 99.999)).toBe(0);
    expect(searchRows(S, 100)).toBe(1);
    expect(searchRows(S, 399)).toBe(2);
    expect(searchRows(S, 400)).toBe(3);
    expect(searchRows(S, 1e9)).toBe(3);
    expect(searchRows(S, NaN)).toBe(0);
    expect(searchRows([5], 7)).toBe(0);
    // Repeated values: the last of them.
    expect(searchRows([0, 1, 1, 1, 2], 1)).toBe(3);
  });

  it("evaluates in float64, with the row offset clamped to the table", () => {
    const p = profile();
    for (const x of [-20, 0, 50, 100, 180, 250, 399.5, 400, 900]) {
      const r = searchRows(S, x);
      const out = evaluate(p, { x, ...data });
      expect(out.y).toBe(H[r]! + G[r]! * (x - S[r]!));
      expect(out.next).toBe(S[Math.min(r + 1, S.length - 1)]);
    }
  });

  it("types: search is an int, a read is a float, and the operands are checked", () => {
    const b = new Builder();
    const x = b.input("x", "float", "vertex");
    const s = b.column("t", "s");
    const row = b.search(s, x);
    expect(b.typeOf(row)).toBe("int");
    expect(b.typeOf(b.tableGet(s, row))).toBe("float");
    expect(() => b.search(x, x)).toThrow("cesium/search needs (column, float)");
    expect(() => b.tableGet(s, x)).toThrow(
      "cesium/tableGet needs (column, int)",
    );
  });

  it("the shape key holds no table data and no row count", () => {
    const p = profile();
    // The data is an input: the program, and so its key, doesn't hold it.
    expect(shapeKey(p)).toBe(shapeKey(profile()));
    expect(JSON.stringify(p)).not.toContain("250");
    expect(evaluate(p, { x: 5, ...data }).y).not.toBe(
      evaluate(p, {
        x: 5,
        "profile.s": [0, 4],
        "profile.h": [1, 2],
        "profile.g": [0, 0],
      }).y,
    );
  });

  it("autodiff: a table read's tangent is zero, so the slope is the row's", () => {
    const p = profile();
    const b = Builder.from(p);
    const y = p.outputs.find((o) => o.name === "y")!.id;
    const next = p.outputs.find((o) => o.name === "next")!.id;
    const [dy, dNext] = jvp(b, [y, next], { input: "x" });
    expect(dNext).toBeNull();
    const d = b.program({ dy: dy! });
    for (const x of [50, 180, 300, 420]) {
      const r = searchRows(S, x);
      expect(evaluate(d, { x, ...data }).dy).toBe(G[r]);
    }
  });

  it("rates: columns are uniform data, a search takes its key's rate", () => {
    const p = profile();
    const r = rates(p);
    p.eqns.forEach((e, id) => {
      if (e.op === "input" && e.type === "column") {
        expect(r[id]).toBe("uniform");
      }
      if (e.op === "cesium/search") {
        expect(r[id]).toBe("vertex");
      }
    });
    // A search on a uniform key hoists to a uniform like any other value.
    const b = new Builder();
    const k = b.input("k", "float", "uniform");
    const x = b.input("x", "float", "vertex");
    const s = b.column("t", "s");
    const y = b.op("math/mul", [x, b.tableGet(s, b.search(s, k))]);
    const hoisted = hoistUniforms(b.program({ y }));
    expect(hoisted.names).toHaveLength(1);
    const uniform = evaluate(hoisted.uniforms, { k: 150, "t.s": S });
    expect(uniform[hoisted.names[0]!]).toBe(100);
  });

  it("kinks: a search is a step, or a kink when the rows are checked continuous", () => {
    const p = profile();
    const step = kinks(p);
    expect(step.y!.steps.map((id) => p.eqns[id]!.op)).toEqual([
      "cesium/search",
    ]);
    expect(step.y!.kinks).toEqual([]);
    const kink = kinks(p, { continuousSearch: true });
    expect(kink.y!.kinks.map((id) => p.eqns[id]!.op)).toEqual([
      "cesium/search",
    ]);
    expect(kink.y!.steps).toEqual([]);
  });

  it("scalarize keeps the ops and the row offset", () => {
    const p = profile();
    const s = scalarize(p);
    expect(shapeKey(s)).toBe(shapeKey(p));
    expect(
      s.eqns.find((e) => e.op === "cesium/tableGet" && e.index === 1),
    ).toBeDefined();
  });

  it("intervals: a key range maps to a row range, and a read takes the hull", () => {
    const p = profile();
    const ranges = {
      x: { lo: 120, hi: 260 },
      "profile.s": { rows: S },
      "profile.h": { rows: H },
      "profile.g": { rows: G },
    };
    const bounds = evaluateInterval(p, ranges);
    // Rows 1 and 2: h in [15, 30], so y's bound holds both rows' values.
    const y = bounds.y![0]!;
    for (let x = 120; x <= 260; x += 0.5) {
      const v = evaluate(p, { x, ...data }).y as number;
      expect(v).toBeGreaterThanOrEqual(y.lo);
      expect(v).toBeLessThanOrEqual(y.hi);
    }
    expect(bounds.next![0]).toEqual({ lo: 250, hi: 400 });
  });

  it("intervals: splitting at the table's breakpoints gives each piece one row", () => {
    const p = profile();
    const ranges = {
      x: { lo: 50, hi: 300 },
      "profile.s": { rows: S },
      "profile.h": { rows: H },
      "profile.g": { rows: G },
    };
    const split = evaluateIntervalSplit(p, ranges, {
      input: "x",
      breakpoints: tableBreakpoints,
    });
    expect(split.cuts).toEqual([100, 250]);
    expect(split.pieces).toBe(3);
    // Each piece reads one row, so the next row's station is exact.
    const whole = evaluateInterval(p, ranges).y![0]!;
    const pieces = split.bounds.y![0]!;
    expect(pieces.hi - pieces.lo).toBeLessThanOrEqual(whole.hi - whole.lo);
    expect(pieces.lo).toBeCloseTo(15, 12);
    expect(pieces.hi).toBeCloseTo(30, 12);
  });

  it("no format carries the table ops, and the generic emitters refuse a column, naming it", () => {
    const p = profile();
    expect(() => writeProgram(p)).toThrow(
      /op 'cesium\/search' is neither in KHR_interactivity nor a known extension/,
    );
    expect(() => emitWgsl(p)).toThrow(
      "the WGSL emitter doesn't bind table columns yet ('profile.s')",
    );
    expect(() => emitGlsl(p)).toThrow(
      "the GLSL ES emitter doesn't bind table columns yet ('profile.s')",
    );
  });
});
