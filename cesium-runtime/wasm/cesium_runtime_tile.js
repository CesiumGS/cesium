// The decoded tile, read in place (CS-1795): cesium-runtime's one tile
// output for every source and every viewer (CS-1787), a glTF-shaped tile in
// one buffer. `readDecodedTile` returns typed arrays that are views over the
// buffer it is given, so nothing is copied: over the WebAssembly module's
// memory, at the address a decode job's result names, or over the
// ArrayBuffer a worker transferred after copying the payload out. The
// format's text is cesium-runtime/crates/decoded-tile/README.md.
//
// Every offset, size, alignment and reference is checked before a view is
// made, and a payload that fails a check is refused with a RangeError that
// names what failed, never the content. Element values (each index below its
// vertex count, each feature ID below its set's count) were checked by the
// runtime when it built the tile; this reads structure.
//
// Lifetime: views over a WebAssembly module's memory are detached when the
// memory grows, which any call into the module that allocates may do. Read
// the tile again from the same address after each such call, and read
// nothing through it after its result is released.
//
// The module imports nothing, so a bundler can ship it as a file of its own.

/** The payload's first four bytes, "CRDT", as a little-endian u32. */
export const DECODED_TILE_MAGIC = 0x54445243;
/** The format version this reader knows; another major is refused. */
export const DECODED_TILE_VERSION = { major: 0, minor: 2 };

const HEADER_BYTES = 144;
const NONE = 0xffffffff;
const STRINGS = 0;
const ACCESSORS = 1;
const MESHES = 2;
const PRIMITIVES = 3;
const ATTRIBUTES = 4;
const FEATURE_ID_SETS = 5;
const PROPERTY_TABLES = 6;
const PROPERTIES = 7;
const TABLES = 8;
/**
 * Each table's record size in 0.1, the shortest this reader takes; 0.2's
 * property table is 28 bytes, and a newer minor may make any longer. A word
 * past a record's size reads as NONE.
 */
const MIN_STRIDES = [1, 16, 16, 28, 12, 24, 20, 24];
/** Entries in one table, and elements in one accessor (the runtime's limits). */
const MAX_TABLE_ENTRIES = 1 << 16;
const MAX_ACCESSOR_COUNT = 1 << 28;

/** The component types, by number: name and typed array. */
const COMPONENT_TYPES = [
  undefined,
  ["I8", Int8Array],
  ["U8", Uint8Array],
  ["I16", Int16Array],
  ["U16", Uint16Array],
  ["I32", Int32Array],
  ["U32", Uint32Array],
  ["I64", BigInt64Array],
  ["U64", BigUint64Array],
  ["F32", Float32Array],
  ["F64", Float64Array],
];
const MODES = [
  "POINTS",
  "LINES",
  "LINE_LOOP",
  "LINE_STRIP",
  "TRIANGLES",
  "TRIANGLE_STRIP",
  "TRIANGLE_FAN",
];
const PROPERTY_TYPES = [undefined, "SCALAR", "BOOLEAN", "STRING"];

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const utf8 = new TextDecoder("utf-8", { fatal: true });

function refuse(what) {
  return new RangeError(`cesium-runtime: a decoded tile ${what}`);
}

/**
 * Reads the decoded tile at `byteOffset` of `buffer`, in place.
 * @param {ArrayBufferLike} buffer the module's memory buffer, or a payload copied out
 * @param {number} [byteOffset] where the payload starts: a multiple of 8
 * @param {number} [byteLength] the bytes it may span
 * @returns {import("./cesium_runtime_tile.js").DecodedTile}
 */
