/**
 * Globe imagery (docs/design/architecture.md, "Globe, terrain and imagery (globe/)"): each drawn terrain tile gets one slice of a
 * `texture_2d_array`, composited on the GPU from the imagery provider's
 * tiles and reprojected to the tile's geographic grid, so every terrain
 * draw samples one texture through one bind group.
 *
 * - Level: as 1.x, the imagery level whose texel spacing best matches the
 *   terrain tile's geometric error (errorRatio 1), clamped to the
 *   provider's levels.
 * - Compositing: a fill with the base color, one compute pass per source
 *   tile (texel rows mapped in float64 on the CPU), then mips.
 * - Until a tile's own slice is ready it draws its nearest ancestor's
 *   (up to `MAX_IMAGERY_LEVELS_UP` levels), as 1.x draws ancestor imagery.
 * - Slices are recycled least recently used; source tiles are fetched
 *   through the origin's request window and decoded in workers.
 */
import type { Tile } from "../streaming/Tile.ts";
import type { RequestScheduler } from "../streaming/RequestScheduler.ts";
import type { WorkerPool } from "../io/WorkerPool.ts";
import { isCancel } from "../io/fetchFailure.ts";
import type { ModelPlacement } from "../scene/gltfModel.ts";
import {
  MAX_IMAGERY_LEVELS_UP,
  MAX_IMAGERY_SLICES,
  packImagery,
} from "../scene/contentLimits.ts";
import {
  IMAGERY_STEPS_PER_TICK,
  type DeviceTexture,
  type ImageryCompositor,
  type ImageryDevice,
  type SliceArray,
  type SliceComposite,
  type SourceMapping,
} from "../scene/contentResources.ts";
import type { DrawHandle } from "../scene/world/types.ts";
import {
  ImageryRequests,
  type ImageryProvider,
  type ImageryTile,
} from "./ImageryProvider.ts";
import { SlicePool, type SliceUser } from "./SlicePool.ts";
import { bytesOf, isImageBitmap, untilAborted } from "./providerFetch.ts";
import { TRANSITION_SECONDS } from "../streaming/transitions.ts";

/** What a layer asks of the world it composites for. */
export interface GlobeImageryWorld {
  setImagery(handle: DrawHandle, packed: number, unlit?: boolean): void;
  setLights(handle: DrawHandle, packed: number): void;
  /** Cross-fades a draw's imagery from `from` since `seconds` (0: ends it); a world that doesn't fade omits it. */
  setImageryFade?(handle: DrawHandle, from: number, seconds: number): void;
}

/** Compositing passes per frame (each a source tile or a mip). */
const PASSES_PER_FRAME = IMAGERY_STEPS_PER_TICK;
/**
 * Drawn tiles a layer over its share gives up a slice for, per update, at
 * the ceiling (`trim`): a step of 256 handed over in 16 updates, about a
 * quarter of a second, near the pace the taker composites at (23 a frame).
 */
const HANDOVER_PER_UPDATE = 16;
/** Decoded source tiles kept for later composites (about 256 KB each). */
const MAX_SOURCES = 512;

export interface GlobeImageryOptions {
  /**
   * Slices this layer adds to the world's array (default 256, at most the
   * device limit). A 256-texel slice with its mips is 349 KB, so 256 cost
   * 89 MB. A view drew at most 61 tiles in measured flights over data
   * (228 to 267 close to the ground, where terrain past its data is
   * upsampled), each needing a slice and sometimes an ancestor's while its
   * own composites. Larger
   * views get more: past 90% of its slices, the layer grows by this many
   * at a time (`SlicePool.demand`), and shrinks back once its need stays
   * low.
   */
  slices?: number;
  /** Slice width and height in texels (default 256). */
  size?: number;
  /** Color where no imagery covers the tile (1.x Globe.baseColor, dark blue). */
  baseColor?: readonly [number, number, number];
  /**
   * The imagery as the surface's color, lit by the sun and the sky (the
   * default, docs/design/lighting-and-shading.md: an albedo estimate from the photographs), with
   * aerial perspective; or false: shown as is, unlit (display-referred, as
   * 1.x's globe without lighting, its default), which the parity harnesses
   * use against 1.x.
   */
  lit?: boolean;
  /**
   * "surface" (the default): the surface's color. "lights": light it
   * emits, a night image of the Earth (its own array; the surface's tiles
   * don't wait for it).
   */
  role?: "surface" | "lights";
}

