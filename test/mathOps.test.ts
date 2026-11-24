// CS-371: the math ops the transform graph needs: asinh, acosh, atanh, expm1,
// log1p, hypot and `%` (Cesium IR's `math/rem`). Each has a float64 meaning,
// a tangent, an interval rule, float32 forms in WGSL and GLSL, a df64 form for
// the center pass and a residual rule. These tests check each form against
// the float64 meaning, without a GPU: the float32 forms by a float32
// simulation of the same expression tree the emitters spell, the residual
// helpers by running their GLSL on the CPU.
import { describe, expect, it } from "vitest";

interface Naga {
  parseWgsl(source: string): unknown;
  validate(module: unknown): unknown;
}
// naga-wasm is a devDependency (see test/irWgsl.test.ts): a missing one skips the cases.
const naga: Naga | undefined = await import("naga-wasm").then(
  (m) => m as unknown as Naga,
  (error: unknown) => {
    if ((error as { code?: string }).code === "ERR_MODULE_NOT_FOUND") {
      return undefined;
    }
    throw error;
  },
);
import {
  compileRoute,
  type CompiledRoute,
} from "../packages/core/src/transform/compile.ts";
import { emitGlsl, emitWgsl } from "../packages/core/src/ir/index.ts";
import { Builder } from "../packages/core/src/ir/builder.ts";
import { applyValue, OPS } from "../packages/core/src/ir/ops.ts";
import {
  evalPrecise,
  PRECISE_ACCURACY,
  PRECISE_OPS,
} from "../packages/core/src/ir/precise.ts";
import {
  curvilinear,
  routeBetween,
  TransformGraph,
} from "../packages/core/src/transform/index.ts";
import { jacobian, hessian } from "../packages/core/src/transform/ad.ts";
import { evaluate } from "../packages/core/src/transform/evaluate.ts";
import { evaluateInterval } from "../packages/core/src/transform/interval.ts";
import {
  parseTransform,
  TransformParseError,
} from "../packages/core/src/transform/parse.ts";
import {
  RESIDUAL_GLSL,
  RESIDUAL_MATH_GLSL,
  RESIDUAL_MATH_WGSL,
  RESIDUAL_WGSL,
} from "../packages/core/src/transform/residual.ts";
import { toWgsl } from "../packages/core/src/transform/wgsl.ts";

const INF = Infinity;
const NEW_UNARY = [
  "math/asinh",
  "math/acosh",
  "math/atanh",
  "math/expm1",
  "math/log1p",
] as const;

const same = (a: number, b: number) => Object.is(a, b);

describe("float64 meanings", () => {
  const cases: [string, number[], number][] = [
    // asinh: odd, keeps the sign of zero, ±∞ to ±∞
    ["math/asinh", [0], 0],
    ["math/asinh", [-0], -0],
    ["math/asinh", [INF], INF],
    ["math/asinh", [-INF], -INF],
    ["math/asinh", [NaN], NaN],
    ["math/asinh", [1], Math.log(1 + Math.SQRT2)],
    // acosh: [1, ∞), NaN below 1
    ["math/acosh", [1], 0],
    ["math/acosh", [INF], INF],
    ["math/acosh", [0.5], NaN],
    ["math/acosh", [-INF], NaN],
    ["math/acosh", [-0], NaN],
    ["math/acosh", [NaN], NaN],
    // atanh: (-1, 1), ±∞ at ±1, NaN outside
    ["math/atanh", [0], 0],
    ["math/atanh", [-0], -0],
    ["math/atanh", [1], INF],
    ["math/atanh", [-1], -INF],
    ["math/atanh", [2], NaN],
    ["math/atanh", [INF], NaN],
    ["math/atanh", [NaN], NaN],
    // expm1: keeps the sign of zero, -∞ to -1
    ["math/expm1", [0], 0],
    ["math/expm1", [-0], -0],
    ["math/expm1", [-INF], -1],
    ["math/expm1", [INF], INF],
    ["math/expm1", [NaN], NaN],
    ["math/expm1", [1e-10], 1.00000000005e-10],
    // log1p: -1 gives -∞, below it NaN
    ["math/log1p", [0], 0],
    ["math/log1p", [-0], -0],
    ["math/log1p", [-1], -INF],
    ["math/log1p", [-2], NaN],
    ["math/log1p", [INF], INF],
    ["math/log1p", [NaN], NaN],
    ["math/log1p", [1e-10], 9.9999999995e-11],
    // hypot: ∞ wins over NaN (IEEE 754's hypot), zeros give +0, no overflow
    ["math/hypot", [3, 4], 5],
    ["math/hypot", [0, -0], 0],
    ["math/hypot", [-0, -0], 0],
    ["math/hypot", [-3, 4], 5],
    ["math/hypot", [INF, NaN], INF],
    ["math/hypot", [NaN, -INF], INF],
    ["math/hypot", [NaN, 1], NaN],
    ["math/hypot", [INF, -INF], INF],
    ["math/hypot", [1e200, 1e200], 1e200 * Math.SQRT2],
    ["math/hypot", [3e-200, 4e-200], 5e-200],
    // `%`: truncated, the sign of the dividend
    ["math/rem", [5.5, 2], 1.5],
    ["math/rem", [-5.5, 2], -1.5],
    ["math/rem", [5.5, -2], 1.5],
    ["math/rem", [-0, 3], -0],
    ["math/rem", [0, -3], 0],
    ["math/rem", [INF, 3], NaN],
    ["math/rem", [3, INF], 3],
    ["math/rem", [-3, INF], -3],
    ["math/rem", [3, 0], NaN],
    ["math/rem", [NaN, 3], NaN],
    ["math/rem", [3, NaN], NaN],
  ];
  for (const [op, args, want] of cases) {
    it(`${op}(${args.join(", ")}) is ${want}`, () => {
      const got = applyValue(op, args) as number;
      if (Number.isNaN(want)) {
        expect(got).toBeNaN();
      } else if (Math.abs(want) < INF && want !== 0 && op !== "math/rem") {
        expect(Math.abs(got - want)).toBeLessThanOrEqual(
          4 * Number.EPSILON * Math.abs(want),
        );
      } else {
        expect(same(got, want), `${got} vs ${want}`).toBe(true);
      }
    });
  }

  it("is componentwise on vectors", () => {
    expect(
      applyValue("math/hypot", [
        [3, 5, 8],
        [4, 12, 15],
      ]),
    ).toEqual([5, 13, 17]);
    expect(applyValue("math/expm1", [[0, -INF, 0]])).toEqual([0, -1, 0]);
  });

  it("types hypot as a binary float op and the others as unary", () => {
    for (const op of [...NEW_UNARY, "math/hypot"]) {
      expect(OPS[op], op).toBeDefined();
    }
    const b = new Builder();
    const x = b.input("x", "float", "vertex");
    const y = b.input("y", "float", "vertex");
    expect(() => b.op("math/hypot", [x])).toThrow(/takes 2 operands/);
    expect(() => b.op("math/asinh", [x, y])).toThrow(/takes 1 operands/);
  });
});

