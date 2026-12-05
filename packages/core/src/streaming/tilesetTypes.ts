// The types of a tileset's options, its source and its statistics.
import type { Rectangle } from "../globe/quantizedMesh.ts";
import type { TerrainClips } from "../globe/terrainClip.ts";
import type { TerrainRayTarget, TerrainRayTile } from "../globe/terrainRay.ts";
import type { RequestScope } from "../io/requestPath.ts";
import type { GltfAsset } from "../io/gltfTypes.ts";
import type { Attribution } from "../io/attribution.ts";
import type { Mat4 } from "../math/mat4.ts";
import type { Body } from "../scene/Body.ts";
import type { CustomShader } from "../scene/CustomShader.ts";
import type { FeatureStyle } from "../scene/FeatureStyle.ts";
import type { AnchorHandle } from "../scene/world/types.ts";
import type { ModelResourceOptions } from "../scene/gltfModel.ts";
import type { BudgetedOptions } from "./Budgeted.ts";
import type { TileSelection, RequestPurpose } from "./Stepwise.ts";
import type { Tile, TileTree } from "./Tile.ts";
import type { SeamStats } from "./tileSeams.ts";
import type { Georeference } from "../georeference/georeference.ts";

/**
 * A hierarchical content source other than a 3D Tiles tileset.json (
 * docs/design/architecture.md, "Unified streaming and tile selection (streaming/)"): its own root, content loader and placement; selection, requests,
 * cache, view masks and rendering stay shared.
 */
export interface TileSource {
  /** Its root's own address (no query): show it through `displayUrl`. */
  readonly url: string;
  /** @internal What its identity is computed from, if not `url`. */
  readonly identityUrl?: string;
  /**
   * @internal The request scope it made, released with its tileset
   * (CS-1626); absent when its opener owns one.
   */
  readonly ownedScope?: RequestScope;
  readonly root: Tile;
  readonly geometricError: number;
  /** The tree new tiles belong to (implicit trees grow as tiles load). */
  tree: TileTree;
  /** Decoded content of one tile. */
  loadTile(tile: Tile, signal: AbortSignal): Promise<GltfAsset>;
  /** Placement of a tile's content. */
  modelOptions(tile: Tile): {
    modelMatrix: Mat4;
    axes?: ModelResourceOptions["axes"];
    underlay?: boolean;
  };
  /** Height of the surface at a longitude and latitude (terrain sources). */
  sampleHeight?(longitude: number, latitude: number): number | undefined;
  /**
   * The surface's height where it is known without loading anything (the
   * ellipsoid: 0); undefined where its data must be loaded to know.
   */
  exactHeight?(longitude: number, latitude: number): number | undefined;
  /** Height of the drawn surface there (terrain sources). */
  surfaceHeight?(longitude: number, latitude: number): number | undefined;
  /** The drawn surface for exact ray queries (terrain sources). */
  rayTarget?(viewMask?: number): TerrainRayTarget;
  /** Called with each rectangle whose heights changed (terrain sources). */
  readonly heightListeners?: Set<(rectangle: Rectangle) => void>;
  /**
   * @internal Where the terrain isn't drawn, or is drawn at an opacity (terrain
   * sources, `Globe.terrain.addRegion`).
   */
  readonly clips?: TerrainClips;
  /** @internal The tile a ray target's patch drew, while loaded. */
  tileOf?(rayTile: TerrainRayTile): Tile | undefined;
  /** A tile's content left the cache. */
  unloadTile?(tile: Tile): void;
  /** A selection policy of its own for `options` (default: the tileset's). */
  createSelection?(options: TilesetOptions): TileSelection | undefined;
}

