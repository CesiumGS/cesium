/**
 * A terrain provider's tiles (`TerrainProvider`: quantized mesh from a
 * `layer.json`, or any other provider on the seam) as a `TileSource`: an
 * implicit geographic quadtree whose tiles are ordinary `Tile`s, so
 * terrain streams through the same selection, request scheduler, cache,
 * view masks and on-demand rendering as 3D Tiles. The provider says what
 * exists and where it comes from; this says how it streams.
 *
 * - Tiling: geographic (EPSG:4326), two tiles at level 0. Addresses here
 *   count rows from the south (TMS); the provider's count from the north.
 * - A tile's children are created when it loads, or earlier when the
 *   `Stepwise` globe selection refines it and their availability is known
 *   (from `layer.json` and the metadata extension's descendant ranges).
 *   All four are created when any is available; the others fill from
 *   their parent (1.x upsamples them). Until then a tile is a leaf.
 * - Below the last level with data, the globe's `Budgeted` selection
 *   upsamples a loaded leaf (`upsampleContent`): four children whose
 *   content is the mesh of the nearest tile with data, clipped to them in
 *   a worker, so their imagery refines. `Stepwise` keeps 1.x parity's
 *   placeholders (`upsample`).
 * - Bounds: a tile's own height range once loaded, else its nearest loaded
 *   ancestor's.
 * - Geometric error per level as 1.x: level 0 is
 *   `R·2π·0.25 / (65·2)`, halving per level. Skirts hang five times the
 *   level's error below each edge.
 */
import {
  QuantizedMeshTerrain,
  type TerrainProvider,
  type TerrainTile,
} from "./TerrainProvider.ts";
import { arrayBufferOf, untilAborted } from "./providerFetch.ts";
import {
  RequestScope,
  scopedFetch,
  type ResourceRef,
  type ScopedFetch,
} from "../io/requestPath.ts";
import { Tile, type TileJson, type TileTree } from "../streaming/Tile.ts";
import type { Job, JobSpec } from "../io/Jobs.ts";
import { volumeFromJson } from "../streaming/volumes.ts";
import type { TileSelection } from "../streaming/Stepwise.ts";
import type { TilesetOptions } from "../streaming/tilesetTypes.ts";
import * as m4 from "../math/mat4.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { GltfAsset } from "../io/gltfTypes.ts";
import { Ellipsoid } from "../math/ellipsoid.ts";
import * as v3 from "../math/vec3.ts";
import {
  containingTriangle,
  flatTerrainHeights,
  interpolateHeight,
  type MorphSource,
  type TerrainRefitParent,
  type Rectangle,
  type TerrainHeights,
  type TerrainTileInfo,
} from "./quantizedMesh.ts";
import type { HeightNormalMode } from "./heightNormal.ts";
import type { SeamInfo } from "./terrainSeams.ts";
import {
  deviationFromParent,
  parentBound,
  predictedError,
  soundError,
  type RefitState,
} from "./terrainRefit.ts";
import { GlobeStepwiseSelection } from "./GlobeStepwise.ts";
import { GlobeBudgetedSelection } from "./GlobeBudgeted.ts";
import { TerrainClips } from "./terrainClip.ts";
import {
  TERRAIN_LOCATE_JOB,
  TERRAIN_SAMPLE_JOB,
  type SampleClip,
  type TerrainLocatePayload,
  type TerrainLocation,
  type TerrainSamplePayload,
  type TerrainSamples,
  type TerrainTileIndex,
} from "./terrainSample.ts";
import { raisedDraw } from "../streaming/thresholdRaise.ts";
import type {
  TerrainRayPatch,
  TerrainRayTarget,
  TerrainRayTile,
} from "./terrainRay.ts";

/** The most levels a tile morphs across: past it the ancestor's surface says little about the tile. */
const MAX_MORPH_LEVELS = 16;

/** Main-thread time one window may spend on deviations the worker did not measure. */
const REFIT_BUDGET_MS = 2;
const REFIT_WINDOW_MS = 16;

/** The ellipsoid's drawn tiles' vertices and triangles (shared, read-only). */
let flatHeights: TerrainHeights | undefined;

/** A load request's `heightNormal`, from what `TerrainSource.wantsHeightNormal` said. */
function heightNormalRequest(wants: boolean | "profile" | undefined): {
  heightNormal?: HeightNormalMode;
} {
  return wants ? { heightNormal: wants } : {};
}

/** Decodes one tile in a worker: fetch, quantized-mesh decode, skirts. */
export type TerrainLoader = (
  request: {
    url: string;
    /**
     * The resource the worker fetches (the tile's, or the upsampled tile's
     * source's): the pool keeps it on the page (CS-1626).
     */
    resource?: ResourceRef;
    /**
     * The tile's bytes, when its provider fetched them itself
     * (`TerrainProvider.fetchTile`): decoded instead of fetching `url`.
     */
    body?: ArrayBuffer;
    rect: Rectangle;
    /** Meters; an upsampled tile's per edge: west, south, east, north. */
    skirtHeight: number | readonly number[];
    /**
     * The tile also carries `h·n̂` per vertex (`HEIGHT_NORMAL_ATTRIBUTE`),
     * for a globe drawn under a height-scale curvilinear map; `"profile"`, `(n̂, h)`
     * (`HEIGHT_PROFILE_ATTRIBUTE`) where that curvilinear map has a ceiling.
     */
    heightNormal?: HeightNormalMode;
    /**
     * The tile also carries its nearest drawn ancestor's surface height at
     * each vertex (`HEIGHT_MORPH_ATTRIBUTE`), from that ancestor's `heights`
     * over this tile's place in it (`MorphSource`): geomorphing.
     */
    morph?: MorphSource;
    /**
     * Decode for watertight seams (CS-1734, globe/terrainSeams.ts): the
     * source asks it of every tile it loads.
     */
    watertight?: boolean;
    /**
     * The tile's parent's surface and the tile's quadrant in it: the loader
     * measures the tile's deviation from it as it decodes, and returns it as
     * `info.deviation` (`TerrainRefitParent`).
     */
    refit?: TerrainRefitParent;
    /**
     * A tile below the last level with data: clipped from the nearest tile
     * with data, over `rect`, from its `heights`, or, once they have left
     * the cache, from its content at `url`.
     */
    upsample?: {
      rect: Rectangle;
      heights?: TerrainHeights;
      url?: string;
      /** The data tile's bytes, fetched by its provider (as `body`). */
      body?: ArrayBuffer;
    };
  },
  signal: AbortSignal,
) => Promise<{ asset: GltfAsset; info: TerrainTileInfo }>;

const IDENTITY = m4.mat4();

/** 1.x heightmap-equivalent level-0 error: R·2π·0.25 / (65·2). */
export const LEVEL_ZERO_ERROR = (6378137 * 2 * Math.PI * 0.25) / (65 * 2);
/** 1.x EllipsoidTerrainProvider's level-0 error: R·2π·0.25 / (64·2). */
export const ELLIPSOID_LEVEL_ZERO_ERROR =
  (6378137 * 2 * Math.PI * 0.25) / (64 * 2);