/** The program of one parsed function of position `p` and one parameter `a`. */
const fn = (body: string) =>
  parseTransform(`(p, params) => [${body}, p[1], p[2]]`);

describe("the restricted JS parser", () => {
  const spellings: [string, string, (x: number) => number][] = [
    ["Math.asinh", "Math.asinh(p[0])", Math.asinh],
    ["Math.acosh", "Math.acosh(p[0])", Math.acosh],
    ["Math.atanh", "Math.atanh(p[0])", Math.atanh],
    ["Math.expm1", "Math.expm1(p[0])", Math.expm1],
    ["Math.log1p", "Math.log1p(p[0])", Math.log1p],
  ];
  for (const [name, source, truth] of spellings) {
    it(`reads ${name} as its op`, () => {
      const program = fn(source);
      expect(program.eqns.some((e) => e.op === `math/${name.slice(5)}`)).toBe(
        true,
      );
      const x = name === "Math.acosh" ? 1.7 : 0.3;
      expect(evaluate(program, [x, 0, 0], {})[0]).toBe(truth(x));
    });
  }

  it("reads % and %= as math/rem, with the sign of the dividend", () => {
    const program = parseTransform(
      "(p, params) => { let x = p[0]; x %= 3; return [x, p[1] % 2, -p[2] % 2]; }",
    );
    expect(program.eqns.filter((e) => e.op === "math/rem").length).toBe(3);
    expect(evaluate(program, [-7.5, 5.5, 5.5], {})).toEqual([
      -7.5 % 3,
      5.5 % 2,
      -5.5 % 2,
    ]);
    // `%` binds like `*`: a + b % c is a + (b % c).
    const mixed = fn("p[0] + p[1] % 3 * 2");
    expect(evaluate(mixed, [1, 7, 0], {})[0]).toBe(1 + (7 % 3) * 2);
  });

  it("still refuses what is outside the subset, and names it", () => {
    for (const source of [
      "(p, params) => [Math.cbrt(p[0]), p[1], p[2]]",
      "(p, params) => [p[0] | 1, p[1], p[2]]",
      "(p, params) => [Math.asinh(p[0], 1), p[1], p[2]]",
    ]) {
      expect(() => parseTransform(source)).toThrow(TransformParseError);
    }
  });

  it("keeps Math.hypot as the square root of a sum of squares", () => {
    // The built-ins' golden programs read Math.hypot this way; they don't move.
    const program = fn("Math.hypot(p[0], p[1])");
    expect(program.eqns.some((e) => e.op === "math/hypot")).toBe(false);
    expect(program.eqns.some((e) => e.op === "math/sqrt")).toBe(true);
  });
});

