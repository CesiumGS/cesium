// Two ways to store a b-rep in a tile, for CS-576's comparison
// (docs/design/brep-tile-storage-spike.md):
//
// - "bezier": BENTLEY_brep as it is today (packages/core/src/brep/gltf.ts):
//   every NURBS already split into rational Bézier patches and segments, 4
//   doubles per control point. The client copies the arrays and is done.
// - "nurbs": the same extension with every surface and curve that came from
//   a NURBS stored as that NURBS instead (degrees, counts, knots, points as
//   x, y, z, and weights only when rational), the way USD's BrepArray and
//   STEP store them. The client splits them into the same patches on load.
//
// Everything else (analytic surfaces, topology, tolerances, IDs, straight
// edges and two-point pcurves) is stored the same way in both. Decoding the
// NURBS tile with the engine's split gives a form identical to the Bézier
// tile's, array for array; with the direct split (decompose.ts), equal to
// rounding. Spike code; not part of any package.
import {
  SurfaceKind,
  nurbsCurveToSegments,
  nurbsSurfaceToPatches,
  readBrepExtension,
  writeBrepExtension,
  type BezierCurves,
  type BrepForm,
  type NurbsCurve,
  type NurbsSurface,
} from "../../packages/core/src/brep/index.ts";
import { ContentBudget } from "../../packages/core/src/io/contentLimits.ts";
import { decomposeCurve, decomposeSurface, spanCount } from "./decompose.ts";
import type { NurbsSource } from "./record.ts";

/** A tile's b-rep payload: the glTF JSON it adds and its binary chunk. */
export interface Tile {
  readonly json: {
    readonly extensions: { readonly BENTLEY_brep: unknown };
    readonly bufferViews: readonly {
      buffer: number;
      byteOffset: number;
      byteLength: number;
    }[];
  };
  readonly binary: Uint8Array;
}

export type Storage = "bezier" | "nurbs";
/** Which NURBS split the NURBS tile's reader uses. */
export type Split = "engine" | "direct";

/** Padding after each array in the binary chunk, as gltf.ts writes it. */
const PAD = 8;

/** Bytes of the JSON (UTF-8) and of the binary chunk. */
export function tileBytes(tile: Tile): {
  json: number;
  binary: number;
  total: number;
} {
  const json = new TextEncoder().encode(JSON.stringify(tile.json)).length;
  return { json, binary: tile.binary.length, total: json + tile.binary.length };
}

/** The tile's bytes as one buffer (JSON then binary), for compressing. */
export function tileBuffer(tile: Tile): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(tile.json));
  const out = new Uint8Array(json.length + tile.binary.length);
  out.set(json, 0);
  out.set(tile.binary, json.length);
  return out;
}

/** Today's BENTLEY_brep: the forms as they are. */
export function encodeBezier(forms: readonly BrepForm[]): Tile {
  const { extension, bufferViews, binary } = writeBrepExtension(forms, 0);
  return {
    json: {
      extensions: { BENTLEY_brep: extension },
      bufferViews: bufferViews as Tile["json"]["bufferViews"],
    },
    binary,
  };
}

/** Grows a binary chunk one array at a time, as bufferViews. */
class Chunk {
  readonly views: { buffer: number; byteOffset: number; byteLength: number }[];
  private readonly parts: Uint8Array[] = [];
  private length: number;

  constructor(base: Tile) {
    this.views = base.json.bufferViews.map((v) => ({ ...v }));
    this.parts.push(base.binary);
    this.length = base.binary.length;
  }

  add(array: ArrayBufferView): number | undefined {
    const bytes = new Uint8Array(
      array.buffer,
      array.byteOffset,
      array.byteLength,
    );
    if (bytes.length === 0) {
      return undefined;
    }
    this.views.push({
      buffer: 0,
      byteOffset: this.length,
      byteLength: bytes.length,
    });
    const padded = Math.ceil(bytes.length / PAD) * PAD;
    const part = new Uint8Array(padded);
    part.set(bytes);
    this.parts.push(part);
    this.length += padded;
    return this.views.length - 1;
  }

