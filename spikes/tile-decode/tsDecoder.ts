// CS-1794's third way: a TypeScript decoder, MVT and GeoJSON into the same
// decoded tile (decoded.ts), with JavaScript strings for string columns, as
// a TypeScript loader would build them. A spike's decoder, never shipped.
//
// It follows the reader's rules (reader/src/lib.rs) so the three ways can be
// compared: geozero's MVT geometry rules (a malformed feature keeps its row
// and adds no geometry; a polygon's rings grouped by their winding), the
// same column typing, the same placement, and earcut for polygons (2.0's
// earcut 3.0.2 here; the reader's is the earcut crate, a port that tracks
// a later earcut, so triangles may differ where the two versions do).

// earcut 3.0.2, 2.0's own (packages/core/package.json): a spike reaches it
// by path, since the repository root doesn't depend on it.
// @ts-expect-error -- earcut ships no types; packages/core/src/vector/earcut.d.ts declares its call.
import earcutModule from "../../packages/core/node_modules/earcut/src/earcut.js";
import {
  MODE_LINES,
  MODE_POINTS,
  MODE_TRIANGLES,
  type DecodedColumn,
  type DecodedLayer,
  type DecodedPrimitive,
  type DecodedTile,
  type TileAddress,
} from "./decoded.ts";

const earcut = earcutModule as (
  data: ArrayLike<number>,
  holeIndices?: ArrayLike<number> | null,
  dim?: number,
) => number[];

/** Web Mercator's circumference, meters (EPSG:3857 on WGS 84's semi-major axis). */
const MERCATOR_WORLD = 2 * Math.PI * 6378137;

