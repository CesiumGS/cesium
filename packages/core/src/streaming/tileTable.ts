/**
 * The tile table (CS-1437): a tileset JSON's tree as cesium-runtime's 3D
 * Tiles decoder flattens it in a job (`cesium-runtime:tileset-decode`),
 * and the engine's tiles built from it. The table is plain data, one
 * transferred buffer of typed columns and a string table; its format is
 * cesium-runtime's `crates/tiles/README.md`, version 0.1. This file reads
 * it (checking every offset and row reference first: it came from a
 * worker, which read untrusted input) and builds tiles from it within a
 * budget, a run of rows at a time, so a large tree never stalls a tick.
 */
import type { ResourceRef } from "../io/requestPath.ts";
import * as m4 from "../math/mat4.ts";
import type { Mat4 } from "../math/mat4.ts";
import {
  type Refine,
  Tile,
  type TileHeader,
  type TileTree,
  type TilesetHeader,
  tileHeader,
  tilesetWarnings,
} from "./Tile.ts";

/** The table's first four bytes, `CRTT`, as a little-endian u32. */
export const TILE_TABLE_MAGIC = 0x54545243;
/** The major version this reader reads. */
export const TILE_TABLE_MAJOR = 0;
/** The minor version it was written against: a later minor only adds. */
export const TILE_TABLE_MINOR = 1;
const NONE = 0xffffffff;
const COLUMNS = 25;
const HEADER_BYTES = 64 + 8 * COLUMNS;
/**
 * The top-level extensions' text a table may carry: 1 MiB, the runtime's
 * `MAX_EXTENSIONS_BYTES`. The engine parses it on the page, so it is
 * bounded; a table that carries more is refused.
 */
export const MAX_EXTENSIONS_BYTES = 1 << 20;
/** Volume kinds, one bit each, in the order their numbers follow. */
const VOLUME_BOX = 1;
const VOLUME_REGION = 2;
const VOLUME_SPHERE = 4;
const REFINES: readonly (Refine | undefined)[] = [
  undefined,
  "ADD",
  "REPLACE",
  undefined,
];

/** A tile table, read and checked: its columns, as typed arrays over its buffer. */
export interface TileTable {
  /** How many tiles: rows `0 .. tiles`, the root first, breadth first. */
  readonly tiles: number;
  /** The tileset's geometric error; NaN when not given. */
  readonly geometricError: number;
  readonly header: TilesetHeader;
  readonly parent: Uint32Array;
  readonly firstChild: Uint32Array;
  readonly childCount: Uint32Array;
  readonly flags: Uint32Array;
  readonly tileGeometricError: Float64Array;
  readonly transform: Uint32Array;
  readonly volume: Uint32Array;
  readonly requestVolume: Uint32Array;
  readonly firstContent: Uint32Array;
  readonly contentCount: Uint32Array;
  readonly implicit: Uint32Array;
  readonly volumeKinds: Uint32Array;
  readonly volumeNumbers: Uint32Array;
  readonly contentUri: Uint32Array;
  readonly contentUriBytes: Uint32Array;
  readonly contentVolume: Uint32Array;
  readonly numbers: Float64Array;
  /** The string at (`offset`, `length`) in the strings column; undefined for `NONE`. */
  string(offset: number, length: number): string | undefined;
}

/** A tile table this reader can't read, or one that doesn't hold. */
export class TileTableError extends Error {
  constructor(message: string) {
    super(`tile table: ${message}`);
    this.name = "TileTableError";
  }
}

