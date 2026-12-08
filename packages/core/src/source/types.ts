/**
 * The content-source seam's types (CS-847, from docs/design/content-source-seam.md):
 * the one interface every content source implements, what the engine gives
 * it, and the data it writes. Working names: the public API review (CS-102)
 * names them, so every public one is `@experimental`.
 *
 * Everything here is data or an interface over data. Nothing names `World`,
 * `Engine`, the renderer or a GPU type, so a source runs the same on the
 * main thread, in worker mode and over an in-memory host in Node
 * (test/importBoundary.test.ts and test/seams.test.ts hold this).
 */
import type { CameraRecord } from "../scene/Camera.ts";
import type { StableId } from "../scene/identity.ts";
import type {
  Credential,
  FetchProvider,
  RequestKind,
} from "../io/fetchProvider.ts";
import type { ScopedFetch } from "../io/requestPath.ts";
import type { Job } from "../io/Jobs.ts";
import type { GltfAsset } from "../io/gltfTypes.ts";
import type { TextureTranscodePath } from "../profile/paths.ts";
import type { DrawSink } from "../streaming/DrawSink.ts";
import type {
  ContentKey,
  Credit,
  CreditList,
  CustomRows,
  PropertyColumn,
  RowIdentity,
} from "../scene/rows.ts";
import type {
  ChangeSet,
  FeatureData,
  SourceWriter,
  WriteCapabilities,
} from "./editing.ts";

// Plain row data that a source writes and a render feature reads: in a
// module both tiers share (scene/rows.ts, CS-848), and the source seam's own.
export type {
  ContentKey,
  Credit,
  CreditList,
  CustomRows,
  PropertyColumn,
  RowIdentity,
};

// ---------------------------------------------------------------------------
// Plain data

/**
 * A value plain data holds: structured-clonable and JSON-shaped.
 * @experimental
 */
export type PlainValue =
  | string
  | number
  | boolean
  | null
  | readonly PlainValue[]
  | { readonly [key: string]: PlainValue };

/**
 * Options and other data that cross threads in worker mode.
 * @experimental
 */
export type PlainData = { readonly [key: string]: PlainValue };

/**
 * A module named by URL: the engine imports it on its own thread, so a
 * kind or a decoder is never a live object passed in.
 * @experimental
 */
export interface ModuleRef {
  /** `new URL("./csvSource.js", import.meta.url)`, or its `href`. */
  readonly module: string | URL;
}

/**
 * A feature's ID (CS-957 A, CS-1087 A): the projection of the source's own
 * key for the feature (a row's `RowIdentity.names` entry, a draw's
 * `DrawOptions.id`) in its content's name's namespace (`SourceContent.source`,
 * hashed once at open), and nothing else: never from the scene item that
 * places it, the content's ID or its URL, so it is the same across opens,
 * worlds and runs. It runs one way: the key is the address, and what holds
 * state (a row, a draw, an edit) holds its key. Hosts save keys, not feature
 * IDs, until the API review settles the encoding (CS-1081, CS-1088 A).
 *
 * Its key kind is `feature` (`StableKey`), which has no item, so it is never
 * an instance ID.
 * @experimental
 */
export type FeatureId = StableId;

/**
 * A placed feature's ID (CS-957 A): its feature with the placement, the
 * scene item, that draws it. Each item's draws carry their own, so one
 * content placed twice gives two, and neither is its feature ID. Picks and
 * ray hits report it; `Identity.identify` gives its feature ID
 * (`Identified.feature`), and CS-961 puts the feature ID beside it in picks
 * and the ID image.
 *
 * It is the ID CS-815 makes with the item's key (`ContentItem.key`).
 * @experimental
 */
export type InstanceId = StableId;

/**
 * Where and when a source has content. Each part is optional; a source
 * gives what it knows.
 * @experimental
 */
