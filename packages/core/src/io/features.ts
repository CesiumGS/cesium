/**
 * Feature IDs and feature properties for glTF content:
 * - `EXT_mesh_features` vertex-attribute feature IDs and
 *   `EXT_structural_metadata` property tables (3D Tiles 1.1 content), and
 * - legacy `b3dm` tiles: header, feature table (RTC_CENTER) and batch table,
 *   with per-vertex `_BATCHID`.
 *
 * Everything here runs in content workers and produces plain, transferable
 * objects. Feature-ID textures and property textures/attributes are not
 * supported yet (warnings).
 */
import type { FeatureTable, FeatureValue } from "./gltfTypes.ts";
import type { FeatureIdSetInfo } from "../scene/identity.ts";
import { Ellipsoid } from "../math/ellipsoid.ts";
import { eastNorthUpToFixedFrame } from "../math/transforms.ts";
import {
  ContentBudget,
  LIMITS,
  checkCount,
  checkFits,
} from "./contentLimits.ts";

/* eslint-disable @typescript-eslint/no-explicit-any -- glTF / 3D Tiles JSON is untyped here */
type Json = any;

/** "No feature" in a local feature-ID stream. */
export const NULL_FEATURE = 0xffffffff;

/** Which vertex attribute carries feature IDs for a primitive, if any. */
export interface FeatureIdSource {
  /** Attribute semantic, e.g. `_FEATURE_ID_0` or `_BATCHID`. */
  attribute: string;
  featureCount: number;
  /** Index into the asset's feature tables. */
  table?: number;
  nullFeatureId?: number;
  /** Its index among the primitive's feature-ID sets (0 for `_BATCHID`). */
  set: number;
}

/**
 * Every `EXT_mesh_features` feature-ID set of a primitive, as read (CS-815):
 * "A mesh primitive may specify multiple sets of feature IDs" (the
 * extension's README, read 2026-11-22 at
 * https://github.com/CesiumGS/glTF/tree/3d-tiles-next/extensions/2.0/Vendor/EXT_mesh_features).
 * A set with neither `attribute` nor `texture` is implicit: "the feature ID
 * value for each vertex is given implicitly, via the index of the vertex".
 * Only attribute sets are drawn yet; texture and implicit sets are reported
 * (CS-272 draws them). A b3dm's `_BATCHID` is one set, of kind "batch".
 */
export function featureIdSets(
  primitive: Json,
  batchLength: number | undefined,
): FeatureIdSetInfo[] {
  const sets: Json[] =
    primitive.extensions?.EXT_mesh_features?.featureIds ?? [];
  const out: FeatureIdSetInfo[] = sets.map((set, index) => ({
    index,
    // The draws add it to a counter the whole scene shares: a string or a
    // huge number there would break every later draw's IDs (CS-969).
    featureCount: checkCount(set.featureCount, LIMITS.features),
    kind:
      set.attribute !== undefined
        ? "attribute"
        : set.texture !== undefined
          ? "texture"
          : "implicit",
    ...(typeof set.label === "string" && { label: set.label }),
    ...(typeof set.propertyTable === "number" && {
      propertyTable: set.propertyTable,
    }),
  }));
  if (out.length === 0 && batchLength !== undefined) {
    for (const name of ["_BATCHID", "BATCHID"]) {
      if (primitive.attributes?.[name] !== undefined) {
        return [
          {
            index: 0,
            featureCount: batchLength,
            kind: "batch",
            label: name,
            propertyTable: 0,
          },
        ];
      }
    }
  }
  return out;
}

/**
 * Picks the primitive's feature-ID set: the first `EXT_mesh_features` entry
 * backed by a vertex attribute, else a legacy `_BATCHID` attribute (b3dm).
 * It is the identity set (`FeatureIdSource.set`): the extension says nothing
 * of which set identifies, so the first one drawn does (CS-832's design).
 */
export function featureIdSource(
  primitive: Json,
  batchLength: number | undefined,
  warnings: string[],
): FeatureIdSource | undefined {
  const sets: Json[] =
    primitive.extensions?.EXT_mesh_features?.featureIds ?? [];
  for (let index = 0; index < sets.length; index++) {
    const set = sets[index];
    if (set.attribute !== undefined) {
      return {
        attribute: `_FEATURE_ID_${set.attribute}`,
        featureCount: checkCount(set.featureCount, LIMITS.features),
        table: set.propertyTable,
        nullFeatureId: set.nullFeatureId,
        set: index,
      };
    }
  }
  if (sets.length > 0) {
    warnings.push(
      "EXT_mesh_features: feature-ID textures/implicit IDs not supported yet",
    );
  }
  for (const name of ["_BATCHID", "BATCHID"]) {
    if (
      primitive.attributes?.[name] !== undefined &&
      batchLength !== undefined
    ) {
      return { attribute: name, featureCount: batchLength, table: 0, set: 0 };
    }
  }
  return undefined;
}