/** Reads and checks a tile table, or throws a `TileTableError`. */
export function readTileTable(buffer: ArrayBuffer): TileTable {
  const bad = (why: string) => new TileTableError(why);
  if (buffer.byteLength < HEADER_BYTES) {
    throw bad("shorter than its header");
  }
  const view = new DataView(buffer);
  const u32 = (at: number) => view.getUint32(at, true);
  if (u32(0) !== TILE_TABLE_MAGIC) {
    throw bad("not a tile table");
  }
  const major = view.getUint16(4, true);
  if (major !== TILE_TABLE_MAJOR) {
    throw bad(
      `version ${major}.x, and this engine reads ${TILE_TABLE_MAJOR}.x`,
    );
  }
  const headerBytes = u32(8);
  const total = u32(12);
  const columnCount = u32(28);
  if (
    total !== buffer.byteLength ||
    total % 8 !== 0 ||
    columnCount < COLUMNS ||
    headerBytes < 64 + 8 * columnCount ||
    headerBytes > total
  ) {
    throw bad("its header doesn't hold");
  }
  // Each column inside the table, aligned for its type.
  const sizes = Array.from({ length: COLUMNS }, (_, i) =>
    i === 0 ? 1 : i === 1 || i === 6 ? 8 : 4,
  );
  const places: Array<[number, number]> = [];
  for (let i = 0; i < COLUMNS; i++) {
    const offset = u32(64 + 8 * i);
    const count = u32(68 + 8 * i);
    if (
      offset < headerBytes ||
      offset % 8 !== 0 ||
      offset + count * sizes[i]! > total
    ) {
      throw bad("a column outside the table");
    }
    places.push([offset, count]);
  }
  const u32s = (i: number) =>
    new Uint32Array(buffer, places[i]![0], places[i]![1]);
  const f64s = (i: number) =>
    new Float64Array(buffer, places[i]![0], places[i]![1]);
  const strings = new Uint8Array(buffer, places[0]![0], places[0]![1]);
  const numbers = f64s(1);
  const [parent, firstChild, childCount, flags] = [2, 3, 4, 5].map(u32s) as [
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
  ];
  const tileGeometricError = f64s(6);
  const [
    transform,
    volume,
    requestVolume,
    firstContent,
    contentCount,
    implicit,
    volumeKinds,
    volumeNumbers,
    contentUri,
    contentUriBytes,
    contentVolume,
  ] = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map(u32s) as Uint32Array[] as [
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
    Uint32Array,
  ];
  const implicitCount = places[18]![1];
  const subtrees = u32s(21);
  const subtreesBytes = u32s(22);
  const required = u32s(23);
  const requiredBytes = u32s(24);

  const tiles = parent.length;
  const volumes = volumeKinds.length;
  const contents = contentUri.length;
  if (
    tiles === 0 ||
    [firstChild, childCount, flags, transform, volume, requestVolume]
      .concat([firstContent, contentCount, implicit])
      .some((c) => c.length !== tiles) ||
    tileGeometricError.length !== tiles ||
    volumeNumbers.length !== volumes ||
    contentUriBytes.length !== contents ||
    contentVolume.length !== contents ||
    [19, 20, 21, 22].some((i) => places[i]![1] !== implicitCount) ||
    requiredBytes.length !== required.length
  ) {
    throw bad("its columns' lengths disagree");
  }
  const stringOk = (offset: number, length: number) =>
    offset === NONE || offset + length <= strings.length;
  const within = (value: number, count: number) =>
    value === NONE || value < count;
  for (let row = 0; row < tiles; row++) {
    const p = parent[row]!;
    if (row === 0 ? p !== NONE : p >= row) {
      throw bad("a tile's parent isn't before it");
    }
    const first = firstChild[row]!;
    const n = childCount[row]!;
    if (
      (first === NONE) !== (n === 0) ||
      (first !== NONE && (first <= row || first + n > tiles))
    ) {
      throw bad("a tile's children are outside the table");
    }
    const c = firstContent[row]!;
    const cn = contentCount[row]!;
    if ((c === NONE) !== (cn === 0) || (c !== NONE && c + cn > contents)) {
      throw bad("a tile's contents are outside the table");
    }
    const t = transform[row]!;
    if (
      (t !== NONE && t + 16 > numbers.length) ||
      volume[row]! >= volumes ||
      !within(requestVolume[row]!, volumes) ||
      !within(implicit[row]!, implicitCount)
    ) {
      throw bad("a tile's reference is outside the table");
    }
  }
  // The child ranges are one partition of the rows after the root: their
  // counts sum to tiles − 1, and every row in a tile's range names that
  // tile as its parent. So each row is in exactly one range, its parent's,
  // and the check is linear in the tiles.
  let children = 0;
  for (let row = 0; row < tiles; row++) {
    children += childCount[row]!;
  }
  if (children !== tiles - 1) {
    throw bad("its tiles' child counts don't add up to its tiles");
  }
  for (let row = 0; row < tiles; row++) {
    const first = firstChild[row]!;
    if (first === NONE) {
      continue;
    }
    for (let c = first, end = first + childCount[row]!; c < end; c++) {
      if (parent[c] !== row) {
        throw bad("a tile isn't among its parent's children");
      }
    }
  }
  for (let row = 0; row < volumes; row++) {
    const kinds = volumeKinds[row]!;
    const need =
      (kinds & VOLUME_BOX ? 12 : 0) +
      (kinds & VOLUME_REGION ? 6 : 0) +
      (kinds & VOLUME_SPHERE ? 4 : 0);
    if (need === 0 || volumeNumbers[row]! + need > numbers.length) {
      throw bad("a volume's numbers are outside the table");
    }
  }
  for (let row = 0; row < contents; row++) {
    if (
      !stringOk(contentUri[row]!, contentUriBytes[row]!) ||
      !within(contentVolume[row]!, volumes)
    ) {
      throw bad("a content's reference is outside the table");
    }
  }
  for (let row = 0; row < implicitCount; row++) {
    if (!stringOk(subtrees[row]!, subtreesBytes[row]!)) {
      throw bad("a string is outside the table");
    }
  }
  for (let row = 0; row < required.length; row++) {
    if (
      required[row] === NONE ||
      !stringOk(required[row]!, requiredBytes[row]!)
    ) {
      throw bad("a string is outside the table");
    }
  }
  for (const at of [32, 40, 48]) {
    if (!stringOk(u32(at), u32(at + 4))) {
      throw bad("a string is outside the table");
    }
  }
  if (u32(48) !== NONE && u32(52) > MAX_EXTENSIONS_BYTES) {
    throw bad("its extensions are past MAX_EXTENSIONS_BYTES");
  }

  // Strings: all ASCII (the header's flag bit 0), they decode once and
  // each is a slice of the whole, whose byte offsets are its UTF-16 ones.
  const decoder = new TextDecoder();
  const ascii = (u32(24) & 1) === 1;
  let whole: string | undefined;
  const string = (offset: number, length: number): string | undefined => {
    if (offset === NONE) {
      return undefined;
    }
    if (ascii) {
      whole ??= decoder.decode(strings);
      return whole.substring(offset, offset + length);
    }
    return decoder.decode(strings.subarray(offset, offset + length));
  };
  const extensionsText = string(u32(48), u32(52));
  // The top-level extensions are the one piece the engine parses: their own
  // text, at most MAX_EXTENSIONS_BYTES, which the public
  // `Tileset3D.extensions` hands out as objects.
  let extensions: unknown;
  if (extensionsText !== undefined) {
    try {
      extensions = JSON.parse(extensionsText);
    } catch {
      throw bad("its extensions aren't JSON");
    }
  }
  const header: TilesetHeader = {
    gltfUpAxis: string(u32(40), u32(44)),
    extensions,
    extensionsRequired: Array.from(required, (o, i) =>
      string(o, requiredBytes[i]!),
    ) as string[],
    geometricError: view.getFloat64(16, true),
  };
  return {
    tiles,
    geometricError: header.geometricError,
    header,
    parent,
    firstChild,
    childCount,
    flags,
    tileGeometricError,
    transform,
    volume,
    requestVolume,
    firstContent,
    contentCount,
    implicit,
    volumeKinds,
    volumeNumbers,
    contentUri,
    contentUriBytes,
    contentVolume,
    numbers,
    string,
  };
}

