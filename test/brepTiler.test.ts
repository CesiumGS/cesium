// CS-305: the b-rep tiler. USD's B-reps become a tileset whose finest level
// holds each b-rep as BENTLEY_brep beside a fallback mesh, with coarse levels
// as plain meshes; the result loads through 2.0's tileset and glTF readers,
// and its fallback meshes lie within their stated chordal error of the b-rep.
// Hermetic: every stage is USDA text written here (spikes/brep-storage's
// writer) and composed by the TypeScript subset reader (spikes/usd-subset/,
// until CS-559 promotes it); nothing from the store, and no network.
import { describe, expect, it, vi } from "vitest";

vi.mock("../packages/core/src/io/decoders.ts", () => ({
  decodeDraco: async () => {
    throw new Error("no Draco");
  },
  transcodeKtx2: async () => {
    throw new Error("no KTX2");
  },
}));

import {
  BrepBuilder,
  evaluateSurface,
  tessellateBrep,
  validateBrep,
  type BrepForm,
  type NurbsCurve,
} from "../packages/core/src/brep/index.ts";
import {
  tileBreps,
  tileUsd,
  type BrepTileset,
  type TileJson,
} from "../packages/core/src/brep/tiler.ts";
import {
  placeForm,
  rigidForm,
} from "../packages/core/src/brep/tilerContent.ts";
import { formBounds } from "../packages/core/src/brep/formBounds.ts";
import { faceTrim } from "../packages/core/src/brep/tessellate.ts";
import { brepGeometry } from "../packages/core/src/geometry/brep.ts";
import { meshGeometry } from "../packages/core/src/geometry/mesh.ts";
import { splitGlb } from "../packages/core/src/io/glb.ts";
import { parseGltf } from "../packages/core/src/io/gltfParse.ts";
import type { GltfAsset } from "../packages/core/src/io/gltfTypes.ts";
import {
  treeFromJson,
  type Tile,
} from "../packages/core/src/streaming/Tile.ts";
import { nurbsSourceOf, recordNurbs } from "../spikes/brep-storage/record.ts";
import { writeBrepArray } from "../spikes/brep-storage/usdWrite.ts";
import { loadLayers, Stage } from "../spikes/usd-subset/compose.ts";
import { cappedCylinderBrep } from "./brepFixtures.ts";

type V3 = [number, number, number];

const line = (a: readonly number[], c: readonly number[]): NurbsCurve => ({
  degree: 1,
  dimension: a.length as 2 | 3,
  count: 2,
  knots: Float64Array.of(0, 0, 1, 1),
  points: Float64Array.from([...a, ...c]),
});

/**
 * A box of side `size` at `origin` (stage units), every face a NURBS, the
 * top (+z) one a rational biquadratic bulging `bulge` outward with its
 * middle control point at weight 2: a closed solid with one curved face.
 */
function pillow(origin: V3, size: number, bulge: number) {
  const faces: [V3, V3, V3][] = [
    [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ],
    [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
  ];
  const form = recordNurbs(() => {
    const b = new BrepBuilder();
    const vertices = new Map<string, number>();
    const vertex = (p: readonly number[]) => {
      const key = p.join();
      let v = vertices.get(key);
      if (v === undefined) {
        v = b.vertex(p);
        vertices.set(key, v);
      }
      return v;
    };
    const edges = new Map<string, { edge: number; start: number }>();
    faces.forEach(([o, x, y], index) => {
      const at = (u: number, v: number) =>
        o.map((c, k) => origin[k]! + size * (c + u * x[k]! + v * y[k]!));
      const corner = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
      const top = index === 1;
      const points: number[] = [];
      const weights: number[] = [];
      const n = top ? 3 : 2;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const p = at(i / (n - 1), j / (n - 1));
          const middle = top && i === 1 && j === 1;
          if (middle) {
            p[2] = p[2]! + bulge;
          }
          points.push(...p);
          weights.push(middle ? 2 : 1);
        }
      }
      const knots = top ? [0, 0, 0, 1, 1, 1] : [0, 0, 1, 1];
      const surface = b.nurbsSurface({
        degreeU: n - 1,
        degreeV: n - 1,
        countU: n,
        countV: n,
        knotsU: Float64Array.from(knots),
        knotsV: Float64Array.from(knots),
        points: Float64Array.from(points),
        ...(top ? { weights: Float64Array.from(weights) } : {}),
      });
      const uv = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      const uses = [0, 1, 2, 3].map((i) => {
        const a = vertex(corner[i]!);
        const c = vertex(corner[(i + 1) % 4]!);
        const key = [Math.min(a, c), Math.max(a, c)].join();
        let e = edges.get(key);
        if (!e) {
          e = {
            edge: b.edge(a, c, {
              curve: line(corner[i]!, corner[(i + 1) % 4]!),
            }),
            start: a,
          };
          edges.set(key, e);
        }
        return {
          edge: e.edge,
          reversed: e.start !== a,
          pcurve: line(uv[i]!, uv[(i + 1) % 4]!),
        };
      });
      const center = origin.map((c) => c + size / 2);
      const mid = at(0.5, 0.5);
      const normal = [
        x[1] * y[2] - x[2] * y[1],
        x[2] * y[0] - x[0] * y[2],
        x[0] * y[1] - x[1] * y[0],
      ];
      const outward = normal.reduce(
        (s, c, k) => s + c * (mid[k]! - center[k]!),
        0,
      );
      b.face(surface, [uses], { reversed: outward < 0 });
    });
    return b.build();
  });
  return { form, source: nurbsSourceOf(form) };
}

type Pillow = { name: string; origin: V3; size: number; bulge: number };

/** One pillow as a USDA BrepArray prim's text. */
function brepBlock({ name, origin, size, bulge }: Pillow): string {
  const { form, source } = pillow(origin, size, bulge);
  const lines = writeBrepArray(name, form, source, { uvCurves: true }).split(
    "\n",
  );
  const start = lines.findIndex((l) => l.startsWith("    def BrepArray"));
  // The writer's text ends with the prim's "    }", World's "}" and "".
  return lines.slice(start, lines.length - 2).join("\n");
}

/** A USDA stage of `World`, an Xform holding `body`. */
function stage(
  body: readonly string[],
  header: { metersPerUnit: number; upAxis: "Y" | "Z" },
  world: readonly string[] = [],
): string {
  return [
    "#usda 1.0",
    "(",
    `    metersPerUnit = ${header.metersPerUnit}`,
    `    upAxis = "${header.upAxis}"`,
    ")",
    "",
    'def Xform "World"',
    "{",
    ...world,
    ...body,
    "}",
    "",
  ].join("\n");
}