describe("autodiff", () => {
  const at = (x: number, y: number) => [x, y, 0] as [number, number, number];
  const central = (f: (x: number) => number, x: number) => {
    const h = 1e-6 * (1 + Math.abs(x));
    return (f(x + h) - f(x - h)) / (2 * h);
  };
  const unary: [string, number[]][] = [
    ["Math.asinh(p[0])", [-3, -0.4, 0, 0.7, 5]],
    ["Math.acosh(p[0])", [1.01, 1.5, 4, 40]],
    ["Math.atanh(p[0])", [-0.9, -0.2, 0, 0.5, 0.95]],
    ["Math.expm1(p[0])", [-5, -0.3, 0, 0.6, 2]],
    ["Math.log1p(p[0])", [-0.9, -0.1, 0, 0.8, 30]],
  ];
  for (const [source, points] of unary) {
    it(`${source}: J and H match central differences`, () => {
      const program = fn(source);
      for (const x of points) {
        const J = jacobian(program, at(x, 0), {});
        const truth = central((v) => evaluate(program, at(v, 0), {})[0]!, x);
        expect(Math.abs(J[0]! - truth)).toBeLessThan(
          1e-6 * (1 + Math.abs(truth)),
        );
        const H = hessian(program, at(x, 0), {});
        const second = central((v) => jacobian(program, at(v, 0), {})[0]!, x);
        expect(Math.abs(H[0]! - second)).toBeLessThan(
          1e-5 * (1 + Math.abs(second)),
        );
      }
    });
  }

  it("hypot: the tangent is (a da + b db) / hypot, along both operands", () => {
    const b = new Builder();
    const p = b.input("p", "float3", "vertex");
    const x = b.op("math/extract3", [p], 0);
    const y = b.op("math/extract3", [p], 1);
    const h = b.op("math/hypot", [x, y]);
    const program = b.program({ o0: h, o1: y, o2: x });
    for (const [px, py] of [
      [3, 4],
      [-2, 0.5],
      [1e-3, -7],
    ] as const) {
      const J = jacobian(program, at(px, py), {});
      const r = Math.hypot(px, py);
      expect(J[0]).toBeCloseTo(px / r, 12);
      expect(J[1]).toBeCloseTo(py / r, 12);
      const H = hessian(program, at(px, py), {});
      // d²h/dx² = y² / r³, d²h/dxdy = -x y / r³
      expect(H[0]).toBeCloseTo((py * py) / r ** 3, 12);
      expect(H[1]).toBeCloseTo((-px * py) / r ** 3, 12);
    }
  });

  it("%: the derivative is 1 along the dividend and -trunc(a / b) along the divisor", () => {
    const program = fn("p[0] % p[1]");
    const J = jacobian(program, at(7.5, 2), {});
    expect(J[0]).toBe(1);
    expect(J[1]).toBe(-3);
    const neg = jacobian(program, at(-7.5, 2), {});
    expect(neg[0]).toBe(1);
    expect(neg[1]).toBe(3);
  });
});

describe("intervals", () => {
  const box = (lo: number, hi: number) => ({
    min: [lo, 0, 0],
    max: [hi, 0, 0],
  });
  const bounds = (source: string, lo: number, hi: number) =>
    evaluateInterval(fn(source), box(lo, hi))[0]!;

  it("is tight (the endpoints) for the monotone ops", () => {
    expect(bounds("Math.asinh(p[0])", -2, 3)).toEqual({
      lo: Math.asinh(-2),
      hi: Math.asinh(3),
    });
    expect(bounds("Math.acosh(p[0])", 1, 5)).toEqual({
      lo: 0,
      hi: Math.acosh(5),
    });
    expect(bounds("Math.atanh(p[0])", -0.5, 0.9)).toEqual({
      lo: Math.atanh(-0.5),
      hi: Math.atanh(0.9),
    });
    expect(bounds("Math.expm1(p[0])", -1, 2)).toEqual({
      lo: Math.expm1(-1),
      hi: Math.expm1(2),
    });
    expect(bounds("Math.log1p(p[0])", -0.5, 4)).toEqual({
      lo: Math.log1p(-0.5),
      hi: Math.log1p(4),
    });
  });

  it("clips to the domain, and is empty outside it", () => {
    // Inside the domain only: values past it are NaN, which a hull ignores.
    expect(bounds("Math.acosh(p[0])", 0, 5)).toEqual({
      lo: 0,
      hi: Math.acosh(5),
    });
    expect(bounds("Math.atanh(p[0])", -3, 0.5)).toEqual({
      lo: -INF,
      hi: Math.atanh(0.5),
    });
    expect(bounds("Math.log1p(p[0])", -3, 1)).toEqual({
      lo: -INF,
      hi: Math.log1p(1),
    });
    expect(bounds("Math.acosh(p[0])", -3, 0.5).lo).toBeNaN();
    expect(bounds("Math.atanh(p[0])", 2, 3).lo).toBeNaN();
    expect(bounds("Math.log1p(p[0])", -5, -2).lo).toBeNaN();
  });

  it("hypot: the corners of |a| and |b|, with zero inside a straddling range", () => {
    const b = new Builder();
    const p = b.input("p", "float3", "vertex");
    const x = b.op("math/extract3", [p], 0);
    const y = b.op("math/extract3", [p], 1);
    const program = b.program({ o0: b.op("math/hypot", [x, y]) });
    const over = (xl: number, xh: number, yl: number, yh: number) =>
      evaluateInterval(program, {
        min: [xl, yl, 0],
        max: [xh, yh, 0],
      })[0]!;
    expect(over(3, 6, 4, 8)).toEqual({ lo: 5, hi: 10 });
    expect(over(-6, -3, 4, 8)).toEqual({ lo: 5, hi: 10 });
    expect(over(-3, 6, 4, 8)).toEqual({ lo: 4, hi: Math.hypot(6, 8) });
    expect(over(-3, 6, -4, 8)).toEqual({ lo: 0, hi: Math.hypot(6, 8) });
  });

  it("contains the sampled values of every new op, with `%` too", () => {
    let seed = 1;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const sources: [string, number, number][] = [
      ["Math.asinh(p[0]) + Math.expm1(p[1])", -4, 4],
      ["Math.acosh(1 + p[0] * p[0]) - Math.atanh(p[1] * 0.3)", -3, 3],
      ["Math.log1p(p[0] * p[0]) + Math.expm1(-p[1])", -3, 3],
      ["p[0] % 1.5 + p[1] % 0.7", -5, 5],
      ["(p[0] + 6) % (2 + p[1] * p[1])", -2, 2],
    ];
    for (const [source, lo, hi] of sources) {
      const program = fn(source);
      for (let trial = 0; trial < 20; trial++) {
        const width = 0.05 + 2 * random();
        const x0 = lo + (hi - lo - width) * random();
        const y0 = lo + (hi - lo - width) * random();
        const b = evaluateInterval(program, {
          min: [x0, y0, 0],
          max: [x0 + width, y0 + width, 0],
        })[0]!;
        for (let k = 0; k < 30; k++) {
          const v = evaluate(
            program,
            [x0 + width * random(), y0 + width * random(), 0],
            {},
          )[0]!;
          expect(v).toBeGreaterThanOrEqual(b.lo - 1e-12);
          expect(v).toBeLessThanOrEqual(b.hi + 1e-12);
        }
      }
    }
  });
});