interface Source {
  /** "empty": the provider has no imagery there (an ancestor's stands in). */
  state: "loading" | "ready" | "empty" | "failed";
  texture?: DeviceTexture;
  used: number;
  /** While loading: cancels the request when no tile wants it any more. */
  controller?: AbortController;
  /** Composited into some tile's slice at least once (drawn). */
  composited?: boolean;
}

/** 1.x ImageryLayer: the level whose texel spacing matches the error. */
export function imageryLevel(p: ImageryProvider, tile: Tile): number {
  const r = tile.globe!.rectangle;
  const latitudeClosestToEquator =
    r.south > 0 ? r.south : r.north < 0 ? r.north : 0;
  return Math.min(
    Math.max(
      p.tilingScheme.levelFor(
        tile.globe!.refit?.levelError ?? tile.geometricError,
        latitudeClosestToEquator,
        p.tileSize,
      ),
      p.minimumLevel,
    ),
    p.maximumLevel,
  );
}

/** Frames no wanted tile needs a loading source before it is canceled. */
const CANCEL_AFTER_FRAMES = 30;

/** Imagery requests (the inspector's purposes and run metrics). */
export interface ImageryStats {
  requests: number;
  bytes: number;
  /** Sources composited into a drawn tile's slice. */
  drawn: number;
  canceled: number;
}

/** A source tile as a worker decodes it. */
interface DecodedTile {
  bitmap?: ImageBitmap;
  bytes: number;
  /** The provider has no imagery there. */
  empty?: true;
}

interface Job {
  level: number;
  /** Source tiles covering the terrain tile: [x, y] at `level`. */
  tiles: [number, number][];
}

/** Slices a layer adds to the world's array by default. */
export const DEFAULT_IMAGERY_SLICES = 256;

export class GlobeImagery implements SliceUser {
  /** The world's slices, shared with its other imagery layers. */
  private readonly pool: SlicePool;
  /** Slices this layer asked the pool for. */
  private readonly requested: number;
  readonly size: number;
  readonly stats: ImageryStats = {
    requests: 0,
    bytes: 0,
    drawn: 0,
    canceled: 0,
  };
  /** Slice per terrain tile, and the frame it was last wanted. */
  private readonly slices = new Map<Tile, { slice: number; used: number }>();
  private readonly jobs = new Map<Tile, Job>();
  private readonly sources = new Map<string, Source>();
  /** The imagery each placement's draws point at (replaced on relocation). */
  private applied = new WeakMap<ModelPlacement, number>();
  /** The tiles the last update pointed, re-pointed on relocation. */
  private drawn: Tile[] = [];
  /**
   * Imagery cross-fades under way (`View.lodTransitions` "smooth"): per tile,
   * the packed imagery it fades from and when the fade is done
   * (`performance.now()` ms). The slice a fade leaves is pinned until then.
   */
  private readonly fades = new Map<Tile, { from: number; end: number }>();
  /**
   * The start of a cross-fade begun at `nowMs`, in seconds on the views'
   * clock; 0 when no view cross-fades (`View.lodTransitions` "pop"), which
   * is the default. The engine sets it.
   */
  fadeStart?: (nowMs: number) => number;
  /** How long a fade takes, seconds (`transitionSeconds`); the engine sets it. Default `TRANSITION_SECONDS`. */
  fadeSeconds: () => number = () => TRANSITION_SECONDS;
  /** The update's time, `performance.now()` ms. */
  private now = 0;
  /**
   * Slices this frame's tiles need (`update`): the distinct slices they
   * draw with (their own, or an ancestor's while theirs composites), and
   * one for each still waiting for its own. Past the layer's share of the
   * pool, it recycles slices it needs again.
   */
  needed = 0;
  /** Composites this layer's slices on the world's device. */
  private readonly compositor: ImageryCompositor;
  private readonly baseColor: readonly [number, number, number];
  /** Lit by the sun and sky (`GlobeImageryOptions.lit`). */
  private readonly lit: boolean;
  readonly role: "surface" | "lights";
  private readonly origin: string;
  private frame = 0;
  private loading = 0;

