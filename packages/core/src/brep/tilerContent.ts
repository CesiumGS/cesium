// What the b-rep tiler (tiler.ts) writes into one tile: forms moved into
// glTF's axes, and a binary glTF of fallback triangles with the b-reps
// beside them (BENTLEY_brep, src/brep/BENTLEY_brep.md) or without them, for a
// coarse level. A draft, like the extension (docs/design/breps-and-geometry-queries.md,
// "Order", step 9).
//
// Every tile names the elements it draws: one feature per b-rep
// (EXT_mesh_features), whose `element` property (EXT_structural_metadata) is
// the b-rep's stable source ID, so a pick on any level names the element. An
// override for editing could use the same ID to hide an element on every
// level that holds it; overrides aren't built.
import { SurfaceKind, type BrepForm } from "./form.ts";
import { writeBrepExtension } from "./gltf.ts";

/** A stage's up axis, as USD names it. */
export type UpAxis = "Y" | "Z";

type Vec3 = readonly [number, number, number];

/**
 * The form with its geometry in glTF's axes (Y up) and moved by −`offset`
 * (glTF axes, m). For a Z-up stage, (x, y, z) becomes (x, z, −y): exact, a
 * permutation and a sign. The move is exact when `offset` is 0, and within
 * float64 rounding otherwise. Parameters, topology, tolerances and IDs are
 * the form's own; arrays the change doesn't touch are shared with it.
 */
export function placeForm(
  form: BrepForm,
  upAxis: UpAxis,
  offset: Vec3,
): BrepForm {
  const zUp = upAxis === "Z";
  if (!zUp && offset[0] === 0 && offset[1] === 0 && offset[2] === 0) {
    return form;
  }
  // Homogeneous points (stride 4) move by −offset·w; plain ones by −offset.
  const points = (source: Float64Array, stride: 3 | 4): Float64Array => {
    const out = new Float64Array(source.length);
    for (let i = 0; i + stride <= source.length; i += stride) {
      const w = stride === 4 ? source[i + 3]! : 1;
      const x = source[i]!;
      const y = zUp ? source[i + 2]! : source[i + 1]!;
      // 0 − y, not −y: no negative zeros where the source has none.
      const z = zUp ? 0 - source[i + 1]! : source[i + 2]!;
      out[i] = x - offset[0] * w;
      out[i + 1] = y - offset[1] * w;
      out[i + 2] = z - offset[2] * w;
      if (stride === 4) {
        out[i + 3] = w;
      }
    }
    return out;
  };
  const frames = new Float64Array(form.surfaceFrame.length);
  for (let s = 0; s < form.surfaceKind.length; s++) {
    const at = s * 9;
    // A free-form surface's frame is all zeros, and stays so.
    const free = form.surfaceIdentity[s] === SurfaceKind.Bezier;
    for (let k = 0; k < 3; k++) {
      const i = at + k * 3;
      const f = form.surfaceFrame;
      const move = k === 0 && !free ? offset : ([0, 0, 0] as const);
      frames[i] = f[i]! - move[0];
      frames[i + 1] = (zUp ? f[i + 2]! : f[i + 1]!) - move[1];
      frames[i + 2] = (zUp ? 0 - f[i + 1]! : f[i + 2]!) - move[2];
    }
  }
  return {
    ...form,
    surfaceFrame: frames,
    patchPoints: points(form.patchPoints, 4),
    vertexPosition: points(form.vertexPosition, 3),
    curves3: { ...form.curves3, points: points(form.curves3.points, 4) },
  };
}

/**
 * The form moved by a rigid transform `m`: 16 numbers, column-major, a turn
 * and a move in meters, with no scale, shear or mirror (the caller checks).
 * Points and frames move, within float64 rounding; parameters, pcurves,
 * tolerances, topology and IDs are the form's own. A mirror isn't one of
 * these moves: it reverses the analytic surfaces' handedness (z = x × y), so
 * their (u, v) would have to change too.
 */
export function rigidForm(form: BrepForm, m: ArrayLike<number>): BrepForm {
  const turn = (x: number, y: number, z: number, w: number): Vec3 => [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]! * w,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]! * w,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]! * w,
  ];
  // Homogeneous points (stride 4) move by the move times w.
  const points = (source: Float64Array, stride: 3 | 4): Float64Array => {
    const out = new Float64Array(source.length);
    for (let i = 0; i + stride <= source.length; i += stride) {
      const w = stride === 4 ? source[i + 3]! : 1;
      out.set(turn(source[i]!, source[i + 1]!, source[i + 2]!, w), i);
      if (stride === 4) {
        out[i + 3] = w;
      }
    }
    return out;
  };
  const frames = new Float64Array(form.surfaceFrame.length);
  for (let s = 0; s < form.surfaceKind.length; s++) {
    // A free-form surface's frame is all zeros, and stays so.
    if (form.surfaceIdentity[s] === SurfaceKind.Bezier) {
      continue;
    }
    const f = form.surfaceFrame;
    for (let k = 0; k < 3; k++) {
      const i = s * 9 + k * 3;
      // The origin moves; the axes only turn.
      frames.set(turn(f[i]!, f[i + 1]!, f[i + 2]!, k === 0 ? 1 : 0), i);
    }
  }
  return {
    ...form,
    surfaceFrame: frames,
    patchPoints: points(form.patchPoints, 4),
    vertexPosition: points(form.vertexPosition, 3),
    curves3: { ...form.curves3, points: points(form.curves3.points, 4) },
  };
}

