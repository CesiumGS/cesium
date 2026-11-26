// Content workers bound what a file states (CS-969,
// packages/core/src/io/contentLimits.ts): small hostile files, a few
// kilobytes that claim huge sizes, counts or graphs, are each refused by
// the limit's name before anything is sized from them, or read in bounded
// work. Each case here was shown failing with its check removed.
import { describe, expect, it, vi } from "vitest";

// The decoders' wasm modules don't load in Node; every refusal here comes
// before a decoder would run.
vi.mock("../packages/core/src/io/decoders.ts", () => ({
  decodeDraco: async () => {
    throw new Error("no Draco");
  },
  transcodeKtx2: async () => {
    throw new Error("no KTX2");
  },
}));
import {
  ContentBudget,
  ContentLimitError,
  MAX_BREPS,
  MAX_CONTENT_WORK,
  MAX_FEATURES,
  MAX_GLTF_DEPTH,
  MAX_GLTF_NODES,
  MAX_IMAGE_DIMENSION,
  checkCount,
  checkKtx2,
  imageSize,
  LIMITS,
} from "../packages/core/src/io/contentLimits.ts";
import { parseGltf } from "../packages/core/src/io/gltfParse.ts";
import {
  readPropertyTables,
  unwrapB3dm,
  unwrapI3dm,
} from "../packages/core/src/io/features.ts";
import { decodeQuantizedMesh } from "../packages/core/src/globe/quantizedMesh.ts";

/* eslint-disable @typescript-eslint/no-explicit-any -- hand-built glTF JSON */
type Json = any;