  binary(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const part of this.parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }
}

/** NURBS records of one kind, as columns. */
class NurbsColumns {
  readonly degree: number[] = [];
  readonly count: number[] = [];
  readonly rational: number[] = [];
  readonly knots: number[] = [];
  readonly points: number[] = [];
  readonly weights: number[] = [];

  curve(c: NurbsCurve): void {
    this.degree.push(c.degree);
    this.count.push(c.count);
    this.push(c.knots, c.points, c.weights);
  }

  surface(s: NurbsSurface): void {
    this.degree.push(s.degreeU, s.degreeV);
    this.count.push(s.countU, s.countV);
    for (const k of s.knotsU) {
      this.knots.push(k);
    }
    this.push(s.knotsV, s.points, s.weights);
  }

  private push(
    knots: ArrayLike<number>,
    points: ArrayLike<number>,
    weights: ArrayLike<number> | undefined,
  ): void {
    for (let i = 0; i < knots.length; i++) {
      this.knots.push(knots[i]!);
    }
    for (let i = 0; i < points.length; i++) {
      this.points.push(points[i]!);
    }
    let rational = false;
    if (weights) {
      for (let i = 0; i < weights.length; i++) {
        if (weights[i] !== 1) {
          rational = true;
        }
      }
    }
    this.rational.push(rational ? 1 : 0);
    if (rational) {
      for (let i = 0; i < weights!.length; i++) {
        this.weights.push(weights![i]!);
      }
    }
  }

  write(chunk: Chunk): Record<string, number> {
    const out: Record<string, number> = {};
    const arrays: [string, ArrayBufferView][] = [
      ["degree", Uint8Array.from(this.degree)],
      ["count", Uint32Array.from(this.count)],
      ["rational", Uint8Array.from(this.rational)],
      ["knots", Float64Array.from(this.knots)],
      ["points", Float64Array.from(this.points)],
      ["weights", Float64Array.from(this.weights)],
    ];
    for (const [name, array] of arrays) {
      const view = chunk.add(array);
      if (view !== undefined) {
        out[name] = view;
      }
    }
    return out;
  }
}

/** Keeps the segments of the listed ranges, renumbered; NURBS-stored entries get [first, 0]. */
function keepCurves(
  curves: BezierCurves,
  ranges: Uint32Array,
  stored: readonly boolean[],
  dimension: 2 | 3,
): { curves: BezierCurves; ranges: Uint32Array } {
  const comps = dimension + 1;
  const degree: number[] = [];
  const first: number[] = [];
  const points: number[] = [];
  let pointCount = 0;
  const out = new Uint32Array(ranges.length);
  for (let e = 0; e < stored.length; e++) {
    out[e * 2] = degree.length;
    if (!stored[e]) {
      out[e * 2 + 1] = 0;
      continue;
    }
    const from = ranges[e * 2]!;
    const n = ranges[e * 2 + 1]!;
    out[e * 2 + 1] = n;
    for (let s = from; s < from + n; s++) {
      const d = curves.degree[s]!;
      degree.push(d);
      first.push(pointCount);
      const p0 = curves.first[s]! * comps;
      for (let i = 0; i < (d + 1) * comps; i++) {
        points.push(curves.points[p0 + i]!);
      }
      pointCount += d + 1;
    }
  }
  return {
    curves: {
      degree: Uint8Array.from(degree),
      first: Uint32Array.from(first),
      points: Float64Array.from(points),
    },
    ranges: out,
  };
}

/**
 * The NURBS tile: each form's NURBS-made surfaces and curves stored as their
 * NURBS (from `sources`, one per form, as `recordNurbs` kept them), the rest
 * as the Bézier tile stores it.
 */
