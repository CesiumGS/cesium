// A b-rep as USD `BrepArray` text (usd-brep's omniSolid schema), for timing
// the USD path on solids bigger than usd-brep's samples (CS-576): an SMLib
// solid, written as usd-brep's own writer would lay it out, then read back
// through the subset reader and usdBrep.ts. One b-rep per prim, every
// surface and edge as a NURBS (as SMLib holds them); UV trim curves written
// or left out (usd-brep's samples leave them out). Spike code; not part of
// any package.
import type { BrepForm } from "../../packages/core/src/brep/index.ts";
import type { NurbsSource } from "./record.ts";

const fmt = (x: number): string => {
  if (!Number.isFinite(x)) {
    throw new Error("writeBrepArray: a value isn't finite");
  }
  return String(x);
};
const list = (xs: readonly string[]): string => `[${xs.join(", ")}]`;
const tuple = (xs: ArrayLike<number>, at: number, n: number): string => {
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    parts.push(fmt(xs[at + i]!));
  }
  return `(${parts.join(", ")})`;
};
const quoted = (t: string): string => JSON.stringify(t);

/**
 * The form (with the NURBS it was built from) as one USDA layer with a
 * `BrepArray` prim at `/World/<name>`. The form must be one closed solid
 * whose every surface came from a NURBS; zero-length edges (poles) are left
 * out, as the schema has none. Units: meters (`metersPerUnit = 1`).
 */