export interface SourceExtent {
  /** Radians and meters on EPSG:4979 (WGS 84 geographic, ellipsoidal heights). */
  readonly region?: {
    readonly west: number;
    readonly south: number;
    readonly east: number;
    readonly north: number;
    readonly minimumHeight?: number;
    readonly maximumHeight?: number;
  };
  /** An axis-aligned box in a named CRS, in its units. */
  readonly box?: {
    readonly crs: string;
    readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number];
  };
  /** Scene time (`SourceClock.seconds`): UTC seconds since 1970. */
  readonly time?: { readonly start: number; readonly stop: number };
  /** The reference frame its coordinates are in, when not the body's fixed frame. */
  readonly frame?: string;
}

/**
 * The feature properties a style can bind to.
 * @experimental
 */
export interface FeatureSchema {
  readonly properties: Readonly<
    Record<
      string,
      {
        readonly type: "string" | "number" | "boolean" | "enum";
        /** An enum's names, in index order. */
        readonly enum?: readonly string[];
      }
    >
  >;
}

// ---------------------------------------------------------------------------
// Where an asset lives (CS-846: ion is an `AssetResolver`)

/**
 * A reference a host names content by: a URL, an ion asset, or an ID in a
 * resolver of the host's own.
 * @experimental
 */
export type AssetRef =
  | {
      readonly url: string | URL;
      /** A `SourceKind`'s ID; absent, each registered kind is asked (`SourceKind.accepts`). */
      readonly kind?: string;
      readonly options?: PlainData;
    }
  | { readonly ion: number; readonly server?: string }
  | {
      readonly resolver: string;
      readonly id: string;
      readonly options?: PlainData;
    };

/**
 * Turns an asset reference into where the asset lives, how to authenticate,
 * what it credits and what kind it is: "url" (the engine's), "ion", "itwin",
 * or a host's own.
 * @experimental
 */
export interface AssetResolver {
  readonly id: string;
  accepts(ref: AssetRef): boolean;
  resolve(
    ref: AssetRef,
    init: {
      readonly signal?: AbortSignal;
      /**
       * The provider the content will use (the engine's): a resolver's own
       * endpoint requests go through it, so the host's proxies, origin
       * rules and hooks apply to them. Absent where no engine opens it.
       */
      readonly fetch?: FetchProvider;
    },
  ): Promise<ResolvedAsset>;
  /**
   * Service policy for a refused request of content this resolver resolved
   * (CS-1626, `docs/design/request-path.md`, "The hook"): after a 401 that
   * no renewal fixed, or a 403. Called at most once for each state of what
   * a request on that origin would send, and shared by every request
   * refused in that state; `init.signal` aborts only when the content is
   * released. A request is sent at most once more after it answers.
   * @experimental
   */
  onAuthFailure?(
    failure: AuthFailure,
    init: { readonly signal: AbortSignal },
  ): Promise<AuthAnswer>;
}

/**
 * A refused request, as an `AssetResolver`'s hook sees it. Never a header
 * value the engine added.
 * @experimental
 */
export interface AuthFailure {
  /** The request's composed URL, before the host's `onRequest` hook and any proxy. */
  readonly url: string;
  /** `url`'s origin: the one the per-origin state and an answer's default binding use. */
  readonly origin: string;
  readonly status: 401 | 403;
  readonly kind: RequestKind;
  /** The refusal's headers (`WWW-Authenticate` among them). */
  readonly headers: Headers;
}

/**
 * A hook's answer: a `Credential` for the origins it lists (else the refused
 * request's), which there replaces the content's headers whole; a new root,
 * whose query alone is used (it must keep the root's origin and path); or
 * nothing, and the refusal stands. A rejection is final for its state.
 * @experimental
 */
export type AuthAnswer = Credential | { readonly root: URL } | undefined;

/**
 * A resolved asset.
 * @experimental
 */