export function encodeNurbs(
  forms: readonly BrepForm[],
  sources: readonly NurbsSource[],
): Tile {
  const reduced = forms.map((form, f) => {
    const source = sources[f]!;
    const surfaces = form.surfaceKind.length;
    // Patches of surfaces stored as NURBS go; others stay, renumbered.
    const patchDegree: number[] = [];
    const patchFirst: number[] = [];
    const patchPoints: number[] = [];
    const patchDomain: number[] = [];
    const surfacePatches = new Uint32Array(surfaces * 2);
    let pointCount = 0;
    for (let s = 0; s < surfaces; s++) {
      const first = form.surfacePatches[s * 2]!;
      const count = form.surfacePatches[s * 2 + 1]!;
      surfacePatches[s * 2] = patchDegree.length / 2;
      if (source.surfaces[s] || count === 0) {
        surfacePatches[s * 2 + 1] = 0;
        continue;
      }
      surfacePatches[s * 2 + 1] = count;
      for (let p = first; p < first + count; p++) {
        const du = form.patchDegree[p * 2]!;
        const dv = form.patchDegree[p * 2 + 1]!;
        patchDegree.push(du, dv);
        patchFirst.push(pointCount);
        const n = (du + 1) * (dv + 1);
        const p0 = form.patchFirst[p]! * 4;
        for (let i = 0; i < n * 4; i++) {
          patchPoints.push(form.patchPoints[p0 + i]!);
        }
        pointCount += n;
        for (let i = 0; i < 4; i++) {
          patchDomain.push(form.patchDomain[p * 4 + i]!);
        }
      }
    }
    const uses = keepCurves(
      form.curves2,
      form.usePcurve,
      source.uses.map((c) => !c),
      2,
    );
    const edges = keepCurves(
      form.curves3,
      form.edgeCurve,
      source.edges.map((c) => !c),
      3,
    );
    const out: BrepForm = {
      ...form,
      surfacePatches,
      patchDegree: Uint8Array.from(patchDegree),
      patchFirst: Uint32Array.from(patchFirst),
      patchPoints: Float64Array.from(patchPoints),
      patchDomain: Float64Array.from(patchDomain),
      usePcurve: uses.ranges,
      edgeCurve: edges.ranges,
      curves2: uses.curves,
      curves3: edges.curves,
    };
    return out;
  });
  const base = encodeBezier(reduced);
  const chunk = new Chunk(base);
  const extension = base.json.extensions.BENTLEY_brep as {
    breps: Record<string, unknown>[];
  };
  const breps = extension.breps.map((entry, f) => {
    const source = sources[f]!;
    const surfaces = new NurbsColumns();
    for (const s of source.surfaces) {
      if (s) {
        surfaces.surface(s);
      }
    }
    const curves2 = new NurbsColumns();
    for (const c of source.uses) {
      if (c) {
        curves2.curve(c);
      }
    }
    const curves3 = new NurbsColumns();
    for (const c of source.edges) {
      if (c) {
        curves3.curve(c);
      }
    }
    return {
      ...entry,
      nurbs: {
        surfaces: surfaces.write(chunk),
        curves2: curves2.write(chunk),
        curves3: curves3.write(chunk),
      },
    };
  });
  return {
    json: {
      extensions: { BENTLEY_brep: { ...extension, breps } },
      bufferViews: chunk.views,
    },
    binary: chunk.binary(),
  };
}

/** A bufferView's bytes from a tile. */
function viewOf(tile: Tile): (index: number) => Uint8Array {
  return (index) => {
    const view = tile.json.bufferViews[index];
    if (!view) {
      throw new Error(`bufferView ${index} doesn't exist`);
    }
    if (view.byteOffset + view.byteLength > tile.binary.length) {
      throw new Error(`bufferView ${index} runs past the chunk`);
    }
    return tile.binary.subarray(
      view.byteOffset,
      view.byteOffset + view.byteLength,
    );
  };
}

