// Double-float (df64) arithmetic in WGSL and an IR emitter for it (plan
// 2026-11-12, task 4): a value is a vec2f (hi, lo), hi + lo with |lo| at most
// half an ulp of hi, about 48 bits of significand. The compiler's per-frame
// center-constant pass evaluates a smooth function there (a position on the
// Earth to 1e-7 m, a projection's easting to a micrometer) where float32
// would be off by meters. The same building blocks as shaders/exactSum.slang
// and curvilinearFitDf64.slang (Knuth's two-sum, Veltkamp-split two-product, no fma),
// which need the compiler to keep the order of float operations. Where it
// doesn't (an Apple M2 under Chrome, CS-955), the error terms fold and the
// center pass is off by tenths of a meter to meters at the Earth's surface:
// the engine's self-test (gpu/centerPassProbe.ts) then makes those records
// on the CPU (docs/design/transform-graph.md).
//
// Accuracy, with the range of arguments each is meant for:
// - add, sub, mul, div, sqrt: about 1e-14 relative.
// - sin, cos, tan: argument reduction by π/2 in df64, then a Taylor series:
//   1e-14 relative plus 4e-15 · |argument| absolute (an angle of a few
//   hundred radians keeps 1e-12).
// - exp, sinh, cosh, tanh: reduction by ln 2 and a series, 1e-14 relative.
// - log: one Halley step from the float32 log, 1e-14 relative.
// - atan2, atan, asin, acos: a float32 atan2 corrected by the angle between
//   the argument and it (sin and cos of that float32 in df64), 1e-14 absolute.
// - pow with a variable exponent: exp(b log a), a > 0, 1e-13 relative.
// - expm1, log1p, atanh, asinh, acosh, hypot (CS-371): a series where the
//   argument is small (|x| below 0.5 for expm1, below 0.25 for log1p, 0.1
//   for atanh) and exp, log or log1p of a shifted value elsewhere, so a small
//   argument keeps its relative accuracy. `DF64_MATH_ACCURACY` states each
//   one's bound and range; test/mathOps.test.ts checks them by running this
//   text in float32 arithmetic. Outside their domains they return an
//   indeterminate value, as df_log and df_sqrt do.
// - rem (`%`) and trunc: the quotient's integer part from the df64 quotient,
//   a - b trunc(a / b). Exact to 1e-14 |a| absolute while |a / b| is below
//   2^24 (floor keeps the high part only past that); where a / b is within
//   1e-14 |a / b| of an integer the integer can be one off, which moves the
//   result by b (the step is where `%` jumps).
// - floor, comparisons, min, max: exact on (hi, lo).
// Beyond the ranges (exp of more than 80, an angle of 1e5 radians) results
// degrade or overflow to inf as float32 does.
import type { Id, Program } from "../ir/types.ts";
import { splitDf64 } from "../math/transforms.ts";
import { leafOf, numbering, through } from "./program.ts";

/** x as (hi, lo), float32 each: hi + lo is x to 48 bits (`splitDf64`). */
export function splitDouble(x: number): [number, number] {
  return splitDf64(x);
}

/** A float32 as a WGSL literal. */
export function f32Literal(value: number): string {
  const f32 = Math.fround(value);
  if (!Number.isFinite(f32)) {
    throw new RangeError(`cannot emit the constant ${value} in f32`);
  }
  let text = String(Number(f32.toPrecision(9)));
  if (!/[.e]/.test(text)) {
    text += ".0";
  }
  return text;
}

/** x as a WGSL `vec2f(hi, lo)` literal. */
export function df64Literal(value: number): string {
  const [hi, lo] = splitDouble(value);
  return `vec2f(${f32Literal(hi)}, ${f32Literal(lo)})`;
}

function inverseFactorial(n: number): number {
  let f = 1n;
  for (let k = 2n; k <= BigInt(n); k++) {
    f *= k;
  }
  return 1 / Number(f);
}

/** Series coefficients by degree index: the coefficient of x^(step·k + offset). */
function series(count: number, term: (k: number) => number): number[] {
  return Array.from({ length: count }, (_, k) => term(k));
}

/** `acc = c[n]; acc = acc · x + c[n-1]; …; acc = acc · x + c[0]` in df64. */
function horner(
  acc: string,
  x: string,
  coefficients: readonly number[],
): string {
  const n = coefficients.length - 1;
  const lines = [`  ${acc} = ${df64Literal(coefficients[n]!)};`];
  for (let k = n - 1; k >= 0; k--) {
    lines.push(
      `  ${acc} = df_add(df_mul(${acc}, ${x}), ${df64Literal(coefficients[k]!)});`,
    );
  }
  return lines.join("\n");
}