/** Converts float attribute data to a local u32 feature-ID stream. */
export function toFeatureIds(
  data: Float32Array,
  nullFeatureId: number | undefined,
): Uint32Array {
  const out = new Uint32Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const id = Math.round(data[i]!);
    out[i] = id === nullFeatureId ? NULL_FEATURE : id;
  }
  return out;
}

const COMPONENT_BYTES: Record<string, number> = {
  INT8: 1,
  UINT8: 1,
  INT16: 2,
  UINT16: 2,
  INT32: 4,
  UINT32: 4,
  INT64: 8,
  UINT64: 8,
  FLOAT32: 4,
  FLOAT64: 8,
};

const TYPE_COMPONENTS: Record<string, number> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

function readComponent(
  data: DataView,
  at: number,
  componentType: string,
): number {
  switch (componentType) {
    case "INT8":
      return data.getInt8(at);
    case "UINT8":
      return data.getUint8(at);
    case "INT16":
      return data.getInt16(at, true);
    case "UINT16":
      return data.getUint16(at, true);
    case "INT32":
      return data.getInt32(at, true);
    case "UINT32":
      return data.getUint32(at, true);
    case "INT64":
      return Number(data.getBigInt64(at, true));
    case "UINT64":
      return Number(data.getBigUint64(at, true));
    case "FLOAT64":
      return data.getFloat64(at, true);
    default:
      return data.getFloat32(at, true);
  }
}

/**
 * Like `readComponent`, but `INT64` and `UINT64` come back as exact `bigint`s.
 * For property values only: offsets and enum values are small and stay numbers.
 */
function readExact(
  data: DataView,
  at: number,
  componentType: string,
): number | bigint {
  switch (componentType) {
    case "INT64":
      return data.getBigInt64(at, true);
    case "UINT64":
      return data.getBigUint64(at, true);
    default:
      return readComponent(data, at, componentType);
  }
}

function normalizedValue(value: number, componentType: string): number {
  // 3D Tiles Metadata, "Normalized Values" (read 2026-11-22): the 64-bit
  // divisors are 2^63 - 1 and 2^64 - 1, which round to 2^63 and 2^64 as
  // doubles.
  if (componentType === "INT64") {
    return Math.max(value / 2 ** 63, -1);
  }
  if (componentType === "UINT64") {
    return value / 2 ** 64;
  }
  const max: Record<string, number> = {
    INT8: 127,
    UINT8: 255,
    INT16: 32767,
    UINT16: 65535,
    INT32: 2147483647,
    UINT32: 4294967295,
  };
  const m = max[componentType];
  return m ? Math.max(value / m, -1) : value;
}

/**
 * Reads `EXT_structural_metadata` property tables into columns of plain
 * values. Supports scalars, vectors/matrices (as arrays), strings, booleans
 * and enums, with `offset`/`scale`/`normalized`; variable-length arrays are
 * skipped with a warning.
 */
export function readPropertyTables(
  json: Json,
  bufferView: (index: number) => Uint8Array,
  warnings: string[],
  budget: ContentBudget = new ContentBudget(),
): FeatureTable[] {
  const metadata = json.extensions?.EXT_structural_metadata;
  if (!metadata) {
    return [];
  }
  if (!metadata.schema) {
    warnings.push("EXT_structural_metadata: external schemas not supported");
    return [];
  }
  const schema = metadata.schema;
  return (metadata.propertyTables ?? []).map((table: Json) => {
    const cls = schema.classes?.[table.class] ?? { properties: {} };
    // Every column below has a slot per feature: the count is checked
    // first, and each column checked against its bytes and charged.
    const count = checkCount(table.count, LIMITS.features);
    const columns: Record<string, FeatureValue[]> = {};
    // Warnings name a property by its place in its class: its name is the
    // file's text.
    let k = -1;
    for (const [name, definition] of Object.entries<Json>(
      cls.properties ?? {},
    )) {
      k++;
      const property = table.properties?.[name];
      if (!property) {
        if (definition.default !== undefined) {
          budget.bytes(count * 8);
          columns[name] = new Array(count).fill(defaultValue(definition));
        }
        continue;
      }
      if (definition.array && definition.count === undefined) {
        warnings.push(
          `property ${k} of a property table's class: variable-length arrays not supported`,
        );
        continue;
      }
      const column = readColumn(
        definition,
        property,
        count,
        bufferView,
        schema.enums,
        budget,
      );
      if (column) {
        columns[name] = column;
      } else {
        warnings.push(
          `property ${k} of a property table's class: its type is not supported`,
        );
      }
    }
    // A class property's `semantic` "describes how this property should be
    // interpreted" (EXT_structural_metadata, schema/class.property.schema.json,
    // read 2026-11-22); `ID` is "The unique identifier for the entity" (the 3D
    // Metadata Semantic Reference, read 2026-11-22).
    const semantics: Record<string, string> = {};
    for (const [name, definition] of Object.entries<Json>(
      cls.properties ?? {},
    )) {
      if (typeof definition.semantic === "string" && columns[name]) {
        semantics[name] = definition.semantic;
      }
    }
    return {
      name: table.name,
      className: table.class,
      count,
      columns,
      ...(Object.keys(semantics).length > 0 && { semantics }),
    };
  });
}

