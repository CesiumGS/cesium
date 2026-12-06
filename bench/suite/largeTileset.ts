/**
 * The large-tileset scene's content (CS-1437: "a large external tileset's
 * load"): a synthetic 3D Tiles tileset made in the page from a seed, with
 * no download, no committed data and no token.
 *
 * A small root tileset whose root tile's content is an external tileset:
 * a full quadtree `levels` deep below its root (9 by default: 349,525
 * tiles, about 36 MiB of JSON), as one file. Its tiles to `contentLevels`
 * (4 by default: 341 tiles) each draw a few seeded boxes; deeper tiles have
 * no content. Refinement is ADD, so a tile's boxes stay drawn under its
 * children. So the measurement is the tileset JSON's load (fetch, decode,
 * the tree built) and the per-tick walk of a large tree, with light content.
 *
 * Everything is in east-north-up meters around the site's origin; the root
 * tile's transform places it. The same parameters give the same bytes.
 */
import { writeGlb } from "../../scripts/designTiles/gltf.mjs";
import {
  MeshBuilder,
  between,
  random,
  srgb,
} from "../../scripts/designTiles/meshBuilder.mjs";

/** The generator's name, as a dataset's `generator` says it. */
export const LARGE_TILESET_GENERATOR = "large-tileset";

/** A content tile's GLB, and where its tile is. */
export interface LargeTilesetContent {
  /** Its tile's path in the quadtree: the root "r", then a digit per level. */
  id: string;
  glb: Uint8Array;
}

/** What the generator made. */
export interface LargeTileset {
  /** The external tileset's JSON, as bytes; `uriOf` names its contents. */
  external: (uriOf: (id: string) => string) => Uint8Array;
  contents: LargeTilesetContent[];
  /** Tiles in the external tileset. */
  tiles: number;
  /** Tiles with content. */
  contentTiles: number;
  /** The root's square side, in meters. */
  side: number;
}

const COLORS = ["#9aa7b4", "#b6ada0", "#8d99a3", "#c4bcae", "#7f8e9c"].map(
  (c) => srgb(c),
);

const requireInt = (name: string, v: number, min: number, max: number) => {
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new Error(`${name} is an integer from ${min} to ${max}, not ${v}`);
  }
  return v;
};

/** Tiles in a full quadtree `levels` deep below its root. */
export const quadtreeTiles = (levels: number): number =>
  ((4 ** (levels + 1) - 1) / 3) | 0;

/** A number written short: whole meters, or one decimal. */
const n = (x: number): string => String(Math.round(x * 10) / 10);

/**
 * A content tile's boxes: `boxes` seeded towers inside its square, in
 * glTF's Y-up axes (east, up, south).
 */
function contentGlb(
  rand: () => number,
  center: [number, number],
  half: number,
  boxes: number,
  id: string,
): Uint8Array {
  const builder = new MeshBuilder(Infinity);
  for (let i = 0; i < boxes; i++) {
    const size = between(rand, half * 0.05, half * 0.2);
    builder.box(
      [
        center[0] + between(rand, -0.8, 0.8) * half,
        center[1] + between(rand, -0.8, 0.8) * half,
      ],
      0,
      size,
      size,
      between(rand, 10, 40) + half * 0.005,
      between(rand, 0, Math.PI),
      COLORS[Math.floor(rand() * COLORS.length)]!,
      { name: `${id} box ${i}`, kind: "box" },
    );
  }
  const mesh = builder.build();
  const count = mesh.design.length / 3;
  const positions = new Float32Array(mesh.design.length);
  const normals = new Float32Array(mesh.normals.length);
  // Tile space is east-north-up, glTF's is Y-up: (e, n, u) is (e, u, -n).
  for (let v = 0; v < count; v++) {
    positions.set(
      [mesh.design[3 * v]!, mesh.design[3 * v + 2]!, -mesh.design[3 * v + 1]!],
      3 * v,
    );
    normals.set(
      [
        mesh.normals[3 * v]!,
        mesh.normals[3 * v + 2]!,
        -mesh.normals[3 * v + 1]!,
      ],
      3 * v,
    );
  }
  return writeGlb({
    positions,
    normals,
    indices: mesh.indices,
    featureIds: mesh.featureIds,
    features: mesh.features,
    color: [1, 1, 1, 1],
    colors: mesh.colors,
  });
}