/** A USDA stage of BrepArray prims under /World, one per pillow. */
function usda(
  pillows: readonly Pillow[],
  header: { metersPerUnit: number; upAxis: "Y" | "Z" },
): string {
  return stage(pillows.map(brepBlock), header);
}

async function compose(text: string) {
  const bytes = new TextEncoder().encode(text);
  const io = {
    read: (p: string) => Promise.resolve(p === "root.usda" ? bytes : undefined),
    exists: (p: string) => Promise.resolve(p === "root.usda"),
  };
  return new Stage(await loadLayers("root.usda", io), "root.usda").compose();
}

/** Five pillows of 1 to 3 m in a row along x, centered on the origin. */
const ROW = [
  { name: "A", origin: [-9, -0.5, -0.5] as V3, size: 1, bulge: 0.3 },
  { name: "B", origin: [-5, -1, -1] as V3, size: 2, bulge: 0.5 },
  { name: "C", origin: [-1.5, -1.5, -1.5] as V3, size: 3, bulge: 0.8 },
  { name: "D", origin: [3, -1, -1] as V3, size: 2, bulge: 0.2 },
  { name: "E", origin: [7.5, -0.75, -0.75] as V3, size: 1.5, bulge: 0.4 },
];

const BASE = "https://tiles.test/brep/tileset.json";

/** 2.0's readers over the tiler's files: the tile tree, and each tile's glTF. */
function load(tiles: BrepTileset) {
  const warnings = new Set<string>();
  const tree = treeFromJson(tiles.json as never, BASE, undefined, {
    warnings,
  } as never);
  const get = async (url: string) => {
    const path = url.slice(BASE.length - "tileset.json".length);
    const bytes = tiles.files.get(path);
    return bytes
      ? new Response(bytes.slice())
      : new Response(null, { status: 404 });
  };
  const assets = new Map<Tile, Promise<GltfAsset>>();
  const asset = (tile: Tile) => {
    let found = assets.get(tile);
    if (!found) {
      found = parseGltf(tile.contentUrl!, "rgba8", get).then((r) => r.asset);
      assets.set(tile, found);
    }
    return found;
  };
  const all: Tile[] = [];
  const walk = (tile: Tile) => {
    all.push(tile);
    tile.children.forEach(walk);
  };
  walk(tree.root);
  /** The tiler's report on a loaded tile. */
  const report = (tile: Tile) =>
    tiles.tiles.find(
      (t) =>
        t.uri !== undefined && tile.contentUrl === new URL(t.uri, BASE).href,
    )!;
  return {
    root: tree.root,
    tiles: all,
    asset,
    report,
    warnings: [...warnings],
  };
}

/** A form from a tile's frame to the tileset's: moved by the tile's center. */
const fromTile = (form: BrepForm, center: readonly number[]) =>
  placeForm(form, "Y", [-center[0]!, -center[1]!, -center[2]!]);

/** Each typed array of a form, by name. */
function arraysOf(form: BrepForm): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [key, value] of Object.entries(form)) {
    if (ArrayBuffer.isView(value)) {
      out[key] = Array.from(value as unknown as ArrayLike<number>);
    }
  }
  for (const name of ["curves2", "curves3"] as const) {
    for (const [key, value] of Object.entries(form[name])) {
      out[`${name}.${key}`] = Array.from(value as ArrayLike<number>);
    }
  }
  return out;
}

/** Points to check a mesh by: of at most `most` triangles spread over it, the corners, the edges' midpoints and the centers. */
function samples(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  most = 150,
) {
  const out: number[][] = [];
  const p = (i: number) => [0, 1, 2].map((k) => positions[i * 3 + k]!);
  const step = 3 * Math.max(1, Math.ceil(indices.length / 3 / most));
  for (let t = 0; t + 2 < indices.length; t += step) {
    const [a, b, c] = [0, 1, 2].map((k) => p(indices[t + k]!));
    out.push(a!);
    out.push(a!.map((v, k) => (v + b![k]!) / 2));
    out.push(b!.map((v, k) => (v + c![k]!) / 2));
    out.push(c!.map((v, k) => (v + a![k]!) / 2));
    out.push(a!.map((v, k) => (v + b![k]! + c![k]!) / 3));
  }
  return out;
}

/** The distance from a point to the nearest of several geometries. */
function nearest(
  geometries: readonly ReturnType<typeof brepGeometry>[],
  point: readonly number[],
): number {
  let best = Infinity;
  for (const g of geometries) {
    const hit = g.closestPoint(point);
    if (hit) {
      best = Math.min(best, hit.distance);
    }
  }
  return best;
}

/** How far float32 positions of a few meters may round: 2⁻²⁰ m. */
const FLOAT32 = 2 ** -20;

/** A turn about z by `degrees`, then a move by `t`: column-major. */
function turnZ(degrees: number, t: readonly number[] = [0, 0, 0]): number[] {
  const r = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(r), Math.sin(r)];
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, t[0]!, t[1]!, t[2]!, 1];
}

/** A b-rep's size: its box's diagonal, m. */
function sizeOf(form: BrepForm): number {
  const box = formBounds(form);
  return Math.hypot(...box.max.map((v, k) => v - box.min[k]!));
}

/** Points on a b-rep's faces: a grid over each face's domain, inside its trim, and its trim's polygons. */
function facePoints(form: BrepForm, per = 8): number[][] {
  const out: number[][] = [];
  for (let f = 0; f < form.faceSurface.length; f++) {
    const trim = faceTrim(form, f);
    if (!trim) {
      continue;
    }
    const [u0, u1, v0, v1] = trim.domain;
    const s = form.faceSurface[f]!;
    const at = (u: number, v: number) =>
      Array.from(evaluateSurface(form, s, u, v).position);
    for (let i = 0; i <= per; i++) {
      for (let j = 0; j <= per; j++) {
        const u = u0 + ((u1 - u0) * i) / per;
        const v = v0 + ((v1 - v0) * j) / per;
        if (trim.contains(u, v)) {
          out.push(at(u, v));
        }
      }
    }
    for (const loop of trim.loops) {
      for (let k = 0; k + 1 < loop.length; k += 2) {
        out.push(at(loop[k]!, loop[k + 1]!));
      }
    }
  }
  return out;
}

/** The tile JSON whose content is `uri`. */
function jsonOf(json: TileJson, uri: string): TileJson | undefined {
  if (json.content?.uri === uri) {
    return json;
  }
  for (const child of json.children ?? []) {
    const found = jsonOf(child, uri);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** How far glTF positions reach past a tile's box (in the tileset's Z-up axes), m: 0 or less when it holds them. */
function pastBox(json: TileJson, positions: ArrayLike<number>): number {
  const [cx, cy, cz, hx, , , , hy, , , , hz] = json.boundingVolume.box;
  let past = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const t = [positions[i]!, -positions[i + 2]!, positions[i + 1]!];
    past = Math.max(
      past,
      Math.abs(t[0]! - cx!) - hx!,
      Math.abs(t[1]! - cy!) - hy!,
      Math.abs(t[2]! - cz!) - hz!,
    );
  }
  return past;
}