interface Address {
  level: number;
  x: number;
  /** Rows from the south (TMS), as `layer.json` counts them; providers count from the north (`northRow`). */
  y: number;
}

/** Per terrain tile (`Tile.globe`). */
export interface GlobeTile extends Address {
  rectangle: Rectangle;
  /** Own height range and occludee point, once loaded. */
  own?: {
    minimumHeight: number;
    maximumHeight: number;
    occludee?: Vec3;
    /** Height ranges of its quadrants (SW, SE, NW, NE), for upsampling. */
    quadrants?: [number, number][];
  };
  /** Its metadata extension (descendant availability) has arrived. */
  metadata: boolean;
  /** Its surface for height queries, while its content is loaded. */
  heights?: TerrainHeights;
  /** Its mesh carries its parent's height per vertex (`HEIGHT_MORPH_ATTRIBUTE`): it can morph in. */
  morphs?: boolean;
  /**
   * Decoded for watertight seams (CS-1734): its whole-meter center, seam
   * grid, skirt depth and edge vertices (streaming/tileSeams.ts stitches it).
   */
  seam?: SeamInfo | undefined;
  /**
   * A quadrant without data that 1.x would have upsampled by now: it was
   * queued for loading (culled quadrants never are). Globe `Stepwise`.
   */
  upsampled?: boolean;
  /**
   * Below the last level with data (globe `Budgeted`): its content is the
   * mesh of this tile, the nearest with data above, clipped to it
   * (`upsampleContent`).
   */
  upsampledFrom?: Tile;
  /** Children created (or known to be none). */
  expanded: boolean;
  /** Globe `Stepwise` selection result per view id, and its pass. */
  selection: { pass: number; result: number }[];
  /** Bounds cached by the globe selection. */
  bounds?: unknown;
  /**
   * Its geometric error as refitted from its decoded mesh and its
   * children's (`terrainRefit.ts`). `Tile.geometricError` is what selection
   * reads; this is where it came from.
   */
  refit: RefitState;
  /** Its decode job while in flight (`TerrainSource.jobs`): a refit job may run after it. */
  decoding?: Job;
  /** The job measuring its deviation from its parent, while one is pending. */
  refitJob?: Job;
}

/**
 * The engine's job system (`WorkerPool`, docs/design/job-system.md), for a source whose
 * tiles decode as jobs and whose leftover deviations are measured on a
 * worker.
 */
export interface TerrainJobs {
  submit<R, A = R>(spec: JobSpec<R, A>): Job<A>;
}

/** A terrain decode's reply (`TerrainLoader`). */
type TerrainResult = Awaited<ReturnType<TerrainLoader>>;

export class TerrainSource {
  readonly root: Tile;
  readonly geometricError: number;
  /** The ellipsoid: every tile exists, generated rather than fetched. */
  readonly flat: boolean;
  /**
   * Quantized mesh's availability listings (its metadata extension): tiles
   * whose content lists the availability below them.
   */
  private readonly listings: QuantizedMeshTerrain | undefined;
  private readonly levelZeroError: number;
  /**
   * Refit each tile's geometric error from its decoded mesh and its
   * children's (`terrainRefit.ts`), lowering it below its level's estimate
   * where the surface is smooth. On by default.
   */
  refitErrors = true;
  /**
   * Main-thread milliseconds per 16 ms the page may spend measuring deviations
   * the worker did not (`measure`): the rest queue. Infinity: no limit.
   */
  refitBudgetMs = REFIT_BUDGET_MS;
  /**
   * The engine's job system. With it, a tile decodes as a job whose
   * main-thread step (`loaded`: availability, children, refit) runs in the
   * engine's apply phase within its budget, in request-priority order; and a
   * deviation the decode didn't measure is measured on a worker (after the
   * parent's decode, when the child came first) rather than on the page.
   * Without it (tests), `load` decodes and the page measures within
   * `refitBudgetMs`.
   */
  jobs?: TerrainJobs;
  /**
   * An estimate, not a bound, for tiles whose children are not loaded: a
   * tile's error is taken as `PREDICTED_ERROR_RATIO` times its deviation
   * from its parent's mesh (never above its level's estimate), until its
   * children give a bound. Off by default. Set it before tiles load.
   */
  predictiveErrors = false;
  /**
   * Whether tiles loaded now carry `h·n̂` (`HEIGHT_NORMAL_ATTRIBUTE`), or
   * `(n̂, h)` for `"profile"` (`HEIGHT_PROFILE_ATTRIBUTE`): set by the globe
   * drawn from this source, which asks its world whether its anchor's route
   * is a height-scale curvilinear map (scene/world/worldCurvilinearMaps.ts).
   */
  wantsHeightNormal?: () => boolean | "profile";
  /**
   * Whether tiles loaded now carry their parent's height per vertex
   * (`HEIGHT_MORPH_ATTRIBUTE`), for geomorphing: set by the engine from its
   * views' `lodTransitions`. A tile whose parent is not resident when it
   * decodes, or that is upsampled, carries none and does not morph.
   */
  wantsMorph?: () => boolean;

  /** Where its tiles are: `layer.json`'s own address, a level-0 tile's, or `ellipsoid:`. */
  readonly url: string;
  /** @internal What its globe's identity is computed from. */
  readonly identityUrl: string;
  /** @internal Its tiles' request scope (CS-1626); none for the ellipsoid. */
  readonly scope: RequestScope | undefined;
  /** @internal The scope it made, released with its globe. */
  ownedScope?: RequestScope;
  /** What its tiles' resources are under: `layer.json`'s, or the provider's first tile. */
  private readonly base: ResourceRef | undefined;
  private scoped?: ScopedFetch;

  private constructor(
    /** Where its tiles are (see `url`), or the resource they are under. */
    where: string | ResourceRef,
    /** Its tiles' provider; none for the ellipsoid. */
    readonly provider: TerrainProvider | undefined,
    private readonly load: TerrainLoader,
    public tree: TileTree,
  ) {
    const url = typeof where === "string" ? where : where.address;
    this.url = url;
    this.base = typeof where === "string" ? undefined : where;
    this.scope = this.base?.scope;
    this.identityUrl =
      provider instanceof QuantizedMeshTerrain ? provider.identityUrl : url;
    this.flat = provider === undefined;
    this.listings =
      provider instanceof QuantizedMeshTerrain ? provider : undefined;
    this.levelZeroError = this.flat
      ? ELLIPSOID_LEVEL_ZERO_ERROR
      : (provider!.levelZeroError ?? LEVEL_ZERO_ERROR);
    // A content-less root over the globe (it always refines) with the two
    // level-0 tiles as children.
    this.geometricError = this.levelZeroError * 2;
    this.root = new Tile(
      undefined,
      {
        boundingVolume: {
          region: [-Math.PI, -Math.PI / 2, Math.PI, Math.PI / 2, -1000, 9000],
        },
        geometricError: this.geometricError,
        refine: "REPLACE",
      },
      this.base ?? url,
      m4.mat4(),
      "REPLACE",
      tree,
    );
    for (let x = 0; x < 2; x++) {
      this.addChild(this.root, { level: 0, x, y: 0 }, -1000, 9000, true);
    }
    this.root.childrenPartition = true;
  }