/** A growable typed array. */
class Grow<T extends Float32Array | Uint32Array> {
  data: T;
  length = 0;
  private readonly make: (n: number) => T;
  constructor(make: (n: number) => T) {
    this.make = make;
    this.data = make(1024);
  }
  push(v: number): void {
    if (this.length === this.data.length) {
      const next = this.make(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    this.data[this.length++] = v;
  }
  done(): T {
    return this.data.slice(0, this.length) as T;
  }
}

interface Placement {
  cx: number;
  cy: number;
  sx: number;
  sy: number;
}

type Point = [number, number];

class PrimitiveBuilder {
  positions = new Grow((n) => new Float32Array(n));
  indices = new Grow((n) => new Uint32Array(n));
  featureIds = new Grow((n) => new Uint32Array(n));
  readonly mode: number;
  readonly layer: number;
  constructor(mode: number, layer: number) {
    this.mode = mode;
    this.layer = layer;
  }
  get vertexCount(): number {
    return this.featureIds.length;
  }
  vertex(p: Placement, feature: number, x: number, y: number): void {
    this.positions.push(Math.fround((x - p.cx) * p.sx));
    this.positions.push(Math.fround((y - p.cy) * p.sy));
    this.positions.push(0);
    this.featureIds.push(feature);
  }
  done(): DecodedPrimitive {
    return {
      mode: this.mode,
      layer: this.layer,
      positions: this.positions.done(),
      indices: this.indices.done(),
      featureIds: this.featureIds.done(),
    };
  }
}

/** A ring without its closing point (the first repeated at the end). */
function openRing(ring: Point[]): Point[] {
  const n = ring.length;
  return n > 1 &&
    ring[0]![0] === ring[n - 1]![0] &&
    ring[0]![1] === ring[n - 1]![1]
    ? ring.slice(0, n - 1)
    : ring;
}

class LayerGeometry {
  points: PrimitiveBuilder;
  lines: PrimitiveBuilder;
  triangles: PrimitiveBuilder;
  readonly placement: Placement;
  constructor(layer: number, placement: Placement) {
    this.placement = placement;
    this.points = new PrimitiveBuilder(MODE_POINTS, layer);
    this.lines = new PrimitiveBuilder(MODE_LINES, layer);
    this.triangles = new PrimitiveBuilder(MODE_TRIANGLES, layer);
  }
  point(feature: number, p: Point): void {
    this.points.vertex(this.placement, feature, p[0], p[1]);
  }
  line(feature: number, line: Point[]): void {
    const first = this.lines.vertexCount;
    for (const p of line) {
      this.lines.vertex(this.placement, feature, p[0], p[1]);
    }
    for (let i = 1; i < line.length; i++) {
      this.lines.indices.push(first + i - 1);
      this.lines.indices.push(first + i);
    }
  }
  polygon(feature: number, rings: Point[][]): void {
    const flat: number[] = [];
    const holes: number[] = [];
    for (let r = 0; r < rings.length; r++) {
      const ring = openRing(rings[r]!);
      if (r > 0) {
        holes.push(flat.length / 2);
      }
      for (const p of ring) {
        flat.push(p[0], p[1]);
      }
    }
    const first = this.triangles.vertexCount;
    for (let i = 0; i < flat.length; i += 2) {
      this.triangles.vertex(this.placement, feature, flat[i]!, flat[i + 1]!);
    }
    for (const i of earcut(flat, holes.length > 0 ? holes : null, 2)) {
      this.triangles.indices.push(first + i);
    }
  }
  done(out: DecodedPrimitive[]): void {
    for (const b of [this.points, this.lines, this.triangles]) {
      if (b.vertexCount > 0) {
        out.push(b.done());
      }
    }
  }
}

/**
 * Columns from each feature's values: float64 when every value is a number
 * (booleans as 0 and 1), else strings, with numbers as `String(n)` writes
 * them. The last value for a key wins.
 */
function buildColumns(
  names: string[],
  rows: Array<Array<[number, number | string]>>,
  numeric: boolean[],
): DecodedColumn[] {
  const count = rows.length;
  const columns: DecodedColumn[] = names.map((name, k) =>
    numeric[k]
      ? { name, kind: "f64", values: new Float64Array(count).fill(NaN) }
      : { name, kind: "string", strings: new Array<string>(count).fill("") },
  );
  for (let f = 0; f < count; f++) {
    for (const [k, value] of rows[f]!) {
      const column = columns[k]!;
      if (column.kind === "f64") {
        column.values[f] = value as number;
      } else {
        column.strings![f] = String(value);
      }
    }
  }
  return columns;
}

// --- MVT -------------------------------------------------------------------

/** A protobuf reader over one message's bytes. */
class Pbf {
  pos: number;
  readonly buf: Uint8Array;
  readonly view: DataView;
  readonly end: number;
  constructor(buf: Uint8Array, view: DataView, start: number, end: number) {
    this.buf = buf;
    this.view = view;
    this.pos = start;
    this.end = end;
  }
  varint(): number {
    // Up to 2^53 exactly; beyond, `bigVarint`.
    let result = 0;
    let shift = 1;
    for (let i = 0; i < 10; i++) {
      const b = this.buf[this.pos++]!;
      result += (b & 0x7f) * shift;
      if (b < 0x80) {
        return result;
      }
      shift *= 128;
    }
    throw new Error("varint longer than 10 bytes");
  }
  /** A 64-bit varint, exactly, as an unsigned BigInt. */
  bigVarint(): bigint {
    let result = 0n;
    let shift = 0n;
    for (let i = 0; i < 10; i++) {
      const b = this.buf[this.pos++]!;
      result |= BigInt(b & 0x7f) << shift;
      if (b < 0x80) {
        return BigInt.asUintN(64, result);
      }
      shift += 7n;
    }
    throw new Error("varint longer than 10 bytes");
  }
  skip(wire: number): void {
    if (wire === 0) {
      while (this.buf[this.pos++]! >= 0x80) {
        // skip
      }
    } else if (wire === 1) {
      this.pos += 8;
    } else if (wire === 2) {
      this.pos += this.varint();
    } else if (wire === 5) {
      this.pos += 4;
    } else {
      throw new Error(`protobuf wire type ${wire}`);
    }
  }
  /** A length-delimited field's bounds. */
  sub(): [number, number] {
    const length = this.varint();
    const start = this.pos;
    this.pos += length;
    return [start, this.pos];
  }
}

const decoder = new TextDecoder();

/** A Value message, by geozero's precedence of its fields. */
function readValue(pbf: Pbf, end: number): number | string | undefined {
  let text: string | undefined;
  let float: number | undefined;
  let double: number | undefined;
  let int: number | undefined;
  let uint: number | undefined;
  let sint: number | undefined;
  let bool: number | undefined;
  while (pbf.pos < end) {
    const tag = pbf.varint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) {
      const [s, e] = pbf.sub();
      text = decoder.decode(pbf.buf.subarray(s, e));
    } else if (field === 2 && wire === 5) {
      float = pbf.view.getFloat32(pbf.pos, true);
      pbf.pos += 4;
    } else if (field === 3 && wire === 1) {
      double = pbf.view.getFloat64(pbf.pos, true);
      pbf.pos += 8;
    } else if (field === 4 && wire === 0) {
      int = Number(BigInt.asIntN(64, pbf.bigVarint()));
    } else if (field === 5 && wire === 0) {
      uint = Number(pbf.bigVarint());
    } else if (field === 6 && wire === 0) {
      const n = pbf.bigVarint();
      sint = Number((n >> 1n) ^ -(n & 1n));
    } else if (field === 7 && wire === 0) {
      bool = pbf.varint() !== 0 ? 1 : 0;
    } else {
      pbf.skip(wire);
    }
  }
  return text ?? float ?? double ?? int ?? uint ?? sint ?? bool;
}

/** Repeated uint32 (packed or not) into `out`. */
function readUint32s(pbf: Pbf, wire: number, out: number[]): void {
  if (wire === 2) {
    const [s, e] = pbf.sub();
    const save = pbf.pos;
    pbf.pos = s;
    while (pbf.pos < e) {
      out.push(pbf.varint() >>> 0);
    }
    pbf.pos = save;
  } else {
    out.push(pbf.varint() >>> 0);
  }
}

interface RawFeature {
  tags: number[];
  type: number;
  geometry: number[];
}

function readFeature(pbf: Pbf, end: number): RawFeature {
  const feature: RawFeature = { tags: [], type: 0, geometry: [] };
  while (pbf.pos < end) {
    const tag = pbf.varint();
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 2) {
      readUint32s(pbf, wire, feature.tags);
    } else if (field === 3 && wire === 0) {
      feature.type = pbf.varint();
    } else if (field === 4) {
      readUint32s(pbf, wire, feature.geometry);
    } else {
      pbf.skip(wire);
    }
  }
  return feature;
}