const SIN_COEFFICIENTS = series(
  10,
  (k) => (k % 2 ? -1 : 1) * inverseFactorial(2 * k + 1),
);
const COS_COEFFICIENTS = series(
  10,
  (k) => (k % 2 ? -1 : 1) * inverseFactorial(2 * k),
);
const EXP_COEFFICIENTS = series(15, (k) => inverseFactorial(k));
const SINH_COEFFICIENTS = series(9, (k) => inverseFactorial(2 * k + 1));
// expm1(x) = x (1 + x/2 + x²/6 + …): 1/(k + 1)!, truncated at 1e-16 for |x| < 0.5.
const EXPM1_COEFFICIENTS = series(15, (k) => inverseFactorial(k + 1));
// log1p(x) = 2 z (1 + z²/3 + z⁴/5 + …) for z = x / (2 + x), |z| < 0.112.
const LOG1P_COEFFICIENTS = series(9, (k) => 1 / (2 * k + 1));
// atanh(x) = x (1 + x²/3 + x⁴/5 + …) for |x| < 0.1.
const ATANH_COEFFICIENTS = series(8, (k) => 1 / (2 * k + 1));

/** The df64 library as WGSL text (functions prefixed `df_`); include once per module. */
export const DF64_CORE_WGSL = `
// ---- df64: (hi, lo) pairs in a vec2f ----
fn df_twoSum(a: f32, b: f32) -> vec2f {
  var s: f32 = a + b;
  var v: f32 = s - a;
  return vec2f(s, (a - (s - v)) + (b - v));
}

fn df_quick(a: f32, b: f32) -> vec2f {
  var s: f32 = a + b;
  return vec2f(s, b - (s - a));
}

fn df_highHalf(a: f32) -> f32 {
  var c: f32 = 4097.0 * a;
  return c - (c - a);
}

fn df_twoProd(a: f32, b: f32) -> vec2f {
  var p: f32 = a * b;
  var ah: f32 = df_highHalf(a);
  var al: f32 = a - ah;
  var bh: f32 = df_highHalf(b);
  var bl: f32 = b - bh;
  return vec2f(p, ah * bh - p + ah * bl + al * bh + al * bl);
}

fn df_add(a: vec2f, b: vec2f) -> vec2f {
  var s: vec2f = df_twoSum(a.x, b.x);
  var t: vec2f = df_twoSum(a.y, b.y);
  var u: vec2f = df_quick(s.x, s.y + t.x);
  return df_quick(u.x, u.y + t.y);
}

fn df_sub(a: vec2f, b: vec2f) -> vec2f {
  return df_add(a, -b);
}

fn df_mul(a: vec2f, b: vec2f) -> vec2f {
  var p: vec2f = df_twoProd(a.x, b.x);
  return df_quick(p.x, p.y + (a.x * b.y + a.y * b.x));
}
`;