export interface TilesetOptions extends BudgetedOptions {
  /**
   * Tile selection: "budgeted" (default) adds skip-LOD, visible-only coverage,
   * hold, prefetch and free refinement from the shared cache; "stepwise"
   * reproduces CesiumJS 1.x for parity tests.
   */
  policy?: "stepwise" | "budgeted";
  /**
   * The tileset's declared name (CS-1087 A's grammar: 1 to 128 characters
   * from ASCII letters, digits and `. _ ~ : + -`, no `/` and no `@`), for
   * its stable IDs (`StableKey.source`) and its items' default key, in place
   * of its canonical URL (`canonicalSource`). A resolver gives one, with the
   * version in it when a new version should give new IDs (CS-1084 A): ion's
   * is `ion:96188:v3`. Refused (`TypeError`) outside the grammar.
   * @experimental
   */
  name?: string;
  /**
   * Headers for the tileset's requests (e.g. ion authorization): only to
   * the root tileset's origin, unless they are a `Credential`'s that lists
   * its `origins`. Content on another server gets none of them. The
   * boundary is the origin, not the path: on a host that serves many
   * tenants under one origin (path-style buckets), content at any path
   * there gets them, and the root URL's query.
   */
  headers?: Record<string, string>;
  /**
   * @internal A request scope its opener made (the Viewer's bridge, with
   * its resolver's hook, CS-1626): used instead of one from the URL and
   * `headers`, and released with the tileset, as its own would be.
   */
  requestScope?: RequestScope;
  /** Content cache budget in bytes (1.x cacheBytes default: 512 MiB). */
  cacheBytes?: number;
  /**
   * How far the cache may exceed `cacheBytes` for content the views need
   * before detail is reduced (1.x maximumCacheOverflowBytes: 512 MiB).
   */
  maximumCacheOverflowBytes?: number;
  /**
   * Pins the request window for this tileset's origin. Without it the window
   * adapts per origin, shared by every tileset there (RequestScheduler).
   */
  maximumRequests?: number;
  /** Uploads per frame, to bound main-thread hitches. */
  uploadsPerFrame?: number;
  /**
   * Clamped content may stand on it and ray casts with `collisionOnly`
   * hit it (1.x `enableCollision`, default false).
   */
  enableCollision?: boolean;
  /**
   * No clip of the world cuts or ghosts its content (`DrawOptions.clipExempt`):
   * buried content that stays whole under an excavation. Default false.
   */
  clipExempt?: boolean;
  /**
   * Its content is closed solids (`DrawOptions.solid`): a view's section caps
   * (`View.clipCaps`) are cut through them. Default false.
   */
  solid?: boolean;
  /** Custom shader stages for all its content (1.x `customShader`). */
  customShader?: CustomShader;
  /**
   * A 3D Tiles style (1.x `style`: show and color per feature), as a
   * custom shader; not with `customShader`.
   */
  style?: FeatureStyle;
  /**
   * Float64 transform applied to the whole tileset (1.x `modelMatrix`),
   * e.g. a height offset; can change at runtime (`Tileset3D.modelMatrix`).
   * Tile boxes and spheres follow it for selection, regions do not (as in
   * 1.x); geometric errors keep the load-time scale. 3D Tiles only.
   */
  modelMatrix?: Mat4;
  /**
   * What the content requires on screen, as its source states it (ion's
   * attributions, say): `Tileset3D.attributions`. Whatever loads a tileset
   * from a source that has them passes them here. A viewer shows them while
   * an item of the tileset is in its world (`World.add`), so adding a tileset
   * never loses its credit. The non-collapsible ones must stay on screen.
   */
  attributions?: readonly Attribution[];
  /**
   * Where its design coordinates are drawn (`Tileset3D.placement`), for a
   * tileset that declares none: the application supplies the placement
   * (the proj entry's `TilesetPlacement`, or its own), since the engine
   * never guesses one.
   */
  placement?: Georeference;
  /**
   * Keeps each loaded tile's triangles on the CPU (`Tile.geometry`) for
   * client-side snapping (`ClientSnapService`), released when the tile
   * unloads. Off by default: other tilesets keep no copy.
   */
  retainGeometry?: boolean;
  /**
   * The anchor its content hangs under (`World.addAnchor`,
   * `World.bodyAnchor`; default the Earth's, so tile transforms are
   * Earth-fixed as tileset.json writes them). Selection reads each view's
   * camera in this anchor (`View.anchorCamera`). Fixed at load.
   *
   * To place a tileset in a reference frame, give an anchor bound to that
   * frame (`FramesResolver.bindAnchor`): tiles are then in the frame's own
   * coordinates, and drawn through its route to the camera, curvilinear maps included.
   * A tileset whose root `transform` carries body-fixed (ECEF) meters, as
   * most do, belongs in a frame whose local coordinates are body-fixed (an
   * exaggeration over ITRF, say). A tileset authored in a projected CRS
   * belongs in the frame of that CRS, with `rootTransform: "none"`.
   */
  anchor?: AnchorHandle;
  /**
   * The body its content is on: tile volumes and horizon culling use its
   * ellipsoid. Else the body its `3DTILES_ellipsoid` declares, else
   * `anchor`'s, else the Earth. Null: no body (regions are refused, and
   * nothing is horizon-culled). Two of these that differ are refused at
   * load, naming both (`TilesetBodyError`). Without `anchor`, the content
   * hangs under the body's anchor.
   */
  body?: Body | null;
  /**
   * What the root tile's `transform` means: `"declared"` (default) applies it,
   * as 3D Tiles says. `"none"` leaves it out, for a tileset authored in the
   * coordinates of a projected CRS whose root transform is only the rigid
   * placement of its design coordinates at an anchor
   * (`BENTLEY_engineering_frame`): its tiles are then in design
   * coordinates, to be placed by a frame bound to `anchor` (the CRS's
   * node, whose route to the camera is the projection itself, exact at any
   * distance, where the rigid placement sags). `modelMatrix` still applies;
   * the tileset's declared `placement` (`Tileset3D.placement`) describes the
   * rigid transform it declares, not this drawing, and the frame's route is
   * the way back to design coordinates (`pickIn`). 3D Tiles only.
   */
  rootTransform?: "declared" | "none";
}