/**
 * The property's `noData` as a bigint, for comparing with 64-bit values: once
 * per column, and none if it isn't an integer number or a decimal string of at
 * most 20 digits (the longest a 64-bit value has, sign aside).
 */
function noDataBigInt(noData: unknown): bigint | undefined {
  if (typeof noData === "number") {
    // JSON.parse has already rounded a number above 2^53, so it can match no
    // real value: larger values must come as decimal strings.
    return Number.isSafeInteger(noData) ? BigInt(noData) : undefined;
  }
  if (typeof noData === "string" && /^-?\d{1,20}$/.test(noData)) {
    return BigInt(noData);
  }
  return undefined;
}

/**
 * A class `default`: a bigint for a non-normalized INT64 or UINT64 (a decimal
 * string is parsed as `noData` is). A normalized default is already in its
 * final, floating-point form, so it passes through like any other default.
 *
 * 3D Tiles Metadata specification, "Property Values Structure", read
 * 2026-11-22 at
 * https://github.com/CesiumGS/3d-tiles/blob/main/specification/Metadata/README.adoc :
 * "For `noData` values and numeric values that are not `normalized`, the type
 * of the innermost elements of these arrays corresponds to the
 * `componentType`. For numeric values that are `normalized`, the innermost
 * elements are floating-point values."
 */
function defaultValue(definition: Json): FeatureValue {
  const componentType = definition.componentType;
  if (
    (componentType !== "INT64" && componentType !== "UINT64") ||
    definition.normalized
  ) {
    return definition.default;
  }
  // A JSON number above 2^53 already lost its exact value at JSON.parse.
  const one = (v: unknown): unknown => noDataBigInt(v) ?? v;
  const value = definition.default;
  return (Array.isArray(value) ? value.map(one) : one(value)) as FeatureValue;
}

function readColumn(
  definition: Json,
  property: Json,
  count: number,
  bufferView: (index: number) => Uint8Array,
  enums: Json,
  budget: ContentBudget,
): FeatureValue[] | undefined {
  const values = bufferView(property.values);
  const data = new DataView(
    values.buffer,
    values.byteOffset,
    values.byteLength,
  );
  const perFeature = definition.array
    ? checkCount(definition.count, LIMITS.arrayElements)
    : 1;
  // A slot per feature, and per element an item (a number, a string, an
  // array's entry), charged before the loops below fill them.
  budget.bytes(count * (8 + (perFeature > 1 ? 32 : 0) + perFeature * 16));
  const out: FeatureValue[] = new Array(count);

  if (definition.type === "STRING") {
    const offsets = bufferView(property.stringOffsets);
    const offsetType = property.stringOffsetType ?? "UINT32";
    const offsetView = new DataView(
      offsets.buffer,
      offsets.byteOffset,
      offsets.byteLength,
    );
    const size = COMPONENT_BYTES[offsetType];
    if (size === undefined) {
      return undefined;
    }
    checkFits(
      0,
      (count * perFeature + 1) * size,
      offsets.byteLength,
      "a string property's offsets",
    );
    const decoder = new TextDecoder();
    const strings: string[] = [];
    for (let i = 0; i < count * perFeature; i++) {
      const begin = readComponent(offsetView, i * size, offsetType);
      const end = readComponent(offsetView, (i + 1) * size, offsetType);
      // Offsets may overlap, so each string is charged by its own length.
      budget.bytes(2 * Math.max(0, end - begin));
      strings.push(decoder.decode(values.subarray(begin, end)));
    }
    for (let i = 0; i < count; i++) {
      out[i] = definition.array
        ? strings.slice(i * perFeature, (i + 1) * perFeature)
        : strings[i]!;
    }
    return out;
  }

  if (definition.type === "BOOLEAN") {
    checkFits(
      0,
      Math.ceil((count * perFeature) / 8),
      values.byteLength,
      "a boolean property",
    );
    for (let i = 0; i < count; i++) {
      const bits: boolean[] = [];
      for (let k = 0; k < perFeature; k++) {
        const bit = i * perFeature + k;
        bits.push(((values[bit >> 3]! >> (bit & 7)) & 1) === 1);
      }
      out[i] = definition.array ? bits : bits[0]!;
    }
    return out;
  }

  if (definition.type === "ENUM") {
    const e = enums?.[definition.enumType];
    const valueType = e?.valueType ?? "UINT16";
    // Keyed by the decimal text of the value, so a 64-bit enum is read exactly
    // (a value written as a JSON number above 2^53 lost its exactness at JSON.parse).
    const names = new Map<string, string>(
      (e?.values ?? []).map((v: Json) => [String(v.value), v.name]),
    );
    const size = COMPONENT_BYTES[valueType];
    if (size === undefined) {
      return undefined;
    }
    checkFits(
      0,
      count * perFeature * size,
      values.byteLength,
      "an enum property",
    );
    for (let i = 0; i < count; i++) {
      const items: string[] = [];
      for (let k = 0; k < perFeature; k++) {
        const value = readExact(data, (i * perFeature + k) * size, valueType);
        items.push(names.get(String(value)) ?? String(value));
      }
      out[i] = definition.array ? items : items[0]!;
    }
    return out;
  }

  const components = TYPE_COMPONENTS[definition.type];
  const componentType: string | undefined = definition.componentType;
  if (!components || !componentType) {
    return undefined;
  }
  const size = COMPONENT_BYTES[componentType];
  if (size === undefined) {
    return undefined;
  }
  checkFits(
    0,
    count * components * perFeature * size,
    values.byteLength,
    "a property",
  );
  const offset = property.offset ?? definition.offset;
  const scale = property.scale ?? definition.scale;
  // 3D Tiles Metadata, "Offset and Scale" (read 2026-11-22): offset and scale
  // are defined only for floating-point component types or `normalized`
  // integers. So a 64-bit integer that is not normalized is returned exactly,
  // as a bigint, and a declared offset or scale is ignored for it (the
  // specification leaves that case undefined). A normalized 64-bit value is
  // a double, by the specification's equations.
  const exact =
    (componentType === "INT64" || componentType === "UINT64") &&
    !definition.normalized;
  const transform = (value: number | bigint, c: number): number | bigint => {
    if (exact) {
      return value;
    }
    const number = Number(value);
    let v = definition.normalized
      ? normalizedValue(number, componentType)
      : number;
    const s = Array.isArray(scale) ? scale[c] : scale;
    const o = Array.isArray(offset) ? offset[c] : offset;
    if (s !== undefined) {
      v *= s;
    }
    if (o !== undefined) {
      v += o;
    }
    return v;
  };
  const noData = definition.noData;
  const noDataBig = noDataBigInt(noData);
  const width = components * perFeature;
  for (let i = 0; i < count; i++) {
    const items: Array<number | bigint> = [];
    for (let k = 0; k < width; k++) {
      items.push(
        transform(
          readExact(data, (i * width + k) * size, componentType),
          k % components,
        ),
      );
    }
    if (width === 1) {
      const raw = readExact(data, i * size, componentType);
      const missing =
        typeof raw === "bigint" ? raw === noDataBig : raw === noData;
      out[i] = noData !== undefined && missing ? null : items[0]!;
    } else {
      out[i] = items;
    }
  }
  return out;
}