/**
 * A volume's row as the tile reads JSON's: each kind it gives, as a view
 * of the table's numbers (no copy).
 */
function volumeOf(
  table: TileTable,
  row: number,
): { box?: Float64Array; region?: Float64Array; sphere?: Float64Array } {
  const kinds = table.volumeKinds[row]!;
  let at = table.volumeNumbers[row]!;
  const out: {
    box?: Float64Array;
    region?: Float64Array;
    sphere?: Float64Array;
  } = {};
  for (const [kind, key, n] of [
    [VOLUME_BOX, "box", 12],
    [VOLUME_REGION, "region", 6],
    [VOLUME_SPHERE, "sphere", 4],
  ] as const) {
    if (kinds & kind) {
      out[key] = table.numbers.subarray(at, at + n);
      at += n;
    }
  }
  return out;
}

/**
 * What `Tileset3D` keeps of its tileset JSON, from a table: the up axis,
 * the top-level extensions, and the root's bounding volume and transform
 * as plain arrays (`TilesetState.rootJson`, for the proj entry).
 */
export function tilesetJsonOf(table: TileTable): {
  asset: { gltfUpAxis?: string };
  extensions?: unknown;
  root: { boundingVolume: Record<string, number[]>; transform?: number[] };
} {
  const volume: Record<string, number[]> = {};
  for (const [key, values] of Object.entries(
    volumeOf(table, table.volume[0]!),
  )) {
    volume[key] = Array.from(values);
  }
  const t = table.transform[0]!;
  return {
    asset:
      table.header.gltfUpAxis === undefined
        ? {}
        : { gltfUpAxis: table.header.gltfUpAxis },
    ...(table.header.extensions === undefined
      ? {}
      : { extensions: table.header.extensions }),
    root: {
      boundingVolume: volume,
      ...(t === NONE
        ? {}
        : { transform: Array.from(table.numbers.subarray(t, t + 16)) }),
    },
  };
}

