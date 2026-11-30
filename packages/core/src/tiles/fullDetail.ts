/**
 * Full-detail content of a 3D Tiles tileset, without streaming: every leaf
 * content under REPLACE refinement and every content under ADD, with tile
 * transforms accumulated and external tilesets followed. A stand-in for the
 * parity page and the viewer until M2's streaming and tile selection.
 */
import {
  childResource,
  composeUrl,
  fetchResource,
  RequestScope,
  rootResource,
  type ResourceRef,
} from "../io/requestPath.ts";
import * as m4 from "../math/mat4.ts";

/* eslint-disable @typescript-eslint/no-explicit-any -- tileset JSON is untyped */
type Json = any;

export interface TileContent {
  /**
   * The content's URL as the request path sends it (CS-1626): its own
   * address with the query it inherits from the root on the root's origin,
   * for the host's own load of it.
   */
  url: string;
  transform: Float64Array;
}

/**
 * Full-detail content of a tileset: leaf contents under REPLACE refinement,
 * every content under ADD, with tile transforms accumulated; external
 * tilesets are followed. Implicit tiling is M2.
 */
export async function collectFullDetailContents(
  url: string,
  headers: Record<string, string> | undefined,
  parent: Float64Array,
  out: TileContent[],
  warnings: Set<string>,
): Promise<void> {
  // One request scope for the walk (CS-1626): the root's keys and its
  // headers, bound to its origin; each JSON a resource under the one that
  // named it.
  const scope = new RequestScope({ root: url, headers });
  try {
    await collect(rootResource(scope), parent, out, warnings);
  } finally {
    scope.release();
  }
}

async function collect(
  json: ResourceRef,
  parent: Float64Array,
  out: TileContent[],
  warnings: Set<string>,
): Promise<void> {
  const response = await fetchResource(json, { kind: "tileset" });
  if (!response.ok || !response.bytes) {
    throw new Error(`tileset JSON request failed (${response.status})`);
  }
  const tileset: Json = JSON.parse(new TextDecoder().decode(response.bytes));
  const up = tileset.asset?.gltfUpAxis;
  if (up && up !== "Y") {
    warnings.add(`gltfUpAxis ${up} not supported (treated as Y)`);
  }
  const walk = async (
    tile: Json,
    parentTransform: Float64Array,
    inherited: string,
  ) => {
    const transform = tile.transform
      ? m4.multiply(
          m4.mat4(),
          parentTransform,
          Float64Array.from(tile.transform),
        )
      : parentTransform;
    const refine: string = tile.refine ?? inherited;
    if (tile.implicitTiling) {
      warnings.add("implicit tiling not supported yet (M2)");
    }
    const children: Json[] = tile.children ?? [];
    const contents: Json[] = tile.content
      ? [tile.content]
      : (tile.contents ?? []);
    for (const content of contents) {
      const uri: string = content.uri ?? content.url;
      const named = childResource(json, uri);
      if (/\.json(\?|$)/i.test(uri)) {
        await collect(named, transform, out, warnings);
      } else if (children.length === 0 || refine === "ADD") {
        out.push({ url: composeUrl(named), transform });
      }
    }
    for (const child of children) {
      await walk(child, transform, refine);
    }
  };
  await walk(tileset.root, parent, tileset.root.refine ?? "REPLACE");
}
