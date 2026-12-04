// CS-576's spike (spikes/brep-storage/): the NURBS tile decodes to the very
// form the Bézier tile holds; the direct decomposition agrees with the
// engine's split; the split's output is charged to the content budget; and
// USD's BrepArray reads back into a valid form, with or without UV trim
// curves. Hermetic: every model is built here, nothing from the store.
import { describe, expect, it } from "vitest";
import {
  BrepBuilder,
  nurbsCurveToSegments,
  nurbsSurfaceToPatches,
  validateBrep,
  type BrepForm,
  type NurbsCurve,
  type NurbsSurface,
} from "../packages/core/src/brep/index.ts";
import {
  ContentBudget,
  ContentLimitError,
  WORK_UNIT_BYTES,
} from "../packages/core/src/io/contentLimits.ts";
import {
  decomposeCurve,
  decomposeSurface,
} from "../spikes/brep-storage/decompose.ts";
import { readUsdText } from "../spikes/brep-storage/models.ts";
import {
  nurbsSourceOf,
  recordNurbs,
  type NurbsSource,
} from "../spikes/brep-storage/record.ts";
import {
  decodeBezier,
  decodeNurbs,
  encodeBezier,
  encodeNurbs,
  formDifference,
  tileBytes,
  type Tile,
} from "../spikes/brep-storage/tile.ts";
import { writeBrepArray } from "../spikes/brep-storage/usdWrite.ts";

/** A small deterministic generator (an LCG), so the fixtures are the same every run. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Clamped knots over [0, spans], with each interior knot repeated 1 to `degree` times. */
function knots(degree: number, spans: number, rand: () => number): number[] {
  const k: number[] = new Array<number>(degree + 1).fill(0);
  for (let i = 1; i < spans; i++) {
    const m = 1 + Math.floor(rand() * degree);
    const value = i + (rand() - 0.5) * 0.4;
    for (let j = 0; j < m; j++) {
      k.push(value);
    }
  }
  k.push(...new Array<number>(degree + 1).fill(spans));
  return k;
}

function randomSurface(
  rand: () => number,
  degreeU: number,
  degreeV: number,
  spansU: number,
  spansV: number,
  rational: boolean,
): NurbsSurface {
  const ku = knots(degreeU, spansU, rand);
  const kv = knots(degreeV, spansV, rand);
  const countU = ku.length - degreeU - 1;
  const countV = kv.length - degreeV - 1;
  const n = countU * countV;
  const points = new Float64Array(n * 3);
  for (let j = 0; j < countV; j++) {
    for (let i = 0; i < countU; i++) {
      const k = j * countU + i;
      points[k * 3] = i + rand() * 0.3;
      points[k * 3 + 1] = j + rand() * 0.3;
      points[k * 3 + 2] = rand();
    }
  }
  return {
    degreeU,
    degreeV,
    countU,
    countV,
    knotsU: Float64Array.from(ku),
    knotsV: Float64Array.from(kv),
    points,
    ...(rational
      ? { weights: Float64Array.from({ length: n }, () => 0.5 + rand()) }
      : {}),
  };
}

function randomCurve(
  rand: () => number,
  degree: number,
  spans: number,
  dimension: 2 | 3,
): NurbsCurve {
  const k = knots(degree, spans, rand);
  const count = k.length - degree - 1;
  return {
    degree,
    count,
    dimension,
    knots: Float64Array.from(k),
    points: Float64Array.from({ length: count * dimension }, () => rand()),
    weights: Float64Array.from({ length: count }, () => 0.5 + rand()),
  };
}

/** Largest difference relative to the larger magnitude (at least 1). */
function relative(a: Float64Array, b: Float64Array): number {
  expect(a.length).toBe(b.length);
  let worst = 0;
  for (let i = 0; i < a.length; i++) {
    worst = Math.max(
      worst,
      Math.abs(a[i]! - b[i]!) / Math.max(1, Math.abs(a[i]!), Math.abs(b[i]!)),
    );
  }
  return worst;
}