/** The Bézier tile, read by the engine's own BENTLEY_brep reader. */
export function decodeBezier(tile: Tile): BrepForm[] {
  const warnings: string[] = [];
  const forms = readBrepExtension(tile.json, viewOf(tile), warnings);
  if (warnings.length > 0 || forms.some((f) => !f)) {
    throw new Error(`decodeBezier: ${warnings.join("; ")}`);
  }
  return forms as BrepForm[];
}

type Typed = Uint8Array | Uint32Array | Float64Array;

/** One NURBS column, copied into memory of its own, its bytes charged first. */
function column<T extends Typed>(
  entry: Record<string, unknown> | undefined,
  name: string,
  Type: {
    new (buffer: ArrayBuffer): T;
    new (length: number): T;
    BYTES_PER_ELEMENT: number;
  },
  view: (index: number) => Uint8Array,
  budget: ContentBudget,
): T {
  const index = entry?.[name];
  if (index === undefined) {
    return new Type(0);
  }
  if (typeof index !== "number") {
    throw new Error(`nurbs.${name}: not a bufferView index`);
  }
  const bytes = view(index);
  if (bytes.byteLength % Type.BYTES_PER_ELEMENT !== 0) {
    throw new Error(`nurbs.${name}: not whole elements`);
  }
  budget.bytes(bytes.byteLength);
  return new Type(bytes.slice().buffer);
}

/** A reader over one kind's NURBS records, in order. */
class NurbsReader {
  private record = 0;
  private knot = 0;
  private point = 0;
  private weight = 0;
  readonly degree: Uint8Array;
  readonly count: Uint32Array;
  readonly rational: Uint8Array;
  readonly knots: Float64Array;
  readonly points: Float64Array;
  readonly weights: Float64Array;

  constructor(
    entry: Record<string, unknown> | undefined,
    view: (index: number) => Uint8Array,
    budget: ContentBudget,
    private readonly perRecord: 1 | 2,
  ) {
    this.degree = column(entry, "degree", Uint8Array, view, budget);
    this.count = column(entry, "count", Uint32Array, view, budget);
    this.rational = column(entry, "rational", Uint8Array, view, budget);
    this.knots = column(entry, "knots", Float64Array, view, budget);
    this.points = column(entry, "points", Float64Array, view, budget);
    this.weights = column(entry, "weights", Float64Array, view, budget);
    if (
      this.degree.length !== this.count.length ||
      this.rational.length * perRecord !== this.degree.length
    ) {
      throw new Error("nurbs: the record columns' lengths disagree");
    }
  }

  get records(): number {
    return this.rational.length;
  }

  private take(array: Float64Array, at: number, n: number, what: string) {
    if (!(n >= 0 && at + n <= array.length)) {
      throw new Error(`nurbs: the ${what} run out`);
    }
    return array.subarray(at, at + n);
  }

  nextCurve(dimension: 2 | 3): NurbsCurve {
    const r = this.record++;
    if (r >= this.records) {
      throw new Error("nurbs: fewer curves than the form needs");
    }
    const degree = this.degree[r]!;
    const count = this.count[r]!;
    const knots = this.take(this.knots, this.knot, count + degree + 1, "knots");
    this.knot += count + degree + 1;
    const points = this.take(
      this.points,
      this.point,
      count * dimension,
      "points",
    );
    this.point += count * dimension;
    let weights: Float64Array | undefined;
    if (this.rational[r]) {
      weights = this.take(this.weights, this.weight, count, "weights");
      this.weight += count;
    }
    return {
      degree,
      count,
      dimension,
      knots,
      points,
      ...(weights ? { weights } : {}),
    };
  }