const zigzag = (n: number) => (n >>> 1) ^ -(n & 1);

/**
 * One feature's geometry by geozero's rules (geozero 0.15.1,
 * src/mvt/mvt_reader.rs), or undefined where geozero returns an error.
 */
function featureGeometry(
  f: RawFeature,
): { points: Point[]; lines: Point[][]; polygons: Point[][][] } | undefined {
  const g = f.geometry;
  const out = {
    points: [] as Point[],
    lines: [] as Point[][],
    polygons: [] as Point[][][],
  };
  let cx = 0;
  let cy = 0;
  const at = (i: number): number => {
    if (i >= g.length) {
      throw new RangeError("command stream ends early");
    }
    return g[i]!;
  };
  const step = (i: number): Point => {
    cx = (cx + zigzag(at(i))) | 0;
    cy = (cy + zigzag(at(i + 1))) | 0;
    return [cx, cy];
  };
  try {
    if (f.type === 1) {
      const count = at(0) >>> 3;
      for (let i = 0; i < count; i++) {
        out.points.push(step(1 + i * 2));
      }
    } else if (f.type === 2) {
      let i = 0;
      while (i < g.length) {
        const count = at(i + 3) >>> 3;
        if (at(i) !== 9 || (at(i + 3) & 7) !== 2) {
          return undefined;
        }
        const line: Point[] = [step(i + 1)];
        for (let k = 0; k < count; k++) {
          line.push(step(i + 4 + k * 2));
        }
        out.lines.push(line);
        i += 4 + count * 2;
      }
    } else if (f.type === 3) {
      let i = 0;
      while (i < g.length) {
        const count = at(i + 3) >>> 3;
        const size = 4 + count * 2 + 1;
        if (at(i) !== 9 || at(i + size - 1) !== 15 || (at(i + 3) & 7) !== 2) {
          return undefined;
        }
        const start: Point = [cx, cy];
        const ring: Point[] = [step(i + 1)];
        for (let k = 0; k < count; k++) {
          ring.push(step(i + 4 + k * 2));
        }
        // The ring's closing point, as geozero emits it (the cursor stays).
        ring.push([
          (start[0] + zigzag(g[i + 1]!)) | 0,
          (start[1] + zigzag(g[i + 2]!)) | 0,
        ]);
        // The winding over the ring's points (shoelace, closing to the first).
        let area = 0;
        const n = ring.length - 1;
        for (let k = 0; k < n; k++) {
          const a = ring[k]!;
          const b = ring[(k + 1) % n]!;
          area += a[0] * b[1] - a[1] * b[0];
        }
        if (area > 0) {
          out.polygons.push([ring]);
        } else if (out.polygons.length > 0) {
          out.polygons[out.polygons.length - 1]!.push(ring);
        } else {
          return undefined;
        }
        i += size;
      }
    }
  } catch {
    return undefined;
  }
  return out;
}