/** One primitive's fallback triangles, in glTF's axes, m. */
export interface TilePart {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  /** Each vertex's feature: its element's row in `TileContent.elements`. */
  readonly features: Uint32Array;
  /** The b-rep these triangles stand for, by its index in `TileContent.breps`. */
  readonly brep?: number;
  /** The node's name: the element's ID, for a reader without the metadata. */
  readonly name?: string;
  /** How far these triangles may be from their b-rep's surfaces, m, when less than the tile's. */
  readonly chordalError?: number;
}

export interface TileContent {
  readonly parts: readonly TilePart[];
  /** Each feature's stable source ID, by feature ID. */
  readonly elements: readonly string[];
  /** The b-reps, written as BENTLEY_brep; none for a coarse level. */
  readonly breps?: readonly BrepForm[];
  /** How far the triangles may be from the b-reps' surfaces, m: a mesh's `extras.chordalError`, unless its part states its own. */
  readonly chordalError: number;
}

const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const UNSIGNED_INT = 5125;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
/** Every bufferView starts on an 8-byte boundary, as BENTLEY_brep's float64 arrays need. */
const ALIGN = 8;
/** The most features a 16-bit feature ID holds; more are written as floats (exact to 2²⁴). */
const SHORT_FEATURES = 65_535;
/** A light gray, linear. */
const BASE_COLOR = [0.7, 0.7, 0.72, 1] as const;

const pad = (n: number, to: number) => Math.ceil(n / to) * to;

const raw = (array: ArrayBufferView) =>
  new Uint8Array(array.buffer, array.byteOffset, array.byteLength);

/**
 * One tile as a binary glTF 2.0: a node and a mesh of one primitive per part,
 * Y up, one material, feature IDs and the elements' property table, and
 * BENTLEY_brep when the content has b-reps (in `extensionsUsed`, never
 * required). The extension's arrays follow the meshes' in the one buffer.
 */
