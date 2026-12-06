// Dyno's large-tileset scene (CS-1437: "a large external tileset's load"):
// the synthetic tileset's content, the same bytes for the same parameters,
// decoded by the runtime as the engine decodes it, and the catalog's scene.
// The page's runner (bench/suite/suite.ts) needs a browser and a GPU: it runs
// through `dyno measure start suite --scenes large-tileset`.
import { beforeAll, describe, expect, it } from "vitest";
import {
  LARGE_TILESET_GENERATOR,
  largeTilesetRoot,
  makeLargeTileset,
  quadtreeTiles,
} from "../bench/suite/largeTileset.ts";
import {
  ENGINE_FORMATS,
  loadCatalog,
  sceneDatasets,
  unsupportedReason,
} from "../bench/suite/manifest.mjs";
import { splitGlb } from "../packages/core/src/io/glb.ts";
import { readTileTable } from "../packages/core/src/streaming/tileTable.ts";
import { defaultScenes } from "../bench/suite/areas.mjs";
import type { Dataset, Scene } from "../bench/suite/schema.ts";
import { decodeTilesetInProcess, loadRuntime } from "./runtimeTilesets.ts";

const catalog = loadCatalog("");
const SMALL = { levels: 3, contentLevels: 2, boxes: 2, seed: 5 };

beforeAll(loadRuntime);

describe("the large-tileset scene's content", () => {
  it("gives the same bytes for the same parameters, and others for another seed", () => {
    const uri = (id: string) => `blob:test/${id}`;
    const a = makeLargeTileset(SMALL);
    const b = makeLargeTileset(SMALL);
    expect(a.external(uri)).toEqual(b.external(uri));
    expect(a.contents.map((c) => [...c.glb])).toEqual(
      b.contents.map((c) => [...c.glb]),
    );
    const other = makeLargeTileset({ ...SMALL, seed: 6 });
    expect(other.external(uri)).not.toEqual(a.external(uri));
  });

  it("is a full quadtree with content to its content levels, which the runtime decodes", () => {
    const made = makeLargeTileset(SMALL);
    expect(made.tiles).toBe(quadtreeTiles(3));
    expect(made.tiles).toBe(1 + 4 + 16 + 64);
    expect(made.contentTiles).toBe(1 + 4 + 16);
    for (const content of made.contents) {
      expect(() => splitGlb(content.glb)).not.toThrow();
    }
    const table = readTileTable(
      decodeTilesetInProcess(made.external((id) => `c/${id}.glb`)),
    );
    expect(table.tiles).toBe(made.tiles);
    let withContent = 0;
    for (let row = 0; row < table.tiles; row++) {
      withContent += table.contentCount[row]!;
      expect(table.flags[row]! & 3).toBe(1); // ADD
      expect(table.childCount[row]).toBe(
        table.tileGeometricError[row] === 0 ? 0 : 4,
      );
    }
    expect(withContent).toBe(made.contentTiles);
  });

  it("puts the external tileset as the root tile's content, placed by its transform", () => {
    const made = makeLargeTileset(SMALL);
    const transform = Array.from({ length: 16 }, (_, i) => i);
    const root = largeTilesetRoot(made, "blob:test/external", transform) as {
      root: { content: { uri: string }; transform: number[] };
    };
    expect(root.root.content.uri).toBe("blob:test/external");
    expect(root.root.transform).toEqual(transform);
  });

  it("refuses parameters out of range, by name", () => {
    expect(() => makeLargeTileset({ levels: 11 })).toThrow(
      /large-tileset levels/,
    );
    expect(() => makeLargeTileset({ levels: 2, contentLevels: 3 })).toThrow(
      /large-tileset contentLevels/,
    );
  });
});

describe("the catalog's large-tileset scene", () => {
  const scene = (catalog.scenes as Scene[]).find(
    (s) => s.id === "large-tileset",
  )!;

  it("is a few hundred thousand tiles from a seed, with no outside data, in the streaming area", () => {
    const datasets = sceneDatasets(catalog, scene) as Dataset[];
    expect(datasets).toHaveLength(1);
    const source = datasets[0]!.source as {
      kind: string;
      generator: string;
      params: Record<string, number>;
    };
    expect(source.kind).toBe("generator");
    expect(source.generator).toBe(LARGE_TILESET_GENERATOR);
    expect(quadtreeTiles(source.params.levels!)).toBe(349_525);
    expect(scene.globe).toBe("ellipsoid");
    expect(scene.imagery).toBeUndefined();
    expect(scene.areas).toEqual(["streaming"]);
  });

  it("runs in its own tier alone, outside every default set", () => {
    const tiers = catalog.tiers as Array<{ id: string; scenes?: string[] }>;
    const tier = tiers.find((t) => t.id === "tileset")!;
    expect(tier.scenes).toEqual(["large-tileset"]);
    expect(
      defaultScenes(catalog, tier, undefined).map((s: Scene) => s.id),
    ).toContain("large-tileset");
    for (const other of [undefined, ...tiers.filter((t) => t !== tier)]) {
      expect(
        defaultScenes(catalog, other, ["streaming"]).map((s: Scene) => s.id),
      ).not.toContain("large-tileset");
    }
  });

  it("draws on 2.0 only", () => {
    expect(ENGINE_FORMATS["2.0"]).toContain("synthetic-tileset");
    expect(ENGINE_FORMATS["1.x"]).not.toContain("synthetic-tileset");
    expect(unsupportedReason(catalog, scene, "2.0")).toBeUndefined();
    expect(unsupportedReason(catalog, scene, "1.x")).toMatch(
      /does not draw synthetic-tileset/,
    );
  });
});