export interface ResolvedAsset {
  /**
   * A `SourceKind`'s ID. Absent when the resolver can't tell (a plain URL
   * with no kind): the registry then asks each kind (`SourceKind.accepts`).
   */
  readonly kind?: string;
  readonly url: URL;
  /** Renewable, refreshed on a 401 (CS-809's `Credential`). */
  readonly credentials?: Credential;
  /**
   * The fetch provider this content's requests use (CS-1545 A), for content
   * the engine's own provider can't serve, such as a folder the user picked:
   * every request of the content goes through it, a worker's included, and
   * no other content's does. So a provider's files are reachable only from
   * content opened with it. A worker's request names its own job, so this
   * holds while the code in workers is trusted: the engine's, and the
   * decoders kinds register. Absent, the content uses the engine's provider.
   */
  readonly fetch?: FetchProvider;
  readonly credits: CreditList;
  /**
   * The content's name for itself, as its resolver knows it (CS-1087 A):
   * what its feature IDs and change sets name it by, so the same name gives
   * the same feature IDs whatever its URL. A dataset's ID, a service and
   * its layer; ion's resolver names an asset with its version, since its
   * keys can be positional (CS-1084 A). No URL text: a name is the content's
   * identity, and the URL is how it is fetched. So it is 1 to 128
   * characters from ASCII letters, digits and `. _ ~ : + -`, its parts
   * joined with `:` (`ion:96188:v3`), and `open` refuses anything else: no
   * `/` and no `@`, so no URL, authority with a path, or path of several
   * parts (CS-1150 A). Absent, the
   * engine mints a session name at `open` (`session:` and 32 hexadecimal
   * digits from random bytes, CS-1149 A), reported there: its feature IDs
   * last for this session only. `OpenOptions.name` wins over it.
   */
  readonly name?: string;
  /**
   * For invalidation, and for edits' optimistic concurrency. It changes
   * feature IDs only when its resolver puts it in `name` (CS-1084 A).
   */
  readonly version?: string;
  /** Kind-specific, such as Bing's imagery style. */
  readonly options?: PlainData;
  /** What the response said it is, when the resolver read one. */
  readonly mediaType?: string;
}

// ---------------------------------------------------------------------------
// What the content is

/**
 * One kind of source, registered by a module: "3d-tiles", "quantized-mesh",
 * "gltf", "mvt", or an application's own. A kind module's default export is
 * one of these (`registerKind`).
 * @experimental
 */
export interface SourceKind {
  readonly id: string;
  /** Claims a resolved asset by its declared kind, media type or URL. */
  accepts(asset: ResolvedAsset): boolean;
  open(asset: ResolvedAsset, host: SourceHost): ContentSource;
  /**
   * Worker job types its decode needs, each a module loaded by URL into
   * every worker of the pool (`DecoderRef`).
   */
  readonly decoders?: readonly DecoderRef[];
  /** The renderer half, when it draws something the renderer doesn't know (CS-841). */
  readonly renderFeatures?: readonly ModuleRef[];
}

/**
 * A decoder: a job type and the module that runs it on a worker. The
 * module's default export is a `Decoder`.
 * @experimental
 */
export interface DecoderRef extends ModuleRef {
  /** The job type (`SourceJobSpec.type`): unique in the engine. */
  readonly type: string;
}

/**
 * A decoder's function, run on a worker: a pure function of its payload
 * whose large arrays are transferred back.
 * @experimental
 */
export type Decoder = (
  payload: Readonly<Record<string, unknown>>,
  context: DecoderContext,
) => DecoderResult | Promise<DecoderResult>;

/** @experimental */
export interface DecoderResult {
  readonly result: unknown;
  /** Buffers handed over rather than copied. */
  readonly transfer?: readonly Transferable[];
}

/**
 * What a decoder gets besides its payload.
 * @experimental
 */
export interface DecoderContext {
  /** Aborted when its job is canceled. */
  readonly signal: AbortSignal;
  /**
   * Makes a request through the page's provider, with the job's headers
   * there: the worker never holds a credential. Absent where the pool has
   * no page (a Node test's).
   */
  readonly fetch?: (
    url: string,
    init?: { readonly accept?: string },
  ) => Promise<Response>;
  /**
   * The WebAssembly module at `url`, compiled once for all the pool's
   * workers: the first job to ask compiles it with `compile` (which fetches
   * through `fetch`), and every later ask, from any job type on any worker,
   * gets that compiled module, so its code is compiled and held once
   * (CS-2004). Absent where the pool has no page.
   */
  readonly wasmModule?: (
    url: string,
    compile: () => Promise<WebAssembly.Module>,
  ) => Promise<WebAssembly.Module>;
}

/**
 * One open source: content that scene items place.
 * @experimental
 */