  /**
   * The selection policy for terrain: 1.x's globe traversal for "stepwise",
   * else `Budgeted` with the globe's fog in place of 3D Tiles' dynamic SSE.
   */
  createSelection(options: TilesetOptions): TileSelection {
    return options.policy === "stepwise"
      ? new GlobeStepwiseSelection(this, options)
      : new GlobeBudgetedSelection(this, options);
  }

  /**
   * Reads `layer.json` (quantized mesh: `QuantizedMeshTerrain`), in
   * `scope` when its opener made one (its root `layer.json`'s base).
   */
  static async create(
    layerUrl: string,
    headers: Record<string, string> | undefined,
    load: TerrainLoader,
    tree: TileTree,
    scope?: RequestScope,
  ): Promise<TerrainSource> {
    const provider = await QuantizedMeshTerrain.fromUrl(layerUrl, {
      ...(headers ? { headers } : {}),
      ...(scope ? { requestScope: scope } : {}),
    });
    const source = new TerrainSource(provider.layer, provider, load, tree);
    if (!scope) {
      source.ownedScope = provider.scope;
    }
    return source;
  }

  /**
   * Any terrain provider's tiles. Throws for a provider this source can't
   * draw yet: a tiling scheme other than the geographic quadtree, or tiles
   * that aren't quantized mesh.
   */
  static fromProvider(
    provider: TerrainProvider,
    load: TerrainLoader,
    tree: TileTree,
  ): TerrainSource {
    const scheme = provider.tilingScheme;
    if (!(scheme.quadtree && scheme.projection === "geographic")) {
      throw new Error(
        `terrain provider ${provider.name}: tiling scheme ${provider.tilingScheme.id} is not the geographic quadtree`,
      );
    }
    if (provider.format !== "quantized-mesh") {
      throw new Error(
        `terrain provider ${provider.name}: ${provider.format} tiles are not drawn yet`,
      );
    }
    if (provider instanceof QuantizedMeshTerrain) {
      return new TerrainSource(provider.layer, provider, load, tree);
    }
    // A host's provider: a scope with no root and no hook, its headers its
    // own, sent to each tile URL's origin as before (CS-1626).
    const scope = new RequestScope({
      ...(provider.headers ? { headers: provider.headers } : {}),
    });
    const source = new TerrainSource(
      { scope, address: provider.tileUrl(0, 0, 0), parent: undefined },
      provider,
      load,
      tree,
    );
    source.ownedScope = scope;
    return source;
  }

  /** A tile's resource at `url`: under `layer.json`, or the host provider's scope. */
  private tileResource(url: string): ResourceRef | undefined {
    if (this.provider instanceof QuantizedMeshTerrain) {
      return this.provider.tileResource(url);
    }
    return this.scope
      ? { scope: this.scope, address: url, parent: undefined }
      : undefined;
  }

  /**
   * The ellipsoid without terrain data (1.x `EllipsoidTerrainProvider`):
   * flat tiles at height 0, built in the worker, refined like terrain.
   */
  static ellipsoid(load: TerrainLoader, tree: TileTree): TerrainSource {
    return new TerrainSource("ellipsoid:", undefined, load, tree);
  }

  /**
   * Terrain height (meters above the ellipsoid) at a longitude and latitude
   * in radians, from the finest loaded tile there (1.x's globe samples the
   * same way); 0 for the ellipsoid; undefined where nothing is loaded.
   */
  /**
   * The ellipsoid's height is 0 everywhere; terrain's must be loaded.
   * Inside a clip region there is none (`clips`).
   */
  exactHeight(longitude = 0, latitude = 0): number | undefined {
    return this.flat && !this.clips.clippedAt(longitude, latitude)
      ? 0
      : undefined;
  }

  sampleHeight(longitude: number, latitude: number): number | undefined {
    if (this.flat) {
      return this.clips.clippedAt(longitude, latitude) ? undefined : 0;
    }
    const finest = this.finestTile(longitude, latitude);
    if (!finest) {
      return undefined;
    }
    const r = finest.rectangle;
    const height = interpolateHeight(
      finest.heights!,
      (longitude - r.west) / (r.east - r.west),
      (latitude - r.south) / (r.north - r.south),
    );
    return this.clips.clippedAt(longitude, latitude, height)
      ? undefined
      : height;
  }

  /**
   * @internal The globe's terrain regions (`Globe.terrain.addRegion`): where
   * one isn't ground, height queries find none and ray queries pass through.
   */
  readonly clips = new TerrainClips();

  /**
   * Height of the drawn surface at a longitude and latitude in radians: a
   * ray along the geodetic normal against the finest loaded tile's
   * triangle there, flat in Earth-fixed space as it is drawn (1.x
   * Globe.getHeight). On coarse tiles this lies up to hundreds of meters
   * below `sampleHeight`; clamped content stands on it, not in the air.
   */
  surfaceHeight(longitude: number, latitude: number): number | undefined {
    const height = this.drawnHeight(longitude, latitude);
    return height !== undefined &&
      this.clips.clippedAt(longitude, latitude, height)
      ? undefined
      : height;
  }

  private drawnHeight(longitude: number, latitude: number): number | undefined {
    if (this.flat) {
      return 0;
    }
    const finest = this.finestTile(longitude, latitude);
    if (!finest) {
      return undefined;
    }
    const r = finest.rectangle;
    const t = finest.heights!;
    const triangle = containingTriangle(
      t,
      (longitude - r.west) / (r.east - r.west),
      (latitude - r.south) / (r.north - r.south),
    );
    if (!triangle) {
      return undefined;
    }
    const ellipsoid = Ellipsoid.WGS84;
    const range = t.maximumHeight - t.minimumHeight;
    const [a, b, c] = triangle.map((i) =>
      ellipsoid.cartographicToCartesian(
        {
          longitude: r.west + (t.u[i]! / 32767) * (r.east - r.west),
          latitude: r.south + (t.v[i]! / 32767) * (r.north - r.south),
          height: t.minimumHeight + (t.h[i]! / 32767) * range,
        },
        v3.vec3(),
      ),
    ) as [Float64Array, Float64Array, Float64Array];
    // The point on the ellipsoid and its normal; the height is where the
    // normal line meets the triangle's plane.
    const carto = { longitude, latitude, height: 0 };
    const origin = ellipsoid.cartographicToCartesian(carto, v3.vec3());
    const up = ellipsoid.geodeticSurfaceNormalCartographic(carto, v3.vec3());
    const normal = v3.cross(
      v3.vec3(),
      v3.sub(v3.vec3(), b, a),
      v3.sub(v3.vec3(), c, a),
    );
    const denominator = v3.dot(normal, up);
    if (Math.abs(denominator) < 1e-12) {
      return undefined;
    }
    return v3.dot(normal, v3.sub(v3.vec3(), a, origin)) / denominator;
  }

