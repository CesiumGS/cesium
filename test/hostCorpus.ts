// Synthetic content shaped like a host application's (CS-1471): a tileset
// whose tiles each hold thousands of one-feature primitives, every
// primitive declaring the full property table, with tables of tens of
// thousands of rows and, across tiles, millions of declared rows. The shape
// is the one a host found CS-1442 with. It is data only (no GPU, no
// engine), so the host fixture (test/hostFixture.test.ts) and the
// host-scale check (test/hostScale.test.ts) share it.
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import type { Engine } from "../packages/core/src/scene/Engine.ts";
import type { View } from "../packages/core/src/scene/View.ts";
import * as m4 from "../packages/core/src/math/mat4.ts";

/** Earth's equatorial radius, meters: the tileset sits on the surface. */
export const R = 6_378_137;

export interface HostCorpus {
  /** The tileset's URL. */
  url: string;
  /** Tiles under the root. */
  tiles: number;
  /** Primitives in a tile, each drawing one feature. */
  primitives: number;
  /** Rows of the property table each primitive declares. */
  rows: number;
}

/** The corpus' tile `tile`, row `row`'s 64-bit key, above 2⁵³ (CS-1363's key text: decimal digits). */
export function partKey(corpus: HostCorpus, tile: number, row: number): bigint {
  return 2n ** 60n + BigInt(tile * corpus.rows + row) * 3n;
}

/** The URL of tile `tile`'s content, beside the tileset. */
export function tileUrl(corpus: HostCorpus, tile: number): string {
  return new URL(`tile${tile}.glb`, corpus.url).href;
}

/** Which tile a content URL is, or undefined for one that isn't the corpus'. */
export function tileOf(corpus: HostCorpus, url: string): number | undefined {
  for (let tile = 0; tile < corpus.tiles; tile++) {
    if (url === tileUrl(corpus, tile)) {
      return tile;
    }
  }
  return undefined;
}

/**
 * One tile's content: `primitives` triangles, primitive i drawing feature i
 * only, every primitive naming the same table of `rows` rows. Triangles
 * stand one meter apart along the tile's z axis.
 */
export function hostAsset(corpus: HostCorpus, tile: number): GltfAsset {
  const { primitives, rows } = corpus;
  const meshes = Array.from({ length: primitives }, (_, i) => ({
    positions: new Float32Array([0, -1, i, 0, 1, i, 0, 0, i + 1]),
    normals: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
    indices: new Uint32Array([0, 1, 2]),
    featureIds: Uint32Array.of(i, i, i),
    featureCount: rows,
    featureTable: 0,
    featureSets: [
      {
        index: 0,
        featureCount: rows,
        kind: "attribute" as const,
        propertyTable: 0,
      },
    ],
    identitySet: 0,
  }));
  const keys: bigint[] = new Array<bigint>(rows);
  for (let row = 0; row < rows; row++) {
    keys[row] = partKey(corpus, tile, row);
  }
  return {
    meshes,
    materials: [],
    textures: [],
    images: [],
    draws: meshes.map((_, i) => ({
      mesh: i,
      material: -1,
      matrix: m4.mat4(),
      path: `n${i}/p0`,
    })),
    featureTables: [{ count: rows, columns: { PartKey: keys } }],
    warnings: [],
  };
}

/** The tileset's JSON: a root with one child per tile, each drawn at its own z span. */
export function hostTilesetJson(corpus: HostCorpus): object {
  const { tiles, primitives } = corpus;
  return {
    asset: { version: "1.1", gltfUpAxis: "Z" },
    geometricError: 1000,
    root: {
      geometricError: 1000,
      refine: "ADD",
      boundingVolume: { box: [R, 0, 0, 5000, 0, 0, 0, 5000, 0, 0, 0, 5000] },
      children: Array.from({ length: tiles }, (_, tile) => ({
        geometricError: 0,
        refine: "REPLACE",
        boundingVolume: {
          box: [0, 0, primitives / 2, 1, 0, 0, 0, 10, 0, 0, 0, primitives],
        },
        // Every tile stands at the same place: a host's tiles of one site overlap in view.
        transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, R, 0, 50, 1],
        content: { uri: `tile${tile}.glb` },
      })),
    },
  };
}

/** A `fetch` that serves the corpus' tileset JSON and 404s anything else. */
export function hostFetch(corpus: HostCorpus): typeof fetch {
  const json = JSON.stringify(hostTilesetJson(corpus));
  return (async (input: string | URL | Request) =>
    String(input instanceof Request ? input.url : input) === corpus.url
      ? new Response(json, {
          headers: { "Content-Type": "application/json" },
        })
      : new Response("not found", { status: 404 })) as typeof fetch;
}

/** Answers the next pick pass with `slot` at a depth in front of the camera. */
export function answerPicks(
  engine: Engine,
  view: View,
  slot: number,
): () => void {
  const picks = engine.raster.picks;
  const push = picks.push;
  picks.push = (...items) => {
    for (const item of items) {
      const words = new Uint32Array(4);
      words[0] = slot;
      new Float32Array(words.buffer)[1] = Math.fround(view.camera.near / 50);
      item.readback = {
        mapAsync: () => Promise.resolve(),
        getMappedRange: () => words.buffer.slice(0),
        unmap: () => {},
        destroy: () => {},
      } as unknown as GPUBuffer;
    }
    return push.apply(picks, items);
  };
  return () => {
    picks.push = push;
  };
}
