// CS-304: `BrepSource.fromUsd` reads USD's BrepArray into the render form,
// bounded for untrusted input, and runs a healer behind the healing seam.
// Hermetic: every stage is built here, as plain prims or as USDA text read
// by the TypeScript subset reader (spikes/usd-subset/, until CS-559 promotes
// it); nothing from the store.
import { describe, expect, it } from "vitest";
import {
  BrepBuilder,
  BrepSource,
  MAX_USD_PRIM_DEPTH,
  measureGaps,
  toleranceHealer,
  validateBrep,
  type BrepForm,
  type BrepHealer,
  type NurbsCurve,
  type UsdPrimLike,
} from "../packages/core/src/brep/index.ts";
import {
  ContentBudget,
  ContentLimitError,
} from "../packages/core/src/io/contentLimits.ts";
import { nurbsSourceOf, recordNurbs } from "../spikes/brep-storage/record.ts";
import { writeBrepArray } from "../spikes/brep-storage/usdWrite.ts";
import { loadLayers, Stage } from "../spikes/usd-subset/compose.ts";

type Props = Record<string, unknown>;

function prim(
  path: string,
  typeName: string,
  props: Props = {},
  children: UsdPrimLike[] = [],
): UsdPrimLike {
  return {
    path,
    typeName,
    props: new Map(Object.entries(props).map(([k, value]) => [k, { value }])),
    children,
  };
}

/** A stage's pseudo-root holding one BrepArray prim at /World/Cube. */
function stage(props: Props): UsdPrimLike {
  return prim("/", "", {}, [
    prim("/World", "Xform", {}, [prim("/World/Cube", "BrepArray", props)]),
  ]);
}

type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/**
 * A unit cube as BrepArray properties: six planes (outward axes) and twelve
 * line edges, one b-rep of a void and a solid region, no UV trim curves.
 */