  /** The finest tile with height data at a point. */
  private finestTile(
    longitude: number,
    latitude: number,
  ): GlobeTile | undefined {
    let tile = this.root.children.find((t) =>
      rectangleContains(t.globe!.rectangle, longitude, latitude),
    );
    let finest: GlobeTile | undefined;
    while (tile) {
      if (tile.globe!.heights) {
        finest = tile.globe;
      }
      tile = tile.children.find(
        (t) =>
          !t.fillFromParent &&
          rectangleContains(t.globe!.rectangle, longitude, latitude),
      );
    }
    return finest;
  }

  /**
   * Terrain heights and gradients at many points, as jobs on the engine's
   * workers (`jobs`): the styling runtime's `terrain.height` and
   * `terrain.gradient` inputs on the CPU (styling/viewerInputs.ts, CS-1206).
   * `positions` holds longitude and latitude pairs in radians. It is copied
   * when this is called, so the caller's array stays usable, and the copy
   * comes back in the result.
   *
   * Every per-point step runs on a worker (globe/terrainSample.ts): one job
   * finds each point's finest loaded tile from an index of the tile tree
   * (addresses only), and a second, after it, reads only those tiles'
   * surfaces, each sent once, for the height, the slope and the clip
   * regions (`clips`). The page walks the tree once to build the index and
   * copies the used surfaces; it does nothing per point.
   *
   * Each point reads what `sampleHeight` would when the jobs were posted:
   * height above the body's ellipsoid (WGS84 for the Earth), missing where
   * nothing is loaded, inside a clip region, or at a pole. A point whose
   * tile unloads between the two jobs is missing. A later tile load doesn't
   * change an answer: `terrain.height`'s cadence is per load, so ask again
   * on `heightListeners`. The jobs register nothing; abort `signal` to
   * cancel both.
   */
  sampleJob(
    positions: Float64Array,
    options: { signal?: AbortSignal; priority?: number | (() => number) } = {},
  ): Job<TerrainSamples> {
    const jobs = this.jobs;
    if (!jobs) {
      throw new Error(
        "TerrainSource.sampleJob: the source has no job system (`jobs`)",
      );
    }
    if (positions.length % 2 !== 0) {
      throw new RangeError(
        "TerrainSource.sampleJob: positions are longitude and latitude pairs",
      );
    }
    const [rx, ry, rz] = this.clips.ellipsoid.radii;
    if (rx !== ry) {
      throw new RangeError(
        "TerrainSource.sampleJob: the body's ellipsoid isn't one of revolution",
      );
    }
    const ellipsoid: [number, number] = [rx!, rz!];
    const clips = this.sampleClips();
    // A copy of its own: transferring it detaches nothing of the caller's.
    const points = positions.slice();
    const common = {
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.priority !== undefined ? { priority: options.priority } : {}),
    };
    const sampleTransfer = (payload: Record<string, unknown>) => [
      (payload.positions as Float64Array).buffer,
      (payload.slot as Int32Array).buffer,
    ];
    if (this.flat) {
      const payload: TerrainSamplePayload = {
        positions: points,
        slot: new Int32Array(0),
        tiles: [],
        flat: true,
        ellipsoid,
        clips,
      };
      return jobs.submit<TerrainSamples>({
        type: TERRAIN_SAMPLE_JOB,
        payload: payload as unknown as Record<string, unknown>,
        transfer: sampleTransfer,
        ...common,
      });
    }
    const { index, tiles } = this.tileIndex();
    const locatePayload: TerrainLocatePayload = { positions: points, index };
    const locate = jobs.submit<TerrainLocation>({
      type: TERRAIN_LOCATE_JOB,
      payload: locatePayload as unknown as Record<string, unknown>,
      transfer: () => [points.buffer, index.buffer],
      ...common,
    });
    // Its failure or cancellation reaches the caller through the sample job.
    locate.promise.catch(() => {});
    return jobs.submit<TerrainSamples>({
      type: TERRAIN_SAMPLE_JOB,
      after: [locate],
      // Read as it is posted: the used tiles' surfaces, once each.
      payload: (after) => {
        const location = after[0] as TerrainLocation;
        const payload: TerrainSamplePayload = {
          positions: location.positions,
          slot: location.slot,
          tiles: Array.from(location.used, (entry) => {
            const g = tiles[entry]!.globe!;
            const h = g.heights;
            return h
              ? {
                  rectangle: g.rectangle,
                  heights: {
                    u: h.u,
                    v: h.v,
                    h: h.h,
                    triangles: h.triangles,
                    minimumHeight: h.minimumHeight,
                    maximumHeight: h.maximumHeight,
                  },
                }
              : null;
          }),
          flat: false,
          ellipsoid,
          clips,
        };
        return payload as unknown as Record<string, unknown>;
      },
      transfer: sampleTransfer,
      ...common,
    });
  }

  /**
   * The tile tree as the locate job reads it (`TerrainTileIndex`): every
   * tile on a path from the roots that skips tiles filled from their
   * parent, as `finestTile` walks it, and the tiles in the same order.
   */
  private tileIndex(): { index: TerrainTileIndex; tiles: Tile[] } {
    const tiles: Tile[] = [];
    const stack = [...this.root.children];
    while (stack.length > 0) {
      const tile = stack.pop()!;
      tiles.push(tile);
      for (const child of tile.children) {
        if (!child.fillFromParent) {
          stack.push(child);
        }
      }
    }
    const index = new Int32Array(tiles.length * 4);
    tiles.forEach((tile, i) => {
      const g = tile.globe!;
      index[4 * i] = g.level;
      index[4 * i + 1] = g.x;
      index[4 * i + 2] = g.y;
      index[4 * i + 3] = g.heights ? 1 : 0;
    });
    return { index, tiles };
  }

  /** The clip regions that aren't ground, as the sample job tests them. */
  private sampleClips(): SampleClip[] {
    return this.clips.entries
      .filter((e) => !e.ground)
      .map((e): SampleClip => {
        const shape = e.shape;
        return shape
          ? {
              anchor: shape.anchor,
              east: shape.east,
              north: shape.north,
              up: shape.up,
              radius: shape.radius,
              xy: shape.xy,
              box: shape.box,
              bounds: shape.bounds,
            }
          : { everywhere: true };
      });
  }

  /**
   * The terrain as drawn in the views of `viewMask` (default all), for exact
   * ray queries (`castTerrainRay`, `terrainLineOfSight`). It reads the tiles'
   * state at each call and writes nothing.
   *
   * At a point, the deepest tile on its quadtree path that some view of the
   * mask selected and whose content is loaded is what the screen draws
   * there. It is unknown ("not refined") where that tile only stands in for
   * finer terrain still loading: drawn whole while its region refines or
   * while its children's availability loads (`Tile.standInMask`), or as a
   * mixed-LOD placeholder in a hole whose tile has data. A quadrant without
   * data is drawn by the tile above, the finest there is, so it is known.
   * Where no such tile exists it is unknown ("not drawn"). The answer holds
   * over the deepest tile on the path, which has no children and lies
   * inside the drawn tile (the patch contract). Clip regions (`clips`) are
   * holes: rays pass through them.
   */
  rayTarget(viewMask = 0xffffffff): TerrainRayTarget {
    const mask = viewMask >>> 0;
    const clips = this.clips;
    return {
      ellipsoid: Ellipsoid.WGS84,
      patchAt: (longitude, latitude) =>
        this.rayPatch(longitude, latitude, mask),
      clipped: (p) => clips.clippedPoint(p),
    };
  }

  private readonly rayTiles = new WeakMap<Tile, TerrainRayTile>();

  private rayPatch(
    longitude: number,
    latitude: number,
    mask: number,
  ): TerrainRayPatch {
    let tile = this.root.children.find((t) =>
      rectangleContains(t.globe!.rectangle, longitude, latitude),
    );
    if (!tile) {
      return {
        rectangle: {
          west: -Math.PI,
          south: -Math.PI / 2,
          east: Math.PI,
          north: Math.PI / 2,
        },
        unknown: "not drawn",
      };
    }
    const path: Tile[] = [];
    let drawn = -1;
    while (tile) {
      path.push(tile);
      if (
        (tile.viewMask & mask) !== 0 &&
        tile.state === "ready" &&
        (tile.globe!.heights !== undefined || this.flat)
      ) {
        drawn = path.length - 1;
      }
      tile = tile.children.find((t) =>
        rectangleContains(t.globe!.rectangle, longitude, latitude),
      );
    }
    const rectangle = path[path.length - 1]!.globe!.rectangle;
    if (drawn < 0) {
      return { rectangle, unknown: "not drawn" };
    }
    const shown = path[drawn]!;
    const below = path.slice(drawn + 1);
    // A stand-in hides finer data unless the quadrant here has none (or is
    // upsampled from the shown tile: it holds no finer data); with no
    // children yet, their availability is still loading.
    const noFiner = (t: Tile) =>
      t.fillFromParent || t.globe!.upsampledFrom !== undefined;
    const standIn =
      (shown.standInMask & shown.viewMask & mask) !== 0 &&
      (below.length > 0 ? !noFiner(below[0]!) : !shown.globe!.expanded);
    const holes = shown.holes;
    const inHole =
      (shown.placeholderMask & mask) !== 0 &&
      holes !== undefined &&
      below.some((t) => holes.has(t) && !noFiner(t));
    if (standIn || inHole) {
      return { rectangle, unknown: "not refined" };
    }
    const drawnTile = this.rayTile(shown);
    // Under the memory limit's raise of the threshold, a tile drawn coarser
    // than configured adds error; an upsampled one has no finer data.
    const raise = raisedDraw(
      shown,
      shown.viewMask & mask,
      drawnTile.geometricError,
      shown.globe!.upsampledFrom === undefined,
    );
    return { rectangle, tile: drawnTile, ...(raise && { raise }) };
  }

  /** A drawn tile as a ray reads it, kept while its heights are. */
  private rayTile(tile: Tile): TerrainRayTile {
    const g = tile.globe!;
    const cached = this.rayTiles.get(tile);
    if (cached && (g.heights ? cached.heights === g.heights : this.flat)) {
      return cached;
    }
    // An upsampled tile's surface is its data tile's, as accurate as that
    // tile's level: its own finer error would over-claim.
    const data = g.upsampledFrom ?? tile;
    const ray: TerrainRayTile = {
      rectangle: g.rectangle,
      // The ellipsoid keeps no heights: its tiles are all the same grid. A
      // wrapper of its own per tile keys the ray's per-tile cache.
      heights: g.heights ?? { ...(flatHeights ??= flatTerrainHeights()) },
      level: data.globe!.level,
      geometricError: data.geometricError,
    };
    this.rayTiles.set(tile, ray);
    this.rayTileOwners.set(ray, tile);
    return ray;
  }

  private readonly rayTileOwners = new WeakMap<TerrainRayTile, Tile>();

  /**
   * @internal The tile a ray target's patch drew (`rayTarget`'s
   * `patchAt(…).tile`), while it is loaded.
   */
  tileOf(rayTile: TerrainRayTile): Tile | undefined {
    return this.rayTileOwners.get(rayTile);
  }

  /** How many tiles' height data has left (what a bound made from them may have counted on). */
  unloads = 0;

  /** Content left the cache: its height data goes too. */
  unloadTile(tile: Tile): void {
    // Its surface leaves: a deviation pending from or to it would measure
    // nothing that stays.
    tile.globe?.refitJob?.cancel();
    for (const child of tile.children) {
      child.globe?.refitJob?.cancel();
    }
    if (tile.globe?.heights) {
      this.unloads++;
      tile.globe.heights = undefined;
      if (!tile.globe.upsampledFrom) {
        this.heightsChanged(tile.globe.rectangle);
      }
    }
  }

  /** Called with the rectangle (radians) whose heights changed. */
  readonly heightListeners = new Set<(rectangle: Rectangle) => void>();

  private heightsChanged(rectangle: Rectangle): void {
    for (const listener of this.heightListeners) {
      listener(rectangle);
    }
  }

  /**
   * Terrain is Earth-fixed: no transform, no axis change. The bare
   * ellipsoid stands in for ground, so it never hides content (data below
   * it, such as coasts below the ellipsoid, draws over it); real terrain
   * occludes as any surface does.
   */
  modelOptions(): {
    modelMatrix: Float64Array;
    axes: "none";
    underlay: boolean;
  } {
    return { modelMatrix: IDENTITY, axes: "none", underlay: this.flat };
  }

  /** Content for one terrain tile; grows the tree under it. */
  async loadTile(tile: Tile, signal: AbortSignal): Promise<GltfAsset> {
    const a = tile.globe!;
    const data = a.upsampledFrom;
    const skirt = (level: number) => (this.levelZeroError / 2 ** level) * 5;
    // An upsampled tile's edges on its data tile's boundary hide that
    // tile's cracks, so they hang its skirt. Its inner edges come from one
    // clip of one mesh, so they hang only what their own level's error
    // asks (1.x halves them for each level).
    const skirtHeight = data
      ? skirtDepths(a, data.globe!, skirt(data.globe!.level), skirt(a.level))
      : skirt(a.level);
    // A provider that fetches its own tiles does so here, on the page;
    // the worker decodes the bytes and fetches nothing, so the job carries
    // no resource. Otherwise the job's resource is what the worker fetches:
    // the tile's, or for an upsampled tile its source's.
    const fetched = this.provider?.fetchTile;
    const fetchedUrl = data ? data.contentUrl : tile.contentUrl;
    const resource =
      fetched || fetchedUrl === undefined || this.flat
        ? undefined
        : this.tileResource(fetchedUrl);
    const body = fetched && !data ? await this.fetchOwn(a, signal) : undefined;
    const dataBody =
      fetched && data && !data.globe!.heights
        ? await this.fetchOwn(data.globe!, signal)
        : undefined;
    const request: Parameters<TerrainLoader>[0] = {
      url: tile.contentUrl!,
      ...(resource ? { resource } : {}),
      ...(body ? { body } : {}),
      rect: rectangle(a),
      skirtHeight,
      ...heightNormalRequest(this.wantsHeightNormal?.()),
      watertight: true,
      ...this.morphRequest(tile, a, data !== undefined),
      ...this.refitRequest(tile, a, data !== undefined),
      ...(data
        ? {
            upsample: {
              rect: data.globe!.rectangle,
              ...(data.globe!.heights
                ? { heights: data.globe!.heights }
                : { url: data.contentUrl! }),
              ...(dataBody ? { body: dataBody } : {}),
            },
          }
        : {}),
    };
    if (this.jobs) {
      const job = this.jobs.submit<TerrainResult, GltfAsset>({
        type: "terrain",
        payload: request,
        io: true,
        signal,
        priority: () => tile.requestPriority,
        apply: ({ asset, info }) => {
          a.decoding = undefined;
          this.loaded(tile, a, info);
          return this.credited(a, asset);
        },
      });
      a.decoding = job;
      try {
        return await job.promise;
      } finally {
        if (a.decoding === job) {
          a.decoding = undefined;
        }
      }
    }
    const { asset, info } = await this.load(request, signal);
    this.loaded(tile, a, info);
    return this.credited(a, asset);
  }

  /**
   * The provider's data credits for the tile (`TerrainProvider.tileCredits`)
   * as its content's copyright, which the globe lists while the tile is
   * drawn (`Tileset3D.credits`), as a glTF's `asset.copyright` is.
   */
  private credited(a: Address, asset: GltfAsset): GltfAsset {
    const credits = this.provider?.tileCredits?.(a.x, northRow(a), a.level);
    if (credits && credits.length > 0) {
      asset.copyright = [asset.copyright, ...credits]
        .filter((c): c is string => Boolean(c))
        .join(";");
    }
    return asset;
  }

  /**
   * A tile's quantized-mesh bytes from its provider (`fetchTile`). A cancel
   * stops the wait at once (`untilAborted`), so the tile's request slot
   * goes back even if the provider never settles. What comes back is
   * checked: quantized mesh, as an `ArrayBuffer` or a view of one.
   */
  private async fetchOwn(
    a: Address,
    signal: AbortSignal,
  ): Promise<ArrayBuffer> {
    const provider = this.provider!;
    const tile: unknown = await untilAborted<TerrainTile>(
      () =>
        provider.fetchTile!(
          a.x,
          northRow(a),
          a.level,
          signal,
          (this.scoped ??= scopedFetch(
            this.scope ?? new RequestScope(),
            "terrain",
            this.base,
          )),
        ),
      signal,
      "terrain tile",
    );
    const format = (tile as TerrainTile | undefined)?.format;
    if (format !== "quantized-mesh") {
      throw new Error(
        `terrain provider ${provider.name}: fetchTile gave ${format ? `a ${format} tile` : "no tile"} where quantized mesh was promised`,
      );
    }
    const bytes = arrayBufferOf((tile as { bytes?: unknown }).bytes);
    if (!bytes) {
      throw new Error(
        `terrain provider ${provider.name}: fetchTile gave no bytes`,
      );
    }
    return bytes;
  }

  /**
   * The surface the tile morphs from, when wanted: the nearest ancestor that
   * has been drawn and has resident, non-upsampled `heights`. Selection can
   * skip levels, and a level never drawn was never on screen, so the
   * parent's surface would ease nothing. With no such ancestor, the nearest
   * one with such heights (the parent, when it has them). One ancestor's
   * heights go to the worker.
   */
  private morphRequest(
    tile: Tile,
    a: GlobeTile,
    upsampled: boolean,
  ): { morph?: MorphSource } {
    if (upsampled || this.flat || !this.wantsMorph?.()) {
      return {};
    }
    let fallback: GlobeTile | undefined;
    let source: GlobeTile | undefined;
    for (let up = tile.parent; up; up = up.parent) {
      const g = up.globe;
      if (
        !g?.heights ||
        g.upsampledFrom ||
        a.level - g.level > MAX_MORPH_LEVELS
      ) {
        continue;
      }
      fallback ??= g;
      if (up.drawnOnce) {
        source = g;
        break;
      }
    }
    source ??= fallback;
    if (!source) {
      return {};
    }
    const scale = 2 ** (a.level - source.level);
    return {
      morph: {
        heights: source.heights!,
        scale,
        qx: a.x - scale * source.x,
        qy: a.y - scale * source.y,
      },
    };
  }

  /**
   * The parent's surface, when it is resident and a data tile's, so the
   * worker measures this tile's deviation from it (the same heights object
   * as a parent morph source: one copy goes over).
   */
  private refitRequest(
    tile: Tile,
    a: GlobeTile,
    upsampled: boolean,
  ): { refit?: TerrainRefitParent } {
    const p = tile.parent?.globe;
    if (upsampled || this.flat || !this.refitErrors || !p?.heights) {
      return {};
    }
    if (p.upsampledFrom || a.level !== p.level + 1) {
      return {};
    }
    return {
      refit: { heights: p.heights, qx: a.x - 2 * p.x, qy: a.y - 2 * p.y },
    };
  }

  private loaded(tile: Tile, g: GlobeTile, info: TerrainTileInfo): void {
    g.morphs = info.morphs === true;
    g.seam = info.seam;
    if (info.available) {
      this.listings?.listedAvailability(g.level + 1, info.available);
      g.metadata = true;
    }
    if (info.heights) {
      g.heights = info.heights;
      // An upsampled tile's surface is its data tile's, to within that
      // tile's stated error: no listener fires. (`surfaceHeight` rises by up
      // to 0.16 m on a two-triangle level 13 tile, as the clip's points lie
      // on the ellipsoid's arc and the data tile's triangles are chords.)
      if (!g.upsampledFrom) {
        this.heightsChanged(g.rectangle);
      }
    }
    if (info.heights && !g.upsampledFrom && !this.flat && this.refitErrors) {
      if (info.deviation !== undefined && g.refit.deviation === undefined) {
        g.refit.deviation = info.deviation;
      }
      this.refitFrom(tile);
    }
    g.own = {
      minimumHeight: info.minimumHeight,
      maximumHeight: info.maximumHeight,
      ...(info.occludee ? { occludee: Float64Array.from(info.occludee) } : {}),
      quadrants: info.quadrants,
    };
    tile.volume = regionVolume(
      g.rectangle,
      info.minimumHeight,
      info.maximumHeight,
    );
    if (!g.expanded) {
      // Only once its children's availability is known: created sooner, a
      // tile whose metadata tile hasn't loaded would have none and pass
      // for the finest there is. Unexpanded, it is a stand-in until then.
      if (this.availabilityKnown(tile, g.level + 1)) {
        this.createChildren(tile, g);
      }
      return;
    }
    // Children created before this tile loaded took a coarser ancestor's
    // heights.
    for (const child of tile.children) {
      if (!child.globe!.own) {
        child.volume = regionVolume(
          child.globe!.rectangle,
          info.minimumHeight,
          info.maximumHeight,
        );
      }
    }
  }

  /**
   * A tile's mesh just decoded: measure its deviation from its parent's, and
   * its already decoded children's from its own, then refit the errors this
   * changes, upward. A deviation costs one triangle lookup per vertex of
   * either mesh (a 16 by 16 index per mesh, built on first use).
   */
  private refitFrom(tile: Tile): void {
    if (tile.parent?.globe) {
      this.measure(tile, tile.parent);
    }
    for (const child of tile.children) {
      this.measure(child, tile);
    }
    this.refitError(tile);
    // A new deviation changes the parent's bound; a lowered bound changes
    // its parent's in turn.
    let up = tile.parent;
    while (up?.globe && this.refitError(up)) {
      up = up.parent;
    }
  }

  /**
   * Measures a child's deviation from its parent on this thread, within a
   * time budget (`REFIT_BUDGET_MS` per `REFIT_WINDOW_MS`): what the worker
   * did not (the parent was not resident at the request), or a child that
   * decoded before its parent. Over the budget, the pair waits in a queue
   * and the errors keep their level estimates (sound) until it is drained.
   */
  private measure(child: Tile, parent: Tile): void {
    if (this.jobs) {
      this.measureInWorker(this.jobs, child, parent);
      return;
    }
    const c = child.globe!;
    const p = parent.globe!;
    if (
      c.refit.deviation !== undefined ||
      !c.heights ||
      !p.heights ||
      c.upsampledFrom ||
      p.upsampledFrom
    ) {
      return;
    }
    const now = performance.now();
    if (now - this.refitWindowStart >= REFIT_WINDOW_MS) {
      this.refitWindowStart = now;
      this.refitSpent = 0;
    }
    if (this.refitSpent >= this.refitBudgetMs || this.refitQueue.length > 0) {
      if (!this.refitQueue.some((j) => j.child === child)) {
        this.refitQueue.push({ child, parent });
      }
      this.scheduleDrain();
      return;
    }
    c.refit.deviation = deviationFromParent(
      c.heights,
      p.heights,
      c.x - 2 * p.x,
      c.y - 2 * p.y,
    );
    this.refitSpent += performance.now() - now;
  }

  /**
   * Measures a child's deviation from its parent as a job on a worker: at
   * once when both surfaces are resident, else after the parent's decode
   * job (a child that decoded first). Its main-thread step, in the apply
   * phase, refits the errors upward. Canceled when either tile's surface
   * leaves (`unloadTile`) or the parent's decode is canceled.
   */
  private measureInWorker(jobs: TerrainJobs, child: Tile, parent: Tile): void {
    const c = child.globe!;
    const p = parent.globe!;
    if (
      c.refit.deviation !== undefined ||
      c.refitJob ||
      !c.heights ||
      c.upsampledFrom ||
      p.upsampledFrom
    ) {
      return;
    }
    const after = p.heights ? [] : p.decoding ? [p.decoding] : undefined;
    if (!after) {
      return; // measured when the parent loads (`refitFrom`)
    }
    const qx = c.x - 2 * p.x;
    const qy = c.y - 2 * p.y;
    const job = jobs.submit<number, void>({
      type: "terrainDeviation",
      after,
      // Read as it is posted: after the parent's decode, its surface.
      payload: () => {
        if (!c.heights || !p.heights) {
          throw new Error("a surface left before its deviation was measured");
        }
        return { child: c.heights, parent: p.heights, qx, qy };
      },
      priority: () => child.requestPriority,
      apply: (deviation) => {
        c.refitJob = undefined;
        if (!c.heights || !p.heights || c.refit.deviation !== undefined) {
          return;
        }
        c.refit.deviation = deviation;
        let up: Tile | undefined = parent;
        while (up?.globe && this.refitError(up)) {
          up = up.parent;
        }
      },
    });
    c.refitJob = job;
    job.promise.catch(() => {
      if (c.refitJob === job) {
        c.refitJob = undefined;
      }
    });
  }

  private readonly refitQueue: { child: Tile; parent: Tile }[] = [];
  private refitWindowStart = 0;
  private refitSpent = 0;
  private refitTimer: ReturnType<typeof setTimeout> | undefined;

  private scheduleDrain(): void {
    if (this.refitTimer === undefined && this.refitQueue.length > 0) {
      this.refitTimer = setTimeout(() => {
        this.refitTimer = undefined;
        this.drainRefits();
      }, REFIT_WINDOW_MS);
    }
  }

  /** Measures queued pairs until the budget is spent; the rest wait for the next window. */
  private drainRefits(): void {
    const start = performance.now();
    this.refitWindowStart = start;
    this.refitSpent = 0;
    while (this.refitQueue.length > 0) {
      const job = this.refitQueue.shift()!;
      const c = job.child.globe;
      const p = job.parent.globe;
      if (
        !c?.heights ||
        !p?.heights ||
        c.refit.deviation !== undefined ||
        p.upsampledFrom
      ) {
        continue;
      }
      c.refit.deviation = deviationFromParent(
        c.heights,
        p.heights,
        c.x - 2 * p.x,
        c.y - 2 * p.y,
      );
      let up: Tile | undefined = job.parent;
      while (up?.globe && this.refitError(up)) {
        up = up.parent;
      }
      if (performance.now() - start >= this.refitBudgetMs) {
        break;
      }
    }
    this.scheduleDrain();
  }

  /**
   * Recomputes one tile's bound from its four children, and sets the error
   * selection reads. True if its bound dropped.
   */
  private refitError(tile: Tile): boolean {
    const r = tile.globe!.refit;
    let changed = false;
    const kids = tile.children;
    if (
      kids.length === 4 &&
      kids.every((c) => c.globe?.refit.deviation !== undefined)
    ) {
      const bound = parentBound(
        kids.map((c) => ({
          deviation: c.globe!.refit.deviation!,
          error: soundError(c.globe!.refit),
        })),
      );
      const next = Math.min(r.levelError, bound);
      if (Number.isFinite(bound) && next < soundError(r)) {
        r.soundError = next;
        changed = true;
      }
    }
    let error = soundError(r);
    if (this.predictiveErrors && r.soundError === undefined) {
      error = predictedError(r) ?? error;
    }
    tile.geometricError = error;
    return changed;
  }

  /**
   * Creates `tile`'s children when their availability is known (1.x
   * canRefine); false while it waits for a metadata tile to load.
   */
  expand(tile: Tile): boolean {
    const g = tile.globe!;
    if (g.expanded) {
      return true;
    }
    if (!this.availabilityKnown(tile, g.level + 1)) {
      return false;
    }
    this.createChildren(tile, g);
    return true;
  }

  private availabilityKnown(tile: Tile, level: number): boolean {
    const source = this.listings?.availabilityListedAt(level);
    if (source === undefined) {
      return true;
    }
    return this.listing(tile, source)?.globe!.metadata === true;
  }

  /**
   * The tile at level `source` whose content lists the availability of a
   * level under `tile` (`QuantizedMeshTerrain.availabilityListedAt`), if `tile`
   * is under it.
   */
  private listing(tile: Tile, source: number): Tile | undefined {
    let t: Tile | undefined = tile;
    while (t?.globe && t.globe.level > source) {
      t = t.parent;
    }
    return t?.globe?.level === source ? t : undefined;
  }

  /**
   * The metadata tile `tile`'s children wait for, if it hasn't loaded.
   * Selection skips levels, so nothing else asks for it: without it a tile
   * past the levels `layer.json` lists is never expanded, and the terrain
   * and its imagery stop there.
   */
  metadataTile(tile: Tile): Tile | undefined {
    const source = this.listings?.availabilityListedAt(tile.globe!.level + 1);
    if (source === undefined) {
      return undefined;
    }
    const t = this.listing(tile, source);
    return t && !t.globe!.metadata && t.contentUrl !== undefined
      ? t
      : undefined;
  }

  /**
   * Gives a leaf four children without data, drawn from its content, as 1.x
   * upsamples below the last level with data (globe `Stepwise` only).
   */
  upsample(tile: Tile): boolean {
    const g = tile.globe!;
    if (tile.children.length === 0 && g.expanded) {
      this.createChildren(tile, g, false);
    }
    return tile.children.length > 0;
  }

  /**
   * Gives a loaded tile below the last level with data children whose
   * content is its mesh clipped to each (1.x upsamples them), so they draw
   * with imagery of their own level (globe `Budgeted`). A leaf gets four.
   * A tile with some data below it (a patchy edge of the data's range) has
   * its quadrants without data upsampled the same way, in place of the
   * stand-ins that took the nearest ancestor's imagery. False where there
   * is nothing to upsample: the ellipsoid (it has every level), a tile not
   * loaded yet, or one whose children are all drawn from data or already
   * upsampled.
   */
  upsampleContent(tile: Tile): boolean {
    const g = tile.globe!;
    if (this.flat || !g.expanded || !g.heights || !g.own?.quadrants) {
      return false;
    }
    const leaf = tile.children.length === 0;
    if (!leaf && !tile.children.some((c) => c.fillFromParent)) {
      return false;
    }
    const data = g.upsampledFrom ?? tile;
    const quadrants = g.own.quadrants;
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ].forEach(([dx, dy], i) => {
      const a = { level: g.level + 1, x: g.x * 2 + dx!, y: g.y * 2 + dy! };
      const at = leaf
        ? -1
        : tile.children.findIndex(
            (c) => c.fillFromParent && c.globe!.x === a.x && c.globe!.y === a.y,
          );
      if (!leaf && at < 0) {
        return;
      }
      const [minimumHeight, maximumHeight] = quadrants[i]!;
      this.addChild(tile, a, minimumHeight, maximumHeight, true, data);
      if (!leaf) {
        // The new tile takes the stand-in's place.
        const child = tile.children.pop()!;
        tile.children[at] = child;
      }
    });
    tile.childrenPartition = true;
    if (leaf) {
      this.tree.tilesAdded?.(tile.children.length);
    }
    return true;
  }

  private createChildren(tile: Tile, g: GlobeTile, data = true): void {
    g.expanded = true;
    // South-west, south-east, north-west, north-east.
    const quadrants = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ].map(([dx, dy]) => ({
      level: g.level + 1,
      x: g.x * 2 + dx!,
      y: g.y * 2 + dy!,
    }));
    const available = quadrants.map((q) => data && this.available(q));
    if (data && !available.some(Boolean)) {
      return;
    }
    // Heights of the nearest loaded tile on the path.
    let h: GlobeTile["own"];
    for (let t: Tile | undefined = tile; t?.globe && !h; t = t.parent) {
      h = t.globe.own;
    }
    quadrants.forEach((q, i) =>
      this.addChild(
        tile,
        q,
        h?.minimumHeight ?? -1000,
        h?.maximumHeight ?? 9000,
        available[i]!,
      ),
    );
    tile.childrenPartition = true;
    this.tree.tilesAdded?.(tile.children.length);
  }

  private available(a: Address): boolean {
    return this.flat || this.provider!.available(a.x, northRow(a), a.level);
  }

  private addChild(
    parent: Tile,
    a: Address,
    minimumHeight: number,
    maximumHeight: number,
    available: boolean,
    upsampledFrom?: Tile,
  ): void {
    const r = rectangle(a);
    const json: TileJson = {
      boundingVolume: {
        region: [
          r.west,
          r.south,
          r.east,
          r.north,
          minimumHeight,
          maximumHeight,
        ],
      },
      geometricError: this.levelZeroError / 2 ** a.level,
      refine: "REPLACE",
      ...(available
        ? {
            content: {
              uri: upsampledFrom
                ? `upsample:${a.level}/${a.x}/${a.y}`
                : this.tileUrl(a),
            },
          }
        : {}),
    };
    const tile = new Tile(
      parent,
      json,
      this.base ?? this.url,
      m4.mat4(),
      "REPLACE",
      this.tree,
    );
    tile.globe = {
      ...a,
      rectangle: r,
      metadata: false,
      refit: { levelError: this.levelZeroError / 2 ** a.level },
      // Nothing below a quadrant without data, nor data below one
      // upsampled.
      expanded: !available || upsampledFrom !== undefined,
      selection: [],
      ...(upsampledFrom ? { upsampledFrom } : {}),
    };
    tile.fillFromParent = !available;
    parent.children.push(tile);
  }

  private tileUrl(a: Address): string {
    if (this.flat) {
      return `ellipsoid:${a.level}/${a.x}/${a.y}`;
    }
    return this.provider!.tileUrl(a.x, northRow(a), a.level);
  }
}