  nextSurface(): NurbsSurface {
    const r = this.record++;
    if (r >= this.records) {
      throw new Error("nurbs: fewer surfaces than the form needs");
    }
    const degreeU = this.degree[r * 2]!;
    const degreeV = this.degree[r * 2 + 1]!;
    const countU = this.count[r * 2]!;
    const countV = this.count[r * 2 + 1]!;
    const knotsU = this.take(
      this.knots,
      this.knot,
      countU + degreeU + 1,
      "knots",
    );
    this.knot += countU + degreeU + 1;
    const knotsV = this.take(
      this.knots,
      this.knot,
      countV + degreeV + 1,
      "knots",
    );
    this.knot += countV + degreeV + 1;
    const n = countU * countV;
    const points = this.take(this.points, this.point, n * 3, "points");
    this.point += n * 3;
    let weights: Float64Array | undefined;
    if (this.rational[r]) {
      weights = this.take(this.weights, this.weight, n, "weights");
      this.weight += n;
    }
    return {
      degreeU,
      degreeV,
      countU,
      countV,
      knotsU,
      knotsV,
      points,
      ...(weights ? { weights } : {}),
    };
  }

  finished(): boolean {
    return (
      this.record === this.records &&
      this.knot === this.knots.length &&
      this.point === this.points.length &&
      this.weight === this.weights.length
    );
  }
}

/** Rebuilds a curve list: stored segments copied, NURBS split, in entry order. */
function rebuildCurves(
  kept: BezierCurves,
  ranges: Uint32Array,
  reader: NurbsReader,
  dimension: 2 | 3,
  split: Split,
  budget: ContentBudget,
): { curves: BezierCurves; ranges: Uint32Array } {
  const comps = dimension + 1;
  const entries = ranges.length / 2;
  // Sizes first, so every output array is allocated once and charged before.
  const pending: (NurbsCurve | undefined)[] = [];
  let segments = 0;
  let pointCount = 0;
  for (let e = 0; e < entries; e++) {
    const n = ranges[e * 2 + 1]!;
    if (n === 0) {
      const curve = reader.nextCurve(dimension);
      if (curve.degree < 1 || curve.degree > 3) {
        throw new Error(`nurbs: a curve of degree ${curve.degree}`);
      }
      const spans = spanCount(curve.degree, curve.knots, curve.count);
      pending.push(curve);
      segments += spans;
      pointCount += spans * (curve.degree + 1);
    } else {
      const from = ranges[e * 2]!;
      if (from + n > kept.degree.length) {
        throw new Error("nurbs: a stored curve's range runs out");
      }
      pending.push(undefined);
      segments += n;
      for (let s = from; s < from + n; s++) {
        pointCount += kept.degree[s]! + 1;
      }
    }
  }
  budget.bytes(segments * 5 + pointCount * comps * 8 + entries * 8);
  const degree = new Uint8Array(segments);
  const first = new Uint32Array(segments);
  const points = new Float64Array(pointCount * comps);
  const out = new Uint32Array(entries * 2);
  let seg = 0;
  let point = 0;
  for (let e = 0; e < entries; e++) {
    out[e * 2] = seg;
    const curve = pending[e];
    if (curve) {
      const made =
        split === "engine"
          ? nurbsCurveToSegments(curve)
          : decomposeCurve(curve);
      const spans = made.domains.length / 2;
      for (let s = 0; s < spans; s++) {
        degree[seg] = made.degree;
        first[seg] = point;
        seg++;
        point += made.degree + 1;
      }
      points.set(made.points, (point - spans * (made.degree + 1)) * comps);
      out[e * 2 + 1] = spans;
    } else {
      const from = ranges[e * 2]!;
      const n = ranges[e * 2 + 1]!;
      for (let s = from; s < from + n; s++) {
        const d = kept.degree[s]!;
        degree[seg] = d;
        first[seg] = point;
        const p0 = kept.first[s]! * comps;
        points.set(
          kept.points.subarray(p0, p0 + (d + 1) * comps),
          point * comps,
        );
        seg++;
        point += d + 1;
      }
      out[e * 2 + 1] = n;
    }
  }
  return { curves: { degree, first, points }, ranges: out };
}