export interface B3dm {
  /** The embedded GLB. */
  glb: Uint8Array;
  /** Feature table RTC_CENTER: a translation applied to the whole model. */
  rtcCenter?: [number, number, number];
  batchLength: number;
  /** The batch table as a feature table (empty columns without one). */
  batchTable: FeatureTable;
}

/** True for a Batched 3D Model tile (magic "b3dm"). */
export function isB3dm(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 28 &&
    bytes[0] === 0x62 &&
    bytes[1] === 0x33 &&
    bytes[2] === 0x64 &&
    bytes[3] === 0x6d
  );
}

/**
 * Splits a b3dm tile into its GLB, RTC center and batch table. Handles the
 * current 28-byte header and the two deprecated 3D Tiles 1.0 layouts.
 */
export function unwrapB3dm(
  bytes: Uint8Array,
  budget: ContentBudget = new ContentBudget(),
): B3dm {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byteLength = view.getUint32(8, true);
  let ftJsonLength = view.getUint32(12, true);
  let ftBinLength = view.getUint32(16, true);
  let btJsonLength = view.getUint32(20, true);
  let btBinLength = view.getUint32(24, true);
  let offset = 28;
  let legacyBatchLength: number | undefined;
  // The deprecated layouts are detected the way 1.x does: a length field
  // that would be ≥ 0x22000000 is really the start of the glTF ("glTF" magic).
  if (btJsonLength >= 570425344) {
    // [magic, version, byteLength, batchLength, batchTableByteLength]
    legacyBatchLength = ftJsonLength;
    btJsonLength = ftBinLength;
    ftJsonLength = ftBinLength = btBinLength = 0;
    offset = 20;
  } else if (btBinLength >= 570425344) {
    // [magic, version, byteLength, btJsonLength, btBinLength, batchLength]
    legacyBatchLength = btJsonLength;
    btJsonLength = ftJsonLength;
    btBinLength = ftBinLength;
    ftJsonLength = ftBinLength = 0;
    offset = 24;
  }
  const decoder = new TextDecoder();
  const parse = (length: number): Json =>
    length > 0
      ? JSON.parse(decoder.decode(bytes.subarray(offset, offset + length)))
      : {};
  const featureTable = parse(ftJsonLength);
  offset += ftJsonLength;
  const ftBinary = bytes.subarray(offset, offset + ftBinLength);
  offset += ftBinLength;
  const batchJson = parse(btJsonLength);
  offset += btJsonLength;
  const btBinary = bytes.subarray(offset, offset + btBinLength);
  offset += btBinLength;
  const glb = bytes.subarray(offset, byteLength);

  const batchLength = checkCount(
    legacyBatchLength ?? featureTable.BATCH_LENGTH ?? 0,
    LIMITS.features,
  );
  let rtcCenter: [number, number, number] | undefined;
  const rtc = featureTable.RTC_CENTER;
  if (Array.isArray(rtc)) {
    rtcCenter = [rtc[0], rtc[1], rtc[2]];
  } else if (rtc && typeof rtc.byteOffset === "number") {
    // Within the feature table's binary, not anywhere in the file.
    checkFits(rtc.byteOffset, 12, ftBinary.byteLength, "RTC_CENTER");
    const d = new DataView(
      ftBinary.buffer,
      ftBinary.byteOffset + rtc.byteOffset,
      12,
    );
    rtcCenter = [
      d.getFloat32(0, true),
      d.getFloat32(4, true),
      d.getFloat32(8, true),
    ];
  }

  return {
    glb,
    rtcCenter,
    batchLength,
    batchTable: readLegacyBatchTable(batchJson, btBinary, batchLength, budget),
  };
}

