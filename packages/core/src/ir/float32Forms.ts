// Float32 forms for the ops the shading languages' built-ins get wrong or
// don't have (CS-371): asinh, acosh, atanh, expm1, log1p and hypot. The
// built-ins cancel near zero (log(1 + x) has no bits left for a small x),
// and WebGPU gives log only 2^-21 absolute error on [0.5, 2]. WGSL states
// asinh, acosh and atanh as inherited from their log formulas, a bound that
// is no use near zero, where the result is small. Each form is a short series
// where the argument is small and a formula in exp, log and sqrt elsewhere.
//
// A form is an expression tree over `x` (and `y`, for hypot). The same tree
// is spelled in WGSL and GLSL (`spell`, one inline expression per equation,
// so the emitters' one-line-per-equation source map holds) and run in float32
// arithmetic on the CPU (`evalFloat32Form`), which is how the stated accuracy is
// checked without a GPU.
//
// ACCURACY (`FLOAT32_FORM_ACCURACY`). The claim is in units in the last place of
// float32 (ulps) of the correctly rounded result, over the domain stated, with
// exp, log and sqrt taken correctly rounded. A GPU adds its own built-ins'
// error to that: WebGPU allows exp 3 + 2|x| ulps, log 3 ulps outside
// [0.5, 2] and 2^-21 absolute inside it, and sqrt 2.5 ulps. Only the
// absolute 2^-21 of log can matter where a result is small: where a form
// takes log of an argument inside [0.5, 2], the form's own claim (in the
// series region) doesn't depend on log, and elsewhere the log argument
// is above 2 or its result is not small. asinh near 0.5 to 0.75 and acosh
// near 1.5 pass log arguments of 1.6 to 2.6, which is the remaining case:
// their results are 0.5 and 0.96 and above, so 2^-21 is at most 1e-6
// relative. Inputs outside the domain, ±∞ and NaN are not claimed: WebGPU
// lets a compiler assume none occurs.
//
// Overflow: asinh and acosh would square their argument in the log branch,
// which overflows float32 past 1.8e19, so above 1e18 they take log(2|x|)
// (the rest of the expansion, 1 / (4x²), is below 1e-36). They are claimed
// up to 1.7e38, where 2|x| would overflow. hypot scales by its larger operand
// and doesn't overflow.

/** An expression tree over x and y. */
export type Expr =
  | { readonly k: "x" | "y" }
  | { readonly k: "n"; readonly v: number }
  | {
      readonly k: "f";
      readonly f: "abs" | "sqrt" | "exp" | "log" | "sign";
      readonly a: Expr;
    }
  | {
      readonly k: "b";
      readonly f: "+" | "-" | "*" | "/" | "max" | "min";
      readonly a: Expr;
      readonly b: Expr;
    }
  | {
      readonly k: "pick";
      /** The value where `less[0] < less[1]` doesn't hold. */
      readonly no: Expr;
      readonly yes: Expr;
      readonly less: readonly [Expr, Expr];
    };

const X: Expr = { k: "x" };
const Y: Expr = { k: "y" };
const n = (v: number): Expr => ({ k: "n", v });
const fn = (f: "abs" | "sqrt" | "exp" | "log" | "sign", a: Expr): Expr => ({
  k: "f",
  f,
  a,
});
const bin = (
  f: "+" | "-" | "*" | "/" | "max" | "min",
  a: Expr,
  b: Expr,
): Expr => ({ k: "b", f, a, b });
const add = (a: Expr, b: Expr) => bin("+", a, b);
const sub = (a: Expr, b: Expr) => bin("-", a, b);
const mul = (a: Expr, b: Expr) => bin("*", a, b);
const div = (a: Expr, b: Expr) => bin("/", a, b);
const pick = (no: Expr, yes: Expr, a: Expr, b: Expr): Expr => ({
  k: "pick",
  no,
  yes,
  less: [a, b],
});

/** c0 + u (c1 + u (c2 + …)), the last coefficient innermost. */
function horner(u: Expr, coefficients: readonly number[]): Expr {
  let acc = n(coefficients.at(-1)!);
  for (let i = coefficients.length - 2; i >= 0; i--) {
    acc = add(n(coefficients[i]!), mul(u, acc));
  }
  return acc;
}

/** 1 / (2k + 1) for k = 0 to count - 1: the series of atanh and of log1p's z. */
const oddReciprocals = (count: number) =>
  Array.from({ length: count }, (_, k) => 1 / (2 * k + 1));

