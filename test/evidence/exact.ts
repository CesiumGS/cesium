// A high-precision reference for the evidence suite (CS-597): real numbers
// as BigInt fixed point with 320 fractional bits, no dependency.
//
// Every binary64 input converts exactly (down to 2⁻³²⁰, far below any input
// the suite uses; a smaller one throws rather than round). Each operation
// truncates to the nearest 2⁻³²⁰ below, so a result built from a few
// hundred operations is within about 2⁻³⁰⁰ of the exact real value, except
// where a step is ill-conditioned: the arcsine near ±1 loses about half the
// bits, so a latitude at a pole is within about 2⁻¹⁵⁰. The suite measures
// errors in units of 2⁻⁵³ or larger, absolute or scaled, so the reference's
// own error is at least 2⁹⁰ times smaller than what it measures. test/evidence/exact.test.ts checks it
// against what IEEE 754 fixes exactly (correctly rounded square roots and
// divisions), against identities, and against an outside reference (heights
// from Python's decimal module).
//
// The transcendental functions are Taylor and arctangent series with
// argument reduction, each loop bounded by a constant, which throws rather
// than return a value it hasn't converged to.

/** Fractional bits. */
export const BITS = 320n;
/** 1 in fixed point. */
export const ONE = 1n << BITS;
/** A real number: an integer count of 2⁻³²⁰. */
export type Real = bigint;

/** The most terms any series takes; each converges in far fewer. */
const MAX_TERMS = 400;

const view = new DataView(new ArrayBuffer(8));

/** A binary64 value, exactly. Throws on NaN, infinity, or bits below 2⁻³²⁰. */
export function fromDouble(x: number): Real {
  if (!Number.isFinite(x)) {
    throw new Error(`fromDouble: ${x} isn't finite`);
  }
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const negative = bits >> 63n === 1n;
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  if (exponent === 0 && fraction === 0n) {
    return 0n;
  }
  // value = mantissa × 2^(power)
  const mantissa = exponent === 0 ? fraction : fraction | (1n << 52n);
  const power = BigInt((exponent === 0 ? 1 : exponent) - 1075);
  const shift = power + BITS;
  let r: Real;
  if (shift >= 0n) {
    r = mantissa << shift;
  } else {
    if ((mantissa & ((1n << -shift) - 1n)) !== 0n) {
      throw new Error(`fromDouble: ${x} has bits below 2^-${BITS}`);
    }
    r = mantissa >> -shift;
  }
  return negative ? -r : r;
}

/**
 * A decimal string such as "-5730791.696313502", to within 2⁻³²⁰: not the
 * binary64 value the same text parses to, which differs by up to half a
 * unit in its last place.
 */
export function fromDecimal(text: string): Real {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new Error(`fromDecimal: "${text}" isn't a plain decimal`);
  }
  const fraction = match[3] ?? "";
  const r =
    (BigInt(match[2]! + fraction) << BITS) / 10n ** BigInt(fraction.length);
  return match[1] === "-" ? -r : r;
}

/** An integer, exactly. */
export function fromInt(n: number | bigint): Real {
  return BigInt(n) << BITS;
}

/** The binary64 value nearest to `a`, ties to even (no subnormal results). */
export function toDouble(a: Real): number {
  if (a === 0n) {
    return 0;
  }
  const negative = a < 0n;
  let n = negative ? -a : a;
  const length = n.toString(2).length;
  let shift = length - 53;
  if (shift > 0) {
    const s = BigInt(shift);
    const rest = n & ((1n << s) - 1n);
    const half = 1n << (s - 1n);
    n >>= s;
    if (rest > half || (rest === half && (n & 1n) === 1n)) {
      n += 1n;
      if (n === 1n << 53n) {
        n >>= 1n;
        shift += 1;
      }
    }
  } else {
    shift = 0;
  }
  // n < 2^53 is exact as a number; scaling by a power of two is exact.
  const value = Number(n) * 2 ** (shift - Number(BITS));
  return negative ? -value : value;
}

export const add = (a: Real, b: Real): Real => a + b;
export const sub = (a: Real, b: Real): Real => a - b;
/** a × b, truncated toward minus infinity. */
export const mul = (a: Real, b: Real): Real => (a * b) >> BITS;
/** a ÷ b, truncated toward zero. */
export function div(a: Real, b: Real): Real {
  if (b === 0n) {
    throw new Error("div: division by zero");
  }
  return (a << BITS) / b;
}
export const abs = (a: Real): Real => (a < 0n ? -a : a);
export const sign = (a: Real): -1 | 0 | 1 => (a < 0n ? -1 : a > 0n ? 1 : 0);

/** ⌊√n⌋ for a non-negative integer n. */
function isqrt(n: bigint): bigint {
  if (n < 0n) {
    throw new Error("isqrt: negative");
  }
  if (n < 2n) {
    return n;
  }
  // Newton from above: a start at or past the root decreases to it.
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (let i = 0; i < MAX_TERMS; i++) {
    const y = (x + n / x) >> 1n;
    if (y >= x) {
      return x;
    }
    x = y;
  }
  throw new Error("isqrt: didn't converge");
}

/** √a, truncated. Throws on a negative value. */
export function sqrt(a: Real): Real {
  if (a < 0n) {
    throw new Error("sqrt: negative");
  }
  return isqrt(a << BITS);
}

