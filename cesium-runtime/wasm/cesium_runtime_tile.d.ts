/** The payload's first four bytes, "CRDT", as a little-endian u32. */
export declare const DECODED_TILE_MAGIC: number;
/** The decoded tile's format version this reader knows; another major is refused. */
export declare const DECODED_TILE_VERSION: {
  readonly major: number;
  readonly minor: number;
};

/** A component type: the decoded tile's own names, each with its typed array. */
export type ComponentType =
  "I8" | "U8" | "I16" | "U16" | "I32" | "U32" | "I64" | "U64" | "F32" | "F64";

/** A typed array over the payload's buffer: no copy. */
export type ComponentArray =
  | Int8Array
  | Uint8Array
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | BigInt64Array
  | BigUint64Array
  | Float32Array
  | Float64Array;

/** An accessor: `count` elements of `components` each, in place. */
export interface DecodedAccessor {
  readonly componentType: ComponentType;
  /** 1, 2, 3, 4, 9 or 16. */
  readonly components: number;
  readonly count: number;
  readonly data: ComponentArray;
}

/** A feature ID set (EXT_mesh_features). */
export interface DecodedFeatureIdSet {
  readonly featureCount: number;
  /** Per vertex; undefined: the vertex's index is its feature ID. */
  readonly attribute?: DecodedAccessor;
  /** The index of the property table the IDs name. */
  readonly propertyTable?: number;
  readonly nullFeatureId?: number;
  readonly label?: string;
}

/** A primitive: glTF's mode, attributes by semantic, indices and feature IDs. */
export interface DecodedPrimitive {
  readonly mode:
    | "POINTS"
    | "LINES"
    | "LINE_LOOP"
    | "LINE_STRIP"
    | "TRIANGLES"
    | "TRIANGLE_STRIP"
    | "TRIANGLE_FAN";
  /** The index type's largest value restarts the strip or loop. */
  readonly primitiveRestart: boolean;
  readonly indices?: DecodedAccessor;
  /**
   * By semantic: `POSITION` (F32, three components, EPSG:4978 meters from the
   * tile's origin), `_FEATURE_ID_n`, and `_SOURCE_POSITION` (F64, three
   * components, in the tile's source CRS) where the source has one. An object
   * with no prototype, so any semantic name is a plain key.
   */
  readonly attributes: Readonly<Record<string, DecodedAccessor>>;
  readonly featureIds: readonly DecodedFeatureIdSet[];
}

export interface DecodedMesh {
  readonly name: string;
  readonly primitives: readonly DecodedPrimitive[];
}

/** A property table's column (EXT_structural_metadata), in place. */
export interface DecodedProperty {
  readonly name: string;
  readonly type: "SCALAR" | "BOOLEAN" | "STRING";
  /** A SCALAR's component type. */
  readonly componentType?: ComponentType;
  /** SCALAR: one per row. BOOLEAN: one bit per row. STRING: UTF-8 bytes. */
  readonly values: ComponentArray;
  /** A STRING's `count + 1` offsets into `values`. */
  readonly stringOffsets?: Uint32Array;
  /** One bit per row, set where the row has a value; undefined: every row has one. */
  readonly validity?: Uint8Array;
}

export interface DecodedPropertyTable {
  readonly name: string;
  readonly count: number;
  readonly properties: readonly DecodedProperty[];
  /**
   * Each row's ID in its source (an MVT feature's `id`), one per row, in a
   * slot of the table's own (format 0.2), so a property of any name is just
   * a property. Not EXT_mesh_features' feature IDs, which number the rows.
   * Undefined when the source gave none.
   */
  readonly sourceIds?: BigUint64Array;
  /** One bit per row, set where the row has a source ID; undefined: every row has one, or none does. */
  readonly sourceIdValidity?: Uint8Array;
}

/** A decoded tile, read in place: every array is a view over the buffer given. */
export interface DecodedTile {
  readonly version: { readonly major: number; readonly minor: number };
  /** The payload's length in bytes. */
  readonly byteLength: number;
  /** EPSG:4978 meters; every POSITION is a float32 offset from it. */
  readonly origin: Float64Array;
  /** The EPSG code of the `_SOURCE_POSITION` attributes, if any. */
  readonly sourceCrs?: number;
  readonly accessors: readonly DecodedAccessor[];
  readonly meshes: readonly DecodedMesh[];
  readonly propertyTables: readonly DecodedPropertyTable[];
}

/**
 * Reads the decoded tile at `byteOffset` of `buffer` in place, checking its
 * structure first; a payload that fails a check is refused with a
 * RangeError. Views over a WebAssembly module's memory are detached when
 * the memory grows: read again from the same address after each call into
 * the module, and never after the result is released.
 */
export declare function readDecodedTile(
  buffer: ArrayBufferLike,
  byteOffset?: number,
  byteLength?: number,
): DecodedTile;

/** Whether row `row` of `property` has a value. */
export declare function hasValue(
  property: Pick<DecodedProperty, "validity">,
  row: number,
): boolean;

/** Row `row` of a BOOLEAN property. */
export declare function booleanAt(
  property: Pick<DecodedProperty, "values">,
  row: number,
): boolean;

/** Row `row` of a STRING property, decoded: a copy. */
export declare function stringAt(
  property: Pick<DecodedProperty, "values" | "stringOffsets">,
  row: number,
): string;