export interface ContentSource {
  readonly kind: string;
  readonly capabilities: SourceCapabilities;
  readonly ready: Promise<void>;
  /** Where and when it has content. */
  readonly extent?: SourceExtent;
  /** The feature properties a style can bind to. */
  readonly schema?: FeatureSchema;
  /** Credits for the whole source; content's own ride with it into the sinks. */
  readonly credits: CreditList;
  /** One tick: the views that show it, the time, and what the budget granted. */
  update(tick: SourceTick): void;
  /** Answers beyond what its output answers (terrain's heights where nothing is loaded). */
  readonly queries?: SourceQueries;
  /** Edits back (CS-831). Absent on a read-only source. */
  readonly writer?: SourceWriter;
  destroy(): void;
}

/**
 * What a source declares about itself.
 * @experimental
 */
export interface SourceCapabilities {
  /** How it decides what to load: a tree by view, the whole asset, by its receivers, or by push. */
  readonly selection: "tree" | "whole" | "derived" | "push";
  /** What it writes: "meshes", "raster", "features", "points", or a render feature's ID. */
  readonly outputs: readonly string[];
  /** False for a live feed: "settled" (CS-816) never waits for it. */
  readonly settles: boolean;
  /** It pushes changes (`SourceHost.changed`). */
  readonly pushes: boolean;
  /**
   * When it checks its own server's version and turns what it learns into
   * pushes (CS-863): the interval it declares, in seconds. The engine never
   * polls; the source does, under the shared budget.
   */
  readonly polls?: { readonly intervalSeconds: number };
  /** CS-831's write capabilities: `READ_ONLY` unless the source can write. */
  readonly write: WriteCapabilities;
}

/**
 * Answers a source gives beyond its output. Each is optional.
 * @experimental
 */
export interface SourceQueries {
  /** Height (m) above the ellipsoid at a point (radians), where it knows one. */
  height?(longitude: number, latitude: number): number | undefined;
  /**
   * A feature by the source's own key for it (`RowIdentity.names`), where
   * the service can look one up. The engine maps a feature ID to its key.
   */
  feature?(
    key: string,
    init: { readonly signal?: AbortSignal },
  ): Promise<FeatureData | undefined>;
}

// ---------------------------------------------------------------------------
// What the engine gives a source

/**
 * What the engine gives a source. A source holds nothing else of the engine's.
 * @experimental
 */
export interface SourceHost {
  /**
   * The opened content's requests (CS-809, CS-1626): bound to its request
   * scope, so they carry its resolver's credential and hook, inherit its
   * root's query, and go through the host's origin rules, proxies and
   * hooks. A URL is resolved against the content's root.
   */
  readonly fetch: ScopedFetch;
  /** Decode on the worker pool, by priority, cancelable. */
  readonly jobs: SourceJobs;
  /** Wants in, grants out, shared by every source. */
  readonly budget: BudgetClient;
  /** Where its output goes. */
  readonly sinks: ContentSinks;
  /** The scene time of its content's world, and wall time apart (CS-960 A). */
  readonly clock: SourceClock;
  /**
   * What KTX2 and Basis textures transcode to on this engine's device: a
   * block format it samples, else RGBA8 (CS-556). A decoder that transcodes
   * takes it in its job's payload, since a worker can't ask the device.
   */
  readonly textureTarget: TextureTranscodePath;
  /**
   * A push: content changed. Copied in once, here, through the trust
   * boundary (CS-1188): a known kind malformed in any way (a field of the
   * wrong type or one it doesn't know, a getter, arrays that don't agree in
   * length) becomes an invalidation of everything, reported.
   * Wakes the engine; it applies in the apply phase.
   */
  changed(change: SourceChange): void;
}

/**
 * The time a source sees (CS-960 A): the scene time of its content's world,
 * the clock picks and camera records read, with its epoch and time scale
 * named, and wall time as a separate field. Every other time in the seam
 * (`SourceExtent.time`, `RasterImage.time`, `SampleBatch.times`) is scene time.
 * @experimental
 */