/** The size of one float32 unit in the last place at x (normal numbers). */
function ulp32(x: number): number {
  const a = Math.abs(x);
  return 2 ** (Math.floor(Math.log2(Math.fround(a))) - 23);
}

describe("float32 forms", () => {
  /** Sample x over [lo, hi]: log-spaced magnitudes, both signs where wanted. */
  const spread = (lo: number, hi: number, n: number, signed: boolean) => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const m = lo * (hi / lo) ** (i / (n - 1));
      out.push(Math.fround(m));
      if (signed) {
        out.push(Math.fround(-m));
      }
    }
    return out;
  };
  const truthOf: Record<string, (x: number, y?: number) => number> = {
    "math/asinh": Math.asinh,
    "math/acosh": Math.acosh,
    "math/atanh": Math.atanh,
    "math/expm1": Math.expm1,
    "math/log1p": Math.log1p,
    "math/hypot": (x, y) => Math.hypot(x, y!),
  };
  const samples: Record<string, number[]> = {
    "math/asinh": spread(1e-20, 1e15, 700, true),
    "math/acosh": [
      ...spread(1e-7, 1, 400, false).map((t) => Math.fround(1 + t)),
      ...spread(1, 1e15, 400, false).map((t) => Math.fround(1 + t)),
      1,
      1.5,
    ],
    "math/atanh": [
      ...spread(1e-20, 0.9999, 700, true),
      ...spread(1e-7, 1, 100, false).map((t) => Math.fround(1 - t)),
    ],
    "math/expm1": [...spread(1e-20, 80, 700, true), 0.5, -0.5, 0.49999997],
    "math/log1p": [
      ...spread(1e-20, 1e30, 700, false),
      ...spread(1e-20, 0.9999, 300, false).map((x) => -x),
      0.999,
      -0.5,
    ],
  };

  for (const op of NEW_UNARY) {
    it(`${op}: within ${PRECISE_ACCURACY[op]!.ulps} float32 units in the last place over ${PRECISE_ACCURACY[op]!.domain}`, () => {
      let worst = 0;
      let at = 0;
      for (const x of samples[op]!) {
        const want = truthOf[op]!(x);
        if (!Number.isFinite(want)) {
          continue;
        }
        const got = evalPrecise(op, x);
        const err = Math.abs(got - want) / ulp32(want);
        if (err > worst) {
          worst = err;
          at = x;
        }
      }
      expect(worst, `at x = ${at}`).toBeLessThanOrEqual(
        PRECISE_ACCURACY[op]!.ulps,
      );
    });
  }

  it("math/hypot: within its stated units, over every magnitude, with no overflow", () => {
    let worst = 0;
    const mags = spread(1e-18, 1e18, 60, false);
    for (const a of mags) {
      for (const b of mags) {
        for (const [x, y] of [
          [a, b],
          [-a, b],
        ] as const) {
          const want = Math.hypot(x, y);
          const err =
            Math.abs(evalPrecise("math/hypot", x, y) - want) / ulp32(want);
          worst = Math.max(worst, err);
        }
      }
    }
    expect(worst).toBeLessThanOrEqual(PRECISE_ACCURACY["math/hypot"]!.ulps);
    expect(evalPrecise("math/hypot", 0, -0)).toBe(0);
    expect(evalPrecise("math/hypot", 0, 3)).toBe(3);
    expect(evalPrecise("math/hypot", 3e30, 4e30)).toBe(Math.fround(5e30));
    expect(evalPrecise("math/hypot", 3e-30, -4e-30)).toBe(Math.fround(5e-30));
  });

  it("keeps the sign of zero, and the domain's edges", () => {
    expect(same(evalPrecise("math/asinh", -0), -0)).toBe(true);
    expect(same(evalPrecise("math/atanh", -0), -0)).toBe(true);
    expect(same(evalPrecise("math/expm1", -0), -0)).toBe(true);
    expect(same(evalPrecise("math/log1p", -0), -0)).toBe(true);
    expect(evalPrecise("math/acosh", 1)).toBe(0);
    expect(evalPrecise("math/acosh", 0.5)).toBeNaN();
    expect(evalPrecise("math/atanh", 2)).toBeNaN();
    expect(evalPrecise("math/expm1", -INF)).toBe(-1);
  });

  it("names every op it has a form for, and no other", () => {
    expect([...PRECISE_OPS].sort()).toEqual(
      [...NEW_UNARY, "math/hypot"].sort(),
    );
  });
});