/** 1 / (k + 1)! for k = 0 to count - 1: expm1(x) = x (1 + x/2 + x²/6 + …). */
function expm1Coefficients(count: number): number[] {
  const out: number[] = [];
  let factorial = 1;
  for (let k = 0; k < count; k++) {
    factorial *= k + 1;
    out.push(1 / factorial);
  }
  return out;
}

/**
 * asinh(x) = x Σ c_k x^(2k), c_k = (-1)^k (2k)! / (4^k (k!)² (2k + 1)), for
 * |x| < 1. acosh(1 + t) = sqrt(2 t) Σ c_k (t / 2)^k is the same series.
 */
function asinhCoefficients(count: number): number[] {
  const out: number[] = [];
  let ratio = 1;
  for (let k = 0; k < count; k++) {
    if (k > 0) {
      ratio *= (2 * k - 1) / (2 * k);
    }
    out.push(((k % 2 ? -1 : 1) * ratio) / (2 * k + 1));
  }
  return out;
}

const SMALLEST_NORMAL = 1.17549435e-38;

const expm1Form = pick(
  sub(fn("exp", X), n(1)),
  mul(X, horner(X, expm1Coefficients(9))),
  fn("abs", X),
  n(0.5),
);

// With z = x / (2 + x), log1p(x) = 2 z (1 + z²/3 + z⁴/5 + …): |z| ≤ 1/3 on
// (-0.5, 1), where log's 2^-21 absolute error would otherwise be a relative
// error of 1e-6 and more.
const log1pForm = (() => {
  const z = div(X, add(n(2), X));
  return pick(
    fn("log", add(n(1), X)),
    mul(mul(n(2), z), horner(mul(z, z), oddReciprocals(8))),
    fn("abs", sub(X, n(0.25))),
    n(0.75),
  );
})();

// atanh(x) = x (1 + x²/3 + x⁴/5 + …) for |x| < 1/3, and
// ½ log((1 + x) / (1 - x)) beyond it, where the ratio is at least 2.
const atanhForm = pick(
  mul(n(0.5), fn("log", div(add(n(1), X), sub(n(1), X)))),
  mul(X, horner(mul(X, X), oddReciprocals(8))),
  fn("abs", X),
  n(1 / 3),
);

const asinhForm = pick(
  mul(
    fn("sign", X),
    fn(
      "log",
      pick(
        mul(n(2), fn("abs", X)),
        add(fn("abs", X), fn("sqrt", add(mul(X, X), n(1)))),
        fn("abs", X),
        n(1e18),
      ),
    ),
  ),
  mul(X, horner(mul(X, X), asinhCoefficients(12))),
  fn("abs", X),
  n(0.5),
);

// acosh(x) = log(x + sqrt((x - 1)(x + 1))); x - 1 is exact for x in [1, 2].
// Near 1 the log argument is near 1 and the series in t = x - 1 takes over.
const acoshForm = (() => {
  const t = sub(X, n(1));
  return pick(
    fn(
      "log",
      pick(mul(n(2), X), add(X, fn("sqrt", mul(t, add(X, n(1))))), X, n(1e18)),
    ),
    mul(
      fn("sqrt", mul(n(2), t)),
      horner(mul(t, n(0.5)), asinhCoefficients(12)),
    ),
    X,
    n(1.5),
  );
})();

// M sqrt(1 + r²) with M the larger of |x| and |y| and r = N / M, N the smaller:
// the squares of an operand above 1.8e19 or below 1e-19 never appear. A zero
// (or denormal) M divides by 1 instead, giving 0.
//
// r is clamped by `min(·, 1)`, which is no change to its value (N <= M) and
// is there for the compiler: Metal's relaxed math (`fp math_mode(relaxed)`)
// rewrites (N / M) * (N / M) as N N / (M M), which brings back the overflow
// and underflow the scaling avoids, and turns 0 / 0 for zeros, 1e-20 and 1e30
// into NaN (measured on Apple Metal 3, CS-371). The clamp stands between the
// quotient and the square, where that rewrite can't reach, and `min` and
// `select` are in both shading languages (GLSL ES 3.00 has no `fma`).
const hypotForm = (() => {
  const big = bin("max", fn("abs", X), fn("abs", Y));
  const small = bin("min", fn("abs", X), fn("abs", Y));
  const divisor = pick(big, n(1), big, n(SMALLEST_NORMAL));
  const r = bin("min", div(small, divisor), n(1));
  return mul(big, fn("sqrt", add(n(1), mul(r, r))));
})();

const FORMS: Readonly<Record<string, Expr>> = {
  "math/asinh": asinhForm,
  "math/acosh": acoshForm,
  "math/atanh": atanhForm,
  "math/expm1": expm1Form,
  "math/log1p": log1pForm,
  "math/hypot": hypotForm,
};

