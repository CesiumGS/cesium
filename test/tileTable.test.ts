// The tile table (CS-1437): the same tilesets decoded through the old path
// (the page's JSON.parse and the tile constructor's recursion,
// `treeFromJson`) and the new one (cesium-runtime's 3D Tiles decoder, the
// engine's table reader and its builder, `TileTreeBuilder`) give the same
// tiles, field for field: every tileset JSON among the test fixtures, hand-
// written ones for each field and option, and a large seeded tree. Then
// the reader's checks on a table that doesn't hold, and the builder's
// budget.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { Ellipsoid } from "../packages/core/src/math/ellipsoid.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";
import {
  type Tile,
  type TileTree,
  tileHeaderKey,
  treeFromJson,
} from "../packages/core/src/streaming/Tile.ts";
import {
  MAX_EXTENSIONS_BYTES,
  TileTableError,
  TileTreeBuilder,
  readTileTable,
  tilesetJsonOf,
} from "../packages/core/src/streaming/tileTable.ts";
import { decodeTilesetInProcess, loadRuntime } from "./runtimeTilesets.ts";

beforeAll(loadRuntime);

const ROOT = join(import.meta.dirname, "..");
const BASE = "https://tiles.test/set/tileset.json";

interface Options {
  readonly rootTransform?: m4.Mat4;
  readonly ignoreRootTransform?: boolean;
  readonly parent?: () => Tile;
  readonly tree?: () => Partial<TileTree>;
}

function newTree(options: Options): TileTree {
  return { warnings: new Set<string>(), ...options.tree?.() } as TileTree;
}

/** The old path: the page parses, the tile constructor recurses. */
function oldPath(text: string, options: Options = {}) {
  const tree = newTree(options);
  const { root, geometricError } = treeFromJson(
    JSON.parse(text),
    BASE,
    options.parent?.(),
    tree,
    options.rootTransform,
    options.ignoreRootTransform,
  );
  return { root, geometricError, warnings: [...tree.warnings] };
}

/** The new path: the runtime flattens, the engine builds from the table. */
function newPath(text: string, options: Options = {}) {
  const tree = newTree(options);
  const table = readTileTable(
    decodeTilesetInProcess(new TextEncoder().encode(text)),
  );
  const builder = new TileTreeBuilder(
    table,
    BASE,
    options.parent?.(),
    tree,
    options.rootTransform,
    options.ignoreRootTransform,
  );
  while (!builder.step(Infinity)) {
    // A whole tree in one step without a budget.
  }
  return {
    root: builder.root!,
    geometricError: table.geometricError,
    warnings: [...tree.warnings],
    table,
  };
}

/** Every field a tile carries from its JSON, in a form `toEqual` compares. */
function fields(tile: Tile) {
  return {
    depth: tile.depth,
    refine: tile.refine,
    geometricError: tile.geometricError,
    transform: Array.from(tile.transform),
    volume: tile.ownVolume,
    contentVolume: tile.ownContentVolume,
    requestVolume: tile.requestVolume,
    contentUrl: tile.contentUrl,
    external: tile.external,
    state: tile.state,
    hasContent: tile.hasContent,
    headerKey: tile.headerKey,
    base: tile.base.address,
    children: tile.children.length,
    childrenWithinParent: tile.childrenWithinParent,
    childrenPartition: tile.childrenPartition,
  };
}

/** Walks both trees together; the first tile that differs fails, by its path. */
function expectSameTiles(a: Tile, b: Tile, path = "root"): number {
  expect(fields(b), path).toEqual(fields(a));
  let n = 1;
  a.children.forEach((child, i) => {
    n += expectSameTiles(child, b.children[i]!, `${path}.children[${i}]`);
  });
  return n;
}

function expectSame(text: string, options: Options = {}): number {
  const before = oldPath(text, options);
  const after = newPath(text, options);
  expect(after.geometricError).toEqual(before.geometricError);
  expect(after.warnings).toEqual(before.warnings);
  return expectSameTiles(before.root, after.root);
}