export interface SourceClock {
  /**
   * Scene time: seconds since `epoch` on `timeScale`, from its content's
   * world's scene clock (`SceneClock.seconds`). 0 while the world has no
   * scene clock, as picks read it; it pauses, jumps and runs backward with
   * the scene clock.
   */
  readonly seconds: number;
  /** The scene time's epoch: 1970-01-01T00:00:00 UTC. */
  readonly epoch: "1970-01-01T00:00:00Z";
  /**
   * The scene time's time scale: UTC, as the scene clock counts it
   * (`SceneClock`). How it counts leap seconds is the time package's to say.
   */
  readonly timeScale: "UTC";
  /**
   * Wall time: real seconds since the engine started (`Engine.time`), apart
   * from the scene time. For what runs while the scene's time stands still:
   * an animation, a server's polling interval (CS-863).
   */
  readonly wallSeconds: number;
  /** True when a host steps it (CS-816): samples then wait for their scene times. */
  readonly stepped: boolean;
}

/**
 * Decode on the worker pool.
 * @experimental
 */
export interface SourceJobs {
  /**
   * Submits a job of one of its kind's decoder types. Its priority is read
   * each time the queue sorts, so a job follows its want.
   */
  submit<R, A = R>(spec: SourceJobSpec<R, A>): Job<A>;
}

/**
 * A decode job (as `JobSpec`, for a decoder's type).
 * @experimental
 */
export interface SourceJobSpec<R, A = R> {
  /** One of its kind's `decoders`' types. */
  readonly type: string;
  readonly payload?: Record<string, unknown>;
  readonly transfer?: (payload: Record<string, unknown>) => Transferable[];
  /** Lower runs sooner; a function is read each time the queue sorts. */
  readonly priority?: number | (() => number);
  readonly signal?: AbortSignal;
  /** Its main-thread step, in the apply phase. */
  readonly apply?: (result: R) => A;
  readonly discard?: (result: R) => void;
  /** It mostly waits on the network. */
  readonly io?: boolean;
}

/**
 * One view that shows a source, as the source sees it.
 * @experimental
 */
export interface SourceView {
  /** Stable while the view lives. */
  readonly id: number;
  /** Its camera now: intrinsics and pose in the view's render root (CS-814). */
  camera(): CameraRecord;
}

/**
 * One tick for a source.
 * @experimental
 */
export interface SourceTick {
  /** Its items' views, in the order the engine holds them. */
  readonly views: readonly SourceView[];
  /** The scene time, with its epoch and time scale, and wall time apart (`SourceHost.clock` now). */
  readonly clock: SourceClock;
  /** What the budget granted since its last update. */
  readonly grant: SourceGrant;
  /** Invalidations the engine applied since its last update: select again. */
  readonly invalidated: readonly InvalidateChange[];
}

// ---------------------------------------------------------------------------
// The budget, shared by every source

/**
 * A want's class: holes in a view first, then refinement, then prefetch
 * (served only when nothing else waits).
 * @experimental
 */
export type WantClass = "now" | "refine" | "prefetch";

/**
 * One thing a source wants loaded this tick.
 * @experimental
 */
export interface Want {
  readonly key: ContentKey;
  readonly class: WantClass;
  /** Screen-space error removed × screen coverage × view weight (unitless, ≥ 0). */
  readonly benefit: number;
  readonly cost: {
    /** Bytes it will hold once loaded. */
    readonly bytes: number;
    /** Expected decode time, ms. */
    readonly decodeMs?: number;
  };
  /** The origin its requests go to (`https://assets.example.com`). */
  readonly origin: string;
}

/**
 * Wants in, grants out.
 * @experimental
 */
export interface BudgetClient {
  /** Asks for `want` this tick. Wants are rebuilt every tick. */
  want(want: Want): void;
  /**
   * A granted load ended: its origin's slot frees, and it holds `bytes`
   * of its own memory until `release`, at most its want's bytes. With no
   * `bytes` it holds 0: a source that says nothing holds nothing of its own,
   * and what it put is counted once, as the engine measures it (CS-1887 A). What it puts in its sinks is charged as the engine
   * measures it, not here (CS-1406 A, CS-1784).
   */
  settle(key: ContentKey, bytes?: number): void;
  /**
   * Memory it held for `key` itself is gone: what its settle held frees.
   * Also cancels a grant not yet settled. What its sinks hold stays charged
   * until removed.
   */
  release(key: ContentKey): void;
  /** Bytes this source holds: what the engine holds for it, and its settled bytes. */
  readonly resident: number;
}