function analyticCube(): Props {
  const faces: [V3, V3, V3][] = [
    // origin, refDirection (x), axis (z, outward); y = z × x.
    [
      [0, 0, 0],
      [0, 1, 0],
      [0, 0, -1],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, 0, 0],
      [1, 0, 0],
      [0, -1, 0],
    ],
    [
      [0, 1, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [0, 0, 0],
      [0, 0, 1],
      [-1, 0, 0],
    ],
    [
      [1, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
    ],
  ];
  const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const index = (p: V3) => p[0] + 2 * p[1] + 4 * p[2];
  const positions: number[] = [];
  for (let i = 0; i < 8; i++) {
    positions.push(i & 1, (i >> 1) & 1, (i >> 2) & 1);
  }
  const edges = new Map<string, number>();
  const edgeVertices: number[] = [];
  const lineOrigin: number[] = [];
  const lineDirection: number[] = [];
  const useEdge: number[] = [];
  const useSame: string[] = [];
  for (const [o, x, z] of faces) {
    const y = cross(z, x);
    const corners = [o, add(o, x), add(add(o, x), y), add(o, y)].map(index);
    for (let i = 0; i < 4; i++) {
      const a = corners[i]!;
      const b = corners[(i + 1) % 4]!;
      const key = `${Math.min(a, b)},${Math.max(a, b)}`;
      let e = edges.get(key);
      if (e === undefined) {
        e = edges.size;
        edges.set(key, e);
        const [s, t] = [Math.min(a, b), Math.max(a, b)];
        edgeVertices.push(s, t);
        const ps = positions.slice(s * 3, s * 3 + 3);
        const pt = positions.slice(t * 3, t * 3 + 3);
        lineOrigin.push(...ps);
        lineDirection.push(...pt.map((c, k) => c - ps[k]!));
      }
      useEdge.push(e);
      useSame.push(a < b ? "same" : "opposite");
    }
  }
  return {
    "brep:intersectTol3d": [1e-7],
    "brep:regionCount": [2],
    "region:shellCount": [1, 1],
    "region:type": ["voidRegion", "solidRegion"],
    "shell:faceuseCount": [6, 6],
    "shell:wireEdgeCount": [0, 0],
    "faceuse:faceIndex": [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5],
    "faceuse:orientationType": [
      ...Array<string>(6).fill("same"),
      ...Array<string>(6).fill("opposite"),
    ],
    "face:loopCount": Array<number>(6).fill(1),
    "face:surfaceType": Array<string>(6).fill("BrepSurfacePlaneAPI"),
    "face:range": Array.from({ length: 6 }, () => [0, 0, 1, 1]).flat(),
    "brep:surface:plane:origin": faces.flatMap((f) => f[0]),
    "brep:surface:plane:refDirection": faces.flatMap((f) => f[1]),
    "brep:surface:plane:axis": faces.flatMap((f) => f[2]),
    "loop:edgeuseCount": Array<number>(6).fill(4),
    "edgeuse:edgeIndex": useEdge,
    "edgeuse:orientationType": useSame,
    "edge:curveType": Array<string>(12).fill("BrepCurve3dLineAPI"),
    "edge:range": Array.from({ length: 12 }, () => [0, 1]).flat(),
    "edge:vertexIndices": edgeVertices,
    "brep:edge3dLine:curve3d:line:origin": lineOrigin,
    "brep:edge3dLine:curve3d:line:direction": lineDirection,
    "brep:vertexPoint:point:position": positions,
  };
}

/**
 * The cube with the schema's UV trim curves: each use's corner to corner in
 * its plane's (u, v), in file units, which are lengths on a plane.
 */
function withUvCurves(props: Props): Props {
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  return {
    ...props,
    "brep:curveUv:nurb:vertexCount": Array<number>(24).fill(2),
    "brep:curveUv:nurb:order": Array<number>(24).fill(2),
    "brep:curveUv:nurb:knots": Array.from({ length: 24 }, () => [
      0, 0, 1, 1,
    ]).flat(),
    "brep:curveUv:nurb:controlVertices": Array.from({ length: 24 }, (_, u) => [
      ...corners[u % 4]!,
      ...corners[(u + 1) % 4]!,
    ]).flat(),
    "brep:curveUv:nurb:weights": Array<number>(48).fill(1),
  };
}

/**
 * One square plane face whose loop is `uses` uses of one closed NURBS edge
 * of `segments` straight pieces around the square, with the file's own UV
 * curves: cheap to read, since nothing is projected, but each use makes the
 * validator scan the whole edge.
 */
function loopedEdge(segments: number, uses: number): Props {
  const around = (s: number): [number, number] => {
    const q = (s * 4) % 4;
    const side = Math.floor(q);
    const f = q - side;
    return (
      [
        [f, 0],
        [1, f],
        [1 - f, 1],
        [0, 1 - f],
      ] as [number, number][]
    )[side]!;
  };
  const points: number[] = [];
  const knots: number[] = [0, 0];
  for (let i = 0; i <= segments; i++) {
    points.push(...around(i / segments), 0);
    if (i > 0 && i < segments) {
      knots.push(i / segments);
    }
  }
  knots.push(1, 1);
  const square = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0];
  return {
    "brep:intersectTol3d": [1e-7],
    "brep:regionCount": [2],
    "region:shellCount": [1, 1],
    "region:type": ["voidRegion", "solidRegion"],
    "shell:faceuseCount": [1, 1],
    "shell:wireEdgeCount": [0, 0],
    "faceuse:faceIndex": [0, 0],
    "faceuse:orientationType": ["same", "opposite"],
    "face:loopCount": [1],
    "face:surfaceType": ["BrepSurfacePlaneAPI"],
    "face:range": [0, 0, 1, 1],
    "brep:surface:plane:origin": [0, 0, 0],
    "brep:surface:plane:refDirection": [1, 0, 0],
    "brep:surface:plane:axis": [0, 0, 1],
    "loop:edgeuseCount": [uses],
    "edgeuse:edgeIndex": Array<number>(uses).fill(0),
    "edgeuse:orientationType": Array<string>(uses).fill("same"),
    "edge:curveType": ["BrepCurve3dNurbAPI"],
    "edge:range": [0, 1],
    "edge:vertexIndices": [0, 0],
    "brep:edge3dNurb:curve3d:nurb:vertexCount": [segments + 1],
    "brep:edge3dNurb:curve3d:nurb:order": [2],
    "brep:edge3dNurb:curve3d:nurb:knots": knots,
    "brep:edge3dNurb:curve3d:nurb:controlVertices": points,
    "brep:edge3dNurb:curve3d:nurb:weights": Array<number>(segments + 1).fill(1),
    "brep:vertexPoint:point:position": [0, 0, 0],
    "brep:curveUv:nurb:vertexCount": Array<number>(uses).fill(5),
    "brep:curveUv:nurb:order": Array<number>(uses).fill(2),
    "brep:curveUv:nurb:knots": Array.from({ length: uses }, () => [
      0, 0, 0.25, 0.5, 0.75, 1, 1,
    ]).flat(),
    "brep:curveUv:nurb:controlVertices": Array.from(
      { length: uses },
      () => square,
    ).flat(),
    "brep:curveUv:nurb:weights": Array<number>(uses * 5).fill(1),
  };
}

/** The cube with face 0 a surface of another kind, its properties given as one entry each. */
function withFace0(type: string, props: Props): Props {
  const cube = analyticCube();
  (cube["face:surfaceType"] as string[])[0] = type;
  return { ...cube, ...props };
}

/** The cube with edge 0 a curve of another kind, its properties given as one entry each. */
function withEdge0(type: string, props: Props): Props {
  const cube = analyticCube();
  (cube["edge:curveType"] as string[])[0] = type;
  return { ...cube, ...props };
}