/** A legacy (b3dm, i3dm) batch table as a feature table. */
function readLegacyBatchTable(
  batchJson: Json,
  btBinary: Uint8Array,
  batchLength: number,
  budget: ContentBudget,
): FeatureTable {
  const columns: Record<string, FeatureValue[]> = {};
  const binary = new DataView(
    btBinary.buffer,
    btBinary.byteOffset,
    btBinary.byteLength,
  );
  for (const [name, property] of Object.entries<Json>(batchJson)) {
    if (name === "extensions" || name === "extras") {
      continue;
    }
    if (Array.isArray(property)) {
      columns[name] = property as FeatureValue[];
    } else if (property && typeof property.byteOffset === "number") {
      const components = TYPE_COMPONENTS[property.type] ?? 1;
      const componentType = LEGACY_COMPONENT_TYPES[property.componentType];
      if (!componentType) {
        continue;
      }
      const size = COMPONENT_BYTES[componentType]!;
      checkFits(
        property.byteOffset,
        batchLength * components * size,
        btBinary.byteLength,
        "a batch table property",
      );
      budget.bytes(batchLength * (8 + 32 + components * 16));
      const column: FeatureValue[] = [];
      for (let i = 0; i < batchLength; i++) {
        const items: number[] = [];
        for (let c = 0; c < components; c++) {
          items.push(
            readComponent(
              binary,
              property.byteOffset + (i * components + c) * size,
              componentType,
            ),
          );
        }
        column.push(components === 1 ? items[0]! : items);
      }
      columns[name] = column;
    }
  }
  const hierarchy = batchJson.extensions?.["3DTILES_batch_table_hierarchy"];
  if (hierarchy) {
    readBatchTableHierarchy(hierarchy, binary, batchLength, columns, budget);
  }
  return { name: "batch table", count: batchLength, columns };
}

/** An Instanced 3D Model tile (i3dm), unwrapped. */
export interface I3dm {
  /** The embedded GLB, or the URI of the glTF (relative to the tile). */
  glb?: Uint8Array;
  uri?: string;
  /**
   * Per instance, column-major 4×4: rotation and scale, and the position
   * relative to `origin` (tile space; glTF y-up is corrected after it).
   */
  matrices: Float64Array;
  /** RTC_CENTER, else the instances' center: keeps translations small. */
  origin: [number, number, number];
  /** BATCH_ID per instance (default: the instance index). */
  batchIds: Uint32Array;
  batchLength: number;
  batchTable: FeatureTable;
}

/** True for an Instanced 3D Model tile (magic "i3dm"). */
export function isI3dm(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 32 &&
    bytes[0] === 0x69 &&
    bytes[1] === 0x33 &&
    bytes[2] === 0x64 &&
    bytes[3] === 0x6d
  );
}

/**
 * Splits an i3dm tile into its glTF (embedded or by URI), per-instance
 * matrices and batch table, as 1.x's I3dmLoader reads it: positions (or
 * quantized positions) plus RTC_CENTER; orientation from NORMAL_UP and
 * NORMAL_RIGHT (columns right, up, right × up), their oct-encoded forms,
 * EAST_NORTH_UP at the position, or none; SCALE and SCALE_NON_UNIFORM.
 */