/** Every tileset JSON among the fixtures (a JSON object with a root tile). */
function fixtureTilesets(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.name.endsWith(".json")) {
        const text = readFileSync(path, "utf8");
        try {
          const json = JSON.parse(text);
          if (json?.root?.boundingVolume) {
            out.push(path);
          }
        } catch {
          // Not JSON: not a tileset.
        }
      }
    }
  };
  walk(join(ROOT, "test", "fixtures"));
  return out.sort();
}

const BOX = [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10];

/** A tileset with every field the engine reads, in each of its forms. */
const EVERY_FIELD = {
  asset: { version: "1.1", gltfUpAxis: "z" },
  geometricError: 1000,
  extensionsRequired: ["3DTILES_content_gltf", "EXT_not_read"],
  extensions: { EXT_other: { a: [1, 2, { b: "c" }] } },
  root: {
    boundingVolume: {
      region: [-1.3197, 0.6988, -1.3196, 0.6989, -10.5, 1234.25],
    },
    geometricError: 500,
    refine: "add",
    transform: [
      0.96, 0.28, 0, 0, -0.18, 0.62, 0.76, 0, 0.21, -0.73, 0.65, 0, 1215012.8,
      -4736313.0, 4081608.4, 1,
    ],
    content: {
      uri: "root.b3dm?v=2",
      boundingVolume: { sphere: [0, 0, 0, 120.5] },
    },
    children: [
      {
        boundingVolume: { box: BOX },
        geometricError: 100,
        viewerRequestVolume: { sphere: [1, 2, 3, 400] },
        transform: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 5, 6, 7, 1],
        children: [
          {
            boundingVolume: { box: BOX.map((v) => v / 2) },
            geometricError: 0,
            content: { url: "deep.glb" },
          },
          {
            boundingVolume: { sphere: [1, 1, 1, 3] },
            refine: "replace",
            content: { uri: "../other/external.json" },
          },
        ],
      },
      {
        boundingVolume: { box: BOX, sphere: [0, 0, 0, 20] },
        refine: "REPLACE",
        geometricError: 50,
        contents: [{ uri: "a.glb" }, { uri: "b.glb" }],
      },
      {
        boundingVolume: { box: BOX },
        refine: "Sideways",
        geometricError: 25,
        extensions: {
          "3DTILES_multiple_contents": {
            content: [{ uri: "m1.glb" }, { uri: "m2.glb" }],
          },
        },
      },
      {
        boundingVolume: { box: BOX },
        geometricError: 5,
        implicitTiling: {
          subdivisionScheme: "QUADTREE",
          subtreeLevels: 3,
          availableLevels: 6,
          subtrees: { uri: "s/{level}/{x}/{y}.subtree" },
        },
        content: { uri: "c/{level}/{x}/{y}.glb" },
      },
      {
        boundingVolume: { box: BOX },
        content: { uri: "https://elsewhere.test/abs.glb" },
        extensions: { "3DTILES_implicit_tiling": {} },
      },
      {
        boundingVolume: { box: BOX },
        content: { uri: "" },
        children: [],
      },
    ],
  },
};