describe("the direct decomposition (The NURBS Book A5.6)", () => {
  it("gives the engine's patches, to rounding, for surfaces of every degree pair up to 4, rational or not", () => {
    const rand = random(576);
    for (let du = 1; du <= 4; du++) {
      for (let dv = 1; dv <= 4; dv++) {
        for (const rational of [false, true]) {
          const s = randomSurface(rand, du, dv, 4, 3, rational);
          const engine = nurbsSurfaceToPatches(s);
          const direct = decomposeSurface(s);
          expect(direct.domains).toEqual(engine.domains);
          expect(relative(direct.points, engine.points)).toBeLessThan(1e-13);
        }
      }
    }
  });

  it("gives the engine's segments for curves of degree 1 to 3, in 2D and 3D", () => {
    const rand = random(577);
    for (let degree = 1; degree <= 3; degree++) {
      for (const dimension of [2, 3] as const) {
        const c = randomCurve(rand, degree, 6, dimension);
        const engine = nurbsCurveToSegments(c);
        const direct = decomposeCurve(c);
        expect(direct.domains).toEqual(engine.domains);
        expect(relative(direct.points, engine.points)).toBeLessThan(1e-13);
      }
    }
  });

  it("refuses knots that aren't clamped, decrease, or don't fit the points", () => {
    const s = randomSurface(random(1), 3, 3, 2, 2, false);
    const unclamped = Float64Array.from(s.knotsU);
    unclamped[0] = -1;
    expect(() => decomposeSurface({ ...s, knotsU: unclamped })).toThrow(
      /clamped/,
    );
    const decreasing = Float64Array.from(s.knotsV);
    decreasing[4] = -5;
    expect(() => decomposeSurface({ ...s, knotsV: decreasing })).toThrow(
      /decrease/,
    );
    expect(() => decomposeSurface({ ...s, countU: s.countU + 1 })).toThrow(
      /fit/,
    );
  });
});

/**
 * A form with every kind of entry the storage choice touches: an analytic
 * surface after a NURBS one (their patch ranges), a rational bicubic NURBS
 * with interior knots, a straight edge and a NURBS edge, and pcurves given as
 * two points and as NURBS.
 */
function fixture(): { form: BrepForm; source: NurbsSource } {
  const rand = random(304);
  const form = recordNurbs(() => {
    const b = new BrepBuilder({ version: 7 });
    const nurbs = b.nurbsSurface(randomSurface(rand, 3, 3, 4, 4, true));
    const plane = b.plane([0, 0, 0], [1, 0, 0], [0, 1, 0]);
    b.nurbsSurface(randomSurface(rand, 2, 1, 3, 1, false));
    const v = [0, 1, 2].map((i) => b.vertex([i, 0, 0], { id: `v${i}` }));
    const straight = b.edge(v[0]!, v[1]!, { id: "e0" });
    const curved = b.edge(v[1]!, v[2]!, {
      curve: {
        ...randomCurve(rand, 3, 4, 3),
      },
      id: "e1",
    });
    b.face(
      nurbs,
      [
        [
          {
            edge: straight,
            pcurve: [
              [0, 0],
              [1, 0],
            ],
          },
          { edge: curved, pcurve: randomCurve(rand, 2, 3, 2) },
        ],
      ],
      { id: "f0" },
    );
    b.face(
      plane,
      [
        [
          {
            edge: straight,
            reversed: true,
            pcurve: randomCurve(rand, 1, 2, 2),
          },
        ],
      ],
      {
        reversed: true,
        id: "f1",
      },
    );
    return b.build();
  });
  return { form, source: nurbsSourceOf(form) };
}