/**
 * The tileset, from a dataset's `params`: `levels` below the root (1 to
 * 10), `contentLevels` with content (0 to 6, at most `levels`), the root's
 * `side` in meters, `boxes` per content tile and the `seed`.
 */
export function makeLargeTileset(
  params: Record<string, number> = {},
): LargeTileset {
  const levels = requireInt("large-tileset levels", params.levels ?? 9, 1, 10);
  const contentLevels = requireInt(
    "large-tileset contentLevels",
    params.contentLevels ?? 4,
    0,
    Math.min(6, levels),
  );
  const side = params.side ?? 40_960;
  const boxes = requireInt("large-tileset boxes", params.boxes ?? 6, 1, 64);
  const seed = params.seed ?? 1437;

  // Each tile's height comes from the seed, in the order the tiles are
  // written (depth first), so the JSON is the same for the same parameters.
  const heights = random(seed);
  const total = quadtreeTiles(levels);
  const top = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    top[i] = between(heights, 150, 250);
  }
  const contents: LargeTilesetContent[] = [];
  const boxRand = random(seed ^ 0x5eed);
  const walkContent = (id: string, level: number, cx: number, cy: number) => {
    const half = side / 2 ** (level + 1);
    contents.push({
      id,
      glb: contentGlb(boxRand, [cx, cy], half, boxes, id),
    });
    if (level < contentLevels) {
      for (let q = 0; q < 4; q++) {
        walkContent(
          `${id}${q}`,
          level + 1,
          cx + (q & 1 ? half / 2 : -half / 2),
          cy + (q & 2 ? half / 2 : -half / 2),
        );
      }
    }
  };
  walkContent("r", 0, 0, 0);

  const external = (uriOf: (id: string) => string): Uint8Array => {
    const parts: string[] = [];
    let index = 0;
    // Depth first: a tile's index is its order of writing, which is fixed.
    const write = (id: string, level: number, cx: number, cy: number) => {
      const half = side / 2 ** (level + 1);
      const height = top[index++]!;
      parts.push(
        `{"boundingVolume":{"box":[${n(cx)},${n(cy)},${n(height / 2)},${n(half)},0,0,0,${n(half)},0,0,0,${n(height / 2)}]},"geometricError":${level === levels ? 0 : n(half)},"refine":"ADD"`,
      );
      if (level <= contentLevels) {
        parts.push(`,"content":{"uri":${JSON.stringify(uriOf(id))}}`);
      }
      if (level < levels) {
        parts.push(`,"children":[`);
        for (let q = 0; q < 4; q++) {
          if (q > 0) {
            parts.push(",");
          }
          write(
            `${id}${q}`,
            level + 1,
            cx + (q & 1 ? half / 2 : -half / 2),
            cy + (q & 2 ? half / 2 : -half / 2),
          );
        }
        parts.push("]");
      }
      parts.push("}");
    };
    parts.push(
      `{"asset":{"version":"1.1","generator":"Dyno large-tileset"},"geometricError":${n(side)},"root":`,
    );
    write("r", 0, 0, 0);
    parts.push("}");
    return new TextEncoder().encode(parts.join(""));
  };

  return {
    external,
    contents,
    tiles: total,
    contentTiles: contents.length,
    side,
  };
}

/**
 * The root tileset: one tile, placed by `transform` (east-north-up to
 * Earth-fixed at the site), whose content is the external tileset at
 * `externalUri`.
 */
export function largeTilesetRoot(
  tileset: LargeTileset,
  externalUri: string,
  transform: ArrayLike<number>,
): object {
  const half = tileset.side / 2;
  return {
    asset: { version: "1.1", generator: "Dyno large-tileset" },
    geometricError: tileset.side * 2,
    root: {
      boundingVolume: { box: [0, 0, 125, half, 0, 0, 0, half, 0, 0, 0, 125] },
      geometricError: tileset.side,
      refine: "ADD",
      transform: Array.from(transform),
      content: { uri: externalUri },
    },
  };
}