/**
 * What a source may load now.
 * @experimental
 */
export interface SourceGrant {
  /** Keys granted since its last update, most urgent first. */
  readonly keys: readonly ContentKey[];
  /** The engine's byte budget and what every source holds now. */
  readonly bytes: { readonly budget: number; readonly resident: number };
}

// ---------------------------------------------------------------------------
// Sinks: where a source's output goes

/**
 * Columnar vector features: points, lines, polygons or labels.
 * @experimental
 */
export interface FeatureBatch extends RowIdentity {
  readonly key: ContentKey;
  readonly geometry: "point" | "line" | "polygon" | "label";
  /** The CRS `positions` are in: "EPSG:4979" (degrees, degrees, meters) or "EPSG:4978". */
  readonly crs: string;
  readonly count: number;
  /** x, y, z per vertex, float64. */
  readonly positions: Float64Array;
  /** Per feature, its first vertex; `count + 1` entries. Absent: one vertex each. */
  readonly offsets?: Uint32Array;
  /** Per polygon feature, the first vertex of each ring after the first. */
  readonly holes?: readonly Uint32Array[];
  /** A label's text, per feature. */
  readonly text?: readonly string[];
  readonly properties?: Readonly<Record<string, PropertyColumn>>;
  /** How it meets the ground: as given, or clamped to terrain or to everything drawn. */
  readonly clamp?: "none" | "terrain" | "all";
  readonly credits?: CreditList;
}

/**
 * Columnar points: point clouds, tracks, sensor readings.
 * @experimental
 */
export interface PointBatch extends RowIdentity {
  readonly key: ContentKey;
  readonly crs: string;
  readonly count: number;
  readonly positions: Float64Array;
  readonly properties?: Readonly<Record<string, PropertyColumn>>;
  readonly credits?: CreditList;
}

/**
 * An image and where it lies: a tile in a tiling scheme, or a box in a CRS.
 * @experimental
 */
export interface RasterImage {
  readonly key: ContentKey;
  readonly footprint:
    | {
        readonly scheme: string;
        readonly level: number;
        readonly x: number;
        readonly y: number;
      }
    | {
        readonly crs: string;
        readonly box: readonly [number, number, number, number];
      };
  readonly width: number;
  readonly height: number;
  /** RGBA, 8 bits a channel, rows top to bottom; or encoded bytes with their media type. */
  readonly pixels:
    | { readonly format: "rgba8"; readonly data: Uint8Array }
    | {
        readonly format: "encoded";
        readonly mediaType: string;
        readonly data: Uint8Array;
      };
  /** The scene time it shows (`SourceClock.seconds`), for a time-dynamic layer. */
  readonly time?: number;
  readonly credits?: CreditList;
}

/**
 * A sink of rows by content key: `put` replaces what the key held.
 * @experimental
 */
export interface RowSink<B> {
  /**
   * Holds `batch` in place of what its key held. What a source puts is at
   * or past the last change it pushed (CS-1085 A): a batch it requested
   * before a push and receives after it, it brings up to the push before
   * putting, or requests again. The engine holds nothing of a push for a
   * key that isn't resident, so a stale batch would show a change as
   * undone; the engine can't tell, and only the source knows its own
   * requests and versions. The engine copies the batch in at `put`
   * (CS-1188's trust boundary), so a source may reuse its arrays
   * afterward; a getter, a symbol or a non-enumerable field is refused.
   */
  put(batch: B): void;
  remove(key: ContentKey): void;
}

/** @experimental */
export type RasterSink = RowSink<RasterImage>;
/** @experimental */
export type FeatureSink = RowSink<FeatureBatch>;
/** @experimental */
export type PointSink = RowSink<PointBatch>;
/** @experimental */
export type CustomSink = RowSink<CustomRows>;