export function unwrapI3dm(
  bytes: Uint8Array,
  budget: ContentBudget = new ContentBudget(),
): I3dm {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byteLength = view.getUint32(8, true);
  const ftJsonLength = view.getUint32(12, true);
  const ftBinLength = view.getUint32(16, true);
  const btJsonLength = view.getUint32(20, true);
  const btBinLength = view.getUint32(24, true);
  const gltfFormat = view.getUint32(28, true);
  let offset = 32;
  const decoder = new TextDecoder();
  const parse = (length: number): Json =>
    length > 0
      ? JSON.parse(decoder.decode(bytes.subarray(offset, offset + length)))
      : {};
  const ft = parse(ftJsonLength);
  offset += ftJsonLength;
  const ftBinary = bytes.subarray(offset, offset + ftBinLength);
  offset += ftBinLength;
  const batchJson = parse(btJsonLength);
  offset += btJsonLength;
  const btBinary = bytes.subarray(offset, offset + btBinLength);
  offset += btBinLength;
  const gltf = bytes.subarray(offset, byteLength);

  const n = checkCount(ft.INSTANCES_LENGTH ?? 0, LIMITS.features);
  // The smallest position is 6 bytes (POSITION_QUANTIZED): a count the
  // feature table can't hold would size the arrays below from a bad header.
  checkFits(0, n * 6, ftBinary.byteLength, "i3dm INSTANCES_LENGTH");
  // The matrices and IDs below, and the loop's working arrays.
  budget.bytes(n * (16 * 8 + 4 + 256));
  const fb = new DataView(
    ftBinary.buffer,
    ftBinary.byteOffset,
    ftBinary.byteLength,
  );
  const SIZES: Record<string, number> = {
    BYTE: 1,
    UNSIGNED_BYTE: 1,
    SHORT: 2,
    UNSIGNED_SHORT: 2,
    INT: 4,
    UNSIGNED_INT: 4,
    FLOAT: 4,
    DOUBLE: 8,
  };
  const readOne = (at: number, type: string): number => {
    switch (type) {
      case "BYTE":
        return fb.getInt8(at);
      case "UNSIGNED_BYTE":
        return fb.getUint8(at);
      case "SHORT":
        return fb.getInt16(at, true);
      case "UNSIGNED_SHORT":
        return fb.getUint16(at, true);
      case "INT":
        return fb.getInt32(at, true);
      case "UNSIGNED_INT":
        return fb.getUint32(at, true);
      case "DOUBLE":
        return fb.getFloat64(at, true);
      default:
        return fb.getFloat32(at, true);
    }
  };
  /** A per-instance property: `components` values per instance. */
  const property = (
    name: string,
    components: number,
    defaultType: string,
  ): Float64Array | undefined => {
    const value = ft[name];
    if (!value || typeof value.byteOffset !== "number") {
      return undefined;
    }
    const type: string = value.componentType ?? defaultType;
    const size = SIZES[type] ?? 4;
    checkFits(
      value.byteOffset,
      n * components * size,
      ftBinary.byteLength,
      "an i3dm property",
    );
    budget.bytes(n * components * 8);
    const out = new Float64Array(n * components);
    for (let i = 0; i < out.length; i++) {
      out[i] = readOne(value.byteOffset + i * size, type);
    }
    return out;
  };
  /** A global property: an inline array or a binary reference. */
  const global = (name: string, components: number): number[] | undefined => {
    const value = ft[name];
    if (Array.isArray(value)) {
      return value as number[];
    }
    if (value && typeof value.byteOffset === "number") {
      checkFits(
        value.byteOffset,
        components * 4,
        ftBinary.byteLength,
        "an i3dm global",
      );
      return Array.from({ length: components }, (_, k) =>
        fb.getFloat32(value.byteOffset + k * 4, true),
      );
    }
    return undefined;
  };

  let positions = property("POSITION", 3, "FLOAT");
  if (!positions) {
    const quantized = property("POSITION_QUANTIZED", 3, "UNSIGNED_SHORT");
    const qOffset = global("QUANTIZED_VOLUME_OFFSET", 3);
    const qScale = global("QUANTIZED_VOLUME_SCALE", 3);
    if (!quantized || !qOffset || !qScale) {
      throw new Error("i3dm: no POSITION or POSITION_QUANTIZED");
    }
    budget.bytes(quantized.byteLength);
    positions = quantized.map(
      (q, i) => (q / 65535) * qScale[i % 3]! + qOffset[i % 3]!,
    );
  }
  const rtc = global("RTC_CENTER", 3);
  // Translations relative to RTC_CENTER, else to the instances' center.
  const origin: [number, number, number] = [0, 0, 0];
  if (rtc && (rtc[0] !== 0 || rtc[1] !== 0 || rtc[2] !== 0)) {
    origin[0] = rtc[0]!;
    origin[1] = rtc[1]!;
    origin[2] = rtc[2]!;
  } else if (n > 0) {
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        origin[k] = origin[k]! + positions[i * 3 + k]! / n;
      }
    }
  }
  const rtcOffset = rtc ?? [0, 0, 0];

  const up = property("NORMAL_UP", 3, "FLOAT");
  const right = property("NORMAL_RIGHT", 3, "FLOAT");
  const upOct = property("NORMAL_UP_OCT32P", 2, "UNSIGNED_SHORT");
  const rightOct = property("NORMAL_RIGHT_OCT32P", 2, "UNSIGNED_SHORT");
  const eastNorthUp = ft.EAST_NORTH_UP === true;
  const scale = property("SCALE", 1, "FLOAT");
  const scaleNonUniform = property("SCALE_NON_UNIFORM", 3, "FLOAT");
  const batch = property("BATCH_ID", 1, "UNSIGNED_SHORT");

  const matrices = new Float64Array(n * 16);
  const batchIds = new Uint32Array(n);
  const u = [0, 0, 1];
  const r = [1, 0, 0];
  const enu = new Float64Array(16);
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => positions[i * 3 + k]! + rtcOffset[k]!);
    let x = [1, 0, 0];
    let y = [0, 1, 0];
    let z = [0, 0, 1];
    if ((up && right) || (upOct && rightOct)) {
      if (up && right) {
        for (let k = 0; k < 3; k++) {
          u[k] = up[i * 3 + k]!;
          r[k] = right[i * 3 + k]!;
        }
      } else {
        octDecode(upOct![i * 2]!, upOct![i * 2 + 1]!, u);
        octDecode(rightOct![i * 2]!, rightOct![i * 2 + 1]!, r);
      }
      const f = [
        r[1]! * u[2]! - r[2]! * u[1]!,
        r[2]! * u[0]! - r[0]! * u[2]!,
        r[0]! * u[1]! - r[1]! * u[0]!,
      ];
      const length = Math.hypot(f[0]!, f[1]!, f[2]!) || 1;
      x = [...r];
      y = [...u];
      z = f.map((v) => v / length);
    } else if (eastNorthUp) {
      eastNorthUpToFixedFrame(Float64Array.from(p), Ellipsoid.WGS84, enu);
      x = [enu[0]!, enu[1]!, enu[2]!];
      y = [enu[4]!, enu[5]!, enu[6]!];
      z = [enu[8]!, enu[9]!, enu[10]!];
    }
    const s0 = scale?.[i] ?? 1;
    const sx = s0 * (scaleNonUniform?.[i * 3] ?? 1);
    const sy = s0 * (scaleNonUniform?.[i * 3 + 1] ?? 1);
    const sz = s0 * (scaleNonUniform?.[i * 3 + 2] ?? 1);
    const o = i * 16;
    for (let k = 0; k < 3; k++) {
      matrices[o + k] = x[k]! * sx;
      matrices[o + 4 + k] = y[k]! * sy;
      matrices[o + 8 + k] = z[k]! * sz;
      matrices[o + 12 + k] = p[k]! - origin[k]!;
    }
    matrices[o + 15] = 1;
    batchIds[i] = batch ? batch[i]! : i;
  }

  // The largest batch ID by a loop: spread into Math.max, 10^5 of them
  // overflow the stack.
  let highestId = -1;
  if (batch && ft.BATCH_LENGTH === undefined) {
    for (let i = 0; i < n; i++) {
      highestId = Math.max(highestId, batchIds[i]!);
    }
  }
  const batchLength = checkCount(
    ft.BATCH_LENGTH ?? (batch ? highestId + 1 : n),
    LIMITS.features,
  );
  return {
    ...(gltfFormat === 1
      ? { glb: gltf }
      : { uri: decoder.decode(gltf).replace(/[\s\0]+$/, "") }),
    matrices,
    origin,
    batchIds,
    batchLength,
    batchTable: readLegacyBatchTable(batchJson, btBinary, batchLength, budget),
  };
}