/**
 * A small evaluator for the expressions the emitters spell (no `eval`): `let`
 * and `float` declarations, + - * / and unary -, `<`, `?:`, calls to select,
 * max, min, abs, sqrt, exp, log, sign and the type constructors f32 and float,
 * names with dots (`p.x`). It computes in float64, so it checks the spelling,
 * not float32 rounding.
 */
function runSpelled(
  code: string,
  env: Record<string, number>,
): Record<string, number> {
  const fns: Record<string, (...a: number[]) => number> = {
    select: (f, t, c) => (c ? t : f),
    max: Math.max,
    min: Math.min,
    abs: Math.abs,
    sqrt: Math.sqrt,
    exp: Math.exp,
    log: Math.log,
    sign: Math.sign,
    f32: (x) => x,
    float: (x) => x,
  };
  const values = { ...env };
  for (const raw of code.split("\n")) {
    const m = /^\s*(?:let|float) (\w+)(?::\s*\w+)? = (.*);(?: \/\/.*)?$/.exec(
      raw,
    );
    if (!m) {
      continue;
    }
    const tokens = m[2]!.match(
      /[A-Za-z_][\w.]*|\d+\.?\d*(?:e[+-]?\d+)?|[-+*/<?:(),]/g,
    )!;
    let at = 0;
    const peek = () => tokens[at];
    const take = () => tokens[at++]!;
    const ternary = (): number => {
      const c = less();
      if (peek() === "?") {
        take();
        const t = ternary();
        take();
        const f = ternary();
        return c ? t : f;
      }
      return c;
    };
    const less = (): number => {
      const a = sum();
      if (peek() === "<") {
        take();
        return a < sum() ? 1 : 0;
      }
      return a;
    };
    const sum = (): number => {
      let a = product();
      while (peek() === "+" || peek() === "-") {
        a = take() === "+" ? a + product() : a - product();
      }
      return a;
    };
    const product = (): number => {
      let a = unary();
      while (peek() === "*" || peek() === "/") {
        a = take() === "*" ? a * unary() : a / unary();
      }
      return a;
    };
    const unary = (): number => {
      if (peek() === "-") {
        take();
        return -unary();
      }
      return primary();
    };
    const primary = (): number => {
      const t = take();
      if (t === "(") {
        const v = ternary();
        take();
        return v;
      }
      if (/^[\d]/.test(t)) {
        return Number(t);
      }
      if (peek() === "(") {
        take();
        const args: number[] = [];
        while (peek() !== ")") {
          args.push(ternary());
          if (peek() === ",") {
            take();
          }
        }
        take();
        const f = fns[t];
        if (!f) {
          throw new Error(`no function ${t} in ${raw}`);
        }
        return f(...args);
      }
      if (!(t in values)) {
        throw new Error(`no value ${t} in ${raw}`);
      }
      return values[t]!;
    };
    values[m[1]!] = ternary();
  }
  return values;
}