/** Reads the cube's stage in meters. */
function read(
  props: Props,
  options?: Partial<Parameters<typeof BrepSource.fromUsd>[1]>,
) {
  return BrepSource.fromUsd(stage(props), { metersPerUnit: 1, ...options });
}

describe("BrepSource.fromUsd", () => {
  it("reads an analytic cube into a valid form, projecting its pcurves, with the schema's indices as IDs", async () => {
    const { breps, refused } = await read(analyticCube());
    expect(refused).toEqual([]);
    expect(breps).toHaveLength(1);
    const r = breps[0]!;
    expect(r.prim).toBe("/World/Cube");
    expect(r.index).toBe(0);
    expect(r.form.faceSurface.length).toBe(6);
    expect(r.form.edgeVertices.length / 2).toBe(12);
    expect(r.form.vertexPosition.length / 3).toBe(8);
    expect(Array.from(r.form.surfaceKind)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(validateBrep(r.form)).toEqual([]);
    expect(r.projectedUses).toBe(24);
    expect(r.projectionError).toBeLessThan(1e-9);
    expect(r.offSurface).toBeLessThan(1e-9);
    expect(r.problems).toEqual([]);
    expect(r.heal).toBeUndefined();
    expect(r.form.ids.slice(0, 6)).toEqual([
      "f0",
      "f1",
      "f2",
      "f3",
      "f4",
      "f5",
    ]);
  });

  it("takes number arrays as typed arrays or as the subset reader's array values", async () => {
    const props = analyticCube();
    props["brep:vertexPoint:point:position"] = Float64Array.from(
      props["brep:vertexPoint:point:position"] as number[],
    );
    props["edge:vertexIndices"] = {
      kind: "array",
      type: "int2[]",
      tuple: 2,
      data: Uint32Array.from(props["edge:vertexIndices"] as number[]),
    };
    const { breps, refused } = await read(props);
    expect(refused).toEqual([]);
    expect(validateBrep(breps[0]!.form)).toEqual([]);
  });

  it("scales lengths by the metersPerUnit it is given", async () => {
    const max = (f: BrepForm) => Math.max(...f.vertexPosition);
    const cm = await BrepSource.fromUsd(stage(analyticCube()), {
      metersPerUnit: 0.01,
    });
    expect(max(cm.breps[0]!.form)).toBeCloseTo(0.01, 15);
    const half = await read(analyticCube(), { metersPerUnit: 0.5 });
    expect(max(half.breps[0]!.form)).toBeCloseTo(0.5, 15);
    expect(validateBrep(half.breps[0]!.form)).toEqual([]);
    await expect(
      BrepSource.fromUsd(stage(analyticCube()), { metersPerUnit: 0 }),
    ).rejects.toThrow(/metersPerUnit/);
  });

  it("refuses a missing, non-finite or non-positive metersPerUnit with a TypeError", async () => {
    const root = stage(analyticCube());
    const bad: unknown[] = [undefined, NaN, Infinity, -1, 0, "0.01", null];
    for (const metersPerUnit of bad) {
      await expect(
        BrepSource.fromUsd(root, { metersPerUnit } as never),
        `${String(metersPerUnit)}`,
      ).rejects.toBeInstanceOf(TypeError);
    }
    await expect(BrepSource.fromUsd(root, {} as never)).rejects.toThrow(
      /metersPerUnit is required/,
    );
    await expect(BrepSource.fromUsd(root, undefined as never)).rejects.toThrow(
      TypeError,
    );
  });

  it("reports the metersPerUnit it used", async () => {
    for (const metersPerUnit of [1, 0.01, 0.5]) {
      const r = await read(analyticCube(), { metersPerUnit });
      expect(r.metersPerUnit).toBe(metersPerUnit);
    }
  });

  it("scales a file's UV curves on analytic faces as their surfaces' lengths, at any metersPerUnit", async () => {
    for (const metersPerUnit of [1, 0.01, 0.5]) {
      const { breps, refused } = await read(withUvCurves(analyticCube()), {
        metersPerUnit,
      });
      expect(refused, `${metersPerUnit}`).toEqual([]);
      const r = breps[0]!;
      expect(r.projectedUses).toBe(0);
      expect(validateBrep(r.form), `${metersPerUnit}`).toEqual([]);
      expect(r.problems).toEqual([]);
    }
  });

  it("reads a NURBS cube composed by the subset reader, with its UV trim curves or projected", async () => {
    const { form, source } = nurbsCube();
    for (const uvCurves of [true, false]) {
      const text = writeBrepArray("Cube", form, source, { uvCurves });
      const bytes = new TextEncoder().encode(text);
      const io = {
        read: (p: string) =>
          Promise.resolve(p === "root.usda" ? bytes : undefined),
        exists: (p: string) => Promise.resolve(p === "root.usda"),
      };
      const root = new Stage(
        await loadLayers("root.usda", io),
        "root.usda",
      ).compose();
      const { breps, refused } = await BrepSource.fromUsd(root, {
        metersPerUnit: 1,
      });
      expect(refused).toEqual([]);
      const r = breps[0]!;
      expect(r.form.faceSurface.length).toBe(6);
      expect(validateBrep(r.form)).toEqual([]);
      expect(r.projectedUses).toBe(uvCurves ? 0 : 24);
      expect(Array.from(r.form.faceReversed)).toEqual(
        Array.from(form.faceReversed),
      );
    }
  });

  it("refuses a b-rep it can't read, with a reason in fixed words, and reads the rest", async () => {
    const cases: [string, (p: Props) => void, RegExp][] = [
      ["wire edges", (p) => (p["shell:wireEdgeCount"] = [1, 0]), /wire edges/],
      [
        "a vertex loop",
        (p) => (p["loop:edgeuseCount"] = [0, 4, 4, 4, 4, 4]),
        /vertex loops|edgeuse/,
      ],
      [
        "counts that disagree",
        (p) => (p["shell:faceuseCount"] = [6, 5]),
        /faceuse/,
      ],
      [
        "an index out of range",
        (p) => ((p["edgeuse:edgeIndex"] as number[])[0] = 99),
        /out of range/,
      ],
      [
        "a fraction for an index",
        (p) => ((p["edge:vertexIndices"] as number[])[0] = 0.5),
        /isn't a count/,
      ],
      [
        "a position that isn't finite",
        (p) => ((p["brep:vertexPoint:point:position"] as number[])[0] = NaN),
        /finite/,
      ],
      [
        "axes that aren't orthogonal",
        (p) => ((p["brep:surface:plane:axis"] as number[])[0] = 0.5),
        /orthogonal/,
      ],
      [
        "a surface the schema doesn't name",
        (p) => ((p["face:surfaceType"] as string[])[0] = "constructor"),
        /surfaceType/,
      ],
      [
        "a curve the schema doesn't name",
        (p) => ((p["edge:curveType"] as string[])[0] = "BrepCurve3dHelixAPI"),
        /curveType/,
      ],
      [
        "a token array that holds a number",
        (p) => (p["region:type"] = ["voidRegion", 3]),
        /token array/,
      ],
      ["a missing array", (p) => delete p["edge:range"], /edge:range/],
      [
        "a line direction of zero length",
        (p) =>
          (p["brep:edge3dLine:curve3d:line:direction"] as number[]).fill(
            0,
            0,
            3,
          ),
        /direction isn't unit length/,
      ],
      [
        "a line direction of twice unit length",
        (p) => {
          const d = p["brep:edge3dLine:curve3d:line:direction"] as number[];
          d.splice(0, 3, ...d.slice(0, 3).map((x) => x * 2));
        },
        /direction isn't unit length/,
      ],
      [
        "an array value wrapped twice",
        (p) =>
          (p["edge:vertexIndices"] = {
            kind: "array",
            data: { kind: "array", data: p["edge:vertexIndices"] },
          }),
        /not a number array/,
      ],
      [
        "a loop that doesn't close",
        (p) =>
          ((p["brep:edge3dLine:curve3d:line:origin"] as number[])[2] = 0.5),
        /close/,
      ],
    ];
    for (const [what, change, reason] of cases) {
      const props = analyticCube();
      change(props);
      // The good cube beside the broken one still reads.
      const root = prim("/", "", {}, [
        prim("/World/Cube", "BrepArray", props),
        prim("/World/Twin", "BrepArray", analyticCube()),
      ]);
      const { breps, refused } = await BrepSource.fromUsd(root, {
        metersPerUnit: 1,
      });
      expect(refused.map((r) => r.reason).join("; "), what).toMatch(reason);
      expect(
        breps.map((b) => b.prim),
        what,
      ).toEqual(["/World/Twin"]);
    }
  });

  it("refuses with one fixed reason what the engine's own checks turn down, so the file's numbers stay out", async () => {
    const props = withEdge0("BrepCurve3dNurbAPI", {
      "brep:edge3dNurb:curve3d:nurb:vertexCount": [2],
      "brep:edge3dNurb:curve3d:nurb:order": [2],
      "brep:edge3dNurb:curve3d:nurb:knots": [0, 0, 1, 1],
      "brep:edge3dNurb:curve3d:nurb:controlVertices": [0, 0, 0, 1, 0, 0],
      "brep:edge3dNurb:curve3d:nurb:weights": [1, 1],
    });
    // A range that leaves nothing of the curve: trimNurbsCurve's message quotes it.
    (props["edge:range"] as number[]).splice(0, 2, 123456, 123457);
    const { refused } = await read(props);
    expect(refused).toHaveLength(1);
    expect(refused[0]!.reason).toBe("the engine's checks refused its geometry");
  });

  it("never puts the file's text in a reason", async () => {
    const props = analyticCube();
    (props["face:surfaceType"] as string[])[2] = "<script>secret</script>";
    const { refused } = await read(props);
    expect(refused).toHaveLength(1);
    expect(refused[0]!.reason).not.toMatch(/secret|script/);
  });
});

describe("BrepSource.fromUsd on hostile input", () => {
  it("refuses counts past the arrays present before it allocates for them", async () => {
    const props = analyticCube();
    props["face:surfaceType"] = Array<string>(6).fill("BrepSurfaceNurbAPI");
    props["brep:surface:nurb:uVertexCount"] = [2 ** 31, 2, 2, 2, 2, 2];
    props["brep:surface:nurb:vVertexCount"] = [2 ** 31, 2, 2, 2, 2, 2];
    props["brep:surface:nurb:uOrder"] = Array<number>(6).fill(2);
    props["brep:surface:nurb:vOrder"] = Array<number>(6).fill(2);
    props["brep:surface:nurb:uKnots"] = [0, 0, 1, 1];
    props["brep:surface:nurb:vKnots"] = [0, 0, 1, 1];
    props["brep:surface:nurb:controlVertices"] = [0, 0, 0];
    props["brep:surface:nurb:weights"] = [1];
    const budget = new ContentBudget();
    const { refused } = await read(props, { budget });
    expect(refused[0]!.reason).toMatch(/run out/);
    expect(budget.spent).toBeLessThan(10_000);
  });

  it("refuses a NURBS order past the form's degrees", async () => {
    const props = analyticCube();
    props["face:surfaceType"] = Array<string>(6).fill("BrepSurfaceNurbAPI");
    props["brep:surface:nurb:uVertexCount"] = Array<number>(6).fill(2);
    props["brep:surface:nurb:vVertexCount"] = Array<number>(6).fill(2);
    props["brep:surface:nurb:uOrder"] = [1000, 2, 2, 2, 2, 2];
    props["brep:surface:nurb:vOrder"] = Array<number>(6).fill(2);
    props["brep:surface:nurb:uKnots"] = [];
    props["brep:surface:nurb:vKnots"] = [];
    props["brep:surface:nurb:controlVertices"] = Array<number>(72).fill(0);
    props["brep:surface:nurb:weights"] = Array<number>(24).fill(1);
    const { refused } = await read(props);
    expect(refused[0]!.reason).toMatch(/order not 2 to 8/);
  });

  it("refuses an arc of more than a full turn, which would size its pieces", async () => {
    const props = analyticCube();
    props["edge:curveType"] = [
      "BrepCurve3dCircleAPI",
      ...Array<string>(11).fill("BrepCurve3dLineAPI"),
    ];
    props["edge:range"] = [
      0,
      1e12,
      ...(props["edge:range"] as number[]).slice(2),
    ];
    props["brep:edge3dCircle:curve3d:circle:center"] = [0, 0, 0];
    props["brep:edge3dCircle:curve3d:circle:axis"] = [0, 0, 1];
    props["brep:edge3dCircle:curve3d:circle:refDirection"] = [1, 0, 0];
    props["brep:edge3dCircle:curve3d:circle:radius"] = [1];
    const { refused } = await read(props);
    expect(refused[0]!.reason).toMatch(/full turn/);
  });

  it("refuses a length that overflows when scaled to meters", async () => {
    const frame = {
      origin: [0, 0, 0],
      axis: [0, 0, 1],
      refDirection: [1, 0, 0],
    };
    const surface = (kind: string, props: Record<string, number[]>) =>
      Object.fromEntries(
        Object.entries({ ...frame, ...props }).map(([k, v]) => [
          `brep:surface:${kind}:${k}`,
          v,
        ]),
      );
    const arc = (kind: "circle" | "ellipse", props: Record<string, number[]>) =>
      Object.fromEntries(
        Object.entries({
          center: [0, 0, 0],
          axis: [0, 0, 1],
          refDirection: [1, 0, 0],
          ...props,
        }).map(([k, v]) => [
          `brep:edge3d${kind === "circle" ? "Circle" : "Ellipse"}:curve3d:${kind}:${k}`,
          v,
        ]),
      );
    const cases: [string, Props][] = [
      [
        "a plane's origin",
        (() => {
          const p = analyticCube();
          (p["brep:surface:plane:origin"] as number[])[0] = 1e299;
          return p;
        })(),
      ],
      [
        "a cylinder's radius",
        withFace0(
          "BrepSurfaceCylinderAPI",
          surface("cylinder", { radius: [1e300] }),
        ),
      ],
      [
        "a cone's radius",
        withFace0(
          "BrepSurfaceConeAPI",
          surface("cone", { radius: [1e300], semiAngle: [0.1] }),
        ),
      ],
      [
        "a sphere's center",
        withFace0(
          "BrepSurfaceSphereAPI",
          Object.fromEntries(
            Object.entries(
              surface("sphere", { center: [1e299, 0, 0], radius: [1] }),
            ).filter(([k]) => !k.endsWith(":origin")),
          ),
        ),
      ],
      [
        "a torus's radii",
        withFace0(
          "BrepSurfaceTorusAPI",
          surface("torus", { majorRadius: [1e300], minorRadius: [1] }),
        ),
      ],
      [
        "a circle's center",
        withEdge0(
          "BrepCurve3dCircleAPI",
          arc("circle", { center: [1e299, 0, 0], radius: [1] }),
        ),
      ],
      [
        "a circle's radius",
        withEdge0("BrepCurve3dCircleAPI", arc("circle", { radius: [1e300] })),
      ],
      [
        "an ellipse's radius",
        withEdge0(
          "BrepCurve3dEllipseAPI",
          arc("ellipse", { xRadius: [1], yRadius: [1e300] }),
        ),
      ],
      [
        "a line's origin",
        (() => {
          const p = analyticCube();
          (p["brep:edge3dLine:curve3d:line:origin"] as number[])[0] = 1e299;
          return p;
        })(),
      ],
      [
        "a face's range",
        (() => {
          const p = analyticCube();
          (p["face:range"] as number[])[2] = 1e300;
          return p;
        })(),
      ],
    ];
    for (const [what, props] of cases) {
      const { breps, refused } = await read(props, { metersPerUnit: 1e10 });
      expect(breps, what).toEqual([]);
      expect(refused.map((r) => r.reason).join("; "), what).toMatch(
        /isn't finite|not finite/,
      );
    }
  });

  it("refuses a tolerance a 32-bit float can't hold, or past the b-rep's extent", async () => {
    for (const [tolerance, reason] of [
      [1e306, /32-bit float/],
      [1e-50, /32-bit float/],
      [10, /extent/],
    ] as const) {
      const props = analyticCube();
      props["brep:intersectTol3d"] = [tolerance];
      const { breps, refused } = await read(props);
      expect(breps, `${tolerance}`).toEqual([]);
      expect(refused[0]!.reason, `${tolerance}`).toMatch(reason);
    }
  });

  it("stops the whole read with a ContentLimitError when the work budget runs out", async () => {
    await expect(
      read(analyticCube(), { budget: new ContentBudget(2000) }),
    ).rejects.toBeInstanceOf(ContentLimitError);
    // The same read fits the default budget with room to spare.
    const budget = new ContentBudget();
    await read(analyticCube(), { budget });
    expect(budget.spent).toBeGreaterThan(2000);
    expect(budget.spent).toBeLessThan(budget.limit / 100);
  });

  it("stops at MAX_USD_PRIM_DEPTH, and a cycle in the prim tree spends the budget instead of hanging", async () => {
    let deep = prim("/x", "Xform");
    for (let i = 0; i < MAX_USD_PRIM_DEPTH + 1; i++) {
      deep = prim("/x", "Xform", {}, [deep]);
    }
    await expect(
      BrepSource.fromUsd(deep, { metersPerUnit: 1 }),
    ).rejects.toThrow(/MAX_USD_PRIM_DEPTH/);
    const children: UsdPrimLike[] = [];
    const loop: UsdPrimLike = {
      path: "/a",
      typeName: "Xform",
      props: new Map(),
      children,
    };
    for (let i = 0; i < 4; i++) {
      children.push(loop);
    }
    await expect(
      BrepSource.fromUsd(loop, {
        metersPerUnit: 1,
        budget: new ContentBudget(1e6),
      }),
    ).rejects.toBeInstanceOf(ContentLimitError);
  });
});

describe("healing charged to the read's budget", () => {
  it("charges the validator's and the healer's work, so many uses of one long edge stop in healing", async () => {
    const props = loopedEdge(400, 16);
    // How much the read spends before the healer starts, and in all.
    let entered: number | undefined;
    const spy: BrepHealer = {
      name: "spy",
      heal: (form, context) => {
        entered = context.budget!.spent;
        return toleranceHealer().heal(form, context);
      },
    };
    const budget = new ContentBudget();
    const { breps, refused } = await read(props, { budget, heal: spy });
    expect(refused).toEqual([]);
    expect(breps[0]!.projectedUses).toBe(0);
    const before = entered!;
    const healing = budget.spent - before;
    // A small file: healing it is many times the work of reading it.
    expect(healing).toBeGreaterThan(10 * before);
    // So a budget the read fits in stops in healing.
    entered = undefined;
    await expect(
      read(props, {
        budget: new ContentBudget(before + healing / 10),
        heal: spy,
      }),
    ).rejects.toBeInstanceOf(ContentLimitError);
    expect(entered).toBe(before);
  });

  it("charges validateBrep and measureGaps when given a budget, and throws only its ContentLimitError", async () => {
    const form = (await read(loopedEdge(64, 4))).breps[0]!.form;
    expect(validateBrep(form).length).toBeGreaterThan(0);
    expect(measureGaps(form)).toBeDefined();
    expect(() => validateBrep(form, new ContentBudget(1000))).toThrow(
      ContentLimitError,
    );
    expect(() => measureGaps(form, new ContentBudget(1000))).toThrow(
      ContentLimitError,
    );
  });
});

describe("healing behind its seam", () => {
  /** The cube with one corner moved off its edges' ends by `gap` m. */
  function gappedCube(gap: number): Props {
    const props = analyticCube();
    const positions = props["brep:vertexPoint:point:position"] as number[];
    positions[21] = positions[21]! + gap;
    return props;
  }

  it("reads a file's gap as it is, and the tolerance healer widens tolerances to cover it", async () => {
    const plain = (await read(gappedCube(1e-5))).breps[0]!;
    expect(validateBrep(plain.form).length).toBeGreaterThan(0);
    // Without a healer, the read reports the validator's findings itself.
    expect(plain.problems).toEqual(validateBrep(plain.form));
    const healed = (await read(gappedCube(1e-5), { heal: toleranceHealer() }))
      .breps[0]!;
    expect(healed.heal!.healer).toBe("tolerance");
    expect(healed.heal!.remaining).toEqual([]);
    expect(validateBrep(healed.form)).toEqual([]);
    expect(healed.form).not.toBe(plain.form);
    expect(healed.form.version).toBe(plain.form.version + 1);
    const changes = healed.heal!.changes;
    expect(changes.some((c) => c.kind === "edgeTolerance")).toBe(true);
    // The moved corner is the file's vertex 7: its ID says which of the form's it is.
    const faces = healed.form.faceSurface.length;
    const edges = healed.form.edgeVertices.length / 2;
    const moved = healed.form.ids.indexOf("v7") - faces - edges;
    expect(
      changes.some((c) => c.kind === "vertexTolerance" && c.index === moved),
    ).toBe(true);
    for (const c of changes) {
      expect(c.to).toBeGreaterThan(c.from);
      expect(c.to).toBeLessThan(2e-5);
    }
    // Geometry and topology are untouched.
    expect(healed.form.vertexPosition).toEqual(plain.form.vertexPosition);
    expect(healed.form.useEdge).toEqual(plain.form.useEdge);
  });

  it("leaves a gap past its limit, and says so in what remains", async () => {
    const healed = (
      await read(gappedCube(1e-5), { heal: toleranceHealer({ maxFactor: 10 }) })
    ).breps[0]!;
    expect(healed.heal!.changes.filter((c) => c.to > 1e-6)).toEqual([]);
    expect(healed.heal!.remaining.length).toBeGreaterThan(0);
    expect(() => toleranceHealer({ maxFactor: 0.5 })).toThrow(/maxFactor/);
  });

  it("never widens past 1% of the b-rep's extent, or past maxGap, or with a limit that isn't finite", async () => {
    // 5 cm on a cube 1.7 m across: past 1% of its extent, however large the factor.
    const wide = (
      await read(gappedCube(0.05), {
        heal: toleranceHealer({ maxFactor: 1e9 }),
      })
    ).breps[0]!;
    expect(wide.heal!.changes.filter((c) => c.to >= 0.0173)).toEqual([]);
    expect(wide.heal!.remaining.length).toBeGreaterThan(0);
    const capped = (
      await read(gappedCube(1e-5), { heal: toleranceHealer({ maxGap: 1e-6 }) })
    ).breps[0]!;
    expect(capped.heal!.changes.filter((c) => c.to > 1e-6)).toEqual([]);
    expect(capped.heal!.remaining.length).toBeGreaterThan(0);
    expect(() => toleranceHealer({ maxGap: 0 })).toThrow(/maxGap/);
    const plain = (await read(gappedCube(1e-5))).breps[0]!;
    for (const tolerance of [Infinity, NaN, 0]) {
      const result = await toleranceHealer().heal(plain.form, { tolerance });
      expect(result.form).toBe(plain.form);
      expect(result.report.changes).toEqual([]);
    }
  });

  it("changes nothing on a form that validates, and returns the same form", async () => {
    const plain = (await read(analyticCube())).breps[0]!;
    const healer = toleranceHealer();
    const result = await healer.heal(plain.form, {
      tolerance: plain.tolerance,
    });
    expect(result.form).toBe(plain.form);
    expect(result.report.changes).toEqual([]);
  });

  it("takes any module behind the seam, and keeps the form when a healer throws", async () => {
    const seen: number[] = [];
    const counting: BrepHealer = {
      name: "counting",
      heal: async (form, context) => {
        seen.push(context.tolerance);
        return {
          form,
          report: { healer: "counting", changes: [], remaining: [] },
        };
      },
    };
    const ok = (await read(analyticCube(), { heal: counting })).breps[0]!;
    expect(seen).toEqual([1e-7]);
    expect(ok.heal!.healer).toBe("counting");
    const failing: BrepHealer = {
      name: "failing",
      heal: () => {
        throw new Error("the kernel is not loaded");
      },
    };
    const kept = (await read(analyticCube(), { heal: failing })).breps[0]!;
    expect(kept.heal!.failed).toBe("the kernel is not loaded");
    expect(validateBrep(kept.form)).toEqual([]);
  });

  it("refuses what isn't a form and a report, with a fixed reason, and never throws for it", async () => {
    const plain = (await read(analyticCube())).breps[0]!;
    const answers: unknown[] = [
      undefined,
      null,
      7,
      { form: plain.form },
      { form: { ...plain.form, edgeTolerance: [1] }, report: { changes: [] } },
      { form: { version: 2 }, report: { changes: [] } },
    ];
    for (const answer of answers) {
      const odd: BrepHealer = {
        name: "odd",
        heal: () => answer as never,
      };
      const r = (await read(analyticCube(), { heal: odd })).breps[0]!;
      expect(r.heal!.failed).toBe("the healer gave back no form and report");
      expect(r.heal!.changes).toEqual([]);
      expect(r.form.edgeTolerance).toEqual(plain.form.edgeTolerance);
      expect(r.problems).toEqual([]);
    }
  });

  it("gives a healer a copy, so one that changes the form and then throws leaves it as it was", async () => {
    const plain = (await read(gappedCube(1e-5))).breps[0]!;
    let given: BrepForm | undefined;
    const vandal: BrepHealer = {
      name: "vandal",
      heal: (form) => {
        given = form;
        (form.edgeTolerance as Float32Array).fill(123);
        (form.vertexPosition as Float64Array).fill(0);
        throw new Error("half done");
      },
    };
    const r = (await read(gappedCube(1e-5), { heal: vandal })).breps[0]!;
    expect(r.heal!.failed).toBe("half done");
    expect(r.form).not.toBe(given);
    expect(r.form.edgeTolerance).toEqual(plain.form.edgeTolerance);
    expect(r.form.vertexPosition).toEqual(plain.form.vertexPosition);
    expect(r.heal!.remaining).toEqual(validateBrep(plain.form));
  });

  it("measures no gaps on a form whose indices don't check", () => {
    const b = new BrepBuilder();
    const form = { ...b.build(), useEdge: Uint32Array.of(5) };
    expect(measureGaps(form)).toBeUndefined();
  });
});

/** A unit cube of bilinear NURBS faces and NURBS line edges, with its NURBS recorded, as CS-576's spike builds it. */
function nurbsCube() {
  const line = (a: readonly number[], c: readonly number[]): NurbsCurve => ({
    degree: 1,
    dimension: a.length as 2 | 3,
    count: 2,
    knots: Float64Array.of(0, 0, 1, 1),
    points: Float64Array.from([...a, ...c]),
  });
  const form = recordNurbs(() => {
    const b = new BrepBuilder();
    const vertices = new Map<string, number>();
    const vertex = (p: readonly number[]) => {
      const key = p.join();
      let v = vertices.get(key);
      if (v === undefined) {
        v = b.vertex(p);
        vertices.set(key, v);
      }
      return v;
    };
    const edges = new Map<string, { edge: number; start: number }>();
    const faces: [V3, V3, V3][] = [
      [
        [0, 0, 0],
        [0, 1, 0],
        [1, 0, 0],
      ],
      [
        [0, 0, 1],
        [1, 0, 0],
        [0, 1, 0],
      ],
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      [
        [0, 1, 0],
        [0, 0, 1],
        [1, 0, 0],
      ],
      [
        [0, 0, 0],
        [0, 0, 1],
        [0, 1, 0],
      ],
      [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    ];
    for (const [o, x, y] of faces) {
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
      // Outward is away from the cube's center.
      const center = [0.5, 0.5, 0.5];
      const mid = at(0.5, 0.5);
      const n = [
        x[1] * y[2] - x[2] * y[1],
        x[2] * y[0] - x[0] * y[2],
        x[0] * y[1] - x[1] * y[0],
      ];
      const outward = n.reduce((s, c, k) => s + c * (mid[k]! - center[k]!), 0);
      b.face(surface, [uses], { reversed: outward < 0 });
    }
    return b.build();
  });
  return { form, source: nurbsSourceOf(form) };
}