describe("the b-rep tiler, from USD", () => {
  it("writes b-reps beside fallback meshes at the finest level, and plain meshes above", async () => {
    const root = await compose(usda(ROW, { metersPerUnit: 1, upAxis: "Y" }));
    const { read, tiles } = await tileUsd(root, {
      metersPerUnit: 1,
      upAxis: "Y",
      maxBrepsPerTile: 2,
    });
    expect(read.refused).toEqual([]);
    expect(read.breps).toHaveLength(5);
    expect(tiles!.skipped).toEqual([]);
    const report = tiles!.tiles;
    // Every b-rep exactly once at the finest level; every finest tile under coarse ones.
    const finest = report.filter((t) => t.kind === "brep");
    expect(finest.reduce((n, t) => n + t.breps, 0)).toBe(5);
    expect(finest.every((t) => t.geometricError === 0)).toBe(true);
    expect(report.filter((t) => t.kind === "mesh").length).toBeGreaterThan(0);
    expect(report.find((t) => t.depth === 0)!.kind).toBe("mesh");

    for (const t of report) {
      if (t.uri === undefined) {
        continue;
      }
      const { json } = splitGlb(tiles!.files.get(t.uri)!);
      expect(json.extensionsRequired).toBeUndefined();
      if (t.kind === "brep") {
        expect(json.extensionsUsed).toContain("BENTLEY_brep");
        expect(json.extensions.BENTLEY_brep.breps).toHaveLength(t.breps);
      } else {
        expect(json.extensionsUsed).not.toContain("BENTLEY_brep");
        expect(json.extensions.BENTLEY_brep).toBeUndefined();
      }
    }
  });

  it("loads in 2.0: a tree that refines to the b-reps, with each b-rep as the reader read it", async () => {
    const root = await compose(usda(ROW, { metersPerUnit: 1, upAxis: "Y" }));
    const { read, tiles } = await tileUsd(root, {
      metersPerUnit: 1,
      upAxis: "Y",
      maxBrepsPerTile: 2,
    });
    // Centered on the origin, Y up: the forms go into the tiles unmoved.
    expect(tiles!.center).toEqual([0, 0, 0]);
    expect(tiles!.json.root.transform).toBeUndefined();
    const loaded = load(tiles!);
    expect(loaded.warnings).toEqual([]);
    expect(loaded.tiles.length).toBe(tiles!.tiles.length);

    // Errors fall from each tile to its children, to 0 at the leaves.
    for (const tile of loaded.tiles) {
      expect(tile.refine).toBe("REPLACE");
      for (const child of tile.children) {
        expect(child.geometricError).toBeLessThan(tile.geometricError);
      }
      if (tile.children.length === 0) {
        expect(tile.geometricError).toBe(0);
      }
    }

    const byId = new Map(read.breps.map((b) => [`${b.prim}#${b.index}`, b]));
    let seen = 0;
    for (const tile of loaded.tiles.filter((t) => t.contentUrl)) {
      const asset = await loaded.asset(tile);
      const ids = asset.featureTables[0]!.columns.id as string[];
      expect(asset.featureTables[0]!.semantics).toEqual({ id: "ID" });
      if (tile.children.length > 0) {
        expect(asset.breps).toBeUndefined();
        continue;
      }
      expect(asset.breps).toHaveLength(ids.length);
      for (const mesh of asset.meshes) {
        const form = asset.breps![mesh.brep!]!;
        const want = byId.get(ids[mesh.brep!]!)!;
        // Relative to the tile's own center, which its transform adds back.
        const center = loaded.report(tile).center as V3;
        expect(Array.from(tile.transform.slice(12, 15))).toEqual([
          center[0],
          0 - center[2],
          center[1],
        ]);
        expect(arraysOf(form)).toEqual(
          arraysOf(placeForm(want.form, "Y", center)),
        );
        expect(form.ids).toEqual(want.form.ids);
        expect(validateBrep(form)).toEqual([]);
        // The mesh's features name its b-rep.
        expect(new Set(mesh.featureIds)).toEqual(new Set([mesh.brep]));
        seen++;
      }
    }
    expect(seen).toBe(5);
  });

  it("draws the same as the b-rep at the finest level, within the stated chordal error, and coarse levels within theirs", async () => {
    const root = await compose(usda(ROW, { metersPerUnit: 1, upAxis: "Y" }));
    const { tiles } = await tileUsd(root, {
      metersPerUnit: 1,
      upAxis: "Y",
      maxBrepsPerTile: 2,
      fallbackShare: 3e-3,
    });
    const loaded = load(tiles!);
    // Every b-rep and mesh in the tileset's frame: each tile's content moved by its center.
    const forms = new Map<string, BrepForm>();
    for (const tile of loaded.tiles.filter((t) => t.children.length === 0)) {
      const asset = await loaded.asset(tile);
      const ids = asset.featureTables[0]!.columns.id as string[];
      const center = loaded.report(tile).center;
      asset.breps!.forEach((form, i) =>
        forms.set(ids[i]!, fromTile(form!, center)),
      );
    }

    for (const tile of loaded.tiles.filter((t) => t.contentUrl)) {
      const asset = await loaded.asset(tile);
      const stated = loaded.report(tile);
      const bound = stated.chordalError + FLOAT32;
      const ids = asset.featureTables[0]!.columns.id as string[];
      const geometries = ids.map((id) => brepGeometry(forms.get(id)!));
      for (const tileMesh of asset.meshes) {
        // Back in the tileset's frame: a few meters, within FLOAT32 of exact.
        const positions = Float32Array.from(
          tileMesh.positions,
          (v, i) => v + stated.center[i % 3]!,
        );
        const mesh = { ...tileMesh, positions };
        // The mesh lies on the b-reps it draws ...
        let worst = 0;
        for (const point of samples(mesh.positions, mesh.indices)) {
          worst = Math.max(worst, nearest(geometries, point));
        }
        expect(worst, tile.contentUrl).toBeLessThanOrEqual(bound);
        // The stated error: at the finest level, the 0.3% asked of its
        // largest b-rep's size (no face here is trimmed or meets the
        // tessellator's grid cap), and float32 rounding; above it, the
        // tile's geometric error.
        if (tile.children.length === 0) {
          const sizes = ids.map((id) => {
            const box = formBounds(forms.get(id)!);
            return Math.hypot(...box.max.map((v, k) => v - box.min[k]!));
          });
          expect(stated.chordalError).toBeLessThanOrEqual(
            3e-3 * Math.max(...sizes) + FLOAT32,
          );
        } else {
          expect(stated.chordalError).toBe(tile.geometricError);
        }
        // ... and covers them: the vertices of a finer tessellation of each,
        // which lie on its surfaces, lie within the error of the mesh.
        const drawn = meshGeometry({
          positions: mesh.positions,
          indices: mesh.indices,
        });
        const kept =
          tile.children.length === 0 ? [ids[mesh.brep!]!] : (ids as string[]);
        for (const id of kept) {
          const dense = tessellateBrep(forms.get(id)!, {
            tolerance: stated.chordalError / 2,
          });
          const p = dense.faces.positions;
          let far = 0;
          const step = 3 * Math.max(1, Math.ceil(p.length / 3 / 150));
          for (let i = 0; i < p.length; i += step) {
            const point = [0, 1, 2].map((k) => dense.origin[k]! + p[i + k]!);
            far = Math.max(far, drawn.closestPoint(point)!.distance);
          }
          expect(far, `${tile.contentUrl} ${id}`).toBeLessThanOrEqual(bound);
        }
      }
    }
  }, 120_000);

  it("keeps each coarse level at least twice as coarse as the levels below it, whatever share is asked", async () => {
    const root = await compose(usda(ROW, { metersPerUnit: 1, upAxis: "Y" }));
    // A coarse share this small would put a parent finer than its children.
    const { tiles } = await tileUsd(root, {
      metersPerUnit: 1,
      upAxis: "Y",
      maxBrepsPerTile: 2,
      fallbackShare: 0.02,
      coarseShare: 1e-4,
    });
    const check = (json: TileJson): number => {
      const below = (json.children ?? []).map(check);
      const own =
        json.geometricError ||
        tiles!.tiles.find((t) => t.uri === json.content?.uri)!.chordalError;
      for (const error of below) {
        expect(json.geometricError).toBeGreaterThanOrEqual(2 * error);
      }
      return own;
    };
    check(tiles!.json.root);
  });

  it("leaves a b-rep smaller than a coarse level's error out of that level, and keeps it at the finest", async () => {
    const pillows = [
      ...ROW,
      { name: "Bolt", origin: [0, 0, 2] as V3, size: 0.02, bulge: 0.005 },
    ];
    const root = await compose(
      usda(pillows, { metersPerUnit: 1, upAxis: "Y" }),
    );
    const { tiles } = await tileUsd(root, {
      metersPerUnit: 1,
      upAxis: "Y",
      maxBrepsPerTile: 2,
    });
    const top = tiles!.tiles.find((t) => t.depth === 0)!;
    expect(top.dropped).toBeGreaterThanOrEqual(1);
    expect(top.geometricError).toBeGreaterThanOrEqual(0.02 * Math.sqrt(3));
    const finest = tiles!.tiles.filter((t) => t.kind === "brep");
    expect(finest.reduce((n, t) => n + t.breps, 0)).toBe(6);
  });

  it("turns a Z-up stage in centimeters upright, relative to a center the root's transform adds back", async () => {
    // 5 km east and 2 km north of the stage's origin, in centimeters.
    const far = ROW.map((p) => ({
      ...p,
      origin: [
        (p.origin[0] + 5000) * 100,
        (p.origin[1] + 2000) * 100,
        p.origin[2] * 100,
      ] as V3,
      size: p.size * 100,
      bulge: p.bulge * 100,
    }));
    const root = await compose(usda(far, { metersPerUnit: 0.01, upAxis: "Z" }));
    const { read, tiles } = await tileUsd(root, {
      metersPerUnit: 0.01,
      upAxis: "Z",
      maxBrepsPerTile: 2,
    });
    // glTF's axes: (x, y, z) to (x, z, −y), centered in whole meters.
    expect(tiles!.center).toEqual([5000, 0, -2000]);
    const transform = tiles!.json.root.transform!;
    expect(transform.slice(12)).toEqual([5000, 2000, 0, 1]);

    const loaded = load(tiles!);
    const byId = new Map(read.breps.map((b) => [`${b.prim}#${b.index}`, b]));
    for (const tile of loaded.tiles.filter((t) => t.children.length === 0)) {
      const asset = await loaded.asset(tile);
      const ids = asset.featureTables[0]!.columns.id as string[];
      const center = loaded.report(tile).center;
      for (const mesh of asset.meshes) {
        const form = fromTile(asset.breps![mesh.brep!]!, center);
        const source = byId.get(ids[mesh.brep!]!)!.form;
        expect(validateBrep(form)).toEqual([]);
        // Each face at the same (u, v): the source's point, turned and moved.
        for (let f = 0; f < form.faceSurface.length; f++) {
          const s = form.faceSurface[f]!;
          for (const [u, v] of [
            [0.25, 0.25],
            [0.5, 0.5],
            [0.75, 0.1],
          ]) {
            const got = evaluateSurface(form, s, u!, v!).position;
            const p = evaluateSurface(source, s, u!, v!).position;
            const want = [p[0]! - 5000, p[2]!, -p[1]! + 2000];
            for (let k = 0; k < 3; k++) {
              expect(Math.abs(got[k]! - want[k]!)).toBeLessThan(1e-9);
            }
          }
        }
      }
    }
    // Tile boxes in the tileset's axes hold their content, turned upright.
    const check = (json: TileJson, content?: Float32Array) => {
      const [cx, cy, cz, hx, , , , hy, , , , hz] = json.boundingVolume.box;
      if (content) {
        for (let i = 0; i < content.length; i += 3) {
          const t = [content[i]!, -content[i + 2]!, content[i + 1]!];
          expect(Math.abs(t[0]! - cx!)).toBeLessThanOrEqual(hx! + FLOAT32);
          expect(Math.abs(t[1]! - cy!)).toBeLessThanOrEqual(hy! + FLOAT32);
          expect(Math.abs(t[2]! - cz!)).toBeLessThanOrEqual(hz! + FLOAT32);
        }
      }
    };
    const walk = async (json: TileJson) => {
      if (json.content) {
        const tile = loaded.tiles.find((t) =>
          t.contentUrl!.endsWith(json.content!.uri),
        )!;
        for (const mesh of (await loaded.asset(tile)).meshes) {
          check(json, mesh.positions);
        }
      }
      for (const child of json.children ?? []) {
        await walk(child);
      }
    };
    await walk(tiles!.json.root);
  });

  it("puts the placement before the center", async () => {
    const root = await compose(
      usda(ROW.slice(0, 1), { metersPerUnit: 1, upAxis: "Z" }),
    );
    const placement = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 100, 200, 300, 1];
    const { tiles } = await tileUsd(root, {
      metersPerUnit: 1,
      upAxis: "Z",
      placement,
    });
    // Pillow A's middle is x = −8.5 in the stage: center (−8, 0, 0), as Math.round rounds.
    expect(tiles!.center).toEqual([-8, 0, 0]);
    // A turn of 90° about z, then (100, 200, 300): (−8, 0, 0) goes to (100, 192, 300).
    expect(tiles!.json.root.transform).toEqual([
      0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 100, 192, 300, 1,
    ]);
    // One b-rep: a coarse root over one finest tile.
    expect(tiles!.tiles.map((t) => [t.depth, t.kind])).toEqual([
      [1, "brep"],
      [0, "mesh"],
    ]);
  });

  it("passes the reader's refusals through, and tiles the rest", async () => {
    const text = usda(ROW.slice(0, 2), { metersPerUnit: 1, upAxis: "Y" })
      // Break B: an edge use names an edge that doesn't exist.
      .replace(
        /(def BrepArray "B"[\s\S]*?edgeuse:edgeIndex = \[)(\d+)/,
        "$1999",
      );
    const { read, tiles } = await tileUsd(await compose(text), {
      metersPerUnit: 1,
      upAxis: "Y",
    });
    expect(read.refused.map((r) => r.prim)).toEqual(["/World/B"]);
    expect(tiles!.tiles.filter((t) => t.kind === "brep")[0]!.breps).toBe(1);
  });

  it("refuses options it can't use, before reading", async () => {
    const root = await compose(
      usda(ROW.slice(0, 1), { metersPerUnit: 1, upAxis: "Y" }),
    );
    await expect(tileUsd(root, { metersPerUnit: 1 } as never)).rejects.toThrow(
      TypeError,
    );
    await expect(
      tileUsd(root, { metersPerUnit: 1, upAxis: "X" } as never),
    ).rejects.toThrow(/upAxis/);
    for (const bad of [
      { fallbackShare: 0 },
      { coarseShare: 1 },
      { maxBrepsPerTile: 0.5 },
      { placement: [1, 2, 3] },
      // A scale of 2: not a turn and a move.
      { placement: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1] },
    ]) {
      await expect(
        tileUsd(root, { metersPerUnit: 1, upAxis: "Y", ...bad }),
        JSON.stringify(bad),
      ).rejects.toThrow(TypeError);
    }
  });
});