export function readDecodedTile(
  buffer,
  byteOffset = 0,
  byteLength = buffer.byteLength - byteOffset,
) {
  if (!LITTLE_ENDIAN) {
    throw refuse("can't be read on a big-endian platform");
  }
  if (
    !Number.isInteger(byteOffset) ||
    !Number.isInteger(byteLength) ||
    byteOffset < 0 ||
    byteLength < 0 ||
    byteOffset + byteLength > buffer.byteLength
  ) {
    throw refuse("is outside its buffer");
  }
  if (byteOffset % 8 !== 0) {
    throw refuse("doesn't start on a multiple of 8");
  }
  if (byteLength < HEADER_BYTES) {
    throw refuse("is shorter than its header");
  }
  const view = new DataView(buffer, byteOffset, byteLength);
  const u32 = (at) => view.getUint32(at, true);
  if (u32(0) !== DECODED_TILE_MAGIC) {
    throw refuse("doesn't start with its magic");
  }
  const major = view.getUint16(4, true);
  const minor = view.getUint16(6, true);
  if (major !== DECODED_TILE_VERSION.major) {
    throw refuse(`is version ${major}.${minor}; this reader reads 0.x`);
  }
  const header = u32(8);
  const total = u32(12);
  if (
    header < HEADER_BYTES ||
    header > total ||
    total > byteLength ||
    total % 8 !== 0
  ) {
    throw refuse("has a header or a length that doesn't hold");
  }
  const origin = new Float64Array(buffer, byteOffset + 16, 3);
  if (!origin.every(Number.isFinite)) {
    throw refuse("has an origin that isn't finite");
  }
  const sourceCrs = u32(40);

  const tables = [];
  for (let t = 0; t < TABLES; t++) {
    const d = 48 + 12 * t;
    const offset = u32(d);
    const count = u32(d + 4);
    const stride = u32(d + 8);
    if (
      stride < MIN_STRIDES[t] ||
      (t !== STRINGS && (count > MAX_TABLE_ENTRIES || offset % 4 !== 0)) ||
      offset < header ||
      offset + count * stride > total
    ) {
      throw refuse(`has table ${t} outside its bounds`);
    }
    tables.push({ offset, count, stride });
  }
  const word = (t, i, k) =>
    4 * k + 4 > tables[t].stride
      ? NONE
      : u32(tables[t].offset + i * tables[t].stride + 4 * k);
  const strings = tables[STRINGS];
  const name = (offset, length) => {
    if (offset + length > strings.count) {
      throw refuse("has a name outside its strings");
    }
    try {
      return utf8.decode(
        new Uint8Array(buffer, byteOffset + strings.offset + offset, length),
      );
    } catch {
      throw refuse("has a name that isn't UTF-8");
    }
  };
  const optionalName = (offset, length) =>
    length === 0 ? undefined : name(offset, length);

  const accessors = [];
  for (let i = 0; i < tables[ACCESSORS].count; i++) {
    const offset = word(ACCESSORS, i, 0);
    const count = word(ACCESSORS, i, 1);
    const type = COMPONENT_TYPES[word(ACCESSORS, i, 2)];
    const components = word(ACCESSORS, i, 3);
    if (
      type === undefined ||
      ![1, 2, 3, 4, 9, 16].includes(components) ||
      count > MAX_ACCESSOR_COUNT ||
      offset % 8 !== 0 ||
      offset < HEADER_BYTES ||
      offset + count * components * type[1].BYTES_PER_ELEMENT > total
    ) {
      throw refuse(`has accessor ${i} outside its bounds`);
    }
    accessors.push({
      componentType: type[0],
      components,
      count,
      data: new type[1](buffer, byteOffset + offset, count * components),
    });
  }
  const accessor = (i) => {
    if (i >= accessors.length) {
      throw refuse("names an accessor it doesn't have");
    }
    return accessors[i];
  };
  const optional = (i) => (i === NONE ? undefined : accessor(i));
  const range = (first, count, t) => {
    if (first + count > tables[t].count) {
      throw refuse(`names entries of table ${t} it doesn't have`);
    }
  };

  const meshes = [];
  for (let m = 0; m < tables[MESHES].count; m++) {
    const first = word(MESHES, m, 2);
    const count = word(MESHES, m, 3);
    range(first, count, PRIMITIVES);
    const primitives = [];
    for (let p = first; p < first + count; p++) {
      const mode = MODES[word(PRIMITIVES, p, 0)];
      if (mode === undefined) {
        throw refuse("has a primitive of a mode glTF doesn't have");
      }
      // No prototype, so a semantic named `__proto__` is a key like any other.
      const attributes = Object.create(null);
      const firstAttribute = word(PRIMITIVES, p, 3);
      const attributeCount = word(PRIMITIVES, p, 4);
      range(firstAttribute, attributeCount, ATTRIBUTES);
      for (let a = firstAttribute; a < firstAttribute + attributeCount; a++) {
        const semantic = name(word(ATTRIBUTES, a, 0), word(ATTRIBUTES, a, 1));
        if (Object.hasOwn(attributes, semantic)) {
          throw refuse("names one semantic twice in a primitive");
        }
        attributes[semantic] = accessor(word(ATTRIBUTES, a, 2));
      }
      const featureIds = [];
      const firstSet = word(PRIMITIVES, p, 5);
      const setCount = word(PRIMITIVES, p, 6);
      range(firstSet, setCount, FEATURE_ID_SETS);
      for (let f = firstSet; f < firstSet + setCount; f++) {
        const propertyTable = word(FEATURE_ID_SETS, f, 2);
        if (
          propertyTable !== NONE &&
          propertyTable >= tables[PROPERTY_TABLES].count
        ) {
          throw refuse("names a property table it doesn't have");
        }
        const nullFeatureId = word(FEATURE_ID_SETS, f, 3);
        featureIds.push({
          featureCount: word(FEATURE_ID_SETS, f, 0),
          attribute: optional(word(FEATURE_ID_SETS, f, 1)),
          propertyTable: propertyTable === NONE ? undefined : propertyTable,
          nullFeatureId: nullFeatureId === NONE ? undefined : nullFeatureId,
          label: optionalName(
            word(FEATURE_ID_SETS, f, 4),
            word(FEATURE_ID_SETS, f, 5),
          ),
        });
      }
      primitives.push({
        mode,
        primitiveRestart: (word(PRIMITIVES, p, 1) & 1) !== 0,
        indices: optional(word(PRIMITIVES, p, 2)),
        attributes,
        featureIds,
      });
    }
    meshes.push({
      name: name(word(MESHES, m, 0), word(MESHES, m, 1)),
      primitives,
    });
  }

  const propertyTables = [];
  for (let t = 0; t < tables[PROPERTY_TABLES].count; t++) {
    const count = word(PROPERTY_TABLES, t, 2);
    const first = word(PROPERTY_TABLES, t, 3);
    const propertyCount = word(PROPERTY_TABLES, t, 4);
    range(first, propertyCount, PROPERTIES);
    const bitmap = Math.ceil(count / 8);
    const properties = [];
    for (let q = first; q < first + propertyCount; q++) {
      const type = PROPERTY_TYPES[word(PROPERTIES, q, 2)];
      const values = accessor(word(PROPERTIES, q, 3));
      const offsets = optional(word(PROPERTIES, q, 4));
      const validity = optional(word(PROPERTIES, q, 5));
      const fits =
        type === "SCALAR"
          ? values.components === 1 && values.count === count && !offsets
          : type === "BOOLEAN"
            ? values.componentType === "U8" &&
              values.count === bitmap &&
              !offsets
            : type === "STRING" &&
              values.componentType === "U8" &&
              offsets?.componentType === "U32" &&
              offsets.components === 1 &&
              offsets.count === count + 1;
      if (
        !fits ||
        (validity &&
          (validity.componentType !== "U8" || validity.count !== bitmap))
      ) {
        throw refuse("has a property whose columns don't fit its rows");
      }
      properties.push({
        name: name(word(PROPERTIES, q, 0), word(PROPERTIES, q, 1)),
        type,
        componentType: type === "SCALAR" ? values.componentType : undefined,
        values: values.data,
        stringOffsets: offsets?.data,
        validity: validity?.data,
      });
    }
    // 0.2: the source IDs, U64 one per row, and their validity.
    const sourceIds = optional(word(PROPERTY_TABLES, t, 5));
    const sourceIdValidity = optional(word(PROPERTY_TABLES, t, 6));
    if (
      (!sourceIds && sourceIdValidity) ||
      (sourceIds &&
        (sourceIds.componentType !== "U64" ||
          sourceIds.components !== 1 ||
          sourceIds.count !== count)) ||
      (sourceIdValidity &&
        (sourceIdValidity.componentType !== "U8" ||
          sourceIdValidity.count !== bitmap))
    ) {
      throw refuse("has source IDs that don't fit their table's rows");
    }
    propertyTables.push({
      name: name(word(PROPERTY_TABLES, t, 0), word(PROPERTY_TABLES, t, 1)),
      count,
      properties,
      sourceIds: sourceIds?.data,
      sourceIdValidity: sourceIdValidity?.data,
    });
  }

  return {
    version: { major, minor },
    byteLength: total,
    origin,
    sourceCrs: sourceCrs === 0 ? undefined : sourceCrs,
    accessors,
    meshes,
    propertyTables,
  };
}

/**
 * Whether row `row` of `property` has a value.
 * @param {{ validity?: Uint8Array }} property
 * @param {number} row
 */
export function hasValue(property, row) {
  return (
    !property.validity || (property.validity[row >> 3] & (1 << (row & 7))) !== 0
  );
}

/**
 * Row `row` of a BOOLEAN property.
 * @param {{ values: Uint8Array }} property
 * @param {number} row
 */
export function booleanAt(property, row) {
  return (property.values[row >> 3] & (1 << (row & 7))) !== 0;
}

/**
 * Row `row` of a STRING property, decoded (a copy: the one this reader makes).
 * @param {{ values: Uint8Array, stringOffsets?: Uint32Array }} property
 * @param {number} row
 */
export function stringAt(property, row) {
  const offsets = property.stringOffsets;
  const start = offsets[row];
  const end = offsets[row + 1];
  if (!(start <= end && end <= property.values.length)) {
    throw refuse("has string offsets out of order");
  }
  try {
    return utf8.decode(property.values.subarray(start, end));
  } catch {
    throw refuse("has text that isn't UTF-8");
  }
}