/** The whole df64 library as WGSL text (functions prefixed `df_`); include once per module. */
export const DF64_WGSL = `${DF64_CORE_WGSL}
fn df_addf(a: vec2f, b: f32) -> vec2f {
  var s: vec2f = df_twoSum(a.x, b);
  return df_quick(s.x, s.y + a.y);
}

fn df_mulf(a: vec2f, b: f32) -> vec2f {
  var p: vec2f = df_twoProd(a.x, b);
  return df_quick(p.x, p.y + a.y * b);
}

fn df_sqr(a: vec2f) -> vec2f {
  return df_mul(a, a);
}

fn df_div(a: vec2f, b: vec2f) -> vec2f {
  var q1: f32 = a.x / b.x;
  var r: vec2f = df_sub(a, df_mulf(b, q1));
  var q2: f32 = r.x / b.x;
  r = df_sub(r, df_mulf(b, q2));
  var q3: f32 = r.x / b.x;
  return df_addf(df_quick(q1, q2), q3);
}

fn df_sqrt(a: vec2f) -> vec2f {
  if (a.x <= 0.0) {
    return vec2f(0.0);
  }
  var y: f32 = sqrt(a.x);
  var d: vec2f = df_sub(a, df_twoProd(y, y));
  return df_quick(y, d.x / (2.0 * y));
}

fn df_lt(a: vec2f, b: vec2f) -> bool {
  return a.x < b.x || (a.x == b.x && a.y < b.y);
}

fn df_eq(a: vec2f, b: vec2f) -> bool {
  return a.x == b.x && a.y == b.y;
}

fn df_flag(b: bool) -> vec2f {
  return vec2f(select(0.0, 1.0, b), 0.0);
}

fn df_sign(a: vec2f) -> f32 {
  return select(sign(a.y), sign(a.x), a.x != 0.0);
}

fn df_floor(a: vec2f) -> vec2f {
  var f: f32 = floor(a.x);
  return vec2f(f - select(0.0, 1.0, a.x == f && a.y < 0.0), 0.0);
}

// sin x and cos x as (sin hi, sin lo, cos hi, cos lo): reduce by pi/2, then series.
fn df_sincos(x: vec2f) -> vec4f {
  var k: f32 = round(x.x * 0.636619772);
  var r: vec2f = df_sub(x, df_mulf(${df64Literal(Math.PI / 2)}, k));
  var r2: vec2f = df_sqr(r);
  var s: vec2f;
  var c: vec2f;
${horner("s", "r2", SIN_COEFFICIENTS)}
${horner("c", "r2", COS_COEFFICIENTS)}
  s = df_mul(s, r);
  var q: i32 = i32(k) & 3;
  if (q == 0) {
    return vec4f(s, c);
  }
  if (q == 1) {
    return vec4f(c, -s);
  }
  if (q == 2) {
    return vec4f(-s, -c);
  }
  return vec4f(-c, s);
}

fn df_exp(x: vec2f) -> vec2f {
  if (x.x < -87.0) {
    return vec2f(0.0);
  }
  var k: f32 = round(x.x * 1.44269504);
  var r: vec2f = df_sub(x, df_mulf(${df64Literal(Math.LN2)}, k));
  var p: vec2f;
${horner("p", "r", EXP_COEFFICIENTS)}
  var scale: f32 = bitcast<f32>(u32(i32(k) + 127) << 23u);
  return p * scale;
}

fn df_log(a: vec2f) -> vec2f {
  var y0: f32 = log(a.x);
  var e: vec2f = df_exp(vec2f(y0, 0.0));
  var t: vec2f = df_div(df_sub(a, e), df_add(a, e));
  return df_add(vec2f(y0, 0.0), df_mulf(t, 2.0));
}

// The angle of the point (x, y): atan2 in float32, then the small angle left.
fn df_atan2(y: vec2f, x: vec2f) -> vec2f {
  if (y.x == 0.0 && x.x == 0.0) {
    return vec2f(0.0);
  }
  var t0: f32 = atan2(y.x, x.x);
  var sc: vec4f = df_sincos(vec2f(t0, 0.0));
  var num: vec2f = df_sub(df_mul(y, sc.zw), df_mul(x, sc.xy));
  var den: vec2f = df_add(df_mul(x, sc.zw), df_mul(y, sc.xy));
  var t: vec2f = df_div(num, den);
  var t2: vec2f = df_sqr(t);
  var t3: vec2f = df_mul(t2, t);
  var d: vec2f = df_add(t, df_mulf(t3, -0.333333343));
  d = df_addf(d, t3.x * t2.x * 0.2);
  return df_add(vec2f(t0, 0.0), d);
}

// sinh x and cosh x as (sinh hi, sinh lo, cosh hi, cosh lo).
fn df_sinhcosh(x: vec2f) -> vec4f {
  var e: vec2f = df_exp(x);
  var inv: vec2f = df_div(vec2f(1.0, 0.0), e);
  var ch: vec2f = df_mulf(df_add(e, inv), 0.5);
  var sh: vec2f;
  if (abs(x.x) < 0.5) {
    var x2: vec2f = df_sqr(x);
    var p: vec2f;
${horner("p", "x2", SINH_COEFFICIENTS)}
    sh = df_mul(p, x);
  } else {
    sh = df_mulf(df_sub(e, inv), 0.5);
  }
  return vec4f(sh, ch);
}

fn df_pow(a: vec2f, b: vec2f) -> vec2f {
  return df_exp(df_mul(b, df_log(a)));
}
`;

/**
 * The df64 functions of expm1, log1p, atanh, asinh, acosh, hypot, rem and
 * trunc (CS-371). They are part of a module only when its code calls one
 * (`withDf64MathHelpers`), so a route that uses none keeps its text.
 */
