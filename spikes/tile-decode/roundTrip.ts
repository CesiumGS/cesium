// CS-1794's second way: the reader's tile packed as a glb (the reader's
// minimal writer), then read by 2.0's own glTF parse (packages/core's
// parseGltf, as content takes it today), and what the parse built, seen as
// a decoded tile for the comparison.
import { parseGltf } from "../../packages/core/src/io/gltfParse.ts";
import type { GltfAsset } from "../../packages/core/src/io/gltfTypes.ts";
import {
  MODE_LINES,
  MODE_TRIANGLES,
  type DecodedColumn,
  type DecodedPrimitive,
  type DecodedTile,
} from "./decoded.ts";

/** The address parse is given; the bytes never leave the page. */
const ADDRESS = "http://localhost/cs1794/tile.glb";

/** 2.0's parse of one glb, as content runs it (no images, so no transcode). */
export async function parseGlb(glb: Uint8Array): Promise<GltfAsset> {
  const { asset } = await parseGltf(
    ADDRESS,
    "rgba8",
    async () => new Response(glb as Uint8Array<ArrayBuffer>),
  );
  return asset;
}

/**
 * What 2.0's parse built, as a decoded tile: its draws' meshes in node order
 * (a node per primitive), its property tables' columns. What it leaves out
 * shows as a difference: points ("points not drawn yet"), and the layers' and
 * properties' names, which its tables don't keep (the columns are by ID,
 * `p<n>`, in order). Triangles come back unwelded, one vertex per corner.
 */
export function fromAsset(asset: GltfAsset): DecodedTile {
  const primitives: Array<DecodedPrimitive & { node: number }> = [];
  for (const draw of asset.draws) {
    const mesh = asset.meshes[draw.mesh]!;
    const node = Number(/^n(\d+)\//.exec(draw.path ?? "")?.[1] ?? -1);
    primitives.push({
      node,
      mode: mesh.topology === "line-list" ? MODE_LINES : MODE_TRIANGLES,
      layer: mesh.featureTable ?? -1,
      positions: mesh.positions,
      indices: mesh.indices,
      featureIds: mesh.featureIds ?? new Uint32Array(0),
    });
  }
  primitives.sort((a, b) => a.node - b.node);
  const m = asset.draws[0]?.matrix;
  return {
    origin: m ? [m[12]!, m[13]!, m[14]!] : [0, 0, 0],
    layers: asset.featureTables.map((table) => ({
      name: table.className ?? "",
      featureCount: table.count,
      columns: Object.entries(table.columns).map(
        ([name, values]): DecodedColumn =>
          typeof values[0] === "string"
            ? { name, kind: "string", strings: values as string[] }
            : {
                name,
                kind: "f64",
                values: Float64Array.from(values as number[]),
              },
      ),
    })),
    primitives,
  };
}

/** The nodes (the reader's primitives) the parse drew. */
export function drawnNodes(asset: GltfAsset): Set<number> {
  return new Set(
    asset.draws.map((d) => Number(/^n(\d+)\//.exec(d.path ?? "")?.[1] ?? -1)),
  );
}

/** How many property values the parse built as JavaScript values. */
export function propertyValuesBuilt(asset: GltfAsset): number {
  let n = 0;
  for (const table of asset.featureTables) {
    n += Object.keys(table.columns).length * table.count;
  }
  return n;
}