/** A GLB of `json` and an optional BIN chunk. */
function glb(json: Json, bin?: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(text.byteLength / 4) * 4;
  const binLength = bin ? Math.ceil(bin.byteLength / 4) * 4 : 0;
  const total = 12 + 8 + jsonLength + (bin ? 8 + binLength : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(text, 20);
  if (bin) {
    const at = 20 + jsonLength;
    view.setUint32(at, binLength, true);
    view.setUint32(at + 4, 0x004e4942, true);
    out.set(bin, at + 8);
  }
  return out;
}

/** Parses bytes as content, served by a fake fetch. */
function parse(bytes: Uint8Array, budget?: ContentBudget) {
  return parseGltf(
    "https://content.test/tile.glb",
    "rgba8",
    () => Promise.resolve(new Response(bytes.slice())),
    undefined,
    budget,
  );
}

/** A glTF with one triangle-list mesh whose POSITION is `accessor`. */
function meshGltf(accessor: Json, extra: Json = {}): Json {
  return {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [accessor],
    ...extra,
  };
}

/** An embedded image of `bytes` in an otherwise empty glTF. */
function imageGltf(images: Uint8Array[], mimeType = "image/png"): Uint8Array {
  const bin = new Uint8Array(images.reduce((n, i) => n + i.byteLength, 0));
  const bufferViews: Json[] = [];
  let at = 0;
  for (const image of images) {
    bin.set(image, at);
    bufferViews.push({
      buffer: 0,
      byteOffset: at,
      byteLength: image.byteLength,
    });
    at += image.byteLength;
  }
  return glb(
    {
      asset: { version: "2.0" },
      buffers: [{ byteLength: bin.byteLength }],
      bufferViews,
      images: images.map((_, i) => ({ bufferView: i, mimeType })),
      textures: images.map((_, i) => ({ source: i })),
    },
    bin,
  );
}

/** A PNG's signature and IHDR, stating `width` × `height`. */
function pngHeader(width: number, height: number): Uint8Array {
  const out = new Uint8Array(33);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(out.buffer);
  view.setUint32(8, 13);
  out.set(new TextEncoder().encode("IHDR"), 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return out;
}

const refused = (pattern: string) =>
  new RegExp(`^ContentLimitError: ${pattern}`);

describe("glTF: the node graph", () => {
  it("reads a graph that reaches each node twice (2^40 visits as a tree) once per node", async () => {
    const nodes: Json[] = [];
    for (let i = 0; i < 40; i++) {
      nodes.push({ mesh: 0, children: i < 39 ? [i + 1, i + 1] : [39] });
    }
    const bin = new Uint8Array(36);
    const { asset } = await parse(
      glb(
        meshGltf(
          {
            bufferView: 0,
            componentType: 5126,
            count: 3,
            type: "VEC3",
          },
          {
            nodes,
            buffers: [{ byteLength: 36 }],
            bufferViews: [{ buffer: 0, byteLength: 36 }],
          },
        ),
        bin,
      ),
    );
    expect(asset.draws).toHaveLength(40);
    expect(asset.warnings).toContain(
      "glTF: a node is reached more than once; drawn where first reached",
    );
  });

  it(`refuses a chain deeper than MAX_GLTF_DEPTH (${MAX_GLTF_DEPTH}), with no recursion to overflow`, async () => {
    const nodes = Array.from({ length: MAX_GLTF_DEPTH + 1 }, (_, i) =>
      i < MAX_GLTF_DEPTH ? { children: [i + 1] } : {},
    );
    await expect(
      parse(
        glb({ asset: { version: "2.0" }, scenes: [{ nodes: [0] }], nodes }),
      ),
    ).rejects.toThrow(
      refused(`glTF node depth past MAX_GLTF_DEPTH \\(${MAX_GLTF_DEPTH}\\)$`),
    );
  });

  it(`refuses more than MAX_GLTF_NODES (${MAX_GLTF_NODES}) nodes before walking any`, async () => {
    const nodes = new Array(MAX_GLTF_NODES + 1).fill({});
    await expect(
      parse(
        glb({ asset: { version: "2.0" }, scenes: [{ nodes: [0] }], nodes }),
      ),
    ).rejects.toThrow(refused("glTF nodes past MAX_GLTF_NODES"));
  });
});

describe("glTF: feature IDs", () => {
  it("refuses a featureCount that isn't a whole number within MAX_FEATURES (the scene adds it to a shared counter)", async () => {
    const featureGltf = (featureCount: unknown) => {
      const json = meshGltf(
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        {
          buffers: [{ byteLength: 36 }],
          bufferViews: [{ buffer: 0, byteLength: 36 }],
        },
      );
      json.meshes[0].primitives[0].attributes._FEATURE_ID_0 = 0;
      json.meshes[0].primitives[0].extensions = {
        EXT_mesh_features: { featureIds: [{ featureCount, attribute: 0 }] },
      };
      return glb(json, new Uint8Array(36));
    };
    await expect(parse(featureGltf("x"))).rejects.toThrow(
      refused("features must be a whole number"),
    );
    await expect(parse(featureGltf(2 ** 32 - 1))).rejects.toThrow(
      refused("features past MAX_FEATURES"),
    );
    const { asset } = await parse(featureGltf(3));
    expect(asset.meshes[0]!.featureCount).toBe(3);
  });
});

describe("glTF: BENTLEY_brep", () => {
  /**
   * `entries` b-reps that all name one `bytes`-byte patchPoints view (no
   * count ties it to anything else, so each entry is a valid b-rep with no
   * faces) and one ID offsets view (no IDs).
   */
  function aliasedBreps(entries: number, bytes: number): Uint8Array {
    const bin = new Uint8Array(bytes + 8);
    const entry = {
      version: 1,
      patchPoints: 0,
      curves2: {},
      curves3: {},
      ids: { offsets: 1 },
    };
    return glb(
      {
        asset: { version: "2.0" },
        extensionsUsed: ["BENTLEY_brep"],
        extensions: { BENTLEY_brep: { breps: new Array(entries).fill(entry) } },
        buffers: [{ byteLength: bin.byteLength }],
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: bytes },
          { buffer: 0, byteOffset: bytes, byteLength: 4 },
        ],
      },
      bin,
    );
  }

  it("charges each copy of a buffer view that many b-reps share, and refuses the content past the budget", async () => {
    // 200 entries over one 1 MiB view: 200 MiB of copies, under a 16 MiB
    // budget. Before CS-969's fix round, every copy was made and kept.
    const budget = new ContentBudget(1_000_000);
    await expect(parse(aliasedBreps(200, 2 ** 20), budget)).rejects.toThrow(
      refused("decoding past MAX_CONTENT_WORK"),
    );
    expect(budget.spent).toBeLessThanOrEqual(budget.limit);
    // A few of them read, each its own copy.
    const { asset, transfer } = await parse(
      aliasedBreps(3, 1024),
      new ContentBudget(1_000_000),
    );
    expect(asset.breps).toHaveLength(3);
    expect(asset.breps![0]!.patchPoints.length).toBe(128);
    expect(asset.breps![0]!.patchPoints.buffer).not.toBe(
      asset.breps![1]!.patchPoints.buffer,
    );
    expect(new Set(transfer).size).toBe(transfer.length);
  });

  it(`refuses more than MAX_BREPS (${MAX_BREPS}) b-reps before reading any`, async () => {
    await expect(parse(aliasedBreps(MAX_BREPS + 1, 32))).rejects.toThrow(
      refused("BENTLEY_brep b-reps past MAX_BREPS"),
    );
  });

  it(`reads MAX_BREPS small b-reps and lists their buffers (28 each) for transfer in linear time`, async () => {
    const { asset, transfer } = await parse(aliasedBreps(MAX_BREPS, 32));
    expect(asset.breps).toHaveLength(MAX_BREPS);
    expect(transfer.length).toBeGreaterThan(MAX_BREPS * 20);
  }, 20_000);
});

