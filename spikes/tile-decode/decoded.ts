// CS-1794: the decoded tile (CS-1787) as each of the three ways hands it to
// a viewer, and the first way: reading the reader's tile in place, as
// typed-array views over the WebAssembly module's memory, with no copy.
//
// The directory's layout is the reader's (reader/src/lib.rs, `Tile::directory`).

/** glTF primitive modes the tiles use. */
export const MODE_POINTS = 0;
export const MODE_LINES = 1;
export const MODE_TRIANGLES = 4;

/** A property column: float64 values (NaN: none), or strings. */
export type DecodedColumn =
  | { name: string; kind: "f64"; values: Float64Array }
  | {
      name: string;
      kind: "string";
      /** UTF-8 with UINT32 offsets, read in place (decoded only on request). */
      offsets?: Uint32Array;
      bytes?: Uint8Array;
      /** Or JavaScript strings, as a TypeScript decoder or 2.0's parse builds them. */
      strings?: string[];
    };

export interface DecodedLayer {
  name: string;
  featureCount: number;
  columns: DecodedColumn[];
}

export interface DecodedPrimitive {
  mode: number;
  layer: number;
  /** xyz per vertex, relative to the origin. */
  positions: Float32Array;
  /** Segments (mode 1) or triangles (mode 4); empty for points. */
  indices: Uint32Array;
  /** Per vertex, into its layer's table. */
  featureIds: Uint32Array;
}

export interface DecodedTile {
  origin: [number, number, number];
  layers: DecodedLayer[];
  primitives: DecodedPrimitive[];
}

/** Where a tile in the MVT set sits: z/x/y. */
export interface TileAddress {
  z: number;
  x: number;
  y: number;
}

interface ReaderExports {
  memory: WebAssembly.Memory;
  spike_alloc(bytes: number): number;
  spike_free(ptr: number, bytes: number): void;
  spike_decode_mvt(
    ptr: number,
    len: number,
    z: number,
    x: number,
    y: number,
  ): number;
  spike_decode_geojson(ptr: number, len: number): number;
  spike_tile_directory(tile: number): number;
  spike_tile_directory_words(tile: number): number;
  spike_tile_write_glb(tile: number): number;
  spike_tile_glb(tile: number): number;
  spike_tile_drop(tile: number): void;
  spike_error(): number;
  spike_error_bytes(): number;
}

/** The reader's module, instantiated. */
export class Reader {
  readonly exports: ReaderExports;

  private constructor(exports: ReaderExports) {
    this.exports = exports;
  }

  /** A new instance, with memory of its own, from the module or its bytes. */
  static async load(
    source: BufferSource | WebAssembly.Module,
  ): Promise<Reader> {
    const instance =
      source instanceof WebAssembly.Module
        ? await WebAssembly.instantiate(source, {})
        : (await WebAssembly.instantiate(source, {})).instance;
    return new Reader(instance.exports as unknown as ReaderExports);
  }

  /** The module's memory's size, bytes (it only grows). */
  get memoryBytes(): number {
    return this.exports.memory.buffer.byteLength;
  }

  /**
   * Copies `input` into the module and decodes it: a live tile handle.
   * `at` is the tile's address for an MVT tile, none for GeoJSON.
   */
  decode(input: Uint8Array, at?: TileAddress): number {
    const e = this.exports;
    const ptr = e.spike_alloc(input.byteLength);
    if (ptr === 0) {
      throw new Error("the reader has no memory for the input");
    }
    new Uint8Array(e.memory.buffer, ptr, input.byteLength).set(input);
    const tile = at
      ? e.spike_decode_mvt(ptr, input.byteLength, at.z, at.x, at.y)
      : e.spike_decode_geojson(ptr, input.byteLength);
    e.spike_free(ptr, input.byteLength);
    if (tile === 0) {
      const message = new TextDecoder().decode(
        new Uint8Array(e.memory.buffer, e.spike_error(), e.spike_error_bytes()),
      );
      throw new Error(`the reader refused the input: ${message}`);
    }
    return tile;
  }

  /**
   * The tile read in place: views over the module's memory. They are valid
   * until the tile is dropped or the memory grows (a grown memory detaches
   * the views' buffer).
   */
  view(tile: number): DecodedTile {
    const e = this.exports;
    const buffer = e.memory.buffer;
    const words = e.spike_tile_directory_words(tile);
    const d = new Uint32Array(buffer, e.spike_tile_directory(tile), words);
    const text = new TextDecoder();
    const name = (ptr: number, bytes: number) =>
      text.decode(new Uint8Array(buffer, ptr, bytes));
    if (d[0] !== 1) {
      throw new Error(`directory version ${d[0]}, expected 1`);
    }
    const layerCount = d[1]!;
    const primitiveCount = d[2]!;
    const o = new Float64Array(buffer, d[3]!, 3);
    let w = 4;
    const layers: DecodedLayer[] = [];
    for (let l = 0; l < layerCount; l++) {
      const layerName = name(d[w]!, d[w + 1]!);
      const featureCount = d[w + 2]!;
      const columnCount = d[w + 3]!;
      w += 4;
      const columns: DecodedColumn[] = [];
      for (let k = 0; k < columnCount; k++) {
        const columnName = name(d[w]!, d[w + 1]!);
        const kind = d[w + 2]!;
        if (kind === 0) {
          columns.push({
            name: columnName,
            kind: "f64",
            values: new Float64Array(buffer, d[w + 3]!, featureCount),
          });
        } else {
          columns.push({
            name: columnName,
            kind: "string",
            offsets: new Uint32Array(buffer, d[w + 3]!, featureCount + 1),
            bytes: new Uint8Array(buffer, d[w + 4]!, d[w + 5]!),
          });
        }
        w += 6;
      }
      layers.push({ name: layerName, featureCount, columns });
    }
    const primitives: DecodedPrimitive[] = [];
    for (let p = 0; p < primitiveCount; p++) {
      const vertexCount = d[w + 2]!;
      primitives.push({
        mode: d[w]!,
        layer: d[w + 1]!,
        positions: new Float32Array(buffer, d[w + 3]!, vertexCount * 3),
        indices: new Uint32Array(buffer, d[w + 5]!, d[w + 4]!),
        featureIds: new Uint32Array(buffer, d[w + 6]!, vertexCount),
      });
      w += 7;
    }
    return { origin: [o[0]!, o[1]!, o[2]!], layers, primitives };
  }

  /** Packs the tile as a glb, copied out of the module. */
  glb(tile: number): Uint8Array {
    const e = this.exports;
    const length = e.spike_tile_write_glb(tile);
    return new Uint8Array(
      e.memory.buffer,
      e.spike_tile_glb(tile),
      length,
    ).slice();
  }

  drop(tile: number): void {
    this.exports.spike_tile_drop(tile);
  }
}

/** A string column's value for one feature, whichever way built it. */
export function stringAt(
  column: Extract<DecodedColumn, { kind: "string" }>,
  feature: number,
  text: TextDecoder = new TextDecoder(),
): string {
  if (column.strings) {
    return column.strings[feature] ?? "";
  }
  const offsets = column.offsets!;
  return text.decode(
    column.bytes!.subarray(offsets[feature]!, offsets[feature + 1]!),
  );
}