describe("the two tile storages", () => {
  it("record the NURBS each entry was split from, and put the builder back afterward", () => {
    const face = BrepBuilder.prototype.face;
    const { form, source } = fixture();
    expect(BrepBuilder.prototype.face).toBe(face);
    expect(source.surfaces.map((s) => s !== null)).toEqual([true, false, true]);
    expect(source.edges.map((c) => c !== null)).toEqual([false, true]);
    expect(source.uses.map((c) => c !== null)).toEqual([false, true, true]);
    expect(() => nurbsSourceOf({ ...form })).toThrow(/recordNurbs/);
  });

  it("decode to the same form: the Bézier tile and the NURBS tile with the engine's split identically, the direct split to rounding", () => {
    const { form, source } = fixture();
    const bezier = encodeBezier([form]);
    const nurbs = encodeNurbs([form], [source]);
    expect(formDifference(form, decodeBezier(bezier)[0]!)).toBeUndefined();
    expect(
      formDifference(form, decodeNurbs(nurbs, "engine")[0]!),
    ).toBeUndefined();
    expect(
      formDifference(form, decodeNurbs(nurbs, "direct")[0]!, 1e-13),
    ).toBeUndefined();
  });

  it("store a many-span surface in fewer bytes as NURBS, and an all-analytic form in the same", () => {
    const rand = random(9);
    const many = recordNurbs(() => {
      const b = new BrepBuilder();
      b.nurbsSurface(randomSurface(rand, 3, 3, 10, 10, false));
      return b.build();
    });
    const bz = tileBytes(encodeBezier([many])).binary;
    const nb = tileBytes(encodeNurbs([many], [nurbsSourceOf(many)])).binary;
    // 100 patches of 16 homogeneous points against (at most) 31 × 31 points with knots.
    expect(nb).toBeLessThan(bz / 2);
    const analytic = recordNurbs(() => {
      const b = new BrepBuilder();
      b.cylinder([0, 0, 0], [1, 0, 0], [0, 1, 0], 2);
      return b.build();
    });
    expect(
      tileBytes(encodeNurbs([analytic], [nurbsSourceOf(analytic)])).binary,
    ).toBe(tileBytes(encodeBezier([analytic])).binary);
  });

  it("charge the split's output to the content budget, so a few knots can't stand for unbounded patches", () => {
    const rand = random(10);
    const many = recordNurbs(() => {
      const b = new BrepBuilder();
      b.nurbsSurface(randomSurface(rand, 3, 3, 12, 12, true));
      return b.build();
    });
    const tile = encodeNurbs([many], [nurbsSourceOf(many)]);
    const budget = new ContentBudget();
    const decoded = decodeNurbs(tile, "engine", budget)[0]!;
    expect(budget.spent * WORK_UNIT_BYTES).toBeGreaterThan(
      decoded.patchPoints.byteLength,
    );
    expect(() =>
      decodeNurbs(tile, "engine", new ContentBudget(budget.spent - 1)),
    ).toThrow(ContentLimitError);
  });

  it("refuse a NURBS tile whose records run out or are left over", () => {
    const { form, source } = fixture();
    const tile = encodeNurbs([form], [source]);
    const json = structuredClone(tile.json) as {
      extensions: {
        BENTLEY_brep: {
          breps: { nurbs: { surfaces: Record<string, number> } }[];
        };
      };
      bufferViews: Tile["json"]["bufferViews"];
    };
    const knotsView =
      json.extensions.BENTLEY_brep.breps[0]!.nurbs.surfaces.knots!;
    const views = json.bufferViews.map((v, i) =>
      i === knotsView ? { ...v, byteLength: v.byteLength - 8 } : v,
    );
    expect(() =>
      decodeNurbs({
        json: { ...json, bufferViews: views },
        binary: tile.binary,
      }),
    ).toThrow(/run out|don't fit|clamped|knots/);
    // A NURBS recorded for the analytic plane: the reader never asks for it.
    const extra = encodeNurbs(
      [form],
      [
        {
          ...source,
          surfaces: [
            source.surfaces[0]!,
            source.surfaces[0]!,
            source.surfaces[2]!,
          ],
        },
      ],
    );
    expect(() => decodeNurbs(extra)).toThrow(/more NURBS than the form uses/);
  });
});

/** A unit cube with every surface and edge a degree-1 NURBS and every pcurve a NURBS, as SMLib would hold it. */
function nurbsCube(): { form: BrepForm; source: NurbsSource } {
  const line = (a: number[], b: number[]): NurbsCurve => ({
    degree: 1,
    count: 2,
    dimension: a.length as 2 | 3,
    knots: Float64Array.of(0, 0, 1, 1),
    points: Float64Array.from([...a, ...b]),
  });
  const form = recordNurbs(() => {
    const b = new BrepBuilder();
    const vertices = new Map<string, number>();
    const vertex = (p: number[]) => {
      const key = p.join();
      let v = vertices.get(key);
      if (v === undefined) {
        v = b.vertex(p);
        vertices.set(key, v);
      }
      return v;
    };
    const edges = new Map<string, { edge: number; start: number }>();
    const faces: [number[], number[], number[], number[]][] = [
      [
        [0, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [-1, 0, 0],
      ],
      [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
        [1, 0, 0],
      ],
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
        [0, -1, 0],
      ],
      [
        [0, 1, 0],
        [1, 0, 0],
        [0, 0, 1],
        [0, 1, 0],
      ],
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, -1],
      ],
      [
        [0, 0, 1],
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    ];
    for (const [o, x, y, n] of faces) {
      const at = (u: number, v: number) =>
        o.map((c, k) => c + u * x[k]! + v * y[k]!);
      const corner = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
      const surface = b.nurbsSurface({
        degreeU: 1,
        degreeV: 1,
        countU: 2,
        countV: 2,
        knotsU: Float64Array.of(0, 0, 1, 1),
        knotsV: Float64Array.of(0, 0, 1, 1),
        points: Float64Array.from([
          ...corner[0]!,
          ...corner[1]!,
          ...corner[3]!,
          ...corner[2]!,
        ]),
      });
      const uv = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      const uses = [0, 1, 2, 3].map((i) => {
        const a = vertex(corner[i]!);
        const c = vertex(corner[(i + 1) % 4]!);
        const key = [Math.min(a, c), Math.max(a, c)].join();
        let e = edges.get(key);
        if (!e) {
          e = {
            edge: b.edge(a, c, {
              curve: line(corner[i]!, corner[(i + 1) % 4]!),
            }),
            start: a,
          };
          edges.set(key, e);
        }
        return {
          edge: e.edge,
          reversed: e.start !== a,
          pcurve: line(uv[i]!, uv[(i + 1) % 4]!),
        };
      });
      const normal = [
        x[1]! * y[2]! - x[2]! * y[1]!,
        x[2]! * y[0]! - x[0]! * y[2]!,
        x[0]! * y[1]! - x[1]! * y[0]!,
      ];
      const reversed =
        normal[0]! * n[0]! + normal[1]! * n[1]! + normal[2]! * n[2]! < 0;
      b.face(surface, [uses], { reversed });
    }
    return b.build();
  });
  return { form, source: nurbsSourceOf(form) };
}