/** A TMS address's row counted from the north, as providers count rows. */
function northRow(a: Address): number {
  return 2 ** a.level - 1 - a.y;
}

/**
 * An upsampled tile's skirt depth on each edge (west, south, east, north):
 * `outer` where the edge lies on its data tile's boundary, `inner` where it
 * lies inside it.
 */
export function skirtDepths(
  a: Address,
  data: Address,
  outer: number,
  inner: number,
): number[] {
  const span = 2 ** (a.level - data.level);
  const x0 = data.x * span;
  const y0 = data.y * span;
  return [
    a.x === x0 ? outer : inner,
    a.y === y0 ? outer : inner,
    a.x === x0 + span - 1 ? outer : inner,
    a.y === y0 + span - 1 ? outer : inner,
  ];
}

function regionVolume(
  r: Rectangle,
  minimumHeight: number,
  maximumHeight: number,
) {
  return volumeFromJson(
    {
      region: [r.west, r.south, r.east, r.north, minimumHeight, maximumHeight],
    },
    IDENTITY,
  )!;
}

function rectangleContains(
  r: Rectangle,
  longitude: number,
  latitude: number,
): boolean {
  return (
    longitude >= r.west &&
    longitude <= r.east &&
    latitude >= r.south &&
    latitude <= r.north
  );
}

/** A TMS tile's extent in radians (geographic tiling). */
export function rectangle(a: Address): Rectangle {
  const size = Math.PI / 2 ** a.level;
  const west = -Math.PI + a.x * size;
  const south = -Math.PI / 2 + a.y * size;
  return { west, south, east: west + size, north: south + size };
}