  /**
   * `imagery` is the world's device side (`WorldMirror.imagery`): its slice
   * array, and what this layer composites and uploads sources with.
   */
  constructor(
    private readonly imagery: ImageryDevice,
    private readonly world: GlobeImageryWorld,
    readonly provider: ImageryProvider,
    private readonly requests: RequestScheduler,
    private readonly workers: WorkerPool,
    options: GlobeImageryOptions = {},
  ) {
    // Every layer of a world composites into one array (SlicePool), so
    // they share its size: the first layer's.
    const slices = options.slices ?? DEFAULT_IMAGERY_SLICES;
    if (!Number.isInteger(slices) || slices <= 0) {
      throw new RangeError(
        `GlobeImagery: slices must be a positive integer, not ${slices}`,
      );
    }
    this.requested = Math.min(slices, MAX_IMAGERY_SLICES);
    this.pool = SlicePool.acquire(
      imagery,
      world,
      options.size ?? 256,
      this.requested,
      this,
      imagery.maxLayers,
    );
    this.size = this.pool.size;
    this.role = options.role ?? "surface";
    // No lights where the night image has none.
    this.baseColor =
      options.baseColor ?? (this.role === "lights" ? [0, 0, 0] : [0, 0, 0.5]);
    this.lit = options.lit ?? true;
    this.compositor = imagery.createCompositor(this.size);
    // A tile's URL is its origin's (`ImageryProvider.tileUrl`), whether
    // the engine fetches it or the provider does.
    this.origin = new URL(
      provider.tileUrl(
        0,
        0,
        Math.min(Math.max(provider.minimumLevel, 1), provider.maximumLevel),
      ),
    ).origin;
    requests.register(this.origin);
    // Last, so a layer that fails to construct keeps no use of its
    // provider's scope (CS-1626).
    this.tileRequests = new ImageryRequests(provider);
  }

  /** The world's slice array (replaced when the pool grows). */
  get texture(): SliceArray {
    return this.pool.texture;
  }

  /**
   * Whether `tile` has imagery to draw with: its own slice or an
   * ancestor's within reach (`apply`).
   */
  hasImagery(tile: Tile): boolean {
    return this.slices.has(tile) || this.standIn(tile) !== undefined;
  }

  /** The nearest ancestor's slice within reach, which `apply` would use. */
  private standIn(tile: Tile): { slice: number; used: number } | undefined {
    for (
      let t = tile.parent, up = 1;
      t?.globe && up <= MAX_IMAGERY_LEVELS_UP;
      t = t.parent, up++
    ) {
      const slice = this.slices.get(t);
      if (slice) {
        return slice;
      }
    }
    return undefined;
  }

  /** Some tile's imagery is cross-fading: the loop keeps ticking (`Tileset3D.transitioning`). */
  get fading(): boolean {
    return this.fades.size > 0;
  }

  /** Loading or compositing: the terrain tileset stays active. */
  get busy(): boolean {
    return this.loading > 0 || this.jobs.size > 0 || !this.compositor.ready;
  }

  /**
   * One frame: `wanted` are the terrain tiles drawn in any view, with their
   * priority (lower first). Requests and composites their slices, and
   * points each tile's draws at its slice or its nearest ancestor's. A tile
   * already pointed at imagery that changes cross-fades to the new
   * (`fadeStart`); `nowMs` is the tick's `performance.now()`.
   */
  update(wanted: Map<Tile, number>, nowMs: number = performance.now()): void {
    const frame = ++this.frame;
    this.now = nowMs;
    this.endFades(nowMs);
    const order = [...wanted.entries()].sort((a, b) => a[1] - b[1]);
    const inUse = new Set<number>();
    for (const [tile] of order) {
      const own = this.slices.get(tile);
      if (own) {
        own.used = frame;
        inUse.add(own.slice);
      } else {
        if (!this.jobs.has(tile)) {
          this.jobs.set(tile, this.job(tile));
        }
        // The ancestor's slice it draws with meanwhile is in use too: not
        // evicted for this frame's composites.
        const stand = this.standIn(tile);
        if (stand) {
          stand.used = frame;
          inUse.add(stand.slice);
        }
      }
    }
    // Jobs for tiles no longer drawn are dropped (their sources stay cached).
    for (const tile of this.jobs.keys()) {
      if (!wanted.has(tile)) {
        this.jobs.delete(tile);
      }
    }
    // Every job is a wanted tile without its own slice: it needs one.
    this.needed = inUse.size + this.jobs.size;
    // Grown before compositing, so this frame's tiles find free slices.
    this.pool.demand(this, this.needed);
    this.drawn = order.map(([tile]) => tile);
    this.trim(order, frame);
    // Fetch sources, nearest tiles first, within the origin's window.
    for (const [tile] of order) {
      const job = this.jobs.get(tile);
      if (job) {
        for (const [x, y] of job.tiles) {
          if (this.resolve(x, y, job.level, frame) === "full") {
            break;
          }
        }
      }
    }
    this.composite(order, frame);
    for (const [tile] of order) {
      this.apply(tile);
    }
    this.cancelStale(frame);
    this.trimSources(frame);
  }