/** A seeded quadtree, `levels` deep, with numbers of every magnitude. */
function seededTree(levels: number, seed: number): unknown {
  let state = seed;
  const random = () => {
    // xorshift32: the same tree on every run.
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  const number = () => {
    const kind = Math.floor(random() * 4);
    const x = random() - 0.5;
    return kind === 0
      ? x * 1e7
      : kind === 1
        ? x * 1e-9
        : kind === 2
          ? Math.round(x * 1000)
          : x;
  };
  let count = 0;
  const tile = (level: number): object => {
    count++;
    const out: Record<string, unknown> = {
      boundingVolume:
        count % 3 === 0
          ? { sphere: [number(), number(), number(), 1 + random()] }
          : { box: Array.from({ length: 12 }, number) },
      geometricError: 2 ** (levels - level) + random(),
    };
    if (count % 7 === 0) {
      out.refine = count % 2 ? "ADD" : "REPLACE";
    }
    if (count % 5 === 0) {
      out.transform = [
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        number(),
        number(),
        number(),
        1,
      ];
    }
    if (count % 2 === 0) {
      out.content = { uri: `t/${level}/${count}.glb` };
    }
    if (level < levels) {
      out.children = [0, 1, 2, 3].map(() => tile(level + 1));
    }
    return out;
  };
  return { asset: { version: "1.0" }, geometricError: 4096, root: tile(0) };
}

describe("the same tiles through the old path and the tile table", () => {
  it("for every tileset JSON among the test fixtures", () => {
    const files = fixtureTilesets();
    expect(files.length).toBeGreaterThan(20);
    let tiles = 0;
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      try {
        tiles += expectSame(text);
      } catch (error) {
        throw new Error(
          `${relative(ROOT, file)}: ${(error as Error).message}`,
          { cause: error },
        );
      }
    }
    expect(tiles).toBeGreaterThan(files.length);
  });

  it("for a tileset with every field the engine reads, in each form", () => {
    expect(expectSame(JSON.stringify(EVERY_FIELD))).toBe(9);
  });

  it("placed by a model matrix, without the root's transform, and under an external tileset's tile", () => {
    const text = JSON.stringify(EVERY_FIELD);
    const matrix = m4.mat4();
    matrix[12] = 1000;
    matrix[0] = 3;
    expectSame(text, { rootTransform: matrix });
    expectSame(text, { rootTransform: matrix, ignoreRootTransform: true });
    // An external tileset: the root under a tile, with its transform and
    // refinement, and its body declaration checked against the parent's.
    const parentJson = JSON.stringify({
      root: {
        boundingVolume: { box: BOX },
        refine: "ADD",
        transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 9, 9, 9, 1],
        content: { uri: "ext.json" },
      },
    });
    const parent = () => oldPath(parentJson).root;
    const moon = JSON.stringify({
      ...EVERY_FIELD,
      extensions: { "3DTILES_ellipsoid": { body: "MOON" } },
    });
    expectSame(moon, { parent });
    expectSame(text, { parent, ignoreRootTransform: true });
  });

  it("on another body's ellipsoid, and refusing a region where there is no body", () => {
    const text = JSON.stringify(EVERY_FIELD);
    expectSame(text, {
      tree: () => ({ ellipsoid: Ellipsoid.MOON ?? Ellipsoid.WGS84 }),
    });
    const bodyless = { tree: () => ({ bodyless: true }) };
    expect(() => oldPath(text, bodyless)).toThrow("root.boundingVolume.region");
    expect(() => newPath(text, bodyless)).toThrow("root.boundingVolume.region");
    // A region deeper in: the same path in the message.
    const deep = JSON.stringify({
      root: {
        boundingVolume: { box: BOX },
        children: [
          { boundingVolume: { box: BOX } },
          {
            boundingVolume: { box: BOX },
            children: [{ boundingVolume: { region: [0, 0, 1, 1, 0, 1] } }],
          },
        ],
      },
    });
    const message = (f: () => unknown) => {
      try {
        f();
      } catch (error) {
        return (error as Error).message;
      }
      return "";
    };
    expect(message(() => newPath(deep, bodyless))).toBe(
      message(() => oldPath(deep, bodyless)),
    );
    expect(message(() => newPath(deep, bodyless))).toContain(
      "root.children[1].children[0].boundingVolume.region",
    );
  });

  it("without a top-level geometric error, and with null where a field could be", () => {
    expectSame(
      JSON.stringify({
        root: {
          boundingVolume: { sphere: [0, 0, 0, 1] },
          refine: null,
          transform: null,
          content: { uri: "a.glb", boundingVolume: null },
          viewerRequestVolume: null,
          children: [{ boundingVolume: { sphere: [0, 0, 0, 1] } }],
        },
      }),
    );
  });

  it("for numbers written with more digits than a double holds, or past its range", () => {
    // Text no JSON.stringify writes: both paths round each to the nearest
    // double the same way.
    const text = `{"geometricError": 1e2, "root": {
      "boundingVolume": {"box": [6378137.123456789012345678, -0.0, 1E-7, 2.2250738585072011e-308,
        1.7976931348623157e308, 0.1000000000000000055511151231257827, 9007199254740993, 1e-400,
        3.14159265358979323846264338327950288, -1e5, 0.30000000000000004, 123456789.98765432]},
      "geometricError": 1.00000000000000011102230246251565404,
      "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 1.5e3,-2.25E+2,7e0,1]}}`;
    expectSame(text);
  });

  it("for strings with escapes and characters past ASCII", () => {
    const text = JSON.stringify({
      asset: { gltfUpAxis: "W" },
      root: {
        boundingVolume: { sphere: [0, 0, 0, 1] },
        content: { uri: 't/café 漢字/😀 a\\b"c\n.glb' },
        children: [
          {
            boundingVolume: { sphere: [0, 0, 0, 1] },
            content: { uri: "plain.glb" },
          },
        ],
      },
    });
    expectSame(text);
    expect(newPath(text).root.contentUrl).toContain(encodeURI("café 漢字/😀"));
  });

  it("for a large seeded tree (5,461 tiles)", () => {
    const text = JSON.stringify(seededTree(6, 0x1437));
    expect(expectSame(text)).toBe(5461);
  });

  it("the same headerKey both ways, canonical: kinds in a fixed order, their first numbers, nothing else", () => {
    // The table carries a kind's numbers and nothing else; the key takes
    // the same canonical form from JSON as written (and from 1.x's tile
    // headers in parity runs), so out-of-order kinds, longer arrays, a null
    // kind and an extension's members all key alike.
    const sphere = [0, 0, 0, 1];
    for (const [boundingVolume, key] of [
      [{ box: [...BOX, 99] }, { box: BOX }],
      [{ sphere, box: null }, { sphere }],
      [
        { sphere, region: [0, 0, 1, 1, 0, 9], box: BOX },
        { box: BOX, region: [0, 0, 1, 1, 0, 9], sphere },
      ],
      [
        { extensions: { EXT_x: { cylinder: [1, 2] } }, sphere: [...sphere, 7] },
        { sphere },
      ],
    ] as const) {
      const text = JSON.stringify({ root: { boundingVolume } });
      const before = oldPath(text).root;
      const after = newPath(text).root;
      expect(fields(after)).toEqual(fields(before));
      expect(after.headerKey).toBe(`${JSON.stringify(key)}|undefined`);
      expect(tileHeaderKey({ boundingVolume } as never)).toBe(after.headerKey);
    }
  });

  it("refusing the same tilesets the old path refused", () => {
    for (const json of [
      { root: { geometricError: 1 } },
      { root: { boundingVolume: {} } },
      {
        root: {
          boundingVolume: { box: BOX },
          children: [{ boundingVolume: { cylinder: [1] } }],
        },
      },
    ]) {
      const text = JSON.stringify(json);
      expect(() => oldPath(text)).toThrow(
        "tile has no supported bounding volume",
      );
      expect(() => newPath(text)).toThrow(
        "cesium-runtime:tileset-decode: tile has no supported bounding volume",
      );
    }
    expect(() => oldPath("{")).toThrow(SyntaxError);
    expect(() => newPath("{")).toThrow("tileset JSON: ends early");
  });

  it("keeps what Tileset3D reads of the tileset: the up axis, the extensions, the root's volume and transform", () => {
    const { table } = newPath(JSON.stringify(EVERY_FIELD));
    expect(tilesetJsonOf(table)).toEqual({
      asset: { gltfUpAxis: "z" },
      extensions: EVERY_FIELD.extensions,
      root: {
        boundingVolume: EVERY_FIELD.root.boundingVolume,
        transform: EVERY_FIELD.root.transform,
      },
    });
    expect(table.header.extensionsRequired).toEqual(
      EVERY_FIELD.extensionsRequired,
    );
  });
});