/**
 * A decoded glTF asset (CS-556): the engine uploads its meshes, materials
 * and textures once, and places it with its content's draws, once per item,
 * as a source's own draws are. Each draw is named by the batch's key and
 * its glTF node and primitive (`<key>/n3/p0`), so its stable IDs, and those
 * of its `EXT_mesh_features` features, hold across reloads (CS-815).
 *
 * Engine-only: only the engine's own kinds (registered by a reserved
 * `cesium:` URL) get a working sink, and it takes only an asset their own
 * decode job made, once. The trust boundary (CS-1188) copies the batch's
 * key, matrix and options in at `put`; the asset passes by reference, and
 * its arrays and decoded images become the engine's: its images close once
 * uploaded. The budget counts the upload's measured bytes, which the engine
 * settles for the batch's key. A put places the new model before the old one goes,
 * so both are held for that moment.
 * @experimental
 */
export interface ModelBatch {
  readonly key: ContentKey;
  readonly asset: GltfAsset;
  /**
   * Its matrix under its anchor, column-major 4×4 (Earth-fixed under the
   * Earth's, the default). Default: the identity.
   */
  readonly matrix?: readonly number[] | Float64Array;
  /** Its axis convention (`ModelResourceOptions.axes`). Default "gltf": y-up. */
  readonly axes?: "gltf" | "3d-tiles" | "3d-tiles-x-up" | "none";
  /** How its color textures decode (`ModelResourceOptions.colorTransfer`). Default "srgb". */
  readonly colorTransfer?: "srgb" | "gamma2.2";
}

/**
 * Decoded glTF assets by content key: `put` replaces what the key held, and
 * the GPU memory of what it replaced or `remove` removed is freed.
 * @experimental
 */
export type ModelSink = RowSink<ModelBatch>;

/**
 * Where a source's output goes.
 * @experimental
 */
export interface ContentSinks {
  /** Meshes, transforms, draws, materials and clips: `DrawSink` as it is. */
  readonly draws: DrawSink;
  /** Decoded glTF assets, uploaded and placed by the engine (`ModelBatch`). */
  readonly models: ModelSink;
  /** Images with their footprints (`RasterImage`). */
  readonly images: RasterSink;
  readonly features: FeatureSink;
  readonly points: PointSink;
  /** Rows for the render feature `feature`. */
  custom(feature: string): CustomSink;
}

// ---------------------------------------------------------------------------
// Push

/**
 * Tiled content changed upstream: drop these keys or this region, and select again.
 * @experimental
 */
export interface InvalidateChange {
  readonly kind: "invalidate";
  readonly keys?: readonly ContentKey[];
  readonly region?: SourceExtent;
  readonly version?: string;
}

/**
 * Time-stamped samples: positions or readings for rows already known, by name.
 * @experimental
 */
export interface SampleBatch {
  /** Scene time (`SourceClock.seconds`), one per sample. */
  readonly times: Float64Array;
  /** The row each sample moves (`RowIdentity.names`). */
  readonly names: readonly string[];
  /** x, y, z per sample, in the row's batch's CRS. */
  readonly positions?: Float64Array;
  /** A reading per sample, by property name. */
  readonly values?: Readonly<Record<string, Float64Array>>;
}

/**
 * A push. The union is open: the engine ignores a kind it doesn't know
 * (CS-831's S5), so later kinds don't break sources. A known kind
 * malformed in any way becomes an invalidation of everything, so its
 * source loads committed state again.
 * @experimental
 */
export type SourceChange =
  | InvalidateChange
  /**
   * Features others changed: CS-831's change feed in, a change set others
   * committed (CS-1085 A). It has two outcomes only (CS-1102 A): applied in
   * place to resident rows, or turned into an invalidation. An op for a key
   * nothing resident holds is not held, a peer's insert included: for an
   * insert to show, the source invalidates the content that holds it, in
   * the same push or the next. A change set that fails its check becomes
   * an invalidation of everything; so does a queue past
   * `MAX_QUEUED_CHANGES` ops. What the source writes after it is at or
   * past it (`RowSink.put`).
   */
  | { readonly kind: "features"; readonly changes: ChangeSet }
  | { readonly kind: "samples"; readonly samples: SampleBatch };