/** Oct-decodes a unit vector from two values in 0..65535 (1.x octDecodeInRange). */
function octDecode(xq: number, yq: number, out: number[]): void {
  let x = (xq / 65535) * 2 - 1;
  let y = (yq / 65535) * 2 - 1;
  const z = 1 - (Math.abs(x) + Math.abs(y));
  if (z < 0) {
    const ox = x;
    x = (1 - Math.abs(y)) * (ox >= 0 ? 1 : -1);
    y = (1 - Math.abs(ox)) * (y >= 0 ? 1 : -1);
  }
  const length = Math.hypot(x, y, z) || 1;
  out[0] = x / length;
  out[1] = y / length;
  out[2] = z / length;
}

/** A legacy batch-table value array: inline JSON or a binary reference. */
function legacyArray(
  value: Json,
  binary: DataView,
  count: number,
  defaultComponentType: string,
  budget: ContentBudget,
): FeatureValue[] | undefined {
  if (Array.isArray(value)) {
    return value as FeatureValue[];
  }
  if (!value || typeof value.byteOffset !== "number") {
    return undefined;
  }
  const componentType =
    LEGACY_COMPONENT_TYPES[value.componentType ?? defaultComponentType];
  if (!componentType) {
    return undefined;
  }
  const components = TYPE_COMPONENTS[value.type ?? "SCALAR"] ?? 1;
  const size = COMPONENT_BYTES[componentType]!;
  checkCount(count, LIMITS.features);
  checkFits(
    value.byteOffset,
    count * components * size,
    binary.byteLength,
    "a batch table hierarchy array",
  );
  budget.bytes(count * (8 + 32 + components * 16));
  const out: FeatureValue[] = [];
  for (let i = 0; i < count; i++) {
    const items: number[] = [];
    for (let c = 0; c < components; c++) {
      items.push(
        readComponent(
          binary,
          value.byteOffset + (i * components + c) * size,
          componentType,
        ),
      );
    }
    out.push(components === 1 ? items[0]! : items);
  }
  return out;
}