  /**
   * Data credits of the imagery under `tiles` (terrain tiles drawn), with
   * how many imagery tiles carry each (1.x credits the imagery tiles it
   * draws).
   */
  credits(tiles: Iterable<Tile>, counts: Map<string, number>): void {
    const credit = this.provider.tileCredits?.bind(this.provider);
    if (!credit) {
      return;
    }
    const seen = new Set<string>();
    for (const tile of tiles) {
      const { level, tiles: sources } = this.job(tile);
      for (const [x, y] of sources) {
        const key = `${level}/${x}/${y}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        for (const text of credit(x, y, level)) {
          counts.set(text, (counts.get(text) ?? 0) + 1);
        }
      }
    }
  }

  /**
   * Cancels sources still loading that no wanted tile has needed for a
   * while (as 3D Tiles requests): flying over the globe left every source
   * once requested to finish, most of them for places long passed.
   */
  private cancelStale(frame: number): void {
    for (const source of this.sources.values()) {
      if (
        source.state === "loading" &&
        source.controller &&
        !source.controller.signal.aborted &&
        source.used < frame - CANCEL_AFTER_FRAMES
      ) {
        source.controller.abort();
        this.requests.canceled(this.origin);
        this.stats.canceled++;
      }
    }
  }

  /** Drops the least recently used settled source tiles over the cap. */
  private trimSources(frame: number): void {
    if (this.sources.size <= MAX_SOURCES) {
      return;
    }
    const settled = [...this.sources.entries()]
      .filter(([, s]) => s.state !== "loading" && s.used < frame)
      .sort((a, b) => a[1].used - b[1].used);
    for (const [key, source] of settled) {
      if (this.sources.size <= MAX_SOURCES) {
        break;
      }
      source.texture?.destroy();
      this.sources.delete(key);
    }
  }

  /** @internal Its tiles' resources, on the request path (CS-1626). */
  readonly tileRequests: ImageryRequests;

  /** Releases the GPU resources, the origin and its request scope's use. */
  destroy(): void {
    this.tileRequests.release();
    this.requests.unregister(this.origin);
    for (const source of this.sources.values()) {
      source.texture?.destroy();
    }
    this.sources.clear();
    this.pool.give([...this.slices.values()].map((s) => s.slice));
    this.slices.clear();
    this.fades.clear();
    this.drawn = [];
    this.needed = 0;
    this.pool.release(this);
    this.compositor.destroy();
  }

  /** Its slices, most recently used first (`SliceUser`). */
  heldSlices(): number[] {
    return [...this.slices.values()]
      .sort((a, b) => b.used - a.used)
      .map((s) => s.slice);
  }

  /**
   * The pool shrank (`SliceUser`): slices renumbered or dropped. The last
   * update's tiles are pointed again at once, as their slices (or their
   * ancestors') may have moved: another layer's update may shrink the pool
   * after this one's, in the same frame, and a frozen tileset doesn't
   * update at all. Pointing only writes the CPU records, uploaded at render.
   */
  relocate(moved: ReadonlyMap<number, number>): void {
    for (const [tile, s] of this.slices) {
      const to = moved.get(s.slice);
      if (to === undefined) {
        this.slices.delete(tile);
      } else {
        s.slice = to;
      }
    }
    this.applied = new WeakMap();
    // A fade's old slice may have moved or gone: the fades end.
    this.endFades(Infinity);
    for (const tile of this.drawn) {
      this.apply(tile);
    }
  }

  /**
   * Gives back the slices over this layer's share, which falls below what
   * it holds only at the ceiling, when another layer took a step of its
   * slices (`SlicePool.demand`). Those not drawn this update go first,
   * least recently used first; then at most `HANDOVER_PER_UPDATE` drawn
   * ones, farthest first, so the hand-over spreads over updates instead of
   * dropping a step of drawn imagery at once. Not while a larger array is
   * allocated.
   */
  private trim(order: [Tile, number][], frame: number): void {
    let over = this.slices.size - this.pool.share(this);
    if (over <= 0 || this.pool.resizing) {
      return;
    }
    const rank = new Map(order.map(([tile], i) => [tile, i]));
    const victims = [...this.slices].sort(
      (a, b) =>
        a[1].used - b[1].used || (rank.get(b[0]) ?? 0) - (rank.get(a[0]) ?? 0),
    );
    // A drawn tile left without its slice draws its ancestor's, and asks
    // again next update.
    let drawn = 0;
    const pinned = this.pinned();
    for (const [tile, s] of victims) {
      if (over <= 0) {
        break;
      }
      if (pinned.has(s.slice)) {
        continue;
      }
      if (s.used === frame && ++drawn > HANDOVER_PER_UPDATE) {
        break;
      }
      this.slices.delete(tile);
      this.pool.give([s.slice]);
      over--;
    }
  }

  // ------------------------------------------------------------- levels

  /**
   * Whether the provider has a finer level than the one `tile` draws with:
   * terrain past its data is upsampled only then (`TileSelection`).
   */
  refines(tile: Tile): boolean {
    return imageryLevel(this.provider, tile) < this.provider.maximumLevel;
  }

  private job(tile: Tile): Job {
    const r = tile.globe!.rectangle;
    const level = imageryLevel(this.provider, tile);
    const tiles: [number, number][] = [];
    const range = this.provider.tilingScheme.tileRange(r, level);
    if (range) {
      const [x0, x1, y0, y1] = range;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          tiles.push([x, y]);
        }
      }
    }
    return { level, tiles };
  }

  // ------------------------------------------------------------- sources

  /**
   * The tile that supplies imagery at (x, y, level): itself, or where the
   * provider has none, its nearest ancestor with imagery (as 1.x). Requests
   * what it needs; "wait" while loading, "full" when the window is full,
   * undefined when nothing above has imagery (the base color shows).
   */
  private resolve(
    x: number,
    y: number,
    level: number,
    frame: number,
  ): [number, number, number] | "wait" | "full" | undefined {
    const startLevel = level;
    const scheme = this.provider.tilingScheme;
    for (; level >= this.provider.minimumLevel; level--) {
      if (level < startLevel) {
        [x, y] = scheme.parent(x, y, level + 1);
      }
      const source = this.sources.get(`${level}/${x}/${y}`);
      if (!source) {
        return this.requestSource(x, y, level, frame) ? "wait" : "full";
      }
      source.used = frame;
      if (source.state === "loading") {
        return "wait";
      }
      if (source.state === "ready") {
        return [x, y, level];
      }
    }
    return undefined;
  }

  /** Requests a source tile if needed; false when the window is full. */
  private requestSource(
    x: number,
    y: number,
    level: number,
    frame: number,
  ): boolean {
    const key = `${level}/${x}/${y}`;
    const existing = this.sources.get(key);
    if (existing) {
      existing.used = frame;
      return true;
    }
    if (!this.requests.tryAcquire(this.origin)) {
      return false;
    }
    const controller = new AbortController();
    const source: Source = { state: "loading", used: frame, controller };
    this.sources.set(key, source);
    this.loading++;
    this.stats.requests++;
    // The job's resource stays on the page (WorkerPool): the worker gets
    // the tile's own address and nothing more.
    const resource = this.provider.fetchTile
      ? undefined
      : this.tileRequests.tile(x, y, level);
    const loaded = resource
      ? this.workers.request<DecodedTile>(
          "image",
          { url: resource.address, resource },
          controller.signal,
        )
      : this.fetchOwn(x, y, level, controller.signal);
    void loaded
      .then(({ bitmap, bytes, empty }) => {
        this.requests.release(this.origin, { bytes });
        source.controller = undefined;
        this.stats.bytes += bytes;
        if (empty || !bitmap) {
          source.state = "empty";
          return;
        }
        const texture = this.imagery.createSource(bitmap, key);
        bitmap.close();
        source.texture = texture;
        source.state = "ready";
      })
      .catch((error: unknown) => {
        this.requests.release(this.origin);
        source.controller = undefined;
        if (isCancel(error)) {
          // Canceled (a timeout fails instead): requested again if wanted
          // later.
          if (this.sources.get(key) === source) {
            this.sources.delete(key);
          }
          return;
        }
        source.state = "failed";
      })
      .finally(() => {
        this.loading--;
      });
    return true;
  }

  /**
   * A tile the provider fetches itself (`ImageryProvider.fetchTile`): its
   * image as is, or its bytes decoded in a worker. A cancel stops the wait
   * at once (`untilAborted`), so the slot goes back even if the provider
   * never settles; an image that arrives later is closed. What comes back
   * is checked: bytes, an image with a size, or nothing.
   */
  private async fetchOwn(
    x: number,
    y: number,
    level: number,
    signal: AbortSignal,
  ): Promise<DecodedTile> {
    const provider = this.provider;
    const tile: unknown = await untilAborted<ImageryTile | undefined>(
      () => provider.fetchTile!(x, y, level, signal, this.tileRequests.fetch),
      signal,
      "imagery tile",
      (late) => {
        if (isImageBitmap(late)) {
          late.close();
        }
      },
    );
    if (tile === undefined) {
      return { bytes: 0, empty: true };
    }
    const body = bytesOf(tile);
    if (body) {
      if (body.size === 0) {
        return { bytes: 0, empty: true };
      }
      return this.workers.request<DecodedTile>("image", { body }, signal);
    }
    if (isImageBitmap(tile)) {
      if (!(tile.width > 0 && tile.height > 0)) {
        tile.close();
        throw new Error(
          `imagery provider ${provider.name}: fetchTile gave an empty image`,
        );
      }
      // Counted as it lies decoded: four bytes a texel.
      return { bitmap: tile, bytes: tile.width * tile.height * 4 };
    }
    throw new Error(
      `imagery provider ${provider.name}: fetchTile gave neither bytes nor an image`,
    );
  }

  // ------------------------------------------------------------- compositing

  /** Composites ready jobs, nearest first, within the per-frame pass budget. */
  private composite(order: [Tile, number][], frame: number): void {
    if (!this.compositor.ready) {
      return; // still compiling: tiles draw ancestors' slices or none
    }
    const mips = this.pool.mipLevelCount;
    let passes = 0;
    const composites: SliceComposite[] = [];
    for (const [tile] of order) {
      const job = this.jobs.get(tile);
      if (!job) {
        continue;
      }
      const resolved = job.tiles.map(([x, y]) =>
        this.resolve(x, y, job.level, frame),
      );
      if (resolved.some((r) => r === "wait" || r === "full")) {
        continue;
      }
      // Distinct supplying tiles, coarse (stand-in ancestors) first, so the
      // tiles with their own imagery draw over them.
      const supply = new Map<string, [number, number, number]>();
      for (const r of resolved) {
        if (Array.isArray(r)) {
          supply.set(`${r[2]}/${r[0]}/${r[1]}`, r);
        }
      }
      const keys = [...supply.keys()].sort(
        (a, b) => supply.get(a)![2] - supply.get(b)![2],
      );
      if (passes + keys.length + mips + 1 > PASSES_PER_FRAME) {
        break;
      }
      const slice = this.allocate(frame);
      if (slice === undefined) {
        break;
      }
      const r = tile.globe!.rectangle;
      // Base color, then each source tile over it, then the mips.
      const sources = keys.map((key) => {
        const [x, y, level] = supply.get(key)!;
        const source = this.sources.get(key)!;
        if (!source.composited) {
          source.composited = true;
          this.stats.drawn++;
        }
        return {
          texture: source.texture!,
          mapping: this.mapping(r, x, y, level),
        };
      });
      composites.push({ slice, baseColor: this.baseColor, sources });
      passes += keys.length + mips + 1;
      this.slices.set(tile, { slice, used: frame });
      this.jobs.delete(tile);
    }
    this.compositor.composite(this.texture, composites);
  }

  /**
   * Source coordinates for each destination texel, in float64: s linear in
   * the column, t per row (Web Mercator latitude is not linear).
   */
  private mapping(
    r: { west: number; south: number; east: number; north: number },
    x: number,
    y: number,
    level: number,
  ): SourceMapping {
    const scheme = this.provider.tilingScheme;
    const size = this.size;
    // Longitude → source s: lon = west + (i + 0.5) / size * width.
    const width = r.east - r.west;
    const sourceWest = scheme.tileWest(x, level);
    const sourceWidth = scheme.tileWidth(level);
    const t = new Float64Array(size);
    for (let j = 0; j < size; j++) {
      const latitude = r.north - ((j + 0.5) / size) * (r.north - r.south);
      t[j] = scheme.row(latitude, level) - y;
    }
    return {
      s0: (r.west - sourceWest) / sourceWidth,
      ds: width / size / sourceWidth,
      t,
    };
  }

  /**
   * A free slice from the pool while the layer holds less than its share,
   * else its least recently used one not wanted this frame. Never past its
   * share, so layers sharing the pool can't starve one another: a layer
   * needing more grows its share (`SlicePool.demand`), or at the ceiling
   * takes a step from a layer holding more than its part.
   */
  private allocate(frame: number): number | undefined {
    if (this.slices.size < this.pool.share(this)) {
      const free = this.pool.take();
      if (free !== undefined) {
        return free;
      }
    }
    return this.recycle(frame);
  }

  /** This layer's least recently used slice not wanted this frame. */
  private recycle(frame: number): number | undefined {
    let oldest: Tile | undefined;
    let used = frame;
    const pinned = this.pinned();
    for (const [tile, s] of this.slices) {
      if (s.used < used && !pinned.has(s.slice)) {
        used = s.used;
        oldest = tile;
      }
    }
    if (!oldest) {
      return undefined;
    }
    const { slice } = this.slices.get(oldest)!;
    this.slices.delete(oldest);
    return slice;
  }

  // ------------------------------------------------------------- draws

  /** Points the tile's draws at its slice, or its nearest ancestor's. */
  private apply(tile: Tile): void {
    const placement = tile.placement;
    if (!placement) {
      return;
    }
    let packed = 0;
    const g = tile.globe!;
    for (
      let t: Tile | undefined = tile, up = 0;
      t?.globe && up <= MAX_IMAGERY_LEVELS_UP;
      t = t.parent, up++
    ) {
      const own = this.slices.get(t);
      if (own) {
        const scale = 2 ** up;
        packed = packImagery(
          own.slice,
          up,
          g.x - t.globe.x * scale,
          g.y - t.globe.y * scale,
        );
        break;
      }
    }
    const before = this.applied.get(placement);
    if (before !== packed) {
      // Imagery replacing imagery on a drawn tile cross-fades; the first
      // imagery (or none before) pops in.
      const fade =
        this.role === "surface" &&
        before !== undefined &&
        before !== 0 &&
        packed !== 0
          ? (this.fadeStart?.(this.now) ?? 0)
          : 0;
      for (const draw of placement.draws) {
        if (this.role === "lights") {
          this.world.setLights(draw, packed);
        } else {
          this.world.setImagery(draw, packed, !this.lit);
          if (fade > 0 || this.fades.has(tile)) {
            this.world.setImageryFade?.(draw, before ?? 0, fade);
          }
        }
      }
      if (fade > 0) {
        this.fades.set(tile, {
          from: before!,
          end: this.now + this.fadeSeconds() * 1000,
        });
      } else {
        this.fades.delete(tile);
      }
      this.applied.set(placement, packed);
    }
  }

  /** The slices active fades leave: not recycled until the fades end. */
  private pinned(): Set<number> {
    const slices = new Set<number>();
    for (const { from } of this.fades.values()) {
      slices.add((from & 4095) - 1);
    }
    return slices;
  }

  /**
   * Ends the fades done by `nowMs` (or whose tile left): the draws' words go
   * back to none, and their slices may be recycled.
   */
  private endFades(nowMs: number): void {
    for (const [tile, fade] of this.fades) {
      if (fade.end <= nowMs || !tile.placement) {
        this.fades.delete(tile);
        for (const draw of tile.placement?.draws ?? []) {
          this.world.setImageryFade?.(draw, 0, 0);
        }
      }
    }
  }
}