export interface TilesetStats {
  /** Watertight terrain seams' counts (`tileSeams.ts`), for a terrain tileset. */
  seams?: SeamStats;
  tiles: number;
  loaded: number;
  loading: number;
  /**
   * Bytes of the loaded tiles: their content, and each tile's fixed cost
   * in the world's tables and on the heap (about 3 KB for a one-draw tile).
   */
  bytes: number;
  /** Content cache budget (eviction starts above it). */
  budget: number;
  /** Allowed overflow before the screen-space error is raised. */
  overflow: number;
  /** Current memory-adjusted screen-space error threshold. */
  screenSpaceError: number;
  /** Tiles drawn as mixed-LOD placeholders this frame, over all views. */
  placeholders: number;
  /** Tiles only shadow cascades draw, over all views, in the last update. */
  casters: number;
  /** Their bytes, and the bytes of loaded tiles no view or cascade wants. */
  casterBytes: number;
  coldBytes: number;
  /** What the caster error scale is multiplied by (1: not coarsened). */
  casterScale: number;
  /** Content requests in flight, and the origin's current window. */
  inFlight: number;
  maxInFlight: number;
  /** Whether the window adapts, and the origin's negotiated protocol. */
  adaptive: boolean;
  protocol?: string;
  /** Requests canceled because no view needed them any more. */
  canceled: number;
  /** Decoded content waiting for its upload slot. */
  uploadQueue: number;
  /** Cumulative content requests started (L1′ measurements). */
  requestsTotal: number;
  /** Cumulative GPU bytes uploaded (L1′ measurements). */
  bytesTotal: number;
  /** Cumulative content bytes received over the network. */
  bytesReceived: number;
  /**
   * Tiles whose content can't be drawn, unsupported or failed: they still
   * select and refine (as in 1.x's tree), and nothing more is coming for
   * them, so the tileset can settle. Why: `Tileset3D.undrawnReasons`.
   */
  undrawn: number;
  /**
   * Tiles selected in the last update, by view number: the `n` of the view's
   * mask bit `1 << n` (`Engine.viewBit`; `View` declares no id of its own, and
   * the number is `31 - Math.clz32(engine.viewBit(view))`). Only enabled
   * views of the tileset's world have an entry; a view that is disabled
   * (`View.enabled`), removed or of another world has none, so read a missing
   * entry as 0. A removed view's number goes to the next view added.
   */
  selected: Map<number, number>;
  /** Cumulative requests by what they were for (`RequestPurpose`). */
  purposes: Record<RequestPurpose, PurposeStats>;
}

/** Cumulative content requests of one purpose. */
export interface PurposeStats {
  /** Requests started. */
  requests: number;
  /** Bytes received over the network. */
  bytes: number;
  /** Loads some view drew before they were evicted (each counted once). */
  drawn: number;
  /** Loads evicted before any view drew them. */
  unused: number;
  /** Requests canceled because no view needed them any more. */
  canceled: number;
}

export interface TilesetEvents {
  /** A content request started (its URL and what it is for). */
  request: { url: string; purpose: RequestPurpose };
}