describe("the b-rep tiler's stated error", () => {
  it("states a trimmed face's real error both ways, and its tiles' boxes hold it, however the cylinder is turned about its axis", async () => {
    // Turned about its axis, the grid meets the trim in other places.
    for (const degrees of [0, 20]) {
      const form = rigidForm(cappedCylinderBrep(), turnZ(degrees));
      const tiles = tileBreps([{ id: "can", form }], { upAxis: "Z" });
      const loaded = load(tiles);
      const leaf = loaded.tiles.find((t) => t.children.length === 0)!;
      // The b-rep in the tileset's frame.
      const brep = fromTile(
        (await loaded.asset(leaf)).breps![0]!,
        loaded.report(leaf).center,
      );
      for (const tile of loaded.tiles.filter((t) => t.contentUrl)) {
        const report = loaded.report(tile);
        const label = `${degrees}°, ${report.kind}`;
        const here = placeForm(brep, "Y", report.center as V3);
        const g = brepGeometry(here);
        for (const mesh of (await loaded.asset(tile)).meshes) {
          // The mesh on the b-rep: every vertex, where a triangle past the
          // trim reaches farthest, and points across the triangles.
          let worst = 0;
          for (let i = 0; i < mesh.positions.length; i += 3) {
            const p = [0, 1, 2].map((k) => mesh.positions[i + k]!);
            worst = Math.max(worst, g.closestPoint(p)!.distance);
          }
          for (const point of samples(mesh.positions, mesh.indices)) {
            worst = Math.max(worst, g.closestPoint(point)!.distance);
          }
          expect(worst, label).toBeLessThanOrEqual(report.chordalError);
          if (report.kind === "brep") {
            // The trim, not the surface, sets this error: well past the 0.1% asked.
            expect(worst, label).toBeGreaterThan(5e-3 * sizeOf(here));
          }
          // The b-rep on the mesh: its faces' points, up to their trims.
          const drawn = meshGeometry({
            positions: mesh.positions,
            indices: mesh.indices,
          });
          let far = 0;
          for (const point of facePoints(here)) {
            far = Math.max(far, drawn.closestPoint(point)!.distance);
          }
          expect(far, label).toBeLessThanOrEqual(report.chordalError);
          // The tile's box holds the mesh.
          const json = jsonOf(tiles.json.root, report.uri!)!;
          expect(pastBox(json, mesh.positions), label).toBeLessThanOrEqual(0);
        }
      }
    }
  }, 120_000);

  it("coarsens trimmed faces level by level", () => {
    const cylinder = cappedCylinderBrep();
    const inputs = [];
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        inputs.push({
          id: `${i},${j}`,
          form: rigidForm(cylinder, turnZ(0, [3 * i, 3 * j, 0])),
        });
      }
    }
    const tiles = tileBreps(inputs, { upAxis: "Z" });
    const byDepth: number[] = [];
    for (const t of tiles.tiles) {
      byDepth[t.depth] = (byDepth[t.depth] ?? 0) + t.triangles;
    }
    // 64 b-reps, 16 to a leaf: four leaves at depth 2, under two levels.
    expect(
      tiles.tiles.filter((t) => t.kind === "brep").map((t) => t.depth),
    ).toEqual([2, 2, 2, 2]);
    expect(byDepth[1]!).toBeLessThan(byDepth[2]! / 2);
    expect(byDepth[0]!).toBeLessThan(byDepth[1]! / 2);
    // Every level draws every cylinder.
    expect(tiles.tiles.every((t) => t.dropped === 0)).toBe(true);
  }, 120_000);

  it("keeps a run of small b-reps that is large on screen, and leaves out a lone one", async () => {
    // A pipe run 12 m long of 5 cm segments, each smaller than the root's error.
    const run = Array.from({ length: 240 }, (_, i) => ({
      id: `run${i}`,
      form: pillow([i * 0.05, 0, 0], 0.05, 0.01).form,
    }));
    const lone = { id: "lone", form: pillow([6, 5, 0], 0.05, 0.01).form };
    const tiles = tileBreps([...run, lone], { upAxis: "Y" });
    const top = tiles.tiles.find((t) => t.depth === 0)!;
    expect(top.geometricError).toBeGreaterThan(sizeOf(run[0]!.form));
    expect(top.breps).toBe(240);
    expect(top.dropped).toBe(1);
    // The root's mesh covers the run: every segment's corners within its error.
    const loaded = load(tiles);
    const drawn = (await loaded.asset(loaded.root)).meshes[0]!;
    const g = meshGeometry({
      positions: drawn.positions,
      indices: drawn.indices,
    });
    let far = 0;
    for (const { form } of run) {
      // Two opposite corners of each segment.
      const box = formBounds(form);
      for (const corner of [box.min, box.max]) {
        const point = [0, 1, 2].map((k) => corner[k]! - tiles.center[k]!);
        far = Math.max(far, g.closestPoint(point)!.distance);
      }
    }
    expect(far).toBeLessThanOrEqual(top.geometricError);
  }, 120_000);

  it("keeps float32 precision on a stage 20 km across, and states the rounding where one tile spans it", async () => {
    const inputs = [-10_000, 0, 10_000].map((x, i) => ({
      id: `p${i}`,
      form: pillow([x, 0, 0], 1, 0.3).form,
    }));
    const size = sizeOf(inputs[0]!.form);
    for (const most of [1, 16]) {
      const tiles = tileBreps(inputs, { upAxis: "Y", maxBrepsPerTile: most });
      const loaded = load(tiles);
      for (const tile of loaded.tiles.filter((t) => t.children.length === 0)) {
        const report = loaded.report(tile);
        const asset = await loaded.asset(tile);
        // The tile's transforms add its center back.
        expect(Array.from(tile.transform.slice(12, 15))).toEqual(
          [0, 1, 2]
            .map((k) => report.center[k]! + tiles.center[k]!)
            .map((v, k, c) => (k === 0 ? v : k === 1 ? -c[2]! : c[1]!) + 0),
        );
        for (const mesh of asset.meshes) {
          const g = brepGeometry(asset.breps![mesh.brep!]!);
          let worst = 0;
          const step = 3 * Math.max(1, Math.ceil(mesh.positions.length / 1200));
          for (let i = 0; i < mesh.positions.length; i += step) {
            const p = [0, 1, 2].map((k) => mesh.positions[i + k]!);
            worst = Math.max(worst, g.closestPoint(p)!.distance);
          }
          expect(worst, `${most}`).toBeLessThanOrEqual(report.chordalError);
        }
        if (most === 1) {
          // Each b-rep's tile is relative to its own center: the rounding is
          // far below the 0.1% of its size asked.
          expect(report.chordalError).toBeLessThanOrEqual(1e-3 * size + 1e-6);
        } else {
          // One tile 20 km across: float32 rounds by up to 0.5 mm there, and
          // the stated error says so.
          expect(report.chordalError).toBeGreaterThan(1e-3 * size + 1e-4);
        }
      }
    }
  }, 120_000);
});