export function writeBrepArray(
  name: string,
  form: BrepForm,
  source: NurbsSource,
  options: { uvCurves: boolean },
): string {
  const faces = form.faceSurface.length;
  const edges = form.edgeVertices.length / 2;
  // Poles: straight edges from a vertex to itself.
  const pole = (e: number) =>
    !source.edges[e] &&
    form.edgeVertices[e * 2] === form.edgeVertices[e * 2 + 1];
  const edgeMap = new Map<number, number>();
  for (let e = 0; e < edges; e++) {
    if (!pole(e)) {
      edgeMap.set(e, edgeMap.size);
    }
  }

  const surfaces: string[] = [];
  const s = {
    cvs: [] as string[],
    w: [] as string[],
    uc: [] as string[],
    vc: [] as string[],
    uo: [] as string[],
    vo: [] as string[],
    uk: [] as string[],
    vk: [] as string[],
  };
  const ranges: string[] = [];
  for (let f = 0; f < faces; f++) {
    const n = source.surfaces[form.faceSurface[f]!];
    if (!n) {
      throw new Error("writeBrepArray: a surface that wasn't a NURBS");
    }
    surfaces.push(quoted("BrepSurfaceNurbAPI"));
    s.uc.push(fmt(n.countU));
    s.vc.push(fmt(n.countV));
    s.uo.push(fmt(n.degreeU + 1));
    s.vo.push(fmt(n.degreeV + 1));
    n.knotsU.forEach((k) => s.uk.push(fmt(k)));
    n.knotsV.forEach((k) => s.vk.push(fmt(k)));
    // The schema's rows are U: (iu, iv) at iu·vCount + iv.
    for (let iu = 0; iu < n.countU; iu++) {
      for (let iv = 0; iv < n.countV; iv++) {
        const k = iv * n.countU + iu;
        s.cvs.push(tuple(n.points, k * 3, 3));
        s.w.push(fmt(n.weights ? n.weights[k]! : 1));
      }
    }
    ranges.push(
      `(${fmt(n.knotsU[n.degreeU]!)}, ${fmt(n.knotsV[n.degreeV]!)})`,
      `(${fmt(n.knotsU[n.countU]!)}, ${fmt(n.knotsV[n.countV]!)})`,
    );
  }

  const loopCounts: string[] = [];
  const useCounts: string[] = [];
  const useEdge: number[] = [];
  const useSame: boolean[] = [];
  const uv = {
    cvs: [] as string[],
    w: [] as string[],
    c: [] as string[],
    o: [] as string[],
    k: [] as string[],
  };
  for (let f = 0; f < faces; f++) {
    const first = form.faceLoops[f * 2]!;
    const count = form.faceLoops[f * 2 + 1]!;
    loopCounts.push(fmt(count));
    for (let l = first; l < first + count; l++) {
      const u0 = form.loopUses[l * 2]!;
      const un = form.loopUses[l * 2 + 1]!;
      let kept = 0;
      for (let u = u0; u < u0 + un; u++) {
        const e = form.useEdge[u]!;
        if (pole(e)) {
          continue;
        }
        kept++;
        useEdge.push(edgeMap.get(e)!);
        useSame.push(form.useReversed[u] === 0);
        if (options.uvCurves) {
          const c = source.uses[u];
          if (!c) {
            throw new Error("writeBrepArray: a use without a NURBS pcurve");
          }
          uv.c.push(fmt(c.count));
          uv.o.push(fmt(c.degree + 1));
          c.knots.forEach((k) => uv.k.push(fmt(k)));
          for (let i = 0; i < c.count; i++) {
            uv.cvs.push(tuple(c.points, i * 2, 2));
            uv.w.push(fmt(c.weights ? c.weights[i]! : 1));
          }
        }
      }
      useCounts.push(fmt(kept));
    }
  }
  // Radial order: each edge's uses in a cycle.
  const byEdge = new Map<number, number[]>();
  useEdge.forEach((e, i) => {
    const l = byEdge.get(e) ?? [];
    l.push(i);
    byEdge.set(e, l);
  });
  const nextRadial = useEdge.map((e, i) => {
    const l = byEdge.get(e)!;
    return fmt(l[(l.indexOf(i) + 1) % l.length]!);
  });

  const e3 = {
    cvs: [] as string[],
    w: [] as string[],
    c: [] as string[],
    o: [] as string[],
    k: [] as string[],
  };
  const edgeRange: string[] = [];
  const edgeVerts: string[] = [];
  let tolerance = 0;
  for (let e = 0; e < edges; e++) {
    if (pole(e)) {
      continue;
    }
    tolerance = Math.max(tolerance, form.edgeTolerance[e]!);
    const a = form.edgeVertices[e * 2]!;
    const b = form.edgeVertices[e * 2 + 1]!;
    edgeVerts.push(`(${a}, ${b})`);
    const c = source.edges[e];
    if (c) {
      e3.c.push(fmt(c.count));
      e3.o.push(fmt(c.degree + 1));
      c.knots.forEach((k) => e3.k.push(fmt(k)));
      for (let i = 0; i < c.count; i++) {
        e3.cvs.push(tuple(c.points, i * 3, 3));
        e3.w.push(fmt(c.weights ? c.weights[i]! : 1));
      }
      edgeRange.push(fmt(c.knots[c.degree]!), fmt(c.knots[c.count]!));
    } else {
      // A straight edge between its vertices, as an order-2 NURBS over [0, 1].
      e3.c.push("2");
      e3.o.push("2");
      e3.k.push("0", "0", "1", "1");
      e3.cvs.push(
        tuple(form.vertexPosition, a * 3, 3),
        tuple(form.vertexPosition, b * 3, 3),
      );
      e3.w.push("1", "1");
      edgeRange.push("0", "1");
    }
  }
  const vertices = form.vertexPosition.length / 3;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const positions: string[] = [];
  for (let v = 0; v < vertices; v++) {
    positions.push(tuple(form.vertexPosition, v * 3, 3));
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, form.vertexPosition[v * 3 + k]!);
      max[k] = Math.max(max[k]!, form.vertexPosition[v * 3 + k]!);
    }
  }
  tolerance = Math.max(tolerance, 1e-7);

  const faceuseFace = [...Array(faces).keys(), ...Array(faces).keys()].map(fmt);
  // The void shell's faceuse faces the outside: "same" when the face's outward side is its surface's normal side.
  const outside = Array.from({ length: faces }, (_, f) =>
    form.faceReversed[f] ? "opposite" : "same",
  );
  const inside = outside.map((o) => (o === "same" ? "opposite" : "same"));

  const apis = [
    "BrepPointAPI:vertexPoint",
    "BrepCurve3dNurbAPI:edge3dNurb",
    "BrepSurfaceNurbAPI",
    ...(options.uvCurves ? ["BrepCurveUvNurbAPI"] : []),
  ];
  const lines = [
    "#usda 1.0",
    "(",
    "    metersPerUnit = 1",
    '    upAxis = "Z"',
    ")",
    "",
    'def Xform "World"',
    "{",
    `    def BrepArray "${name}" (`,
    `        prepend apiSchemas = ${list(apis.map(quoted))}`,
    "    )",
    "    {",
    `        uniform double[] brep:intersectTol3d = [${fmt(tolerance)}]`,
    `        uniform double3[] brep:extent = [${tuple(min, 0, 3)}, ${tuple(max, 0, 3)}]`,
    "        uniform uint[] brep:regionCount = [2]",
    "        uniform uint[] region:shellCount = [1, 1]",
    '        uniform token[] region:type = ["voidRegion", "solidRegion"]',
    `        uniform uint[] shell:faceuseCount = [${faces}, ${faces}]`,
    "        uniform uint[] shell:wireEdgeCount = [0, 0]",
    '        uniform token[] shell:pointType = ["none", "none"]',
    `        uniform uint[] faceuse:faceIndex = ${list(faceuseFace)}`,
    `        uniform token[] faceuse:orientationType = ${list([...outside, ...inside].map(quoted))}`,
    `        uniform uint[] face:loopCount = ${list(loopCounts)}`,
    `        uniform token[] face:surfaceType = ${list(surfaces)}`,
    `        uniform token[] face:trimType = ${list(surfaces.map(() => quoted("general")))}`,
    `        uniform double2[] face:range = ${list(ranges)}`,
    `        uniform uint[] loop:edgeuseCount = ${list(useCounts)}`,
    `        uniform uint[] loop:vertexIndex = ${list(useCounts.map(() => "0"))}`,
    `        uniform uint[] edgeuse:edgeIndex = ${list(useEdge.map(fmt))}`,
    `        uniform token[] edgeuse:orientationType = ${list(useSame.map((x) => quoted(x ? "same" : "opposite")))}`,
    `        uniform uint[] edgeuse:nextRadialEUIndex = ${list(nextRadial)}`,
    `        uniform token[] edgeuse:thisRadialEntryType = ${list(useEdge.map((_, i) => quoted(i % 2 ? "bottomEntry" : "topEntry")))}`,
    `        uniform token[] edge:curveType = ${list(edgeVerts.map(() => quoted("BrepCurve3dNurbAPI")))}`,
    `        uniform double[] edge:range = ${list(edgeRange)}`,
    `        uniform int2[] edge:vertexIndices = ${list(edgeVerts)}`,
    "        uniform token[] wireEdge:curveType = []",
    "        uniform double[] wireEdge:range = []",
    "        uniform int2[] wireEdge:vertexIndices = []",
    `        uniform token[] vertex:pointType = ${list(positions.map(() => quoted("BrepPointAPI")))}`,
    `        uniform point3d[] brep:vertexPoint:point:position = ${list(positions)}`,
    `        uniform point3d[] brep:edge3dNurb:curve3d:nurb:controlVertices = ${list(e3.cvs)}`,
    `        uniform uint[] brep:edge3dNurb:curve3d:nurb:vertexCount = ${list(e3.c)}`,
    `        uniform uint[] brep:edge3dNurb:curve3d:nurb:order = ${list(e3.o)}`,
    `        uniform double[] brep:edge3dNurb:curve3d:nurb:knots = ${list(e3.k)}`,
    `        uniform double[] brep:edge3dNurb:curve3d:nurb:weights = ${list(e3.w)}`,
    `        uniform point3d[] brep:surface:nurb:controlVertices = ${list(s.cvs)}`,
    `        uniform uint[] brep:surface:nurb:uVertexCount = ${list(s.uc)}`,
    `        uniform uint[] brep:surface:nurb:vVertexCount = ${list(s.vc)}`,
    `        uniform uint[] brep:surface:nurb:uOrder = ${list(s.uo)}`,
    `        uniform uint[] brep:surface:nurb:vOrder = ${list(s.vo)}`,
    `        uniform double[] brep:surface:nurb:uKnots = ${list(s.uk)}`,
    `        uniform double[] brep:surface:nurb:vKnots = ${list(s.vk)}`,
    `        uniform double[] brep:surface:nurb:weights = ${list(s.w)}`,
    ...(options.uvCurves
      ? [
          `        uniform double2[] brep:curveUv:nurb:controlVertices = ${list(uv.cvs)}`,
          `        uniform uint[] brep:curveUv:nurb:vertexCount = ${list(uv.c)}`,
          `        uniform uint[] brep:curveUv:nurb:order = ${list(uv.o)}`,
          `        uniform double[] brep:curveUv:nurb:knots = ${list(uv.k)}`,
          `        uniform double[] brep:curveUv:nurb:weights = ${list(uv.w)}`,
        ]
      : []),
    "    }",
    "}",
    "",
  ];
  return lines.join("\n");
}