describe("glTF: accessors and buffer views", () => {
  it("refuses an accessor count past MAX_ACCESSOR_COUNT before allocating", async () => {
    await expect(
      parse(
        glb(
          meshGltf({ componentType: 5126, count: 2 ** 28 + 1, type: "VEC3" }),
        ),
      ),
    ).rejects.toThrow(refused("accessor elements past MAX_ACCESSOR_COUNT"));
  });

  it("refuses an accessor whose floats would pass the work budget", async () => {
    // 2^27 VEC4 floats with no buffer view: 2 GiB of zeros.
    await expect(
      parse(
        glb(meshGltf({ componentType: 5126, count: 2 ** 27, type: "VEC4" })),
      ),
    ).rejects.toThrow(refused("decoding past MAX_CONTENT_WORK"));
  });

  it("refuses a count that isn't a whole number", async () => {
    await expect(
      parse(glb(meshGltf({ componentType: 5126, count: 1.5, type: "VEC3" }))),
    ).rejects.toThrow(refused("accessor elements must be a whole number"));
  });

  it("refuses an accessor that reads past its buffer view", async () => {
    await expect(
      parse(
        glb(
          meshGltf(
            { bufferView: 0, componentType: 5126, count: 1000, type: "VEC3" },
            {
              buffers: [{ byteLength: 12 }],
              bufferViews: [{ buffer: 0, byteLength: 12 }],
            },
          ),
          new Uint8Array(12),
        ),
      ),
    ).rejects.toThrow(
      refused("an accessor needs more bytes than the content holds"),
    );
  });

  it("refuses indices that read past their buffer view into the rest of the file", async () => {
    const json = meshGltf(
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      {
        buffers: [{ byteLength: 48 }],
        bufferViews: [
          { buffer: 0, byteLength: 36 },
          { buffer: 0, byteOffset: 36, byteLength: 12 },
        ],
      },
    );
    json.accessors.push({
      bufferView: 1,
      componentType: 5125,
      count: 1_000_000,
      type: "SCALAR",
    });
    json.meshes[0].primitives[0].indices = 1;
    await expect(parse(glb(json, new Uint8Array(48)))).rejects.toThrow(
      refused("an index accessor needs more bytes than the content holds"),
    );
  });

  it("refuses a meshopt view's stated count and stride before allocating its target", async () => {
    const meshopt = (count: number, byteStride: number) =>
      meshGltf(
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
        {
          extensionsUsed: ["EXT_meshopt_compression"],
          buffers: [{ byteLength: 16 }],
          bufferViews: [
            {
              buffer: 0,
              byteLength: 36,
              extensions: {
                EXT_meshopt_compression: {
                  buffer: 0,
                  byteLength: 16,
                  byteStride,
                  count,
                  mode: "ATTRIBUTES",
                },
              },
            },
          ],
        },
      );
    await expect(
      parse(glb(meshopt(2 ** 28 + 1, 12), new Uint8Array(16))),
    ).rejects.toThrow(refused("accessor elements past MAX_ACCESSOR_COUNT"));
    await expect(
      parse(glb(meshopt(3, 1 << 20), new Uint8Array(16))),
    ).rejects.toThrow(refused("meshopt byte stride past MAX_MESHOPT_STRIDE"));
  });
});