/**
 * The NURBS tile, read: the engine's BENTLEY_brep reader for what both store
 * alike, then every NURBS split into the form's patches and segments. The
 * split's output is sized from the knots and charged to the content budget
 * before anything is allocated, as a shipped reader would have to: a few
 * knots can stand for many patches.
 */
export function decodeNurbs(
  tile: Tile,
  split: Split = "engine",
  budget = new ContentBudget(),
): BrepForm[] {
  const view = viewOf(tile);
  const warnings: string[] = [];
  const reduced = readBrepExtension(tile.json, view, warnings, budget);
  if (warnings.length > 0 || reduced.some((f) => !f)) {
    throw new Error(`decodeNurbs: ${warnings.join("; ")}`);
  }
  const entries = (
    tile.json.extensions.BENTLEY_brep as { breps: Record<string, unknown>[] }
  ).breps;
  return (reduced as BrepForm[]).map((form, f) => {
    const nurbs = entries[f]!.nurbs as
      Record<string, Record<string, unknown>> | undefined;
    const surfaceReader = new NurbsReader(nurbs?.surfaces, view, budget, 2);
    const curve2Reader = new NurbsReader(nurbs?.curves2, view, budget, 1);
    const curve3Reader = new NurbsReader(nurbs?.curves3, view, budget, 1);

    // Surfaces: sized first, then written once.
    const surfaces = form.surfaceKind.length;
    const pending: (NurbsSurface | undefined)[] = [];
    let patches = 0;
    let pointCount = 0;
    for (let s = 0; s < surfaces; s++) {
      const kind = form.surfaceKind[s]!;
      const first = form.surfacePatches[s * 2]!;
      const count = form.surfacePatches[s * 2 + 1]!;
      if (kind === SurfaceKind.Bezier && count === 0) {
        const surface = surfaceReader.nextSurface();
        const su = spanCount(surface.degreeU, surface.knotsU, surface.countU);
        const sv = spanCount(surface.degreeV, surface.knotsV, surface.countV);
        pending.push(surface);
        patches += su * sv;
        pointCount += su * sv * (surface.degreeU + 1) * (surface.degreeV + 1);
      } else {
        if (first + count > form.patchFirst.length) {
          throw new Error("nurbs: a stored surface's patches run out");
        }
        pending.push(undefined);
        patches += count;
        for (let p = first; p < first + count; p++) {
          pointCount +=
            (form.patchDegree[p * 2]! + 1) * (form.patchDegree[p * 2 + 1]! + 1);
        }
      }
    }
    budget.bytes(patches * (2 + 4 + 32) + pointCount * 32 + surfaces * 8);
    const patchDegree = new Uint8Array(patches * 2);
    const patchFirst = new Uint32Array(patches);
    const patchPoints = new Float64Array(pointCount * 4);
    const patchDomain = new Float64Array(patches * 4);
    const surfacePatches = new Uint32Array(surfaces * 2);
    let patch = 0;
    let point = 0;
    for (let s = 0; s < surfaces; s++) {
      surfacePatches[s * 2] = patch;
      const surface = pending[s];
      if (surface) {
        const made =
          split === "engine"
            ? nurbsSurfaceToPatches(surface)
            : decomposeSurface(surface);
        const n = made.domains.length / 4;
        const per = (made.degreeU + 1) * (made.degreeV + 1);
        patchPoints.set(made.points, point * 4);
        patchDomain.set(made.domains, patch * 4);
        for (let p = 0; p < n; p++) {
          patchDegree[patch * 2] = made.degreeU;
          patchDegree[patch * 2 + 1] = made.degreeV;
          patchFirst[patch] = point;
          patch++;
          point += per;
        }
        surfacePatches[s * 2 + 1] = n;
      } else {
        const first = form.surfacePatches[s * 2]!;
        const count = form.surfacePatches[s * 2 + 1]!;
        for (let p = first; p < first + count; p++) {
          const du = form.patchDegree[p * 2]!;
          const dv = form.patchDegree[p * 2 + 1]!;
          const per = (du + 1) * (dv + 1);
          const p0 = form.patchFirst[p]! * 4;
          patchDegree[patch * 2] = du;
          patchDegree[patch * 2 + 1] = dv;
          patchFirst[patch] = point;
          patchPoints.set(
            form.patchPoints.subarray(p0, p0 + per * 4),
            point * 4,
          );
          patchDomain.set(
            form.patchDomain.subarray(p * 4, p * 4 + 4),
            patch * 4,
          );
          patch++;
          point += per;
        }
        surfacePatches[s * 2 + 1] = count;
        if (count === 0) {
          surfacePatches[s * 2] = 0; // as the builder writes an analytic surface
        }
      }
    }

    const uses = rebuildCurves(
      form.curves2,
      form.usePcurve,
      curve2Reader,
      2,
      split,
      budget,
    );
    const edges = rebuildCurves(
      form.curves3,
      form.edgeCurve,
      curve3Reader,
      3,
      split,
      budget,
    );
    if (
      !surfaceReader.finished() ||
      !curve2Reader.finished() ||
      !curve3Reader.finished()
    ) {
      throw new Error("nurbs: the tile holds more NURBS than the form uses");
    }
    return {
      ...form,
      surfacePatches,
      patchDegree,
      patchFirst,
      patchPoints,
      patchDomain,
      usePcurve: uses.ranges,
      edgeCurve: edges.ranges,
      curves2: uses.curves,
      curves3: edges.curves,
    };
  });
}