describe("the builder", () => {
  it("builds a run of rows a step within its budget, parents first, and is whole only at the end", () => {
    const text = JSON.stringify(seededTree(4, 7)); // 341 tiles
    const table = readTileTable(
      decodeTilesetInProcess(new TextEncoder().encode(text)),
    );
    expect(table.tiles).toBe(341);
    const clock = { now: 0 };
    const tick = () => (clock.now += 1);
    const builder = new TileTreeBuilder(table, BASE, undefined, {
      warnings: new Set(),
    });
    let steps = 0;
    // Every clock read moves 1 ms: each step spends its 0.5 ms on one run.
    while (!builder.step(0.5, tick)) {
      steps++;
      expect(builder.done).toBe(false);
    }
    expect(steps + 1).toBe(Math.ceil(341 / 64));
    expectSameTiles(oldPath(text).root, builder.root!);
  });
});

describe("the table reader", () => {
  const good = () =>
    decodeTilesetInProcess(
      new TextEncoder().encode(JSON.stringify(EVERY_FIELD)),
    );
  const column = (buffer: ArrayBuffer, i: number) => {
    const view = new DataView(buffer);
    return [view.getUint32(64 + 8 * i, true), view.getUint32(68 + 8 * i, true)];
  };
  const set = (buffer: ArrayBuffer, at: number, value: number) => {
    new DataView(buffer).setUint32(at, value, true);
    return buffer;
  };

  it("reads what the runtime writes", () => {
    const table = readTileTable(good());
    expect(table.tiles).toBe(9);
    expect(table.parent[0]).toBe(0xffffffff);
  });

  it("refuses a table that isn't one, of another major version, or cut short", () => {
    expect(() => readTileTable(set(good(), 0, 0x58585858))).toThrow(
      TileTableError,
    );
    expect(() => readTileTable(set(good(), 4, 1))).toThrow(
      "version 1.x, and this engine reads 0.x",
    );
    expect(() => readTileTable(good().slice(0, 200))).toThrow(TileTableError);
    const cut = good();
    expect(() => readTileTable(cut.slice(0, cut.byteLength - 8))).toThrow(
      "its header doesn't hold",
    );
  });

  it("refuses a column outside the table, and a reference outside its column", () => {
    for (let i = 0; i < 25; i++) {
      const buffer = good();
      const [, count] = column(buffer, i);
      if (count! > 0) {
        expect(() =>
          readTileTable(set(buffer, 64 + 8 * i, buffer.byteLength)),
        ).toThrow(TileTableError);
      }
    }
    // A child that names a parent after it; a tile whose children run
    // past the table; a volume past the volumes; a content's URI past the
    // strings.
    const rows = (buffer: ArrayBuffer, i: number) => column(buffer, i)[0]!;
    let buffer = good();
    expect(() => readTileTable(set(buffer, rows(buffer, 2) + 4, 5))).toThrow(
      "a tile's parent isn't before it",
    );
    buffer = good();
    expect(() => readTileTable(set(buffer, rows(buffer, 4), 99))).toThrow(
      "a tile's children are outside the table",
    );
    buffer = good();
    expect(() => readTileTable(set(buffer, rows(buffer, 8), 99))).toThrow(
      "a tile's reference is outside the table",
    );
    buffer = good();
    expect(() => readTileTable(set(buffer, rows(buffer, 16), 1 << 20))).toThrow(
      "a content's reference is outside the table",
    );
  });

  it("refuses child ranges that aren't one partition of the rows after the root", () => {
    const rows = (buffer: ArrayBuffer, i: number) => column(buffer, i)[0]!;
    const table = readTileTable(good());
    // The last tile with children, and a leaf before its children (a
    // range must start after the tile that claims it).
    const parentRow = table.childCount.findLastIndex((n) => n > 0);
    const leaf = table.childCount.findIndex(
      (n, row) => n === 0 && row < table.firstChild[parentRow]!,
    );
    expect(leaf).toBeGreaterThan(0);
    const first = table.firstChild[parentRow]!;
    const n = table.childCount[parentRow]!;
    // A leaf claims the same children: each child is still in its parent's
    // range, but the counts no longer add up.
    const buffer = good();
    set(buffer, rows(buffer, 3) + 4 * leaf, first);
    set(buffer, rows(buffer, 4) + 4 * leaf, n);
    expect(() => readTileTable(buffer)).toThrow(
      "its tiles' child counts don't add up to its tiles",
    );
    // The leaf takes them from their parent: the counts add up, but the
    // children name another parent.
    set(buffer, rows(buffer, 3) + 4 * parentRow, 0xffffffff);
    set(buffer, rows(buffer, 4) + 4 * parentRow, 0);
    expect(() => readTileTable(buffer)).toThrow(
      "a tile isn't among its parent's children",
    );
  });

  it("refuses extensions that aren't JSON, or past MAX_EXTENSIONS_BYTES, as a TileTableError", () => {
    const view = (b: ArrayBuffer) => new DataView(b);
    let buffer = good();
    const at = view(buffer).getUint32(48, true);
    expect(at).not.toBe(0xffffffff);
    const strings = column(buffer, 0)[0]!;
    new Uint8Array(buffer)[strings + at] = "!".charCodeAt(0);
    expect(() => readTileTable(buffer)).toThrow(
      new TileTableError("its extensions aren't JSON"),
    );
    // A strings column long enough for the length to stay inside it: a
    // content URI of 2 MiB after small extensions.
    buffer = decodeTilesetInProcess(
      new TextEncoder().encode(
        JSON.stringify({
          extensions: { EXT_x: {} },
          root: {
            boundingVolume: { sphere: [0, 0, 0, 1] },
            content: { uri: "x".repeat(2 << 20) },
          },
        }),
      ),
    );
    expect(readTileTable(buffer).header.extensions).toEqual({ EXT_x: {} });
    set(buffer, 52, MAX_EXTENSIONS_BYTES + 1);
    expect(() => readTileTable(buffer)).toThrow(
      "its extensions are past MAX_EXTENSIONS_BYTES",
    );
  });

  it("refuses or reads a mutated table, and builds what it reads: never another error", () => {
    // Deterministic: a seeded generator over the runtime's own table. Each
    // round changes a few bytes or u32s; a table the reader takes must
    // build whole.
    const original = good();
    let state = 0x1437;
    const next = (n: number) => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      return state % n;
    };
    const words = [
      0,
      1,
      2,
      8,
      264,
      original.byteLength,
      0x7fffffff,
      0xffffffff,
    ];
    const outcomes = { read: 0, refused: 0 };
    for (let round = 0; round < 3000; round++) {
      const bytes = new Uint8Array(original.slice(0));
      for (let m = 0; m < 1 + next(3); m++) {
        const at = next(bytes.length);
        if (next(2) === 0) {
          bytes[at] = next(256);
        } else {
          new DataView(bytes.buffer).setUint32(
            Math.min(at & ~3, bytes.length - 4),
            words[next(words.length)]!,
            true,
          );
        }
      }
      let table;
      try {
        table = readTileTable(bytes.buffer);
      } catch (error) {
        expect(error).toBeInstanceOf(TileTableError);
        outcomes.refused++;
        continue;
      }
      outcomes.read++;
      const builder = new TileTreeBuilder(
        table,
        "https://x.test/t.json",
        undefined,
        {
          warnings: new Set<string>(),
        },
      );
      try {
        let done = false;
        while (!done) {
          done = builder.step(Infinity);
        }
      } catch (error) {
        // What the tile constructor refuses of the values themselves (a
        // region where there is no body, a volume it can't use), never a
        // read outside the table.
        expect(error).not.toBeInstanceOf(RangeError);
        expect(error).not.toBeInstanceOf(TypeError);
      }
    }
    expect(outcomes.read).toBeGreaterThan(100);
    expect(outcomes.refused).toBeGreaterThan(100);
  });
});