/**
 * `3DTILES_batch_table_hierarchy` (used by Cesium OSM Buildings): each
 * feature is an instance of a class with per-class property columns, and a
 * property missing on an instance is looked up through its parents, as 1.x
 * `BatchTableHierarchy.getProperty` does.
 */
function readBatchTableHierarchy(
  hierarchy: Json,
  binary: DataView,
  batchLength: number,
  columns: Record<string, FeatureValue[]>,
  budget: ContentBudget,
): void {
  const instances = checkCount(hierarchy.instancesLength ?? 0, LIMITS.features);
  const classIds = legacyArray(
    hierarchy.classIds,
    binary,
    instances,
    "UNSIGNED_SHORT",
    budget,
  ) as number[] | undefined;
  if (!classIds) {
    return;
  }
  const parentCounts = hierarchy.parentCounts
    ? (legacyArray(
        hierarchy.parentCounts,
        binary,
        instances,
        "UNSIGNED_SHORT",
        budget,
      ) as number[])
    : undefined;
  const parentIndexes: number[] = [];
  let parentIdsLength = instances;
  if (parentCounts) {
    parentIdsLength = 0;
    for (let i = 0; i < instances; i++) {
      parentIndexes.push(parentIdsLength);
      parentIdsLength += parentCounts[i]!;
    }
    checkCount(parentIdsLength, LIMITS.features);
  }
  const parentIds = hierarchy.parentIds
    ? (legacyArray(
        hierarchy.parentIds,
        binary,
        parentIdsLength,
        "UNSIGNED_SHORT",
        budget,
      ) as number[])
    : undefined;
  const classes: Array<{ properties: Record<string, FeatureValue[]> }> = (
    hierarchy.classes ?? []
  ).map((cls: Json) => {
    const properties: Record<string, FeatureValue[]> = {};
    for (const [name, value] of Object.entries<Json>(cls.instances ?? {})) {
      const column = legacyArray(value, binary, cls.length, "FLOAT", budget);
      if (column) {
        properties[name] = column;
      }
    }
    return { properties };
  });
  const classCounts = new Array<number>(classes.length).fill(0);
  const classIndexes = classIds.map((id) => classCounts[id]!++);

  // Each feature walks its chain of parents: batchLength times the chain's
  // length, which a file can make quadratic in its size, so every step and
  // every column is charged.
  for (let feature = 0; feature < batchLength; feature++) {
    const visited = new Set<number>();
    const stack = [feature];
    while (stack.length > 0) {
      const instance = stack.pop()!;
      if (visited.has(instance)) {
        continue;
      }
      budget.steps(4);
      visited.add(instance);
      const cls = classes[classIds[instance]!];
      if (cls) {
        for (const [name, column] of Object.entries(cls.properties)) {
          budget.steps(1);
          if (!columns[name]) {
            budget.bytes(batchLength * 8);
          }
          const target = (columns[name] ??= new Array<FeatureValue>(
            batchLength,
          ).fill(null));
          if (target[feature] === null || target[feature] === undefined) {
            target[feature] = column[classIndexes[instance]!] ?? null;
          }
        }
      }
      if (parentIds) {
        const count = parentCounts ? parentCounts[instance]! : 1;
        const base = parentCounts ? parentIndexes[instance]! : instance;
        budget.steps(count > 0 ? count : 0);
        for (let k = 0; k < count; k++) {
          const parent = parentIds[base + k]!;
          if (parent !== instance) {
            stack.push(parent);
          }
        }
      }
    }
  }
}

const LEGACY_COMPONENT_TYPES: Record<string, string> = {
  BYTE: "INT8",
  UNSIGNED_BYTE: "UINT8",
  SHORT: "INT16",
  UNSIGNED_SHORT: "UINT16",
  INT: "INT32",
  UNSIGNED_INT: "UINT32",
  FLOAT: "FLOAT32",
  DOUBLE: "FLOAT64",
};

/**
 * Columns that typically name a feature, in order of preference. `element`
 * is the iTwin element ID in iModel-derived tilesets.
 */
const NAME_COLUMNS = [
  "name",
  "Name",
  "NAME",
  "title",
  "id",
  "ID",
  "Id",
  "element",
];

/** A display name for feature `index` of `table`. */
export function featureName(
  table: FeatureTable,
  index: number,
): string | undefined {
  for (const column of NAME_COLUMNS) {
    const value = table.columns[column]?.[index];
    if (value !== undefined && value !== null) {
      return String(value);
    }
  }
  return undefined;
}

/** All properties of feature `index`. */
export function featureProperties(
  table: FeatureTable,
  index: number,
): Record<string, FeatureValue> {
  const out: Record<string, FeatureValue> = {};
  for (const [name, column] of Object.entries(table.columns)) {
    out[name] = column[index]!;
  }
  return out;
}