/** Every typed array of a form, by name. */
function arraysOf(form: BrepForm): [string, ArrayLike<number>][] {
  const out: [string, ArrayLike<number>][] = [];
  for (const [name, value] of Object.entries(form)) {
    if (ArrayBuffer.isView(value)) {
      out.push([name, value as unknown as ArrayLike<number>]);
    }
  }
  for (const key of ["curves2", "curves3"] as const) {
    for (const part of ["degree", "first", "points"] as const) {
      out.push([`${key}.${part}`, form[key][part]]);
    }
  }
  return out;
}

/**
 * Where two forms differ, or undefined when they agree: every array the same
 * length, every value within `tolerance` (0: identical, bit for bit, apart
 * from the sign of zero), and the same IDs and version.
 */
export function formDifference(
  a: BrepForm,
  b: BrepForm,
  tolerance = 0,
): string | undefined {
  if (a.version !== b.version) {
    return "version";
  }
  if (a.ids.length !== b.ids.length || a.ids.some((id, i) => id !== b.ids[i])) {
    return "ids";
  }
  const bArrays = new Map(arraysOf(b));
  for (const [name, x] of arraysOf(a)) {
    const y = bArrays.get(name);
    if (!y || y.length !== x.length) {
      return `${name}: length ${x.length} against ${y?.length}`;
    }
    for (let i = 0; i < x.length; i++) {
      const d = Math.abs(x[i]! - y[i]!);
      if (!(d <= tolerance * Math.max(1, Math.abs(x[i]!)))) {
        return `${name}[${i}]: ${x[i]} against ${y[i]}`;
      }
    }
  }
  return undefined;
}

/** What a form holds that the storage choice touches: NURBS surfaces and curves against the patches and segments they make. */
export function storageCounts(
  form: BrepForm,
  source: NurbsSource,
): {
  faces: number;
  surfaces: number;
  nurbsSurfaces: number;
  patches: number;
  nurbsCurves: number;
  segments: number;
} {
  return {
    faces: form.faceSurface.length,
    surfaces: form.surfaceKind.length,
    nurbsSurfaces: source.surfaces.filter((s) => s).length,
    patches: form.patchDegree.length / 2,
    nurbsCurves:
      source.uses.filter((c) => c).length +
      source.edges.filter((c) => c).length,
    segments: form.curves2.degree.length + form.curves3.degree.length,
  };
}
