/**
 * The pick scenes' content (CS-1922; docs/design/pick-query-service.md, "The
 * measurement"): two synthetic 3D Tiles tilesets made in the page from a
 * seed, with no download and no token.
 *
 * - `pick-table`: a large feature table. Tens of thousands of small flat
 *   plates on a grid, each its own feature with a name and a kind, so the
 *   identity table and the property table are big and the geometry is
 *   light.
 * - `pick-city`: a dense city. Towers with podiums on a grid of lots, each
 *   a feature, tall enough to overlap one another in a view, so a pick has
 *   real depth complexity.
 *
 * Both are a content-less root over a 4 × 4 grid of leaf tiles, written
 * with the design tiles' writers (scripts/designTiles). Everything is in
 * east-north-up meters around the site's origin; the tileset's root
 * transform places it. The same seed gives the same bytes.
 */
import { writeGlb } from "../../scripts/designTiles/gltf.mjs";
import {
  MeshBuilder,
  between,
  random,
  srgb,
} from "../../scripts/designTiles/meshBuilder.mjs";
import { tilesetJson } from "../../scripts/designTiles/tileset.mjs";

/** The generators' names, as a dataset's `generator` says them. */
export const PICK_GENERATORS = ["pick-table", "pick-city"] as const;
export type PickGenerator = (typeof PICK_GENERATORS)[number];

/** Whether a dataset's generator makes a pick tileset. */
export const isPickGenerator = (name: string): name is PickGenerator =>
  (PICK_GENERATORS as readonly string[]).includes(name);

/** Tiles per side of the leaf grid. */
const GRID = 4;

/** A leaf tile's mesh, ready as the page serves it. */
export interface PickTile {
  id: string;
  /** The GLB's bytes (glTF Y-up, EXT_mesh_features and EXT_structural_metadata). */
  glb: Uint8Array;
  /** The tile's box in tile space: center, then three half axes (12 numbers). */
  box: number[];
  features: number;
  triangles: number;
}

/** What a generator made: the tiles, and totals for the run's record. */
export interface PickTileset {
  generator: PickGenerator;
  tiles: PickTile[];
  /** Features over all tiles. */
  features: number;
  triangles: number;
  /** The whole footprint's box in tile space: center, then three half axes. */
  box: number[];
}

/** The most features one tile's feature IDs can number (16-bit IDs). */
const TILE_FEATURE_LIMIT = 65_536;

const KINDS = [
  "road",
  "parcel",
  "plaza",
  "park",
  "lot",
  "yard",
  "court",
  "pad",
];
const PLATES = KINDS.map((_, i) =>
  srgb(
    [
      "#7d8590",
      "#a39e91",
      "#8fa07b",
      "#6f8fa6",
      "#b08f7a",
      "#9a9aa8",
      "#b5b07a",
      "#7c9a94",
    ][i]!,
  ),
);
const WALLS = ["#9aa7b4", "#b6ada0", "#8d99a3", "#c4bcae", "#7f8e9c"].map((c) =>
  srgb(c),
);
const PODIUM = srgb("#6e6a64");

const requireCount = (name: string, v: number, min: number, max: number) => {
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new Error(`${name} is an integer from ${min} to ${max}, not ${v}`);
  }
  return v;
};

/**
 * A large feature table: `features` plates (default 60,000) on a square
 * grid `spacing` meters apart (default 4), each 3 m across, at a seeded
 * small height, so a pick lands on one of many features of one table.
 */
function table(params: Record<string, number>): MeshBuilder[] {
  const features = requireCount(
    "pick-table features",
    params.features ?? 60_000,
    16,
    GRID * GRID * (TILE_FEATURE_LIMIT - 1),
  );
  const spacing = params.spacing ?? 4;
  const rand = random(params.seed ?? 11);
  const side = Math.ceil(Math.sqrt(features));
  const per = Math.ceil(side / GRID);
  const builders = Array.from(
    { length: GRID * GRID },
    () => new MeshBuilder(Infinity),
  );
  for (let n = 0; n < features; n++) {
    const i = n % side;
    const j = Math.floor(n / side);
    const kind = Math.floor(rand() * KINDS.length);
    const tile =
      Math.min(GRID - 1, Math.floor(j / per)) * GRID +
      Math.min(GRID - 1, Math.floor(i / per));
    const b = builders[tile]!;
    b.flat(
      [(i - side / 2) * spacing, (j - side / 2) * spacing],
      between(rand, 0, 0.4),
      spacing * 0.75,
      spacing * 0.75,
      0,
      PLATES[kind]!,
      { name: `Feature ${String(n).padStart(6, "0")}`, kind: KINDS[kind]! },
    );
  }
  return builders;
}