/** The ops that have a float32 form here. */
export const FLOAT32_FORM_OPS: ReadonlySet<string> = new Set(
  Object.keys(FORMS),
);

/** What each form claims: its worst error in ulps of float32, over `domain` (see the file's comment). */
export const FLOAT32_FORM_ACCURACY: Readonly<
  Record<string, { readonly ulps: number; readonly domain: string }>
> = {
  // 3.55 just past the switch at 0.5 (every float32 in [0.5, 1) scanned).
  "math/asinh": { ulps: 4, domain: "|x| up to 1.7e38" },
  "math/acosh": { ulps: 2, domain: "x from 1 to 1.7e38" },
  "math/atanh": { ulps: 3, domain: "|x| below 1" },
  "math/expm1": { ulps: 2, domain: "|x| below 80" },
  "math/log1p": { ulps: 3, domain: "x above -0.9999" },
  "math/hypot": { ulps: 3, domain: "operands from 1e-18 to 1e18" },
};

/** How a language spells the tree: its constants and its conditional. */
export interface Spelling {
  /** A constant of the operand's type, as a literal. */
  k(value: number): string;
  /** `whenTrue` where `a < b`, else `whenFalse` (componentwise on vectors). */
  pick(whenFalse: string, whenTrue: string, a: string, b: string): string;
}

/** The expression for `op` in a language, on operand names. */
export function spellFloat32Form(
  op: string,
  names: readonly string[],
  sp: Spelling,
): string {
  const form = FORMS[op];
  if (!form) {
    throw new Error(`no float32 form for '${op}'`);
  }
  const go = (e: Expr): string => {
    switch (e.k) {
      case "x":
        return names[0]!;
      case "y":
        return names[1]!;
      case "n":
        return sp.k(e.v);
      case "f":
        return `${e.f}(${go(e.a)})`;
      case "b":
        return e.f === "max" || e.f === "min"
          ? `${e.f}(${go(e.a)}, ${go(e.b)})`
          : `(${go(e.a)} ${e.f} ${go(e.b)})`;
      case "pick":
        return sp.pick(go(e.no), go(e.yes), go(e.less[0]), go(e.less[1]));
    }
  };
  return go(form);
}

const f32 = Math.fround;
/** A float32 below the smallest normal, as relaxed math flushes it: zero. */
const flush = (v: number): number =>
  Math.abs(f32(v)) < SMALLEST_NORMAL ? 0 * Math.sign(v) : f32(v);

/** What `evalFloat32Form` can model beyond float32 arithmetic. */
export interface Float32FormOptions {
  /**
   * Model Metal's relaxed math as measured (CS-371): a product of two equal
   * quotients is computed as the quotient of the products, and a product
   * below the smallest normal float32 is flushed to zero.
   */
  readonly relaxed?: boolean;
}

/** The form for `op` run in float32 arithmetic, with exp, log and sqrt correctly rounded. */
export function evalFloat32Form(
  op: string,
  x: number,
  y = 0,
  options: Float32FormOptions = {},
): number {
  const form = FORMS[op];
  if (!form) {
    throw new Error(`no float32 form for '${op}'`);
  }
  const go = (e: Expr): number => {
    switch (e.k) {
      case "x":
        return f32(x);
      case "y":
        return f32(y);
      case "n":
        return f32(e.v);
      case "f":
        return e.f === "abs"
          ? Math.abs(go(e.a))
          : e.f === "sign"
            ? Math.sign(go(e.a))
            : f32(Math[e.f](go(e.a)));
      case "b": {
        if (
          options.relaxed &&
          e.f === "*" &&
          e.a.k === "b" &&
          e.a.f === "/" &&
          JSON.stringify(e.a) === JSON.stringify(e.b)
        ) {
          return f32(
            flush(go(e.a.a) * go(e.a.a)) / flush(go(e.a.b) * go(e.a.b)),
          );
        }
        const a = go(e.a);
        const b = go(e.b);
        if (options.relaxed && e.f === "*") {
          return flush(f32(a * b));
        }
        return e.f === "max"
          ? Math.max(a, b)
          : e.f === "min"
            ? Math.min(a, b)
            : f32(
                e.f === "+"
                  ? a + b
                  : e.f === "-"
                    ? a - b
                    : e.f === "*"
                      ? a * b
                      : a / b,
              );
      }
      case "pick":
        return go(e.less[0]) < go(e.less[1]) ? go(e.yes) : go(e.no);
    }
  };
  return go(form);
}
