// The evidence suite's reference checks itself (CS-597): every measured
// error is only as good as test/evidence/exact.ts. It is checked against
// what IEEE 754 fixes exactly (correctly rounded square roots and
// divisions), against π's published digits, against identities that hold
// for every real input, and against an outside reference: heights computed
// to 40 digits by Python's decimal module (test/ellipsoidHeight.test.ts).
import { describe, expect, it } from "vitest";
import { Ellipsoid } from "../../packages/core/src/math/ellipsoid.ts";
import { claimOf, loadClaims } from "../registry/evidence/index.ts";
import {
  BITS,
  ONE,
  PI,
  abs,
  asin,
  atan,
  atan2,
  div,
  fromDecimal,
  fromDouble,
  mul,
  sinCos,
  sqrt,
  toDouble,
} from "./exact.ts";
import { cartesianToCartographic, exactEllipsoid } from "./geodesy.ts";
import { recordEvidence } from "./measure.ts";
import { forAll, generator, hex } from "./random.ts";

const { claims } = await loadClaims();

/** 2,000 seeded values, log-uniform from 2⁻⁴⁰ to 2⁶¹. */
function spread(seed: number, count = 2000): number[] {
  const next = generator(seed);
  return Array.from(
    { length: count },
    () => 2 ** (next() * 100 - 40) * (1 + next()),
  );
}

/** Within 2⁻³⁰⁰ of each other: far below anything the suite measures. */
const close = (a: bigint, b: bigint) => abs(a - b) < 1n << (BITS - 300n);

describe("the evidence suite's exact reference", () => {
  it("converts binary64 values exactly, both ways", () => {
    for (const x of [...spread(1, 500), 0, -1.5, Math.PI, 2 ** -60, 1e300]) {
      expect(toDouble(fromDouble(x)), hex(x)).toBe(x);
    }
    expect(() => fromDouble(Number.MIN_VALUE)).toThrow(/bits below/);
    expect(() => fromDouble(Number.NaN)).toThrow(/finite/);
  });

  it("reference.sqrt holds", ({ task }) => {
    const claim = claimOf(claims, "reference.sqrt");
    const result = forAll(spread(2), hex, (x) => {
      const ours = toDouble(sqrt(fromDouble(x)));
      return ours === Math.sqrt(x)
        ? undefined
        : `${hex(ours)}, IEEE 754 ${hex(Math.sqrt(x))}`;
    });
    recordEvidence(task, claim, {
      cases: result.cases,
      max: result.failures.length,
      worst: result.failures[0] ?? "every case bit for bit",
    });
    expect(result.failures.slice(0, 5)).toEqual([]);
  });

  it("rounds a division as IEEE 754 does", () => {
    const xs = spread(3, 1000);
    const ys = spread(4, 1000);
    const wrong = xs.filter(
      (x, i) => toDouble(div(fromDouble(x), fromDouble(ys[i]!))) !== x / ys[i]!,
    );
    expect(wrong).toEqual([]);
  });

  it("computes π to its published hexadecimal digits", () => {
    // π = 3.243F6A88 85A308D3 13198A2E 03707344 A4093822 299F31D0 082EFA98 EC4E6C89…
    const digits = PI.toString(16);
    expect(digits.slice(0, 65)).toBe(
      "3243f6a8885a308d313198a2e03707344a4093822299f31d0082efa98ec4e6c89",
    );
    expect(toDouble(PI)).toBe(Math.PI);
  });

  it("keeps sin² + cos² = 1, arcsin(sin x) = x and arctan(tan x) = x for |x| < π/2", () => {
    const next = generator(5);
    for (let i = 0; i < 200; i++) {
      const x = fromDouble((next() * 2 - 1) * 1.5);
      const [s, c] = sinCos(x);
      expect(close(mul(s, s) + mul(c, c), ONE), `at ${toDouble(x)}`).toBe(true);
      expect(close(asin(s), x), `arcsin at ${toDouble(x)}`).toBe(true);
      expect(close(atan(div(s, c)), x), `arctan at ${toDouble(x)}`).toBe(true);
    }
  });

  it("agrees with the engine's sine, cosine and arctangent within a unit in the last place", () => {
    // V8's are within 1 ulp of exact; an error in the reference's argument
    // reduction or quadrant would be far larger.
    const next = generator(6);
    const ulp = (x: number) => 2 ** (Math.floor(Math.log2(Math.abs(x))) - 52);
    for (let i = 0; i < 300; i++) {
      const x = (next() * 2 - 1) * 4;
      const y = next() * 2 - 1;
      const [s, c] = sinCos(fromDouble(x));
      expect(Math.abs(toDouble(s) - Math.sin(x))).toBeLessThanOrEqual(
        ulp(Math.sin(x)),
      );
      expect(Math.abs(toDouble(c) - Math.cos(x))).toBeLessThanOrEqual(
        ulp(Math.cos(x)),
      );
      const angle = Math.atan2(y, x);
      expect(
        Math.abs(toDouble(atan2(fromDouble(y), fromDouble(x))) - angle),
      ).toBeLessThanOrEqual(ulp(angle));
    }
  });

  it("reference.height holds", ({ task }) => {
    const claim = claimOf(claims, "reference.height");
    // test/ellipsoidHeight.test.ts's cases: each point's height to WGS 84,
    // by Newton's method to 40 digits in Python's decimal module, rounded
    // to binary64 (an outside reference). It read each coordinate as its
    // decimal text, not the binary64 value that text parses to; the two
    // differ by up to half a unit in the last place (0.47 nanometers), and
    // so do the heights. So the reference is given the same decimal inputs.
    const cases: readonly {
      p: readonly [string, string, string];
      height: number;
    }[] = [
      {
        p: ["-5730791.696313502", "-2796469.9287553835", "74972.66024329992"],
        height: -1000.0000000004981,
      },
      {
        p: ["5564024.086144269", "-3115122.354560329", "74081.10037858575"],
        height: -1000.0000000003429,
      },
      {
        p: ["-1116046.4139681428", "-6280395.96891522", "66527.56217328143"],
        height: 999.9999999997756,
      },
      {
        p: ["-5535885.948813095", "-3165091.412851703", "-63343.3587431885"],
        height: -999.9999999997589,
      },
      {
        p: ["-4857650.258762914", "-4131231.154694014", "63343.3587431885"],
        height: -1000.0000000004603,
      },
    ];
    const r = Ellipsoid.WGS84.radii;
    const e = exactEllipsoid(r[0]!, r[1]!, r[2]!);
    const result = forAll(
      cases,
      (c) => c.p.join(", "),
      (c) => {
        const p = [
          fromDecimal(c.p[0]),
          fromDecimal(c.p[1]),
          fromDecimal(c.p[2]),
        ] as const;
        const ours = toDouble(cartesianToCartographic(e, p).height);
        return ours === c.height
          ? undefined
          : `${ours} [${hex(ours)}], the outside reference ${c.height} [${hex(c.height)}]`;
      },
    );
    recordEvidence(task, claim, {
      cases: result.cases,
      max: result.failures.length,
      worst: result.failures[0] ?? "every case bit for bit",
    });
    expect(result.failures).toEqual([]);
  });
});