/**
 * Row `row`'s header, as the tile constructor reads it. `path` names the
 * tile in the tileset JSON's terms for an error.
 */
export function tableTileHeader(
  table: TileTable,
  row: number,
  withoutTransform = false,
): TileHeader {
  const t = table.transform[row]!;
  const request = table.requestVolume[row]!;
  const firstContent = table.firstContent[row]!;
  const geometricError = table.tileGeometricError[row]!;
  let contentUri: string | undefined;
  let contentVolume: TileHeader["contentVolume"];
  if (firstContent !== NONE) {
    contentUri = table.string(
      table.contentUri[firstContent]!,
      table.contentUriBytes[firstContent]!,
    );
    const v = table.contentVolume[firstContent]!;
    contentVolume = v === NONE ? undefined : volumeOf(table, v);
  }
  return tileHeader({
    transform:
      t === NONE || withoutTransform
        ? undefined
        : table.numbers.subarray(t, t + 16),
    refine: REFINES[table.flags[row]! & 3],
    geometricError: Number.isNaN(geometricError) ? undefined : geometricError,
    boundingVolume: volumeOf(table, table.volume[row]!),
    requestVolume: request === NONE ? undefined : volumeOf(table, request),
    contentUri,
    contentVolume,
    contentCount: table.contentCount[row]!,
    implicit: table.implicit[row] !== NONE,
    pendingChildren: table.childCount[row]!,
    path: () => tablePath(table, row),
  });
}

/** `root.children[i].children[j]…` for row `row`. */
function tablePath(table: TileTable, row: number): string {
  let path = "";
  for (let r = row; r !== 0; r = table.parent[r]!) {
    path = `.children[${r - table.firstChild[table.parent[r]!]!}]${path}`;
  }
  return `root${path}`;
}

/** Rows built between reads of the clock. */
const ROWS_PER_CHECK = 64;

/**
 * Builds a table's tiles a run of rows at a time (`step`), within a time
 * budget, as the engine's apply phase gives one. Parents come before their
 * children (the table is breadth first), so each row's parent is built
 * when it is. The tree is whole once `step` returns true: until then the
 * root hangs from no tile, and nothing walks it.
 */
export class TileTreeBuilder {
  private readonly built: Tile[];
  private next = 0;
  private root_: Tile | undefined;

  constructor(
    readonly table: TileTable,
    /** The tileset JSON's resource (or, for a test's tree, its address). */
    private readonly url: ResourceRef | string,
    /** The external tileset's tile, or undefined for a root tileset. */
    private readonly parent: Tile | undefined,
    private readonly tree: TileTree,
    private readonly rootTransform?: Mat4,
    private readonly ignoreRootTransform = false,
  ) {
    this.built = new Array<Tile>(table.tiles);
    tilesetWarnings(table.header, parent, tree);
  }

  /** The tree's root, once its first row is built. */
  get root(): Tile | undefined {
    return this.root_;
  }

  /** Whether every row is built. */
  get done(): boolean {
    return this.next === this.table.tiles;
  }

  /**
   * Builds rows until `budgetMs` is spent (at least a run of rows, so it
   * always progresses); true once every row is built. Throws what the
   * tile constructor throws (a region on a bodyless tileset).
   */
  step(budgetMs: number, now: () => number = () => performance.now()): boolean {
    const start = now();
    const table = this.table;
    while (this.next < table.tiles) {
      const end = Math.min(table.tiles, this.next + ROWS_PER_CHECK);
      for (let row = this.next; row < end; row++) {
        this.build(row);
      }
      this.next = end;
      if (now() - start >= budgetMs) {
        break;
      }
    }
    if (this.done) {
      if (Number.isNaN(table.geometricError)) {
        this.tree.warnings.add(
          "tileset has no top-level geometricError: the root is never skipped (as in 1.x)",
        );
      }
      return true;
    }
    return false;
  }

  private build(row: number): void {
    if (row === 0) {
      const parent = this.parent;
      this.root_ = new Tile(
        parent,
        tableTileHeader(
          this.table,
          0,
          this.ignoreRootTransform && parent === undefined,
        ),
        this.url,
        parent ? parent.transform : (this.rootTransform ?? m4.mat4()),
        parent ? parent.refine : "REPLACE",
        this.tree,
      );
      this.built[0] = this.root_;
      return;
    }
    const parent = this.built[this.table.parent[row]!]!;
    const tile = new Tile(
      parent,
      tableTileHeader(this.table, row),
      parent.base,
      parent.transform,
      parent.refine,
      this.tree,
    );
    parent.children.push(tile);
    this.built[row] = tile;
  }
}