describe("the b-rep tiler, prim transforms", () => {
  it("places each b-rep by its prim's world transform, in meters, and skips one that scales", async () => {
    // Pillow A in centimeters, under World (moved 100 m east, 20 m north)
    // and Moved (5 m up, then a quarter turn about z).
    const a = {
      name: "A",
      origin: [-900, -50, -50] as V3,
      size: 100,
      bulge: 30,
    };
    const b = { ...a, name: "B", origin: [0, 0, 0] as V3 };
    const text = stage(
      [
        'def Xform "Moved"',
        "{",
        "    double3 xformOp:translate = (0, 0, 500)",
        "    float xformOp:rotateZ = 90",
        '    uniform token[] xformOpOrder = ["xformOp:translate", "xformOp:rotateZ"]',
        brepBlock(a),
        "}",
        'def Xform "Scaled"',
        "{",
        "    double3 xformOp:scale = (2, 2, 2)",
        '    uniform token[] xformOpOrder = ["xformOp:scale"]',
        brepBlock(b),
        "}",
      ],
      { metersPerUnit: 0.01, upAxis: "Z" },
      [
        "    double3 xformOp:translate = (10000, 2000, 0)",
        '    uniform token[] xformOpOrder = ["xformOp:translate"]',
      ],
    );
    const { read, tiles, skipped } = await tileUsd(await compose(text), {
      metersPerUnit: 0.01,
      upAxis: "Z",
    });
    expect(read.breps.map((r) => r.prim)).toEqual([
      "/World/Moved/A",
      "/World/Scaled/B",
    ]);
    expect(skipped).toEqual([
      { id: "/World/Scaled/B#0", reason: expect.stringMatching(/scales/) },
    ]);
    expect(tiles!.skipped).toEqual(skipped);

    const loaded = load(tiles!);
    const leaf = loaded.tiles.find((t) => t.children.length === 0)!;
    const asset = await loaded.asset(leaf);
    expect(asset.featureTables[0]!.columns.id).toEqual(["/World/Moved/A#0"]);
    // Back to the stage's axes (Z up) and its origin, in meters.
    const center = loaded
      .report(leaf)
      .center.map((v, k) => v + tiles!.center[k]!);
    const form = fromTile(asset.breps![0]!, center);
    const source = read.breps[0]!.form;
    for (let f = 0; f < form.faceSurface.length; f++) {
      const s = form.faceSurface[f]!;
      for (const [u, v] of [
        [0.25, 0.25],
        [0.5, 0.5],
        [0.75, 0.1],
      ]) {
        const g = evaluateSurface(form, s, u!, v!).position;
        const got = [g[0]!, 0 - g[2]!, g[1]!];
        const p = evaluateSurface(source, s, u!, v!).position;
        // A quarter turn about z, then (100, 20, 5) m.
        const want = [-p[1]! + 100, p[0]! + 20, p[2]! + 5];
        for (let k = 0; k < 3; k++) {
          expect(Math.abs(got[k]! - want[k]!)).toBeLessThan(1e-9);
        }
      }
    }
    expect(validateBrep(form)).toEqual([]);
  });

  it("reads each xformOp the same way: a quarter turn about z and a move, written six ways", async () => {
    const pillowAt = (name: string) => brepBlock({ ...ROW[0]!, name });
    const xform = (
      name: string,
      attributes: readonly string[],
      body: string,
    ) => [`def Xform "${name}"`, "{", ...attributes, body, "}"];
    const s45 = Math.SQRT1_2;
    const text = stage(
      [
        ...xform(
          "T",
          [
            "    double3 xformOp:translate = (1, 2, 3)",
            "    float xformOp:rotateZ = 90",
            '    uniform token[] xformOpOrder = ["xformOp:translate", "xformOp:rotateZ"]',
          ],
          pillowAt("A"),
        ),
        ...xform(
          "Q",
          [
            "    double3 xformOp:translate = (1, 2, 3)",
            `    quatd xformOp:orient = (${s45}, 0, 0, ${s45})`,
            '    uniform token[] xformOpOrder = ["xformOp:translate", "xformOp:orient"]',
          ],
          pillowAt("A"),
        ),
        ...xform(
          "M",
          [
            "    matrix4d xformOp:transform = ( (0, 1, 0, 0), (-1, 0, 0, 0), (0, 0, 1, 0), (1, 2, 3, 1) )",
            '    uniform token[] xformOpOrder = ["xformOp:transform"]',
          ],
          pillowAt("A"),
        ),
        ...xform(
          "E",
          [
            "    double3 xformOp:translate:here = (1, 2, 3)",
            "    float3 xformOp:rotateXYZ = (0, 0, 90)",
            '    uniform token[] xformOpOrder = ["xformOp:translate:here", "xformOp:rotateXYZ"]',
          ],
          pillowAt("A"),
        ),
        ...xform(
          "I",
          [
            "    double3 xformOp:translate = (-1, -2, -3)",
            "    float xformOp:rotateZ = 90",
            '    uniform token[] xformOpOrder = ["!invert!xformOp:translate", "xformOp:rotateZ"]',
          ],
          pillowAt("A"),
        ),
        // A scaled parent, which its child's reset sets aside.
        ...xform(
          "Big",
          [
            "    double3 xformOp:scale = (3, 3, 3)",
            '    uniform token[] xformOpOrder = ["xformOp:scale"]',
          ],
          xform(
            "R",
            [
              "    double3 xformOp:translate = (1, 2, 3)",
              "    float xformOp:rotateZ = 90",
              '    uniform token[] xformOpOrder = ["!resetXformStack!", "xformOp:translate", "xformOp:rotateZ"]',
            ],
            pillowAt("A"),
          ).join("\n"),
        ),
      ],
      { metersPerUnit: 1, upAxis: "Z" },
    );
    const { read, tiles, skipped } = await tileUsd(await compose(text), {
      metersPerUnit: 1,
      upAxis: "Z",
    });
    expect(read.breps).toHaveLength(6);
    expect(skipped).toEqual([]);
    // Every b-rep back in the tileset's frame, by its prim.
    const loaded = load(tiles!);
    const placed = new Map<string, Float64Array>();
    for (const tile of loaded.tiles.filter((t) => t.children.length === 0)) {
      const asset = await loaded.asset(tile);
      const ids = asset.featureTables[0]!.columns.id as string[];
      asset.breps!.forEach((form, i) =>
        placed.set(
          ids[i]!,
          fromTile(form!, loaded.report(tile).center).vertexPosition,
        ),
      );
    }
    const source = read.breps[0]!.form.vertexPosition;
    for (const prim of ["T", "Q", "M", "E", "I", "Big/R"]) {
      const got = placed.get(`/World/${prim}/A#0`)!;
      for (let i = 0; i < source.length; i += 3) {
        // Stage (x, y, z) turned a quarter about z and moved by (1, 2, 3), in glTF's axes, from the center.
        const stagePoint = [
          1 - source[i + 1]!,
          2 + source[i]!,
          3 + source[i + 2]!,
        ];
        const want = [stagePoint[0]!, stagePoint[2]!, -stagePoint[1]!].map(
          (v, k) => v - tiles!.center[k]!,
        );
        for (let k = 0; k < 3; k++) {
          expect(Math.abs(got[i + k]! - want[k]!), prim).toBeLessThan(1e-9);
        }
      }
    }
  });

  /** Each b-rep's vertices in the tileset's frame (glTF's axes, from its center), by ID. */
  async function placedVertices(tiles: BrepTileset) {
    const loaded = load(tiles);
    const placed = new Map<string, Float64Array>();
    for (const tile of loaded.tiles.filter((t) => t.children.length === 0)) {
      const asset = await loaded.asset(tile);
      const ids = asset.featureTables[0]!.columns.id as string[];
      asset.breps!.forEach((form, i) =>
        placed.set(
          ids[i]!,
          fromTile(form!, loaded.report(tile).center).vertexPosition,
        ),
      );
    }
    return placed;
  }

  /** A turn about x, y or z by `degrees`, as three rows (column vectors, right-handed). */
  const turnRows = (axis: "x" | "y" | "z", degrees: number): number[][] => {
    const r = (degrees * Math.PI) / 180;
    const [c, s] = [Math.cos(r), Math.sin(r)];
    return axis === "x"
      ? [
          [1, 0, 0],
          [0, c, -s],
          [0, s, c],
        ]
      : axis === "y"
        ? [
            [c, 0, s],
            [0, 1, 0],
            [-s, 0, c],
          ]
        : [
            [c, -s, 0],
            [s, c, 0],
            [0, 0, 1],
          ];
  };
  const times = (a: number[][], b: number[][]): number[][] =>
    a.map((row) =>
      [0, 1, 2].map((j) => row.reduce((sum, v, k) => sum + v * b[k]![j]!, 0)),
    );

  /** Checks each source vertex, turned by `rows` and moved by `move` in a Z-up stage in meters, against where the tileset put it. */
  function expectPlaced(
    got: Float64Array,
    source: Float64Array,
    rows: number[][],
    move: readonly number[],
    center: readonly number[],
    label: string,
  ) {
    for (let i = 0; i < source.length; i += 3) {
      const p = [source[i]!, source[i + 1]!, source[i + 2]!];
      const s = rows.map(
        (row, k) =>
          row[0]! * p[0]! + row[1]! * p[1]! + row[2]! * p[2]! + move[k]!,
      );
      // The stage's (x, y, z) in glTF's axes, from the center.
      const want = [s[0]!, s[2]!, -s[1]!].map((v, k) => v - center[k]!);
      for (let k = 0; k < 3; k++) {
        expect(Math.abs(got[i + k]! - want[k]!), label).toBeLessThan(1e-9);
      }
    }
  }

  it("composes rotateXYZ as x first, then y, then z, and rotateZYX the other way", async () => {
    const body = (name: string, op: string) => [
      `def Xform "${name}"`,
      "{",
      "    double3 xformOp:translate = (1, 2, 3)",
      `    double3 xformOp:${op} = (30, 45, 60)`,
      `    uniform token[] xformOpOrder = ["xformOp:translate", "xformOp:${op}"]`,
      brepBlock({ ...ROW[0]!, name: "A" }),
      "}",
    ];
    const text = stage(
      [...body("XYZ", "rotateXYZ"), ...body("ZYX", "rotateZYX")],
      { metersPerUnit: 1, upAxis: "Z" },
    );
    const { read, tiles, skipped } = await tileUsd(await compose(text), {
      metersPerUnit: 1,
      upAxis: "Z",
    });
    expect(skipped).toEqual([]);
    const placed = await placedVertices(tiles!);
    const source = read.breps[0]!.form.vertexPosition;
    const [x, y, z] = [turnRows("x", 30), turnRows("y", 45), turnRows("z", 60)];
    // Column vectors: the turn applied first is the rightmost.
    expectPlaced(
      placed.get("/World/XYZ/A#0")!,
      source,
      times(z, times(y, x)),
      [1, 2, 3],
      tiles!.center,
      "rotateXYZ",
    );
    expectPlaced(
      placed.get("/World/ZYX/A#0")!,
      source,
      times(x, times(y, z)),
      [1, 2, 3],
      tiles!.center,
      "rotateZYX",
    );
  });

  it("applies turns authored in float32 as exact turns, and still skips a shear or an uneven scale", async () => {
    // A 45° turn about z, each entry rounded to float32 as a float32 exporter writes it.
    const c = Math.fround(Math.SQRT1_2);
    // A float32 scale of 0.01 under a scale of 100: a product of 1 − 2.2 × 10⁻⁸.
    const hundredth = Math.fround(0.01);
    const pillowAt = brepBlock({ ...ROW[0]!, name: "A" });
    const text = stage(
      [
        'def Xform "F"',
        "{",
        `    matrix4d xformOp:transform = ( (${c}, ${c}, 0, 0), (${-c}, ${c}, 0, 0), (0, 0, 1, 0), (1, 2, 3, 1) )`,
        '    uniform token[] xformOpOrder = ["xformOp:transform"]',
        pillowAt,
        "}",
        'def Xform "Big"',
        "{",
        "    double3 xformOp:scale = (100, 100, 100)",
        '    uniform token[] xformOpOrder = ["xformOp:scale"]',
        'def Xform "Small"',
        "{",
        `    double3 xformOp:scale = (${hundredth}, ${hundredth}, ${hundredth})`,
        '    uniform token[] xformOpOrder = ["xformOp:scale"]',
        pillowAt,
        "}",
        "}",
        'def Xform "Shear"',
        "{",
        "    matrix4d xformOp:transform = ( (1, 0, 0, 0), (0.01, 1, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1) )",
        '    uniform token[] xformOpOrder = ["xformOp:transform"]',
        pillowAt,
        "}",
        'def Xform "Squash"',
        "{",
        "    double3 xformOp:scale = (1, 1, 1.0001)",
        '    uniform token[] xformOpOrder = ["xformOp:scale"]',
        pillowAt,
        "}",
      ],
      { metersPerUnit: 1, upAxis: "Z" },
    );
    const { read, tiles, skipped } = await tileUsd(await compose(text), {
      metersPerUnit: 1,
      upAxis: "Z",
    });
    expect(read.breps).toHaveLength(4);
    expect(skipped).toEqual([
      { id: "/World/Shear/A#0", reason: expect.stringMatching(/scales/) },
      { id: "/World/Squash/A#0", reason: expect.stringMatching(/scales/) },
    ]);
    const placed = await placedVertices(tiles!);
    const source = read.breps[0]!.form.vertexPosition;
    // Snapped to the exact turn: the float32 matrix is 45° times 1 − 1.7 × 10⁻⁸,
    // which would move points 10 m out by 1.7 × 10⁻⁷ m.
    expectPlaced(
      placed.get("/World/F/A#0")!,
      source,
      turnRows("z", 45),
      [1, 2, 3],
      tiles!.center,
      "float32 turn",
    );
    expectPlaced(
      placed.get("/World/Big/Small/A#0")!,
      source,
      turnRows("z", 0),
      [0, 0, 0],
      tiles!.center,
      "scales that cancel",
    );
  });

  it("takes a placement in float32, snapped to the nearest turn", () => {
    const placement = Float32Array.from(turnZ(30, [100, 200, 300]));
    const tiles = tileBreps(
      [{ id: "a", form: pillow([0, 0, 0], 1, 0.3).form }],
      { upAxis: "Z", placement },
    );
    const m = tiles.json.root.transform!;
    const column = (j: number) => [m[j * 4]!, m[j * 4 + 1]!, m[j * 4 + 2]!];
    const dot = (a: number[], b: number[]) =>
      a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        expect(
          Math.abs(dot(column(i), column(j)) - (i === j ? 1 : 0)),
        ).toBeLessThan(1e-12);
      }
    }
    // Within float32's rounding of the turn asked.
    turnZ(30).forEach((v, k) => {
      if (k < 12) {
        expect(Math.abs(m[k]! - v)).toBeLessThan(1e-6);
      }
    });
  });
});