describe("images", () => {
  it("refuses a GIF whose frame is larger than its small screen", async () => {
    const gif = Uint8Array.of(
      ...new TextEncoder().encode("GIF89a"),
      1,
      0,
      1,
      0,
      0,
      0,
      0, // screen 1 × 1, no global color table
      0x2c,
      0,
      0,
      0,
      0,
      0x40,
      0x9c,
      0x40,
      0x9c,
      0, // a 40000 × 40000 frame
      2,
      0,
      0x3b,
    );
    await expect(parse(imageGltf([gif], "image/gif"))).rejects.toThrow(
      refused("image width or height past MAX_IMAGE_DIMENSION"),
    );
  });

  it(`refuses an image whose header states more than MAX_IMAGE_DIMENSION (${MAX_IMAGE_DIMENSION}) a side, before decoding`, async () => {
    await expect(
      parse(imageGltf([pngHeader(100_000, 100_000)])),
    ).rejects.toThrow(
      refused("image width or height past MAX_IMAGE_DIMENSION"),
    );
  });

  it("decodes only images a supported texture names: an AVIF beside its PNG fallback is left alone", async () => {
    const png = pngHeader(4, 4);
    const avif = new TextEncoder().encode("....ftypavif, not readable here");
    const bin = new Uint8Array(png.byteLength + avif.byteLength);
    bin.set(png);
    bin.set(avif, png.byteLength);
    const json = {
      asset: { version: "2.0" },
      extensionsUsed: ["EXT_texture_avif"],
      buffers: [{ byteLength: bin.byteLength }],
      bufferViews: [
        { buffer: 0, byteLength: png.byteLength },
        { buffer: 0, byteOffset: png.byteLength, byteLength: avif.byteLength },
      ],
      images: [
        { bufferView: 1, mimeType: "image/avif" },
        { bufferView: 0, mimeType: "image/png" },
      ],
      textures: [
        { source: 1, extensions: { EXT_texture_avif: { source: 0 } } },
      ],
    };
    class ImageBitmap {
      close() {}
    }
    vi.stubGlobal("ImageBitmap", ImageBitmap);
    vi.stubGlobal("createImageBitmap", async () => new ImageBitmap());
    try {
      const { asset } = await parse(glb(json, bin));
      expect(asset.images).toHaveLength(1); // the PNG alone
      expect(asset.textures).toEqual([expect.objectContaining({ image: 0 })]);
      expect(asset.timing!.images).toEqual({ "image/png": 1 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses an image whose size can't be read from its header", async () => {
    await expect(
      parse(imageGltf([new TextEncoder().encode("not an image at all")])),
    ).rejects.toThrow(refused("an image whose size can't be read"));
  });

  it("charges each image's pixels: one at the largest size fits, two don't", async () => {
    const big = pngHeader(MAX_IMAGE_DIMENSION, MAX_IMAGE_DIMENSION);
    // Node has no image decoder: a stand-in for the one that fits.
    class ImageBitmap {
      close() {}
    }
    vi.stubGlobal("ImageBitmap", ImageBitmap);
    vi.stubGlobal("createImageBitmap", async () => new ImageBitmap());
    try {
      const { asset } = await parse(imageGltf([big]));
      expect(asset.images).toHaveLength(1);
      await expect(parse(imageGltf([big, big]))).rejects.toThrow(
        refused("decoding past MAX_CONTENT_WORK"),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reads the stated size from PNG, GIF, BMP, WebP and JPEG headers", () => {
    expect(imageSize(pngHeader(640, 480))).toEqual({ width: 640, height: 480 });
    const gif = new Uint8Array(10);
    gif.set(new TextEncoder().encode("GIF89a"));
    new DataView(gif.buffer).setUint16(6, 300, true);
    new DataView(gif.buffer).setUint16(8, 200, true);
    expect(imageSize(gif)).toEqual({ width: 300, height: 200 });
    // A frame larger than its 1 × 1 screen: decoders grow to fit the frame.
    const frames = Uint8Array.of(
      ...new TextEncoder().encode("GIF89a"),
      1,
      0,
      1,
      0,
      0x80,
      0,
      0, // screen 1 × 1, a 2-entry global color table
      0,
      0,
      0,
      0,
      0,
      0, // the table
      0x21,
      0xf9,
      4,
      0,
      0,
      0,
      0,
      0, // a graphic control extension
      0x2c,
      10,
      0,
      20,
      0,
      0xff,
      0xff,
      0xff,
      0xff,
      0, // a 65535 × 65535 frame at (10, 20)
      2,
      1,
      0,
      0, // LZW code size, one data sub-block, the terminator
      0x3b,
    );
    expect(imageSize(frames)).toEqual({ width: 65545, height: 65555 });
    const bmp = new Uint8Array(26);
    bmp.set(new TextEncoder().encode("BM"));
    new DataView(bmp.buffer).setInt32(18, 50, true);
    new DataView(bmp.buffer).setInt32(22, -70, true); // top-down
    expect(imageSize(bmp)).toEqual({ width: 50, height: 70 });
    const webp = (chunk: string, fill: (v: DataView) => void) => {
      const out = new Uint8Array(30);
      out.set(new TextEncoder().encode("RIFF"));
      out.set(new TextEncoder().encode(`WEBP${chunk}`), 8);
      fill(new DataView(out.buffer));
      return out;
    };
    expect(
      imageSize(
        webp("VP8 ", (v) => {
          v.setUint16(26, 1000, true);
          v.setUint16(28, 500, true);
        }),
      ),
    ).toEqual({ width: 1000, height: 500 });
    expect(
      imageSize(webp("VP8L", (v) => v.setUint32(21, 99 | (49 << 14), true))),
    ).toEqual({ width: 100, height: 50 });
    expect(
      imageSize(
        webp("VP8X", (v) => {
          v.setUint8(24, 0xff); // width - 1 = 0x0000ff
          v.setUint8(27, 0x00);
          v.setUint8(28, 0x01); // height - 1 = 0x000100
        }),
      ),
    ).toEqual({ width: 256, height: 257 });
    // JPEG: an APP0 segment, then the frame header (SOF0).
    const jpeg = Uint8Array.of(
      0xff,
      0xd8,
      0xff,
      0xe0,
      0x00,
      0x04,
      0x00,
      0x00,
      0xff,
      0xc0,
      0x00,
      0x11,
      0x08,
      0x01,
      0xe0,
      0x02,
      0x80,
    );
    expect(imageSize(jpeg)).toEqual({ width: 640, height: 480 });
    expect(imageSize(Uint8Array.of(0xff, 0xd8, 0xff))).toBeUndefined();
  });
});

describe("KTX2", () => {
  function ktx2(fields: {
    width?: number;
    height?: number;
    layers?: number;
    levels?: number;
  }): Uint8Array {
    const out = new Uint8Array(80);
    out.set([
      0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const view = new DataView(out.buffer);
    view.setUint32(20, fields.width ?? 4, true);
    view.setUint32(24, fields.height ?? 4, true);
    view.setUint32(32, fields.layers ?? 0, true);
    view.setUint32(36, 1, true);
    view.setUint32(40, fields.levels ?? 1, true);
    return out;
  }

  it("refuses a stated size, level count or layer count past its limit before transcoding", async () => {
    // In a glTF: refused before the transcoder (mocked here) is called.
    await expect(
      parse(imageGltf([ktx2({ width: 2 ** 20 })], "image/ktx2")),
    ).rejects.toThrow(
      refused("image width or height past MAX_IMAGE_DIMENSION"),
    );
    expect(() => checkKtx2(ktx2({ levels: 100 }), new ContentBudget())).toThrow(
      refused("image mip levels past MAX_IMAGE_LEVELS"),
    );
    expect(() => checkKtx2(ktx2({ layers: 2 }), new ContentBudget())).toThrow(
      refused("a KTX2 image with depth or array layers"),
    );
    expect(() => checkKtx2(ktx2({}), new ContentBudget())).not.toThrow();
  });
});

describe("3D Tiles: property tables and batch tables", () => {
  /** A property table over `values` (and `offsets`) as buffer views 0 and 1. */
  function table(definition: Json, count: number, property: Json = {}) {
    return {
      extensions: {
        EXT_structural_metadata: {
          schema: { classes: { c: { properties: { p: definition } } } },
          propertyTables: [
            {
              class: "c",
              count,
              properties: { p: { values: 0, ...property } },
            },
          ],
        },
      },
    };
  }
  const views =
    (...arrays: Uint8Array[]) =>
    (i: number) =>
      arrays[i]!;

  it(`refuses a table count past MAX_FEATURES (${MAX_FEATURES})`, () => {
    expect(() =>
      readPropertyTables(
        table({ type: "BOOLEAN" }, 4_000_000_000),
        views(new Uint8Array(1)),
        [],
      ),
    ).toThrow(refused("features past MAX_FEATURES"));
  });

  it("refuses a boolean column with a count its one byte can't hold (it used to read undefined to the end)", () => {
    expect(() =>
      readPropertyTables(
        table({ type: "BOOLEAN" }, MAX_FEATURES),
        views(new Uint8Array(1)),
        [],
      ),
    ).toThrow(refused("a boolean property needs more bytes"));
  });

  it("charges overlapping string offsets by each string's length", () => {
    // 20,000 strings, each the whole 64 KiB values buffer: 2.6 GB decoded.
    const count = 20_000;
    const offsets = new Uint32Array(count + 1);
    for (let i = 0; i < count; i++) {
      offsets[i] = i % 2 === 0 ? 0 : 65_536;
    }
    offsets[count] = 65_536;
    // Even entries begin at 0 and end at the next (65,536).
    const budget = new ContentBudget(1_000_000);
    expect(() =>
      readPropertyTables(
        table({ type: "STRING" }, count, { stringOffsets: 1 }),
        views(new Uint8Array(65_536), new Uint8Array(offsets.buffer)),
        [],
        budget,
      ),
    ).toThrow(refused("decoding past MAX_CONTENT_WORK"));
    expect(budget.spent).toBeLessThanOrEqual(budget.limit);
  });

  /** A b3dm with `featureTable`, `batchTable` JSON and binary bodies. */
  function b3dm(
    featureTable: Json,
    batchTable: Json = {},
    ftBin = new Uint8Array(0),
    btBin = new Uint8Array(0),
  ): Uint8Array {
    const ft = new TextEncoder().encode(JSON.stringify(featureTable));
    const bt = new TextEncoder().encode(JSON.stringify(batchTable));
    const body = 28 + ft.byteLength + ftBin.byteLength + bt.byteLength;
    const out = new Uint8Array(body + btBin.byteLength);
    out.set(new TextEncoder().encode("b3dm"));
    const view = new DataView(out.buffer);
    view.setUint32(4, 1, true);
    view.setUint32(8, out.byteLength, true);
    view.setUint32(12, ft.byteLength, true);
    view.setUint32(16, ftBin.byteLength, true);
    view.setUint32(20, bt.byteLength, true);
    view.setUint32(24, btBin.byteLength, true);
    out.set(ft, 28);
    out.set(ftBin, 28 + ft.byteLength);
    out.set(bt, 28 + ft.byteLength + ftBin.byteLength);
    out.set(btBin, body);
    return out;
  }

  it("refuses a b3dm's BATCH_LENGTH past MAX_FEATURES", () => {
    expect(() => unwrapB3dm(b3dm({ BATCH_LENGTH: MAX_FEATURES + 1 }))).toThrow(
      refused("features past MAX_FEATURES"),
    );
  });

  it("refuses a batch table column its binary can't hold", () => {
    expect(() =>
      unwrapB3dm(
        b3dm(
          { BATCH_LENGTH: 1_000_000 },
          { height: { byteOffset: 0, componentType: "FLOAT", type: "SCALAR" } },
          new Uint8Array(0),
          new Uint8Array(8),
        ),
      ),
    ).toThrow(refused("a batch table property needs more bytes"));
  });

  it("reads RTC_CENTER only from the feature table's binary", () => {
    expect(() =>
      unwrapB3dm(
        b3dm(
          { BATCH_LENGTH: 0, RTC_CENTER: { byteOffset: 4 } },
          {},
          new Uint8Array(8),
          new Uint8Array(64), // bytes after it that it used to read
        ),
      ),
    ).toThrow(refused("RTC_CENTER needs more bytes"));
  });

  it("charges a batch table hierarchy's walk, which a long chain of parents makes quadratic", () => {
    // 3,000 instances, each the parent of the one before: 4.5 million steps.
    const n = 3000;
    const hierarchy = {
      classes: [
        { name: "c", length: n, instances: { v: new Array(n).fill(1) } },
      ],
      instancesLength: n,
      classIds: new Array(n).fill(0),
      parentIds: Array.from({ length: n }, (_, i) => Math.min(i + 1, n - 1)),
    };
    const budget = new ContentBudget(1_000_000);
    expect(() =>
      unwrapB3dm(
        b3dm(
          { BATCH_LENGTH: n },
          { extensions: { "3DTILES_batch_table_hierarchy": hierarchy } },
        ),
        budget,
      ),
    ).toThrow(refused("decoding past MAX_CONTENT_WORK"));
  });

  /** An i3dm of `n` quantized positions, with BATCH_ID and no BATCH_LENGTH. */
  function i3dm(n: number, extra: Json = {}): Uint8Array {
    const ftJson = new TextEncoder().encode(
      JSON.stringify({
        INSTANCES_LENGTH: n,
        POSITION_QUANTIZED: { byteOffset: 0 },
        QUANTIZED_VOLUME_OFFSET: [0, 0, 0],
        QUANTIZED_VOLUME_SCALE: [1, 1, 1],
        BATCH_ID: { byteOffset: n * 6, componentType: "UNSIGNED_INT" },
        ...extra,
      }).padEnd(8, " "),
    );
    const ftBin = new Uint8Array(n * 10);
    new Uint32Array(ftBin.buffer, n * 6, n).forEach((_, i, ids) => {
      ids[i] = i;
    });
    const out = new Uint8Array(32 + ftJson.byteLength + ftBin.byteLength);
    out.set(new TextEncoder().encode("i3dm"));
    const view = new DataView(out.buffer);
    view.setUint32(4, 1, true);
    view.setUint32(8, out.byteLength, true);
    view.setUint32(12, ftJson.byteLength, true);
    view.setUint32(16, ftBin.byteLength, true);
    view.setUint32(28, 1, true);
    out.set(ftJson, 32);
    out.set(ftBin, 32 + ftJson.byteLength);
    return out;
  }

  it("finds an i3dm's highest batch ID by a loop (200,000 spread into Math.max overflow the stack)", () => {
    const tile = unwrapI3dm(i3dm(200_000));
    expect(tile.batchLength).toBe(200_000);
  });

  it("refuses an i3dm property its feature table can't hold", () => {
    expect(() =>
      unwrapI3dm(i3dm(10, { SCALE: { byteOffset: 1_000_000 } })),
    ).toThrow(refused("an i3dm property needs more bytes"));
  });
});

describe("terrain: quantized-mesh", () => {
  const rect = { west: 0, south: 0, east: 0.01, north: 0.01 };
  // The 88-byte header, the vertex count at 88, three vertices' u, v and
  // height (18 bytes, zigzag zeros) to 110, the triangle count at 110, its
  // 16-bit indices from 114, then the edges.
  /** A tile of `bytes` bytes with three vertices and `set` applied. */
  function tile(bytes: number, set: (view: DataView) => void): ArrayBuffer {
    const buffer = new ArrayBuffer(bytes);
    const view = new DataView(buffer);
    view.setUint32(88, 3, true);
    set(view);
    return buffer;
  }

  it("refuses a vertex count its bytes can't hold", () => {
    const buffer = tile(92, (v) => v.setUint32(88, 0xffffffff, true));
    expect(() => decodeQuantizedMesh(buffer, rect, 0)).toThrow(
      refused("a quantized-mesh vertex list needs more bytes"),
    );
  });

  it("refuses a triangle count its bytes can't hold, before allocating its indices", () => {
    const buffer = tile(114, (v) => v.setUint32(110, 0x40000000, true));
    expect(() => decodeQuantizedMesh(buffer, rect, 0)).toThrow(
      refused("a quantized-mesh triangle list needs more bytes"),
    );
  });

  it("refuses a high-water-mark index past its vertices (it used to wrap below zero)", () => {
    const buffer = tile(120, (v) => {
      v.setUint32(110, 1, true);
      v.setUint16(118, 5, true); // codes 0, 0, 5: 5 past the mark of 2
    });
    expect(() => decodeQuantizedMesh(buffer, rect, 0)).toThrow(
      refused("a quantized-mesh index past its vertices"),
    );
  });

  it("refuses an edge count its bytes can't hold", () => {
    const buffer = tile(124, (v) => {
      v.setUint32(110, 1, true); // codes 0, 0, 0: vertices 0, 1, 2
      v.setUint32(120, 0x7fffffff, true); // the west edge
    });
    expect(() => decodeQuantizedMesh(buffer, rect, 0)).toThrow(
      refused("a quantized-mesh edge list needs more bytes"),
    );
  });
});

describe("messages hold no file text", () => {
  const MARKER = "TEXT_FROM_THE_FILE";

  it("names extensions, materials, properties and b-rep problems by index, never by what the file says", async () => {
    // A required extension the engine doesn't support: refused by index.
    await expect(
      parse(glb({ asset: { version: "2.0" }, extensionsRequired: [MARKER] })),
    ).rejects.toThrow(/^glTF: extensionsRequired\[0\] is an extension/);
    const json = {
      asset: { version: "2.0" },
      extensionsUsed: [MARKER, "BENTLEY_brep", "EXT_structural_metadata"],
      materials: [
        {
          name: MARKER,
          pbrMetallicRoughness: { baseColorTexture: { index: 0, texCoord: 7 } },
        },
      ],
      extensions: {
        EXT_structural_metadata: {
          schema: {
            classes: {
              c: { properties: { [MARKER]: { type: MARKER, array: true } } },
            },
          },
          propertyTables: [
            { class: "c", count: 1, properties: { [MARKER]: { values: 0 } } },
          ],
        },
        // vertexPosition's 12 bytes aren't a whole number of 8-byte elements.
        BENTLEY_brep: {
          breps: [{ version: 1, vertexPosition: 0, curves2: {}, curves3: {} }],
        },
      },
      buffers: [{ byteLength: 12 }],
      bufferViews: [{ buffer: 0, byteLength: 12 }],
    };
    const { asset } = await parse(glb(json, new Uint8Array(12)));
    const text = asset.warnings.join("\n");
    expect(asset.warnings.length).toBeGreaterThanOrEqual(4);
    expect(text).not.toContain(MARKER);
    expect(text).not.toMatch(/\b12\b|TEXCOORD_7/);
    expect(text).toContain("extensionsUsed[0]");
    expect(text).toContain("material 0");
    expect(text).toContain("property 0 of a property table's class");
    expect(text).toContain("BENTLEY_brep: b-rep 0: vertexPosition");
  });
});

describe("the limits and the budget", () => {
  it("names each refusal with fixed text, never the stated value", () => {
    const error = (() => {
      try {
        checkCount(123_456_789_012, LIMITS.features);
      } catch (e) {
        return e as ContentLimitError;
      }
    })()!;
    expect(error).toBeInstanceOf(ContentLimitError);
    expect(error.limit).toBe("MAX_FEATURES");
    expect(error.message).not.toContain("123456789012");
  });

  it("refuses a NaN or negative charge, and every charge after the limit", () => {
    const budget = new ContentBudget(100);
    expect(() => budget.charge(Number.NaN)).toThrow(refused("decoding past"));
    // A negative charge would hand back what was spent.
    expect(() => new ContentBudget(100).charge(-1e9)).toThrow(
      refused("decoding past"),
    );
    const other = new ContentBudget(100);
    other.charge(100);
    expect(() => other.charge(1)).toThrow(refused("decoding past"));
    expect(() => other.charge(0)).toThrow(refused("decoding past"));
    expect(MAX_CONTENT_WORK * 16).toBe(2 ** 31);
  });
});