/** An MVT tile at z/x/y into a decoded tile. */
export function decodeMvt(bytes: Uint8Array, at: TileAddress): DecodedTile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pbf = new Pbf(bytes, view, 0, bytes.byteLength);
  const tileSize = MERCATOR_WORLD / 2 ** Math.min(at.z, 30);
  const origin: [number, number, number] = [
    -MERCATOR_WORLD / 2 + (at.x + 0.5) * tileSize,
    MERCATOR_WORLD / 2 - (at.y + 0.5) * tileSize,
    0,
  ];
  const layers: DecodedLayer[] = [];
  const primitives: DecodedPrimitive[] = [];
  while (pbf.pos < pbf.end) {
    const tag = pbf.varint();
    if (tag >>> 3 !== 3 || (tag & 7) !== 2) {
      pbf.skip(tag & 7);
      continue;
    }
    const [layerStart, layerEnd] = pbf.sub();
    pbf.pos = layerStart;
    readLayer(pbf, layerEnd, layers.length, layers, primitives);
    pbf.pos = layerEnd;
  }
  return { origin, layers, primitives };

  function readLayer(
    p: Pbf,
    end: number,
    index: number,
    outLayers: DecodedLayer[],
    outPrimitives: DecodedPrimitive[],
  ): void {
    let name = "";
    let extent = 4096;
    const keys: string[] = [];
    const values: Array<number | string | undefined> = [];
    const features: RawFeature[] = [];
    while (p.pos < end) {
      const tag = p.varint();
      const field = tag >>> 3;
      const wire = tag & 7;
      if (field === 1 && wire === 2) {
        const [s, e] = p.sub();
        name = decoder.decode(p.buf.subarray(s, e));
      } else if (field === 2 && wire === 2) {
        const [s, e] = p.sub();
        const save = p.pos;
        p.pos = s;
        features.push(readFeature(p, e));
        p.pos = save;
      } else if (field === 3 && wire === 2) {
        const [s, e] = p.sub();
        keys.push(decoder.decode(p.buf.subarray(s, e)));
      } else if (field === 4 && wire === 2) {
        const [s, e] = p.sub();
        const save = p.pos;
        p.pos = s;
        values.push(readValue(p, e));
        p.pos = save;
      } else if (field === 5 && wire === 0) {
        extent = p.varint();
      } else {
        p.skip(wire);
      }
    }
    const unit = tileSize / extent;
    const half = extent / 2;
    const geometry = new LayerGeometry(index, {
      cx: half,
      cy: half,
      sx: unit,
      sy: -unit,
    });
    const numeric = keys.map(() => true);
    const rows: Array<Array<[number, number | string]>> = [];
    for (let f = 0; f < features.length; f++) {
      const feature = features[f]!;
      const row: Array<[number, number | string]> = [];
      const tags = feature.tags;
      for (let t = 0; t + 1 < tags.length; t += 2) {
        const k = tags[t]!;
        if (k >= keys.length || tags[t + 1]! >= values.length) {
          continue;
        }
        const value = values[tags[t + 1]!];
        if (value === undefined) {
          continue;
        }
        if (typeof value === "string") {
          numeric[k] = false;
        }
        row.push([k, value]);
      }
      rows.push(row);
      const read = featureGeometry(feature);
      if (read) {
        for (const p of read.points) {
          geometry.point(f, p);
        }
        for (const line of read.lines) {
          geometry.line(f, line);
        }
        for (const polygon of read.polygons) {
          geometry.polygon(f, polygon);
        }
      }
    }
    outLayers.push({
      name,
      featureCount: features.length,
      columns: buildColumns(keys, rows, numeric),
    });
    geometry.done(outPrimitives);
  }
}