describe("tileBreps", () => {
  it("splits b-reps whose centers coincide by their order", () => {
    const { form } = pillow([0, 0, 0], 1, 0.2);
    const tiles = tileBreps(
      Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, form })),
      { upAxis: "Y" },
    );
    const finest = tiles.tiles.filter((t) => t.kind === "brep");
    expect(finest.every((t) => t.breps <= 16)).toBe(true);
    expect(finest.reduce((n, t) => n + t.breps, 0)).toBe(40);
  });

  it("skips a b-rep with no extent or no triangles, says why, and tiles the rest", () => {
    const { form } = pillow([0, 0, 0], 1, 0.2);
    const empty = new BrepBuilder().build();
    const tiles = tileBreps(
      [
        { id: "empty", form: empty },
        { id: "pillow", form },
      ],
      { upAxis: "Z" },
    );
    expect(tiles.skipped.map((s) => s.id)).toEqual(["empty"]);
    expect(tiles.skipped[0]!.reason).toMatch(/bounds|extent/);
    expect(() =>
      tileBreps([{ id: "empty", form: empty }], { upAxis: "Z" }),
    ).toThrow(/no b-rep to tile/);
  });
});

describe("placeForm", () => {
  it("is the identity for a Y-up form with no move, and turns Z up exactly", () => {
    const { form } = pillow([1, 2, 3], 2, 0.5);
    expect(placeForm(form, "Y", [0, 0, 0])).toBe(form);
    const turned = placeForm(form, "Z", [0, 0, 0]);
    const p = form.vertexPosition;
    const q = turned.vertexPosition;
    for (let i = 0; i < p.length; i += 3) {
      expect([q[i], q[i + 1], q[i + 2]]).toEqual([
        p[i],
        p[i + 2],
        0 - p[i + 1]!,
      ]);
    }
    expect(validateBrep(turned)).toEqual([]);
    // A free-form surface's frame stays all zeros, even when moved.
    const moved = placeForm(form, "Z", [10, 20, 30]);
    expect(Array.from(moved.surfaceFrame).every((v) => v === 0)).toBe(true);
    expect(validateBrep(moved)).toEqual([]);
  });
});