export const DF64_MATH_WGSL = `
// trunc a: toward zero, as the high part's floor (see the header).
fn df_trunc(a: vec2f) -> vec2f {
  if (a.x < 0.0 || (a.x == 0.0 && a.y < 0.0)) {
    return -df_floor(-a);
  }
  return df_floor(a);
}

// a % b: a - b trunc(a / b), the sign of a.
fn df_rem(a: vec2f, b: vec2f) -> vec2f {
  var q: vec2f = df_trunc(df_div(a, b));
  return df_sub(a, df_mul(b, q));
}

// expm1 x: its series where exp(x) - 1 would cancel, exp elsewhere.
fn df_expm1(x: vec2f) -> vec2f {
  if (abs(x.x) < 0.5) {
    var p: vec2f;
${horner("p", "x", EXPM1_COEFFICIENTS)}
    return df_mul(p, x);
  }
  return df_sub(df_exp(x), vec2f(1.0, 0.0));
}

// log1p x: with z = x / (2 + x), 2 z (1 + z²/3 + …) where log(1 + x) would
// cancel (1 + x holds no more bits than x's float32 pair does), log elsewhere.
fn df_log1p(x: vec2f) -> vec2f {
  if (x.x > -0.2 && x.x < 0.25) {
    var z: vec2f = df_div(x, df_addf(x, 2.0));
    var z2: vec2f = df_sqr(z);
    var p: vec2f;
${horner("p", "z2", LOG1P_COEFFICIENTS)}
    return df_mulf(df_mul(p, z), 2.0);
  }
  return df_log(df_addf(x, 1.0));
}

// atanh x: x (1 + x²/3 + …) below 0.1, else by its oddness
// ½ log1p(2|x| / (1 - |x|)): no log of a ratio near 1, and 1 - |x| is exact.
fn df_atanh(x: vec2f) -> vec2f {
  if (abs(x.x) < 0.1) {
    var x2: vec2f = df_sqr(x);
    var p: vec2f;
${horner("p", "x2", ATANH_COEFFICIENTS)}
    return df_mul(p, x);
  }
  var neg: bool = x.x < 0.0;
  var a: vec2f = select(x, -x, neg);
  var r: vec2f = df_mulf(df_log1p(df_div(df_mulf(a, 2.0), df_sub(vec2f(1.0, 0.0), a))), 0.5);
  return select(r, -r, neg);
}

// asinh a = sign(a) log1p(|a| + a² / (1 + sqrt(1 + a²))): every term is positive.
fn df_asinh(x: vec2f) -> vec2f {
  if (x.x == 0.0) {
    return x;
  }
  var neg: bool = x.x < 0.0;
  var a: vec2f = select(x, -x, neg);
  var r: vec2f;
  if (a.x > 1e18) {
    // asinh a = log(2a) + 1 / (4a²) - …: the rest is below 1e-36 relative,
    // and a² would overflow float32 past 1.8e19.
    r = df_log(df_mulf(a, 2.0));
  } else {
    var a2: vec2f = df_sqr(a);
    var s: vec2f = df_sqrt(df_addf(a2, 1.0));
    r = df_log1p(df_add(a, df_div(a2, df_addf(s, 1.0))));
  }
  return select(r, -r, neg);
}

// acosh x = log1p(t + sqrt(t (t + 2))) for t = x - 1: exact t, no cancellation.
fn df_acosh(x: vec2f) -> vec2f {
  if (x.x < 1.0) {
    return vec2f(sqrt(x.x - 1.0), 0.0);
  }
  if (x.x > 1e18) {
    // acosh x = log(2x) - 1 / (4x²) - …, as asinh's.
    return df_log(df_mulf(x, 2.0));
  }
  var t: vec2f = df_addf(x, -1.0);
  return df_log1p(df_add(t, df_sqrt(df_mul(t, df_addf(t, 2.0)))));
}

// hypot(a, b) = M sqrt(1 + (N / M)²), M the larger of |a| and |b|.
fn df_hypot(a: vec2f, b: vec2f) -> vec2f {
  var x: vec2f = select(a, -a, a.x < 0.0);
  var y: vec2f = select(b, -b, b.x < 0.0);
  var xSmaller: bool = df_lt(x, y);
  var big: vec2f = select(x, y, xSmaller);
  var small: vec2f = select(y, x, xSmaller);
  if (big.x == 0.0) {
    return vec2f(0.0);
  }
  // An infinite (or NaN) operand: the ratio below would be NaN. WebGPU lets a
  // compiler assume neither occurs, so this holds where the compiler keeps it.
  // The literal rounds to float32's largest value from below: the usual
  // nine-digit spelling is above that value, out of range, and a
  // shader-creation error.
  if (!(big.x <= 3.4028234e38)) {
    return vec2f(big.x, 0.0);
  }
  var r: vec2f = df_div(small, big);
  return df_mul(big, df_sqrt(df_addf(df_sqr(r), 1.0)));
}
`;