export function writeTileGlb(content: TileContent): Uint8Array {
  const { parts, elements } = content;
  const breps = content.breps ?? [];
  if (parts.length === 0) {
    throw new Error("writeTileGlb: a tile has at least one part");
  }
  if (elements.length === 0) {
    throw new Error("writeTileGlb: a tile names at least one element");
  }
  const chunks: { at: number; bytes: Uint8Array }[] = [];
  const bufferViews: Record<string, number>[] = [];
  let length = 0;
  const view = (bytes: Uint8Array, target?: number, byteStride?: number) => {
    bufferViews.push({
      buffer: 0,
      byteOffset: length,
      byteLength: bytes.byteLength,
      ...(target !== undefined ? { target } : {}),
      ...(byteStride !== undefined ? { byteStride } : {}),
    });
    chunks.push({ at: length, bytes });
    length += pad(bytes.byteLength, ALIGN);
    return bufferViews.length - 1;
  };
  const accessors: Record<string, unknown>[] = [];
  const accessor = (entry: Record<string, unknown>) =>
    accessors.push(entry) - 1;

  const shortFeatures = elements.length <= SHORT_FEATURES;
  const meshes = parts.map((part, index) => {
    const vertices = part.positions.length / 3;
    if (
      vertices === 0 ||
      !Number.isInteger(vertices) ||
      part.normals.length !== part.positions.length ||
      part.features.length !== vertices ||
      part.indices.length === 0 ||
      part.indices.length % 3 !== 0
    ) {
      throw new Error(`writeTileGlb: part ${index}'s arrays don't agree`);
    }
    for (const i of part.indices) {
      if (i >= vertices) {
        throw new Error(
          `writeTileGlb: part ${index} indexes past its vertices`,
        );
      }
    }
    for (const f of part.features) {
      if (f >= elements.length) {
        throw new Error(`writeTileGlb: part ${index} names a missing feature`);
      }
    }
    if (part.brep !== undefined && !(part.brep < breps.length)) {
      throw new Error(`writeTileGlb: part ${index} names a missing b-rep`);
    }
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < part.positions.length; i++) {
      const v = part.positions[i]!;
      if (!Number.isFinite(v)) {
        throw new Error(
          `writeTileGlb: part ${index} has a position that isn't finite`,
        );
      }
      min[i % 3] = Math.min(min[i % 3]!, v);
      max[i % 3] = Math.max(max[i % 3]!, v);
    }
    // A vertex attribute's elements are 4-byte aligned: each 16-bit feature ID
    // sits in a 4-byte slot.
    let featureBytes: Uint8Array;
    if (shortFeatures) {
      featureBytes = new Uint8Array(vertices * 4);
      const data = new DataView(featureBytes.buffer);
      part.features.forEach((f, i) => data.setUint16(i * 4, f, true));
    } else {
      featureBytes = raw(Float32Array.from(part.features));
    }
    const short = vertices <= SHORT_FEATURES;
    const attributes = {
      POSITION: accessor({
        bufferView: view(raw(part.positions), ARRAY_BUFFER),
        componentType: FLOAT,
        count: vertices,
        type: "VEC3",
        min,
        max,
      }),
      NORMAL: accessor({
        bufferView: view(raw(part.normals), ARRAY_BUFFER),
        componentType: FLOAT,
        count: vertices,
        type: "VEC3",
      }),
      _FEATURE_ID_0: accessor({
        bufferView: view(featureBytes, ARRAY_BUFFER, 4),
        componentType: shortFeatures ? UNSIGNED_SHORT : FLOAT,
        count: vertices,
        type: "SCALAR",
      }),
    };
    const indices = accessor({
      bufferView: view(
        raw(short ? Uint16Array.from(part.indices) : part.indices),
        ELEMENT_ARRAY_BUFFER,
      ),
      componentType: short ? UNSIGNED_SHORT : UNSIGNED_INT,
      count: part.indices.length,
      type: "SCALAR",
    });
    return {
      primitives: [
        {
          attributes,
          indices,
          material: 0,
          mode: 4,
          extensions: {
            EXT_mesh_features: {
              featureIds: [
                {
                  featureCount: elements.length,
                  attribute: 0,
                  propertyTable: 0,
                },
              ],
            },
            ...(part.brep !== undefined
              ? { BENTLEY_brep: { brep: part.brep } }
              : {}),
          },
        },
      ],
      extras: { chordalError: part.chordalError ?? content.chordalError },
    };
  });

  // The elements' IDs as one string column.
  const encoder = new TextEncoder();
  const encoded = elements.map((id) => encoder.encode(id));
  const offsets = new Uint32Array(encoded.length + 1);
  encoded.forEach((bytes, i) => (offsets[i + 1] = offsets[i]! + bytes.length));
  // A zero-length bufferView is invalid glTF: all-empty IDs keep one byte.
  const values = new Uint8Array(Math.max(1, offsets[encoded.length]!));
  encoded.forEach((bytes, i) => values.set(bytes, offsets[i]!));
  const valuesView = view(values);
  const offsetsView = view(raw(offsets));

  let brepExtension: object | undefined;
  if (breps.length > 0) {
    const base = length;
    const written = writeBrepExtension(breps, bufferViews.length);
    for (const v of written.bufferViews as Record<string, number>[]) {
      bufferViews.push({ ...v, byteOffset: v.byteOffset! + base });
    }
    chunks.push({ at: base, bytes: written.binary });
    length += pad(written.binary.length, ALIGN);
    brepExtension = written.extension;
  }

  const json = {
    asset: { version: "2.0", generator: "Cesium 2.0 b-rep tiler (draft)" },
    extensionsUsed: [
      "EXT_mesh_features",
      "EXT_structural_metadata",
      ...(brepExtension ? ["BENTLEY_brep"] : []),
    ],
    scene: 0,
    scenes: [{ nodes: parts.map((_, i) => i) }],
    nodes: parts.map((part, i) => ({
      mesh: i,
      ...(part.name !== undefined ? { name: part.name } : {}),
    })),
    meshes,
    materials: [
      {
        pbrMetallicRoughness: {
          baseColorFactor: [...BASE_COLOR],
          metallicFactor: 0,
          roughnessFactor: 0.6,
        },
      },
    ],
    accessors,
    bufferViews,
    buffers: [{ byteLength: length }],
    extensions: {
      EXT_structural_metadata: {
        schema: {
          id: "brep_elements",
          classes: {
            element: {
              properties: { id: { type: "STRING", semantic: "ID" } },
            },
          },
        },
        propertyTables: [
          {
            class: "element",
            name: "elements",
            count: elements.length,
            properties: {
              id: { values: valuesView, stringOffsets: offsetsView },
            },
          },
        ],
      },
      ...(brepExtension ? { BENTLEY_brep: brepExtension } : {}),
    },
  };

  // The JSON chunk is padded with spaces so the binary chunk's data starts on
  // an 8-byte boundary of the file; the binary chunk with zeros.
  const jsonBytes = encoder.encode(JSON.stringify(json));
  const jsonLength = pad(28 + jsonBytes.length, ALIGN) - 28;
  const binLength = pad(length, 4);
  const total = 12 + 8 + jsonLength + 8 + binLength;
  const out = new Uint8Array(total);
  const data = new DataView(out.buffer);
  data.setUint32(0, GLB_MAGIC, true);
  data.setUint32(4, 2, true);
  data.setUint32(8, total, true);
  data.setUint32(12, jsonLength, true);
  data.setUint32(16, CHUNK_JSON, true);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(jsonBytes, 20);
  const binAt = 20 + jsonLength;
  data.setUint32(binAt, binLength, true);
  data.setUint32(binAt + 4, CHUNK_BIN, true);
  for (const { at, bytes } of chunks) {
    out.set(bytes, binAt + 8 + at);
  }
  return out;
}