/**
 * A dense city: `blocks` × `blocks` lots (default 110) `spacing` meters
 * apart (default 24). Each has a tower of a seeded footprint and height,
 * on a podium for half of them: two features, so about 1.5 per lot.
 */
function city(params: Record<string, number>): MeshBuilder[] {
  const blocks = requireCount("pick-city blocks", params.blocks ?? 110, 4, 400);
  const spacing = params.spacing ?? 24;
  const rand = random(params.seed ?? 7);
  const per = Math.ceil(blocks / GRID);
  const builders = Array.from(
    { length: GRID * GRID },
    () => new MeshBuilder(Infinity),
  );
  let id = 0;
  for (let j = 0; j < blocks; j++) {
    for (let i = 0; i < blocks; i++) {
      const b =
        builders[
          Math.min(GRID - 1, Math.floor(j / per)) * GRID +
            Math.min(GRID - 1, Math.floor(i / per))
        ]!;
      const at: [number, number] = [
        (i - blocks / 2) * spacing,
        (j - blocks / 2) * spacing,
      ];
      const tall = rand() < 0.15;
      const height = between(rand, 8, 40) * (tall ? 3 : 1);
      const footprint = between(rand, 10, spacing * 0.75);
      const podium = rand() < 0.5 ? between(rand, 4, 9) : 0;
      if (podium > 0) {
        b.box(at, 0, spacing * 0.85, spacing * 0.85, podium, 0, PODIUM, {
          name: `Podium ${id}`,
          kind: "podium",
        });
      }
      b.box(
        at,
        podium,
        footprint,
        between(rand, 10, spacing * 0.75),
        height,
        0,
        WALLS[Math.floor(rand() * WALLS.length)]!,
        { name: `Tower ${id}`, kind: tall ? "high-rise" : "tower" },
      );
      id++;
    }
  }
  return builders;
}

/** The tiles of a generator, from its parameters (a dataset's `params`). */
export function makePickTileset(
  generator: PickGenerator,
  params: Record<string, number> = {},
): PickTileset {
  const builders = generator === "pick-table" ? table(params) : city(params);
  const tiles: PickTile[] = [];
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  builders.forEach((builder, index) => {
    if (builder.empty) {
      return;
    }
    const mesh = builder.build();
    const count = mesh.design.length / 3;
    // Tile space is east-north-up, glTF's is Y-up: (e, n, u) is (e, u, -n).
    const positions = new Float32Array(mesh.design.length);
    const normals = new Float32Array(mesh.normals.length);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < count; v++) {
      for (let k = 0; k < 3; k++) {
        const value = mesh.design[3 * v + k]!;
        min[k] = Math.min(min[k]!, value);
        max[k] = Math.max(max[k]!, value);
        low[k] = Math.min(low[k]!, value);
        high[k] = Math.max(high[k]!, value);
      }
      positions.set(
        [
          mesh.design[3 * v]!,
          mesh.design[3 * v + 2]!,
          -mesh.design[3 * v + 1]!,
        ],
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
    tiles.push({
      id: `tile-${index}`,
      glb: writeGlb({
        positions,
        normals,
        indices: mesh.indices,
        featureIds: mesh.featureIds,
        features: mesh.features,
        color: [1, 1, 1, 1],
        colors: mesh.colors,
      }),
      box: boxOf(min, max),
      features: mesh.features.length,
      triangles: mesh.indices.length / 3,
    });
  });
  return {
    generator,
    tiles,
    features: tiles.reduce((n, t) => n + t.features, 0),
    triangles: tiles.reduce((n, t) => n + t.triangles, 0),
    box: boxOf(low, high),
  };
}

/** A box from its corners: center, then the half axes along x, y and z. */
function boxOf(min: number[], max: number[]): number[] {
  const c = [0, 1, 2].map((k) => (min[k]! + max[k]!) / 2);
  const h = [0, 1, 2].map((k) => (max[k]! - min[k]!) / 2);
  return [...c, h[0]!, 0, 0, 0, h[1]!, 0, 0, 0, h[2]!];
}

/**
 * The tileset.json: a content-less root over the leaf tiles. `uriOf` names
 * where each tile's GLB is served (the page's object URLs); `transform` is
 * the root's 16-number column-major matrix (east-north-up to Earth-fixed
 * at the site).
 */
export function pickTilesetJson(
  tileset: PickTileset,
  uriOf: (tile: PickTile) => string,
  transform: ArrayLike<number>,
): object {
  const diagonal =
    2 * Math.hypot(tileset.box[3]!, tileset.box[7]!, tileset.box[11]!);
  return tilesetJson(
    {
      id: "root",
      box: tileset.box,
      geometricError: diagonal,
      children: tileset.tiles.map((tile) => ({
        id: tile.id,
        box: tile.box,
        geometricError: 0,
        content: uriOf(tile),
      })),
    },
    { transform: Array.from(transform) },
  );
}