/**
 * What the df64 math functions claim: the worst relative error over a range
 * of exact df64 arguments, in float32 arithmetic with exp, log and sqrt
 * correctly rounded and no reordering (a GPU can only do worse).
 */
export const DF64_MATH_ACCURACY: Readonly<
  Record<string, { readonly relative: number; readonly range: string }>
> = {
  df_expm1: { relative: 2e-14, range: "|x| up to 1" },
  // Beyond 1, df_exp's own error: 5e-14 near x = 20.
  df_expm1Large: { relative: 1e-13, range: "|x| from 1 to 20" },
  df_log1p: { relative: 2e-14, range: "x from -0.99 to 1e34" },
  df_atanh: { relative: 2e-14, range: "|x| up to 0.99999999" },
  // Above 1e18 both take df_log(2x); df_log itself fails near 4.5e34, where
  // the Veltkamp split's 4097 x overflows float32.
  df_asinh: { relative: 2e-14, range: "|x| up to 1e34" },
  df_acosh: { relative: 2e-14, range: "x from 1 to 1e34" },
  df_hypot: { relative: 2e-14, range: "operands from 1e-10 to 1e15" },
};

const DF64_MATH_CALL =
  /\bdf_(?:expm1|log1p|atanh|asinh|acosh|hypot|rem|trunc)\(/;

/** `module` with `DF64_MATH_WGSL` right after `DF64_WGSL`, if the module calls one of its functions. */
export function withDf64MathHelpers(module: string): string {
  if (!DF64_MATH_CALL.test(module)) {
    return module;
  }
  const at = module.indexOf(DF64_WGSL);
  if (at < 0) {
    throw new Error("df64: the module has no df64 library");
  }
  const end = at + DF64_WGSL.length;
  return module.slice(0, end) + DF64_MATH_WGSL + module.slice(end);
}

/** How an emitted program reads its inputs, as WGSL expressions of type vec2f. */
export interface Df64Inputs {
  pos(axis: number): string;
  param(name: string): string;
}

/**
 * df64 WGSL statements for `program` (Cesium IR, scalarized), its equations
 * in order: each computed equation becomes `var <prefix><n>: vec2f`, `n`
 * from `numbering`. `ref(id)` is the expression for an equation's value
 * (constants and inputs inline). Booleans are 0 and 1 in the hi part.
 */
export function emitDf64(
  program: Program,
  inputs: Df64Inputs,
  prefix: string,
): { lines: string[]; ref: (id: Id) => string } {
  const number = numbering(program);
  const ref = (id: Id): string => {
    const leaf = leafOf(program, id);
    switch (leaf?.kind) {
      case "const":
        return df64Literal(leaf.value);
      case "pos":
        return inputs.pos(leaf.lane);
      case "param":
        return inputs.param(leaf.name);
      default:
        return `${prefix}${number(id)}`;
    }
  };
  const lines: string[] = [];
  const cached = new Map<string, string>();
  const shared = (kind: string, arg: Id, call: string): string => {
    const name = `${prefix}${kind}${number(arg)}`;
    if (!cached.has(name)) {
      lines.push(`  var ${name}: vec4f = ${call}(${ref(arg)});`);
      cached.set(name, name);
    }
    return name;
  };
  const zero = "vec2f(0.0)";
  program.eqns.forEach((node, id) => {
    if (
      node.op === "input" ||
      through(program, id) !== id ||
      leafOf(program, id) !== undefined
    ) {
      return;
    }
    const [a, b, c] = node.args;
    const A = ref(a!);
    const B = b === undefined ? "" : ref(b);
    const C = c === undefined ? "" : ref(c);
    let e: string;
    switch (node.op) {
      case "math/add":
        e = `df_add(${A}, ${B})`;
        break;
      case "math/sub":
        e = `df_sub(${A}, ${B})`;
        break;
      case "math/mul":
        e = `df_mul(${A}, ${B})`;
        break;
      case "math/div":
        e = `df_div(${A}, ${B})`;
        break;
      case "math/neg":
        e = `-${A}`;
        break;
      case "math/sqrt":
        e = `df_sqrt(${A})`;
        break;
      case "math/abs":
        e = `select(${A}, -${A}, df_lt(${A}, ${zero}))`;
        break;
      case "math/min":
        e = `select(${B}, ${A}, df_lt(${A}, ${B}))`;
        break;
      case "math/max":
        e = `select(${B}, ${A}, df_lt(${B}, ${A}))`;
        break;
      case "math/floor":
        e = `df_floor(${A})`;
        break;
      case "math/ceil":
        e = `-df_floor(-${A})`;
        break;
      case "math/fract":
        e = `df_sub(${A}, df_floor(${A}))`;
        break;
      case "math/sign":
        e = `vec2f(df_sign(${A}), 0.0)`;
        break;
      case "math/lt":
        e = `df_flag(df_lt(${A}, ${B}))`;
        break;
      case "math/le":
        e = `df_flag(!df_lt(${B}, ${A}))`;
        break;
      case "math/gt":
        e = `df_flag(df_lt(${B}, ${A}))`;
        break;
      case "math/ge":
        e = `df_flag(!df_lt(${A}, ${B}))`;
        break;
      case "math/eq":
        e = `df_flag(df_eq(${A}, ${B}))`;
        break;
      case "math/and":
        e = `df_flag(${A}.x != 0.0 && ${B}.x != 0.0)`;
        break;
      case "math/or":
        e = `df_flag(${A}.x != 0.0 || ${B}.x != 0.0)`;
        break;
      case "math/not":
        e = `df_flag(${A}.x == 0.0)`;
        break;
      case "math/select":
        e = `select(${C}, ${B}, ${A}.x != 0.0)`;
        break;
      case "math/sin":
        e = `${shared("sc", a!, "df_sincos")}.xy`;
        break;
      case "math/cos":
        e = `${shared("sc", a!, "df_sincos")}.zw`;
        break;
      case "math/tan": {
        const sc = shared("sc", a!, "df_sincos");
        e = `df_div(${sc}.xy, ${sc}.zw)`;
        break;
      }
      case "math/sinh":
        e = `${shared("sh", a!, "df_sinhcosh")}.xy`;
        break;
      case "math/cosh":
        e = `${shared("sh", a!, "df_sinhcosh")}.zw`;
        break;
      case "math/tanh": {
        const sh = shared("sh", a!, "df_sinhcosh");
        e = `df_div(${sh}.xy, ${sh}.zw)`;
        break;
      }
      case "math/exp":
        e = `df_exp(${A})`;
        break;
      case "math/log":
        e = `df_log(${A})`;
        break;
      case "math/expm1":
        e = `df_expm1(${A})`;
        break;
      case "math/log1p":
        e = `df_log1p(${A})`;
        break;
      case "math/atanh":
        e = `df_atanh(${A})`;
        break;
      case "math/asinh":
        e = `df_asinh(${A})`;
        break;
      case "math/acosh":
        e = `df_acosh(${A})`;
        break;
      case "math/hypot":
        e = `df_hypot(${A}, ${B})`;
        break;
      case "math/rem":
        e = `df_rem(${A}, ${B})`;
        break;
      case "math/trunc":
        e = `df_trunc(${A})`;
        break;
      case "math/atan":
        e = `df_atan2(${A}, vec2f(1.0, 0.0))`;
        break;
      case "math/atan2":
        e = `df_atan2(${A}, ${B})`;
        break;
      case "math/asin":
        e = `df_atan2(${A}, df_sqrt(df_sub(vec2f(1.0, 0.0), df_sqr(${A}))))`;
        break;
      case "math/acos":
        e = `df_atan2(df_sqrt(df_sub(vec2f(1.0, 0.0), df_sqr(${A}))), ${A})`;
        break;
      case "math/pow": {
        const exponent = leafOf(program, b!);
        const n = exponent?.kind === "const" ? exponent.value : undefined;
        if (n !== undefined && Number.isInteger(n) && Math.abs(n) <= 4) {
          if (n === 0) {
            e = "vec2f(1.0, 0.0)";
          } else {
            const product = Array.from({
              length: Math.abs(n) - 1,
            }).reduce<string>((acc) => `df_mul(${acc}, ${A})`, A);
            e = n > 0 ? product : `df_div(vec2f(1.0, 0.0), ${product})`;
          }
        } else if (n === 0.5) {
          e = `df_sqrt(${A})`;
        } else {
          e = `df_pow(${A}, ${B})`;
        }
        break;
      }
      default:
        throw new Error(`df64: no emitter for op '${node.op}'`);
    }
    lines.push(`  var ${prefix}${number(id)}: vec2f = ${e};`);
  });
  return { lines, ref };
}