/** arctan(1/n) for an integer n ≥ 2, by its series. */
function atanInverse(n: bigint): Real {
  const n2 = n * n;
  let term = ONE / n;
  let sum = 0n;
  for (let k = 0n; k < BigInt(MAX_TERMS); k++) {
    if (term === 0n) {
      return sum;
    }
    sum += (k % 2n === 0n ? term : -term) / (2n * k + 1n);
    term /= n2;
  }
  throw new Error("atanInverse: didn't converge");
}

/** π, by Machin's formula: 16 arctan(1/5) − 4 arctan(1/239). */
export const PI: Real = 16n * atanInverse(5n) - 4n * atanInverse(239n);
const HALF_PI = PI / 2n;

/** sin r and cos r for |r| ≤ π/4, by their Taylor series. */
function sinCosReduced(r: Real): [Real, Real] {
  const r2 = mul(r, r);
  let sinSum = 0n;
  let cosSum = 0n;
  let sinTerm = r;
  let cosTerm = ONE;
  for (let n = 0n; n < BigInt(MAX_TERMS); n++) {
    if (sinTerm === 0n && cosTerm === 0n) {
      return [sinSum, cosSum];
    }
    sinSum += sinTerm;
    cosSum += cosTerm;
    // term(n+1) = −term(n) · r² / ((2n+2)(2n+3)), and (2n+1)(2n+2) for cos.
    sinTerm = -mul(sinTerm, r2) / ((2n * n + 2n) * (2n * n + 3n));
    cosTerm = -mul(cosTerm, r2) / ((2n * n + 1n) * (2n * n + 2n));
  }
  throw new Error("sinCos: didn't converge");
}

/** sin a and cos a: a reduced by the nearest multiple of π/2. */
export function sinCos(a: Real): [Real, Real] {
  // k = round(a / (π/2)), r = a − k·π/2, so |r| ≤ π/4.
  const k = (2n * a + (a < 0n ? -HALF_PI : HALF_PI)) / (2n * HALF_PI);
  const r = a - k * HALF_PI;
  const [s, c] = sinCosReduced(r);
  switch (((k % 4n) + 4n) % 4n) {
    case 0n:
      return [s, c];
    case 1n:
      return [c, -s];
    case 2n:
      return [-s, -c];
    default:
      return [-c, s];
  }
}

export const sin = (a: Real): Real => sinCos(a)[0];
export const cos = (a: Real): Real => sinCos(a)[1];

/** arctan a. */
export function atan(a: Real): Real {
  if (a < 0n) {
    return -atan(-a);
  }
  if (a > ONE) {
    return HALF_PI - atan(div(ONE, a));
  }
  // Halve the angle three times: tan(θ/2) = t / (1 + √(1 + t²)), so the
  // series below starts at |t| ≤ tan(π/32) ≈ 0.098.
  let t = a;
  for (let i = 0; i < 3; i++) {
    t = div(t, ONE + sqrt(ONE + mul(t, t)));
  }
  const t2 = mul(t, t);
  let power = t;
  let sum = 0n;
  for (let k = 0n; k < BigInt(MAX_TERMS); k++) {
    if (power === 0n) {
      return 8n * sum;
    }
    sum += (k % 2n === 0n ? power : -power) / (2n * k + 1n);
    power = mul(power, t2);
  }
  throw new Error("atan: didn't converge");
}

/** The angle of (x, y) in (−π, π]; 0 at the origin. */
export function atan2(y: Real, x: Real): Real {
  if (x > 0n) {
    return atan(div(y, x));
  }
  if (x < 0n) {
    return y >= 0n ? atan(div(y, x)) + PI : atan(div(y, x)) - PI;
  }
  return y > 0n ? HALF_PI : y < 0n ? -HALF_PI : 0n;
}

/** How far past ±1 a truncated unit vector's component may land: 2⁻²⁵⁰ (small components carry the 2⁻³²⁰ truncation as a larger relative error). */
const UNIT_SLACK = 1n << 70n;

/** arcsin a for |a| ≤ 1 (a component of a computed unit vector may be 2⁻²⁵⁰ past it). */
export function asin(a: Real): Real {
  if (a > ONE + UNIT_SLACK || a < -ONE - UNIT_SLACK) {
    throw new Error("asin: outside [-1, 1]");
  }
  if (a >= ONE || a <= -ONE) {
    return a > 0n ? HALF_PI : -HALF_PI;
  }
  return atan(div(a, sqrt(ONE - mul(a, a))));
}

/** A vector of reals. */
export type Real3 = readonly [Real, Real, Real];

export const dot3 = (a: Real3, b: Real3): Real =>
  mul(a[0], b[0]) + mul(a[1], b[1]) + mul(a[2], b[2]);

export function normalize3(v: Real3): Real3 {
  const length = sqrt(dot3(v, v));
  return [div(v[0], length), div(v[1], length), div(v[2], length)];
}

export const cross3 = (a: Real3, b: Real3): Real3 => [
  mul(a[1], b[2]) - mul(a[2], b[1]),
  mul(a[2], b[0]) - mul(a[0], b[2]),
  mul(a[0], b[1]) - mul(a[1], b[0]),
];

/** |got − exact| ÷ unit, as a number (fractions kept to 2⁻²⁰). */
export function errorIn(got: number, exact: Real, unit: Real): number {
  const e = abs(fromDouble(got) - exact);
  return Number((e << 20n) / unit) / 2 ** 20;
}