// --- GeoJSON ---------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any -- GeoJSON is untyped here */
type Json = any;

function xy(p: Json): Point {
  return [
    typeof p?.[0] === "number" ? p[0] : NaN,
    typeof p?.[1] === "number" ? p[1] : NaN,
  ];
}

function addGeometry(g: LayerGeometry, feature: number, geometry: Json): void {
  if (!geometry) {
    return;
  }
  const c = geometry.coordinates;
  switch (geometry.type) {
    case "Point":
      g.point(feature, xy(c));
      break;
    case "MultiPoint":
      for (const p of c) {
        g.point(feature, xy(p));
      }
      break;
    case "LineString":
      g.line(feature, c.map(xy));
      break;
    case "MultiLineString":
      for (const line of c) {
        g.line(feature, line.map(xy));
      }
      break;
    case "Polygon":
      g.polygon(
        feature,
        c.map((ring: Json) => ring.map(xy)),
      );
      break;
    case "MultiPolygon":
      for (const polygon of c) {
        g.polygon(
          feature,
          polygon.map((ring: Json) => ring.map(xy)),
        );
      }
      break;
    case "GeometryCollection":
      for (const inner of geometry.geometries) {
        addGeometry(g, feature, inner);
      }
      break;
  }
}

/** A GeoJSON file into a decoded tile with one layer, "features". */
export function decodeGeojson(bytes: Uint8Array): DecodedTile {
  const parsed: Json = JSON.parse(decoder.decode(bytes));
  const features: Json[] =
    parsed.type === "FeatureCollection"
      ? parsed.features
      : parsed.type === "Feature"
        ? [parsed]
        : [{ type: "Feature", geometry: parsed, properties: null }];
  const geometry = new LayerGeometry(0, { cx: 0, cy: 0, sx: 1, sy: 1 });
  // Columns in name order (by UTF-8 bytes, as the reader's sorted maps; the
  // inputs' names are ASCII, where that is code-unit order).
  const seen = new Set<string>();
  for (const feature of features) {
    for (const key of Object.keys(feature.properties ?? {})) {
      seen.add(key);
    }
  }
  const names = [...seen].sort();
  const index = new Map(names.map((n, i) => [n, i]));
  const numeric = names.map(() => true);
  const rows: Array<Array<[number, number | string]>> = [];
  for (let f = 0; f < features.length; f++) {
    const feature = features[f];
    const row: Array<[number, number | string]> = [];
    const properties = feature.properties ?? {};
    for (const key of Object.keys(properties)) {
      const value = properties[key];
      const k = index.get(key)!;
      if (typeof value === "string") {
        numeric[k] = false;
        row.push([k, value]);
      } else if (typeof value === "number") {
        row.push([k, value]);
      } else if (typeof value === "boolean") {
        row.push([k, value ? 1 : 0]);
      }
    }
    rows.push(row);
    addGeometry(geometry, f, feature.geometry);
  }
  const primitives: DecodedPrimitive[] = [];
  geometry.done(primitives);
  return {
    origin: [0, 0, 0],
    layers: [
      {
        name: "features",
        featureCount: features.length,
        columns: buildColumns(names, rows, numeric),
      },
    ],
    primitives,
  };
}