describe("the IR's WGSL and GLSL emitters", () => {
  const unaryProgram = (op: string, type: "float" | "float3" = "float") => {
    const b = new Builder();
    const x = b.input("x", type, "vertex");
    return b.program({ r: b.op(op, [x]) });
  };
  const hypotProgram = (type: "float" | "float3" = "float") => {
    const b = new Builder();
    const x = b.input("x", type, "vertex");
    const y = b.input("y", type, "vertex");
    return b.program({ r: b.op("math/hypot", [x, y]) });
  };

  for (const type of ["float", "float3"] as const) {
    for (const op of [...NEW_UNARY, "math/hypot"]) {
      const program =
        op === "math/hypot" ? hypotProgram(type) : unaryProgram(op, type);
      it(`${op} on ${type}: one equation, spelled from its own form`, () => {
        for (const emitted of [emitWgsl(program), emitGlsl(program)]) {
          const lines = emitted.code
            .split("\n")
            .filter((l) => l.includes("// eqn"));
          expect(lines.length).toBe(program.eqns.length);
          const line = lines.at(-1)!;
          // Not the shading language's own asinh, acosh, atanh or hypot: their
          // accuracy is the driver's.
          expect(line).not.toMatch(/\b(asinh|acosh|atanh|hypot|expm1|log1p)\(/);
          expect(line).toMatch(/\b(exp|log|sqrt)\(/);
        }
      });
    }
  }

  it("spells the same function as the float32 form, in WGSL and in GLSL", () => {
    const xs: Record<string, number[]> = {
      "math/asinh": [-1e6, -3, -0.7, -0.3, 0, 1e-7, 0.4, 0.6, 2, 1e9],
      "math/acosh": [1, 1.0001, 1.3, 1.49, 1.51, 3, 1e8],
      "math/atanh": [-0.99, -0.5, -0.3, 0, 1e-6, 0.32, 0.34, 0.8, 0.999],
      "math/expm1": [-30, -2, -0.6, -0.4, 0, 1e-8, 0.3, 0.7, 5, 30],
      "math/log1p": [-0.99, -0.6, -0.4, 0, 1e-8, 0.4, 0.9, 1.1, 50, 1e7],
    };
    for (const op of NEW_UNARY) {
      for (const x of xs[op]!) {
        const want = evalPrecise(op, x);
        for (const code of [
          emitWgsl(unaryProgram(op)).code,
          emitGlsl(unaryProgram(op)).code,
        ]) {
          const got = Object.values(
            runSpelled(code, { in_x: Math.fround(x) }),
          ).at(-1)!;
          expect(Math.abs(got - want), `${op}(${x})`).toBeLessThanOrEqual(
            3e-6 * Math.abs(want) + 1e-30,
          );
        }
      }
    }
    for (const [x, y] of [
      [3, 4],
      [-1e30, 1e30],
      [0, 0],
      [1e-20, -7],
    ] as const) {
      const want = evalPrecise("math/hypot", x, y);
      for (const code of [
        emitWgsl(hypotProgram()).code,
        emitGlsl(hypotProgram()).code,
      ]) {
        const got = Object.values(
          runSpelled(code, {
            in_x: Math.fround(x),
            in_y: Math.fround(y),
          }),
        ).at(-1)!;
        expect(Math.abs(got - want)).toBeLessThanOrEqual(
          3e-6 * Math.abs(want) + 1e-30,
        );
      }
    }
  });

  it("`math/rem` stays the truncated remainder in both languages", () => {
    const b = new Builder();
    const x = b.input("x", "float", "vertex");
    const y = b.input("y", "float", "vertex");
    const program = b.program({ r: b.op("math/rem", [x, y]) });
    expect(emitWgsl(program).code).toContain("(v0 % v1)");
    expect(emitGlsl(program).code).toContain("trunc(");
  });
});

/** A route whose one curvilinear step has the source `body` in x. */
function routeOf(body: string, params: Record<string, number> = {}) {
  const graph = new TransformGraph();
  const world = graph.root("world");
  const node = graph.add(
    "custom",
    world,
    curvilinear({
      id: "custom",
      forward(p, _params, out) {
        out[0] = p[0]!;
        out[1] = p[1]!;
        out[2] = p[2]!;
      },
      params,
      source: `(p, params) => [${body}, p[1], p[2]]`,
    }),
  );
  return routeBetween(node, world);
}

function compiled(
  body: string,
  params: Record<string, number> = {},
  options: Parameters<typeof compileRoute>[1] = {},
) {
  const result = compileRoute(routeOf(body, params), options);
  if (!result.ok) {
    throw new Error(`compile failed: ${result.reason}`);
  }
  return result as CompiledRoute;
}

describe("transform emitters", () => {
  const forms: [string, string, RegExp][] = [
    ["asinh", "Math.asinh(p[0])", /asinh|log/],
    ["expm1", "Math.expm1(p[0])", /exp/],
    ["log1p", "Math.log1p(p[0])", /log/],
    ["atanh", "Math.atanh(p[0] * 0.5)", /log/],
    ["acosh", "Math.acosh(1 + p[0] * p[0])", /log|sqrt/],
    ["rem", "p[0] % 3", /%/],
  ];
  for (const [name, source, pattern] of forms) {
    it(`${name}: the vertex WGSL is emitted from the float32 form`, () => {
      const text = toWgsl(
        parseTransform(`(p, params) => [${source}, p[1], p[2]]`),
      );
      expect(text).toMatch(pattern);
      expect(text).not.toMatch(/\b(asinh|acosh|atanh|expm1|log1p)\(/);
    });
  }

  it("the vertex WGSL computes the float32 form, and `%` is WGSL's own", () => {
    for (const [op, source, x] of [
      ["math/asinh", "Math.asinh(p[0])", 0.37],
      ["math/asinh", "Math.asinh(p[0])", -40],
      ["math/acosh", "Math.acosh(p[0])", 1.2],
      ["math/acosh", "Math.acosh(p[0])", 9],
      ["math/atanh", "Math.atanh(p[0])", 0.2],
      ["math/atanh", "Math.atanh(p[0])", -0.9],
      ["math/expm1", "Math.expm1(p[0])", 0.01],
      ["math/expm1", "Math.expm1(p[0])", -3],
      ["math/log1p", "Math.log1p(p[0])", 0.01],
      ["math/log1p", "Math.log1p(p[0])", 12],
    ] as const) {
      const text = toWgsl(
        parseTransform(`(p, params) => [${source}, p[1], p[2]]`),
      );
      const got = Object.values(
        runSpelled(text, { "p.x": Math.fround(x), "p.y": 0, "p.z": 0 }),
      ).at(-1)!;
      const want = evalPrecise(op, x);
      expect(Math.abs(got - want), `${source} at ${x}`).toBeLessThanOrEqual(
        3e-6 * Math.abs(want),
      );
    }
    expect(
      toWgsl(parseTransform("(p, params) => [p[0] % p[1], p[1], p[2]]")),
    ).toContain("(p.x % p.y)");
  });

  it("a route with each op compiles to vertex WGSL and GLSL, a df64 center pass and residual rules", () => {
    for (const [name, source] of [
      ...forms.map(([n, s]) => [n, s] as const),
      ["hypotSum", "Math.hypot(p[0], p[1], p[2])"],
    ]) {
      const c = compiled(source);
      expect(c.wgsl, name).toContain("fn transformPoint(");
      expect(c.glsl, name).toBeDefined();
    }
  });

  it.skipIf(!naga)(
    "naga accepts the vertex module and the df64 center pass of each op",
    () => {
      for (const source of [
        "Math.asinh(p[0] * 3)",
        "Math.acosh(1 + p[0] * p[0])",
        "Math.atanh(p[0] * 0.1)",
        "Math.expm1(p[0] * 3)",
        "Math.log1p(p[0] * 3)",
        "p[0] % 7",
        "(p[0] * 5) % (p[1] + 3)",
      ]) {
        const c = compiled(source);
        naga!.validate(naga!.parseWgsl(c.wgsl));
        naga!.validate(naga!.parseWgsl(c.centerConstantsWgsl!));
      }
    },
  );

  it("df64 `%` is a - b trunc(a / b): truncation toward zero, not floor", () => {
    const text = compiled("p[0] % 7").centerConstantsWgsl!;
    const fnBody = (name: string) =>
      new RegExp(`fn ${name}\\([^)]*\\) -> vec2f \\{([\\s\\S]*?)\\n\\}`).exec(
        text,
      )![1]!;
    expect(fnBody("df_rem")).toContain("df_trunc(df_div(a, b))");
    expect(fnBody("df_rem")).toContain("df_sub(a, df_mul(b, q))");
    // Below zero it rounds up: -floor(-a).
    expect(fnBody("df_trunc")).toContain("return -df_floor(-a);");
  });

  it("a step with `%` never takes linear normals: its Jacobian jumps at each wrap", () => {
    expect(compiled("p[0] % 7", {}, { normals: "linear" }).normalModes).toEqual(
      ["exact"],
    );
    // A smooth step, asked the same, does.
    expect(
      compiled("Math.asinh(p[0])", {}, { normals: "linear" }).normalModes,
    ).toEqual(["linear"]);
  });

  it("the df64 center pass of each op has its own function", () => {
    const wanted: [string, string, string][] = [
      ["Math.expm1(p[0] * 3)", "fn df_expm1(", "df_expm1("],
      ["Math.log1p(p[0] * 3)", "fn df_log1p(", "df_log1p("],
      ["Math.asinh(p[0] * 3)", "fn df_asinh(", "df_asinh("],
      ["Math.acosh(1 + p[0] * p[0])", "fn df_acosh(", "df_acosh("],
      ["Math.atanh(p[0] * 0.1)", "fn df_atanh(", "df_atanh("],
      ["p[0] % 7", "fn df_rem(", "df_rem("],
    ];
    for (const [source, definition, call] of wanted) {
      const text = compiled(source).centerConstantsWgsl;
      expect(text, source).toBeDefined();
      expect(text, source).toContain(definition);
      expect(text!.split(call).length, source).toBeGreaterThan(2);
    }
  });
});

describe.each(["glsl", "wgsl"] as const)("residual helpers in %s", (lang) => {
  // The helpers' source, run as JavaScript: the function headers and the
  // declarations become JS, `select` is a function, and the builtins are
  // Math's. This checks each rule's algebra in float64 against v(c + d) - v(c);
  // the helpers' float32 coefficients bound the agreement at 1e-7 relative.
  // The reference is itself a difference of two large numbers, so it carries 8
  // float64 units of the larger one as noise. Both languages' copies run, so
  // a change to one alone fails.
  const source =
    lang === "glsl"
      ? RESIDUAL_GLSL + RESIDUAL_MATH_GLSL
      : RESIDUAL_WGSL + RESIDUAL_MATH_WGSL;
  const js = source
    .replace(
      lang === "glsl"
        ? /\bfloat (\w+)\(([^)]*)\) \{/g
        : /\bfn (\w+)\(([^)]*)\) -> f32 \{/g,
      (_m, name, args) => {
        const names = String(args)
          .split(",")
          .map((a) =>
            a
              .trim()
              .replace(/^float /, "")
              .replace(/: f32$/, ""),
          )
          .filter(Boolean);
        return `function ${name}(${names.join(", ")}) {`;
      },
    )
    .replace(/\bfloat (\w+) =/g, "let $1 =")
    .replace(/\bbool (\w+) =/g, "let $1 =")
    .replace(
      /\b(atan2|atan|cosh|sqrt|exp|log|sin|cos|abs|sign|max|min|floor|trunc)\(/g,
      "Math.$1(",
    );
  const names = [...js.matchAll(/function (tg_\w+)\(/g)].map((m) => m[1]);
  const lib = new Function(
    `const select = (f, t, c) => (c ? t : f);\n${js}\nreturn { ${names.join(", ")} };`,
  )() as Record<string, (...a: number[]) => number>;

  const near = (got: number, want: number, scale: number, label: string) => {
    expect(
      Math.abs(got - want),
      `${label}: got ${got}, want ${want}`,
    ).toBeLessThanOrEqual(1e-7 * Math.abs(want) + 8 * Number.EPSILON * scale);
  };
  const pairs = (xs: number[], ds: number[]) =>
    xs.flatMap((x) => ds.map((d) => [x, d] as const));

  it("expm1: e^a expm1(d) is expm1(a + d) - expm1(a)", () => {
    for (const [a, d] of pairs([-3, 0, 1e-6, 2], [1e-9, 0.01, -0.3])) {
      const want = Math.expm1(a + d) - Math.expm1(a);
      near(
        Math.exp(a) * lib.tg_expm1!(d),
        want,
        Math.abs(Math.expm1(a + d)) + Math.abs(Math.expm1(a)),
        `a ${a} d ${d}`,
      );
    }
  });

  it("log1p: log1p(d / (1 + a)) is log1p(a + d) - log1p(a)", () => {
    for (const [a, d] of pairs(
      [-0.9, -0.3, 0, 1e-6, 4, 1e3],
      [1e-9, 0.01, -0.05],
    )) {
      near(
        lib.tg_log1p!(d / (1 + a)),
        Math.log1p(a + d) - Math.log1p(a),
        Math.abs(Math.log1p(a + d)) + Math.abs(Math.log1p(a)),
        `a ${a} d ${d}`,
      );
    }
  });

  it("tg_atanh1: atanh(a + d) - atanh(a)", () => {
    for (const [a, d] of pairs(
      [-0.9, -0.2, 0, 1e-6, 0.5, 0.97],
      [1e-9, 0.01, -0.02],
    )) {
      if (Math.abs(a + d) >= 1) {
        continue;
      }
      near(
        lib.tg_atanh1!(a, d, 1 - a * a),
        Math.atanh(a + d) - Math.atanh(a),
        Math.abs(Math.atanh(a + d)) + Math.abs(Math.atanh(a)),
        `a ${a} d ${d}`,
      );
    }
  });

  it("tg_asinh1: asinh(a + d) - asinh(a), either side of zero and for large a", () => {
    for (const [a, d] of pairs(
      [-1e4, -3, -0.2, 0, 1e-6, 0.5, 9, 1e4],
      [1e-9, 0.01, -0.02, 1, -4],
    )) {
      const s = Math.sqrt(1 + a * a);
      near(
        lib.tg_asinh1!(a, d, s, Math.exp(Math.asinh(a))),
        Math.asinh(a + d) - Math.asinh(a),
        Math.abs(Math.asinh(a + d)) + Math.abs(Math.asinh(a)),
        `a ${a} d ${d}`,
      );
    }
  });

  it("tg_acosh1: acosh(a + d) - acosh(a)", () => {
    for (const [a, d] of pairs(
      [1.001, 1.5, 3, 40, 1e4],
      [1e-9, 0.01, 0.5, -0.0005],
    )) {
      if (a + d < 1) {
        continue;
      }
      const s = Math.sqrt((a - 1) * (a + 1));
      near(
        lib.tg_acosh1!(a, d, s, a + s, a - 1, a + 1),
        Math.acosh(a + d) - Math.acosh(a),
        Math.acosh(a + d) + Math.acosh(a),
        `a ${a} d ${d}`,
      );
    }
  });

  it("tg_hypot1: hypot(a + da, b + db) - hypot(a, b)", () => {
    for (const [a, da] of pairs([-5, 0, 3, 1e4], [0, 1e-7, 0.3, -2])) {
      for (const [b, db] of pairs([-4, 0, 4, 1e4], [0, 1e-7, 0.5, -1])) {
        const h = Math.hypot(a, b);
        near(
          lib.tg_hypot1!(a, b, da, db, h),
          Math.hypot(a + da, b + db) - h,
          h + Math.hypot(a + da, b + db),
          `a ${a}+${da} b ${b}+${db}`,
        );
      }
    }
    expect(lib.tg_hypot1!(0, 0, 0, 0, 0)).toBe(0);
  });

  it("tg_rem1: (a + da) % (b + db) - a % b, across a wrap and across zero", () => {
    for (const [a, da] of pairs(
      [-7.5, -0.2, 0.1, 5.9, 6.9, 100.3],
      [0, 1e-6, 0.3, -0.3, 1.2, -6.5],
    )) {
      for (const [b, db] of pairs([2, 3, -2.5], [0, 1e-3, 0.4])) {
        // The wrap decision is a step: skip the cases that sit on it to a rounding.
        const q = (a + da) / (b + db);
        if (
          Math.abs(q - Math.round(q)) < 1e-9 ||
          Math.abs(a / b - Math.round(a / b)) < 1e-9
        ) {
          continue;
        }
        near(
          lib.tg_rem1!(a % b, Math.trunc(a / b), b, da, db),
          ((a + da) % (b + db)) - (a % b),
          Math.abs(b) + Math.abs(b + db),
          `a ${a}+${da} b ${b}+${db}`,
        );
      }
    }
  });
});