describe("USD's BrepArray, read without OpenUSD", () => {
  it("reads a cube back, valid, with its UV trim curves or with them projected", async () => {
    const { form, source } = nurbsCube();
    expect(validateBrep(form)).toEqual([]);
    for (const uvCurves of [true, false]) {
      const text = writeBrepArray("Cube", form, source, { uvCurves });
      const { results } = await readUsdText(text);
      expect(results).toHaveLength(1);
      const r = results[0]!;
      expect(r.refused).toEqual([]);
      const read = r.forms[0]!;
      expect(read.faceSurface.length).toBe(6);
      expect(read.edgeVertices.length / 2).toBe(12);
      expect(validateBrep(read)).toEqual([]);
      expect(Array.from(read.faceReversed)).toEqual(
        Array.from(form.faceReversed),
      );
      expect(r.projectedUses).toBe(uvCurves ? 0 : 24);
      expect(r.projectionError).toBeLessThan(1e-9);
      expect(relative(read.vertexPosition, form.vertexPosition)).toBe(0);
    }
  });

  it("takes the stage's units, and USD's default of centimeters when the layer doesn't say", async () => {
    const { form, source } = nurbsCube();
    const text = writeBrepArray("Cube", form, source, { uvCurves: true });
    const cm = (await readUsdText(text.replace("    metersPerUnit = 1\n", "")))
      .results[0]!;
    const half = (
      await readUsdText(
        text.replace("metersPerUnit = 1", "metersPerUnit = 0.5"),
      )
    ).results[0]!;
    const max = (f: BrepForm) => Math.max(...f.vertexPosition);
    expect(max(cm.forms[0]!)).toBeCloseTo(0.01, 15);
    expect(max(half.forms[0]!)).toBeCloseTo(0.5, 15);
  });

  it("refuses a b-rep it can't read with a reason, and never throws", async () => {
    const { form, source } = nurbsCube();
    const text = writeBrepArray("Cube", form, source, { uvCurves: false });
    const cases: [string, RegExp][] = [
      [
        text.replace(
          "shell:faceuseCount = [6, 6]",
          "shell:faceuseCount = [6, 5]",
        ),
        /faceuse/,
      ],
      [
        text.replace(
          "shell:wireEdgeCount = [0, 0]",
          "shell:wireEdgeCount = [1, 0]",
        ),
        /wire edges/,
      ],
      [
        text.replace(/loop:edgeuseCount = \[4,/, "loop:edgeuseCount = [0,"),
        /vertex loops|edgeuse/,
      ],
      [
        text.replace(
          /brep:surface:nurb:uKnots = \[0, 0,/,
          "brep:surface:nurb:uKnots = [0, 5,",
        ),
        /knots/,
      ],
      [
        text.replace(
          /brep:surface:nurb:weights = \[1,/,
          "brep:surface:nurb:weights = [0,",
        ),
        /weight/,
      ],
      [
        text.replace(
          /brep:edge3dNurb:curve3d:nurb:controlVertices = \[\(0, 0, 0\)/,
          "brep:edge3dNurb:curve3d:nurb:controlVertices = [(0, 0, 0.5)",
        ),
        /close/,
      ],
    ];
    for (const [broken, reason] of cases) {
      const { results } = await readUsdText(broken);
      const refused = results.flatMap((r) => r.refused.map((x) => x.reason));
      expect(refused.join("; ")).toMatch(reason);
    }
  });

  it("reads the cube's NURBS into a tile both ways, the same form", async () => {
    const { form, source } = nurbsCube();
    const { results, sources } = await readUsdText(
      writeBrepArray("Cube", form, source, { uvCurves: true }),
    );
    const read = results[0]!.forms[0]!;
    const tile = encodeNurbs([read], [sources[0]![0]!]);
    expect(formDifference(read, decodeNurbs(tile)[0]!)).toBeUndefined();
  });
});
