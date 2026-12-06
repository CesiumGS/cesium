/**
 * `Viewer`: 2.0's counterpart to 1.x's `Cesium.Viewer`, outside the engine
 * core (which stays headless, as 1.x's widgets sit outside its engine). One
 * call sets up what an app needs to look at content on the globe: a canvas,
 * the engine, a world and a view, a globe camera controller, the globe (the
 * ellipsoid or terrain, with imagery) and the credits on screen; the
 * inspector on request. Its default content (imagery, terrain, the night
 * lights, the Moon's map, and the resolvers for tilesets by reference) is a
 * content profile, `ViewerOptions.content` (viewerContent.ts). This package
 * knows no provider: with none, the Viewer shows the offline profile, and
 * ion is one line away, `content: ionProfile({ token })` from
 * `cesium/ion`. Content added through it can be framed. Credits belong to the content: whatever is drawn in its
 * world (`world.add` too) is credited by its attributions. Everything else is
 * the engine's own API (`viewer.engine`, `viewer.world`, `viewer.view`).
 *
 *   const viewer = await Viewer.create(container, {
 *     content: ionProfile({ token }),
 *   });
 *   const tileset = await viewer.addTileset({ ion: 96188 });
 *   viewer.zoomTo({ longitude: -75.16, latitude: 39.95, range: 1500 });
 *
 * The sun follows the viewer's clock (`viewer.clock`), set with the time
 * controls over the view; `setSun` places it by hand instead.
 *
 * The reference frames are the frames module's (`viewer.frames`, a catalog;
 * plan 5a's call 32): the view's rig is on ITRF, the world's frame resolver
 * is over the catalog, and the sky comes from it through `attachSky`. The
 * catalog's precise reference frames load by dynamic `import()` only when
 * asked, so a Viewer without `frameData` downloads and fetches none of them.
 */
import {
  CanvasTarget,
  eyeObserver,
  DEFAULT_SKY,
  Emitter,
  Engine,
  GlobeController,
  InspectController,
  fromDegrees,
  vec3,
  type EngineOptions,
  type ObserverSettings,
  type AssetRef,
  type ContentProfile,
  type ImageryProvider,
  type MoonMap,
  type Attribution,
  type ModelPlacement,
  type ModelResource,
  type ModelResourceOptions,
  type PickResult,
  type Rig,
  type Tileset3D,
  type Globe,
  type TilesetOptions,
  type SkyPackManifest,
  type View,
  type ViewLink,
  type World,
} from "@cesium/core";
import type {
  FrameCatalog,
  FrameData,
  FrameDataWarning,
  SkyInputs,
} from "@cesium/frames";
import { Clock, type ZoneLookup } from "@cesium/time";
import { engineFetch } from "@cesium/core/internal";
import { attachCredits, type CreditsHandle } from "./credits.ts";
import { inspectEngine } from "./engine.ts";
import { orbitState, planOrbit, type OrbitOptions } from "./orbitFocus.ts";
import type { Inspectable } from "./inspectable.ts";
import {
  attachInspector,
  type InspectorHandle,
  type InspectorOptions,
} from "./inspector.ts";
import {
  attachTimeControls,
  type TimeControlsHandle,
  type TimeControlsOptions,
} from "./timeControls.ts";
import { attachWarnings } from "./warnings.ts";
import {
  ellipsoid,
  fromEarth,
  placeCamera,
  deg,
  zoomTo,
  earthCamera,
} from "./viewerCamera.ts";
import { applySky, applyClockSun, setSun } from "./viewerSky.ts";
import { warn } from "./viewerWarnings.ts";
import {
  addTileset,
  buildGlobe,
  contentFailed,
  imageryOf,
  setGlobe,
} from "./viewerGlobe.ts";
import {
  loadPiece,
  offlineProfile,
  resolveReference,
  type ContentFailureReason,
  type ContentRole,
  type LoaderAsset,
} from "./viewerContent.ts";
import {
  suspendPresentation,
  suspendPresentationUntil,
  resumePresentation,
} from "./viewerPresentation.ts";
import { frameCatalog, useFrames, setFrameData } from "./viewerFrames.ts";
import { ViewerState } from "./viewerState.ts";

export type GlobeKind = "ellipsoid" | "terrain" | false;

export interface ViewerOptions {
  /**
   * Start with presentation suspended (`suspendPresentation`): nothing is
   * presented until `resumePresentation()`, so an application that loads
   * and frames content first never shows the whole-Earth start. Default
   * false.
   */
  suspendPresentation?: boolean;
  /**
   * The engine: options for one of the viewer's own (destroyed with it),
   * or an engine to share (several viewers on one device, pipelines and
   * workers; destroying the viewer removes only its world and views).
   */
  engine?: EngineOptions | Engine;
  /**
   * The globe: the WGS84 ellipsoid (default), the content profile's
   * terrain (ion's is Cesium World Terrain, `{ ion: 1 }`; a profile with
   * none shows the ellipsoid), or none.
   */
  globe?: GlobeKind;
  /**
   * Imagery on the globe: the content profile's (true, the default: ion's
   * is Bing Maps Aerial; a profile with none shows none), a provider, or
   * none.
   */
  imagery?: ImageryProvider | boolean;
  /** Tile selection for the globe and added tilesets (default "budgeted"). */
  policy?: "budgeted" | "stepwise";
  /** Render only when something changes (default) or every frame. */
  renderMode?: "onDemand" | "continuous";
  /** Show the credits over the view (default true). */
  credits?: boolean;
  /** Attach the inspector over the view (default false). */
  inspector?: boolean | InspectorOptions;
  /**
   * The default content (`ContentProfile`): references by role (terrain,
   * imagery, night lights, the Moon's map) and the resolvers they and
   * `addTileset`'s references need, asked first and never added to the
   * engine. Absent: the offline profile, which makes no request for content
   * and warns of nothing. A piece that fails to resolve or load warns
   * `"contentFailed"`, naming its role, and the Viewer goes on without it.
   * @experimental
   */
  content?: ContentProfile;
  /**
   * The scene's clock (default: a new one, paused; the first framing sets
   * it to 10:30 local solar time today at what is framed).
   */
  clock?: Clock;
  /** Show the time controls over the view (default true). */
  timeControls?: boolean | Omit<TimeControlsOptions, "place">;
  /**
   * The application's way to find a place's civil time zone. With one the
   * time controls offer the place's civil zone and open on it (else its solar
   * time, labeled so); without one they open on "nominal" as before.
   * `timeControls.zoneLookup` is the same thing, and takes precedence.
   */
  zoneLookup?: ZoneLookup;
  /**
   * The stars behind the sky (default true: 1.x's Tycho star map, turned
   * by the clock); false: none.
   */
  stars?: boolean;
  /**
   * A sky data pack (URL of its manifest, or of its folder with a slash at
   * the end) for the stars and background, in place of the default map;
   * its credits show on screen while it draws. A pack that fails to load,
   * or isn't marked distributable, warns once (builds refuse such a pack).
   * Ignored with `stars: false`.
   *
   * Left out in development, the Viewer uses the pack the dev server offers
   * when there is one (the local store's, never in the repository or a
   * build); `null` keeps the default map even then.
   */
  skyPack?: string | URL | null;
  /**
   * The Moon in the sky and its light at night (default true: placed and
   * turned by the clock, with the content profile's Moon map when it has
   * one (ion's Cesium Moon Terrain), the map this package ships until then
   * or else); false: none.
   */
  moon?: boolean;
  /**
   * The precise sky: a frames store's URL (the store `npm run setup` fills,
   * served at "/frames-data/") or data already loaded, for the catalog
   * (`viewer.frames`). The sky's reference frames are then asked for at
   * "precise": the stars, the Moon and the sun come from DE440 and the IAU
   * 2006/2000A Earth rotation inside the data's span, and from the analytic
   * models outside it and while a URL's data loads. Data already loaded is
   * in use when `Viewer.create` resolves. Default: none, the analytic sky,
   * and nothing of the precise reference frames is downloaded or fetched
   * (the catalog loads them when a scene asks).
   */
  frameData?: string | FrameData;
  /**
   * Show the warnings (`Viewer.warnings`) in a small notice over the view
   * (default true). Off, they are still listed and emitted: an app that
   * shows them in its own UI turns the notice off and listens to `events`.
   */
  warningNotice?: boolean;
  /**
   * Who is looking (`ObserverSettings`): over `eyeObserver()`, as a person
   * there would see it; `cameraObserver` for what a camera records.
   */
  observer?: Partial<ObserverSettings>;
  /**
   * The Earth's lights at night (default true: the content profile's night
   * lights, ion's NASA's Black Marble, asset 3812; a profile with none shows
   * none), or another night image; false: none. `cityLights` turns them on
   * and off.
   */
  cityLights?: boolean | ImageryProvider | Promise<ImageryProvider | undefined>;
  /** The sun's shadows in the views (default true; `View.shadows`). */
  shadows?: boolean;
  /** Ambient occlusion in the views (default true; `View.ambientOcclusion`). */
  ambientOcclusion?: boolean;
  /**
   * Instance rows the world holds (default 16,384; 64 bytes each of GPU
   * memory from the start): instanced models and track collections take
   * one per instance and part. More than the device holds is limited,
   * with a `world.maxInstances` limit notice in `engine.errors`.
   */
  maxInstances?: number;
}

/**
 * Something the Viewer gets wrong without saying so otherwise:
 *
 * - `"frameDataFailed"`: `frameData` didn't load, so the sky stays on the
 *   analytic models (one warning, whatever failed);
 * - the frames data's own notices (`FrameDataWarning`): `"eopEnded"`, the
 *   Earth orientation table ends before now; `"leapSecondsExpired"`, the
 *   leap-second table is past its expiry; `"loadFailed"`, a load the
 *   application asked of `viewer.frames` failed;
 * - `"contentFailed"`: a piece of the content profile (its terrain,
 *   imagery, night lights or Moon map) didn't resolve or load, so the
 *   Viewer goes on without it. Its message names the role, why in a few
 *   words and what to do, never the reference, the URL, an asset ID, the
 *   token or the error. Its `role` and `reason` are for a host application
 *   that offers its own fallback.
 */
export interface ViewerWarning {
  readonly kind: FrameDataWarning["kind"] | "frameDataFailed" | "contentFailed";
  readonly message: string;
  /**
   * For `"contentFailed"`: the piece that failed.
   * @experimental
   */
  readonly role?: ContentRole;
  /**
   * For `"contentFailed"`: why, from the status the request path saw. A
   * 401 or 403 is `"refused"` (check the token); a 404 is `"notInAccount"`
   * (the asset isn't in the token's account); no answer from the network
   * is `"unreachable"` (try again); anything else is `"other"`.
   * @experimental
   */
  readonly reason?: ContentFailureReason;
}

/** The Moon map's attributions' owner (`addAttributions`). */
const MOON_CREDIT = {};

/** The content profile's own notices' owner (`ContentProfile.credits`). */
const PROFILE_CREDIT = {};

/** 1.x's moon map (equirectangular, the near side in the middle). */
const MOON_MAP = new URL("./assets/moonSmall.jpg", import.meta.url);

/** 1.x's star map (Tycho), +x, −x, +y, −y, +z, −z in the celestial frame. */
const STAR_MAP = [
  new URL("./assets/skybox/tycho2t3_80_px.jpg", import.meta.url),
  new URL("./assets/skybox/tycho2t3_80_mx.jpg", import.meta.url),
  new URL("./assets/skybox/tycho2t3_80_py.jpg", import.meta.url),
  new URL("./assets/skybox/tycho2t3_80_my.jpg", import.meta.url),
  new URL("./assets/skybox/tycho2t3_80_pz.jpg", import.meta.url),
  new URL("./assets/skybox/tycho2t3_80_mz.jpg", import.meta.url),
];

/**
 * A tileset by URL, or by reference (`{ ion: 96188 }`,
 * `{ resolver: "assets", id }`), resolved with the content profile's
 * resolvers first, then the engine's.
 */
export type TilesetSource = string | URL | AssetRef;

/** What `zoomTo` frames. */
export type ZoomTarget =
  | Tileset3D
  | ModelPlacement
  | { center: ArrayLike<number>; radius: number }
  | { longitude: number; latitude: number; range?: number };

/** Endpoints `Viewer.create` starts resolving before the engine exists. */
export interface EarlyEndpoints {
  imagery?: Promise<ImageryProvider>;
  terrain?: Promise<LoaderAsset>;
  /** The catalog over `frameData`, its loads started. */
  frames?: { catalog: FrameCatalog; abort: AbortController };
}

export class Viewer {
  /** @internal What the moved functions share (`viewerCamera.ts` and its neighbors). */
  readonly state: ViewerState = new ViewerState();

  readonly engine: Engine;
  readonly canvas: HTMLCanvasElement;
  readonly target: CanvasTarget;
  readonly world: World;
  /** The main view (the left half in split view). */
  readonly view: View;
  readonly controller: GlobeController;
  /** Policy for the globe and tilesets added later. */
  policy: "budgeted" | "stepwise";
  /** Builds the globe; content added before it is ready still loads. */
  readonly ready: Promise<void>;
  private readonly attributions = new Map<object, Attribution[]>();
  private overview_?: View;
  private overviewLink?: ViewLink;
  /** The scene's time: the sun follows it unless placed by `setSun`. */
  readonly clock: Clock;
  /**
   * @internal What `attachSky` writes, copied to the engine as it asks to render: the
   * stars' turn always, the sun while it follows the clock, the Moon when
   * it is drawn (`ViewerOptions.moon`).
   */
  readonly sky: SkyInputs = {
    icrfToFixed: new Float64Array(9),
    sunDirection: new Float64Array(3),
    moonPosition: new Float64Array(3),
    moonAxes: new Float64Array(6),
    written: () => applySky(this),
  };
  /**
   * `warning`: each `ViewerWarning`, as it is added to `warnings`;
   * `warningsCleared`: the list was emptied (`setFrameData`).
   */
  readonly events = new Emitter<{
    warning: ViewerWarning;
    warningsCleared: Viewer;
  }>();
  /**
   * Always a promise: it resolves to the frames data of
   * `ViewerOptions.frameData` once the catalog has it, or to `undefined`,
   * at once when the option was not given and with one `frameDataFailed`
   * warning when loading failed. In both cases the sky stays analytic.
   */
  readonly frameData: Promise<FrameData | undefined>;
  /** Cesium Moon Terrain's map arrived (1.x's no longer wanted). */
  private moonMapSharp = false;
  private credits_?: CreditsHandle;
  private starsOn = true;
  private pack: SkyPackManifest | undefined;
  private inspector?: InspectorHandle;
  /** Stops the viewer's per-frame work (`Engine.onTick`, `onAfterTick`). */
  private readonly offTick: () => void;
  /** New views (a split's second) get the main view's shadows and AO. */
  private readonly shadows: boolean;
  private readonly ambientOcclusion: boolean;
  /** Aborted on `destroy`: stops the Moon map's loads (and its worker). */
  private readonly moonMapLoad = new AbortController();
  /** Stops ticking on the clock's changes (an application's clock outlives the viewer). */
  private readonly offClock: () => void;

  /** Use `Viewer.create`: the only way to build one. */
  private constructor(
    readonly container: HTMLElement,
    engine: Engine,
    options: ViewerOptions,
    early: EarlyEndpoints = {},
    private readonly ownsEngine = true,
    /** Its own engine's options, as `engineKey` writes them (parking, `destroy`). */
    private readonly engineKey: string | undefined = undefined,
    adopted = false,
  ) {
    this.state.early = early;
    this.engine = engine;
    if (!ownsEngine || adopted) {
      // A shared engine's own settings as a new viewer expects them, not
      // as the last viewer left them (the sun and render mode follow).
      engine.environment.setSky(DEFAULT_SKY);
    }
    if (adopted) {
      // A disposed viewer's engine, taken over (`Viewer.create`): its stars
      // and Moon map go; this viewer's options set them again.
      engine.setStarMap(null);
      engine.setMoonMap(null);
    }
    this.policy = options.policy ?? "budgeted";
    this.state.globeKind = options.globe ?? "ellipsoid";
    this.state.content = options.content ?? offlineProfile();
    const notices = this.state.content.credits;
    if (notices && notices.length > 0) {
      this.addAttributions(
        PROFILE_CREDIT,
        notices.map((c) => ({
          html: c.html,
          collapsible: c.collapsible === true,
        })),
      );
    }
    if (getComputedStyle(container).position === "static") {
      container.style.position = "relative";
    }
    const canvas = (this.canvas = document.createElement("canvas"));
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    container.append(canvas);
    this.target = new CanvasTarget(canvas);
    // One world: content and the globe come and go in it. Its capacities
    // are the engine's defaults within the device's limits; only what the
    // app asked for is passed, and the engine reports a clamp of that.
    this.world = engine.createWorld(
      options.maxInstances !== undefined
        ? { maxInstances: options.maxInstances }
        : {},
    );
    this.shadows = options.shadows ?? true;
    this.ambientOcclusion = options.ambientOcclusion ?? true;
    this.view = engine.addView({
      target: this.target,
      world: this.world,
      shadows: this.shadows,
      ambientOcclusion: this.ambientOcclusion,
      // As the eye sees the scene: adapting to it, night vision, the stars.
      observer: { ...eyeObserver(), ...options.observer },
    });
    this.controller = new GlobeController(this.view, canvas, engine);
    // The whole Earth until the app frames something, as 1.x starts: the
    // camera at the Earth's center drew its first frames from inside it.
    this.view.camera.lookAt(
      ellipsoid.cartographicToCartesian(fromDegrees(-82.5, 35, 0), vec3.vec3()),
      0,
      -Math.PI / 2,
      2e7,
    );
    fromEarth(this, this.view);
    // The camera stays above the globe's drawn surface.
    this.controller.surfaceHeight = (longitude, latitude) =>
      this.state.globe_?.show
        ? this.state.globe_.surfaceHeight(longitude, latitude)
        : undefined;
    this.controller.ignore = (x, y) => this.overview_?.contains(x, y) ?? false;
    engine.renderMode = options.renderMode ?? "onDemand";
    if (options.credits !== false) {
      this.credits_ = attachCredits(container, () => this.credits());
    }
    this.state.clockPlaced = options.clock !== undefined;
    this.clock = options.clock ?? new Clock({ mode: "paused" });
    this.state.moon = options.moon !== false;
    const lights = options.cityLights ?? true;
    if (lights !== false) {
      // The profile's (none when it has none); one that fails warns.
      const entry = this.state.content.nightLights;
      this.state.lightsProvider =
        lights !== true
          ? Promise.resolve(lights).catch(() => undefined)
          : entry === undefined
            ? undefined
            : loadPiece(entry, new AbortController().signal).then(
                (provider) => provider as ImageryProvider,
                (error: unknown) => {
                  contentFailed(this, "nightLights", error);
                  return undefined;
                },
              );
    }
    // A tick at each change of the clock: what reads it there (its rigs,
    // the sky) draws what it moved.
    this.offClock = this.clock.events.on("change", () => this.engine.wake());
    if (options.warningNotice !== false) {
      this.state.warnings_ = attachWarnings(container);
    }
    // The frames module: the catalog, the world's resolver over it and the
    // clock its rigs read, each view's rig on ITRF, and the sky.
    engine.cameras.setClock(this.world, this.clock);
    const frames = early.frames ?? frameCatalog(options.frameData);
    this.state.framesAbort = frames.abort;
    useFrames(this, frames.catalog, options.frameData !== undefined);
    const catalog = frames.catalog;
    this.frameData =
      options.frameData === undefined
        ? Promise.resolve(undefined)
        : catalog.tree().then(
            (tree) => tree.data,
            (error: unknown) => {
              if (!this.state.destroyed && catalog === this.state.frames_) {
                warn(
                  this,
                  {
                    kind: "frameDataFailed",
                    message: `Viewer: the frames data did not load, so the sky stays on the analytic models (${error instanceof Error ? error.message : String(error)})`,
                  },
                  true,
                );
              }
              return undefined;
            },
          );
    if (this.state.moon) {
      const signal = this.moonMapLoad.signal;
      // The bundled small map: the engine's own file, scope-less (CS-1626).
      void engineFetch(MOON_MAP, { kind: "engine", signal })
        .then(async (response) =>
          createImageBitmap(await response.blob(), {
            colorSpaceConversion: "none",
          }),
        )
        .then((image) => {
          if (!this.state.destroyed && !this.moonMapSharp) {
            this.engine.setMoonMap(image);
          }
          // Uploaded, or not wanted (destroyed, or the sharp map won).
          image.close();
        })
        .catch(() => {});
      const entry = this.state.content.moonMap;
      if (entry !== undefined) {
        void loadPiece(entry, signal)
          .then((value) => {
            const { image, attributions, warnings, mean } = value as MoonMap;
            if (this.state.destroyed) {
              image.close();
              return;
            }
            // A polar cap that did not load (its rows stretched instead).
            for (const warning of warnings) {
              console.warn(`Viewer: ${warning}`);
            }
            this.moonMapSharp = true;
            this.engine.setMoonMap(image, mean);
            image.close();
            this.addAttributions(MOON_CREDIT, attributions);
          })
          .catch((error: unknown) => {
            // Destroyed or aborted: nothing to say. Otherwise the shipped
            // map stays, and the role warns.
            if (
              this.state.destroyed ||
              (error instanceof DOMException && error.name === "AbortError")
            ) {
              return;
            }
            contentFailed(this, "moonMap", error);
          });
      }
    }
    this.starsOn = options.stars !== false;
    if (this.starsOn) {
      this.engine.setStarMap(STAR_MAP);
      if (options.skyPack) {
        this.skyPackReady = this.setSkyPack(options.skyPack);
      } else if (options.skyPack === undefined && import.meta.env.DEV) {
        this.skyPackReady = devSkyPack().then((url) =>
          url ? this.setSkyPack(url) : undefined,
        );
      }
    }
    if (options.timeControls !== false) {
      this.state.time_ = attachTimeControls(container, this.clock, {
        ...(options.zoneLookup && { zoneLookup: options.zoneLookup }),
        ...(options.timeControls === true || !options.timeControls
          ? {}
          : options.timeControls),
        place: () => placeCamera(this),
      });
    }
    this.applyClockSun();
    if (options.inspector) {
      this.inspector = attachInspector(
        container,
        this.inspectable("2.0"),
        options.inspector === true ? {} : options.inspector,
      );
    }
    this.ready = buildGlobe(this, options.imagery ?? true);
    if (options.suspendPresentation) {
      // Nothing to keep before the first frame: hidden, so the container's
      // background (or a loading screen) shows.
      this.state.resumeStart = this.suspendPresentation({ hide: true });
    }
    // The viewer's per-frame work runs in the engine's frames (one
    // animation frame loop, which sleeps on demand once nothing changes):
    // the controllers and the clock before the engine renders, busy while
    // the clock runs; the canvas shown after, once a frame is drawn.
    const offTick = engine.onTick((now) => {
      if (this.state.destroyed) {
        return false;
      }
      this.controller.update();
      this.state.secondController?.update();
      this.clock.tick(now);
      return this.clock.mode !== "paused";
    });
    const offAfter = engine.onAfterTick(() => {
      if (
        this.state.unhideAfter !== undefined &&
        (this.state.hidingSuspensions > 0 ||
          this.engine.stats.framesRendered > this.state.unhideAfter)
      ) {
        if (this.state.hidingSuspensions === 0) {
          this.canvas.style.visibility = "";
        }
        this.state.unhideAfter = undefined;
      }
    });
    this.offTick = () => {
      offTick();
      offAfter();
    };
    engine.start();
  }

  /**
   * A viewer filling `container` (made positioned if it isn't).
   *
   * Safe to call from an effect that its cleanup undoes, as React's
   * StrictMode and fast refresh run them (create, dispose, create again):
   * see "Lifetime" on `Engine`. A `create` on a container whose previous
   * `create` is still in flight waits for that one to settle (and one task,
   * for its caller to `destroy` it), then takes over the engine it left;
   * the frames data both asked for is fetched once.
   */
  static async create(
    container: HTMLElement,
    options: ViewerOptions = {},
  ): Promise<Viewer> {
    const before = starting.get(container);
    // Never through `this`: a detached `create` (`const { create } =
    // Viewer`) builds a Viewer as `Viewer.create` does.
    const made = Viewer.start(container, options, before);
    starting.set(container, made);
    const settled = () => {
      if (starting.get(container) === made) {
        starting.delete(container);
      }
    };
    made.then(settled, settled);
    return made;
  }

  private static async start(
    container: HTMLElement,
    options: ViewerOptions,
    before: Promise<unknown> | undefined,
  ): Promise<Viewer> {
    // The profile's globe pieces resolve while the device is created
    // (2.0's first request came 150 to 550 ms after 1.x's, r37), through a
    // shared engine's resolvers when there is one; a new engine has none.
    const content = options.content ?? offlineProfile();
    const shared =
      options.engine instanceof Engine ? options.engine : undefined;
    const early: EarlyEndpoints = {};
    if ((options.imagery ?? true) === true) {
      const imagery = imageryOf({ state: { content } });
      if (imagery) {
        early.imagery = imagery;
      }
    }
    const terrainEntry = content.globe?.terrain;
    if ((options.globe ?? "ellipsoid") === "terrain" && terrainEntry) {
      early.terrain =
        typeof terrainEntry === "function"
          ? loadPiece(terrainEntry, new AbortController().signal).then(
              (value) => value as LoaderAsset,
            )
          : resolveReference(content, terrainEntry, shared);
    }
    // Settled here so a failure surfaces where it is used, not unhandled.
    early.imagery?.catch(() => {});
    early.terrain?.catch(() => {});
    // The precise sky's data starts loading while the device is created;
    // data already in hand is in use by the time the viewer is returned.
    if (options.frameData !== undefined) {
      early.frames = frameCatalog(options.frameData);
    }
    const given =
      typeof options.frameData === "object"
        ? early.frames!.catalog.tree().catch(() => {})
        : undefined;
    const key = shared
      ? undefined
      : engineKey(options.engine as EngineOptions | undefined);
    let madeEngine: Engine | undefined;
    try {
      if (before) {
        // Another viewer is being made on this container: an effect run
        // again (StrictMode, fast refresh). Its caller disposes it as it
        // resolves, leaving its engine parked for this one.
        await before.then(nextTask, nextTask);
      }
      const adopted = takeParked(key);
      if (!shared && !adopted) {
        madeEngine = await Engine.create(options.engine as EngineOptions);
      }
      const engine = shared ?? adopted ?? madeEngine!;
      await given;
      return new Viewer(
        container,
        engine,
        options,
        early,
        !shared,
        key,
        adopted !== undefined,
      );
    } catch (error) {
      // No viewer: the frames data it started loading isn't wanted, and
      // an engine it made for itself goes with it.
      early.frames?.abort.abort();
      madeEngine?.destroy();
      throw error;
    }
  }

  // ------------------------------------------------------------- globe

  /**
   * The time controls, when the viewer has them: spans an app marks on the
   * day strip, the zone they show and their accessible name.
   */
  get timeControls():
    | Pick<
        TimeControlsHandle,
        "setMarks" | "setZone" | "zone" | "setLabel" | "label"
      >
    | undefined {
    const t = this.state.time_;
    return (
      t && {
        setMarks: (marks) => t.setMarks(marks),
        setZone: (zone) => t.setZone(zone),
        zone: () => t.zone(),
        setLabel: (label) => t.setLabel(label),
        label: () => t.label(),
      }
    );
  }

  /**
   * The globe's tileset (terrain or the ellipsoid), once built: its
   * `terrain` holds the regions that cut or fade the terrain.
   */
  get globe(): Globe | undefined {
    return this.state.globe_;
  }

  /** Whether the globe draws (it stays loaded while hidden). */
  get showGlobe(): boolean {
    return this.state.globeShown;
  }
  set showGlobe(on: boolean) {
    this.state.globeShown = on;
    if (this.state.globe_) {
      this.state.globe_.show = on;
    }
  }

  /** Whether the globe's night lights show (`ViewerOptions.cityLights`). */
  get cityLights(): boolean {
    return this.view.cityLights;
  }
  set cityLights(on: boolean) {
    for (const view of this.views) {
      view.cityLights = on;
    }
  }

  /** Switches the globe in place: content and camera stay. */
  async setGlobe(kind: GlobeKind): Promise<void> {
    return setGlobe(this, kind);
  }

  // ------------------------------------------------------------- content

  /**
   * Streams a tileset (a URL or an ion asset) into the world. An ion asset
   * brings its own credentials: `options.headers` with one is refused.
   */
  async addTileset(
    source: TilesetSource,
    options: TilesetOptions = {},
  ): Promise<Tileset3D> {
    return addTileset(this, source, options);
  }

  /**
   * Loads a glTF model into the viewer's world: a `ModelResource` to place
   * and release (`engine.loadModel`). For one placement:
   *
   * ```ts
   * using model = await viewer.loadModel(url);
   * model.place({ at: { longitude, latitude }, heightReference: "clampToGround" });
   * ```
   */
  loadModel(
    url: string | URL,
    options: ModelResourceOptions & { signal?: AbortSignal } = {},
  ): Promise<ModelResource> {
    return this.engine.loadModel(this.world, url, options);
  }

  /**
   * Credits for something that isn't a tileset or a provider the viewer
   * knows (a tileset carries its own: `Tileset3D.attributions`).
   */
  addAttributions(owner: object, attributions: Attribution[]): void {
    this.attributions.set(owner, attributions);
  }

  /**
   * Removes a tileset added through the viewer, or an attributions' owner's
   * credits. (A model placement removes itself: `placement.remove()`.)
   */
  remove(content: Tileset3D | object): void {
    this.attributions.delete(content);
    if (this.state.tilesets.delete(content as Tileset3D)) {
      this.engine.removeTileset(content as Tileset3D);
    }
  }

  /**
   * Frames content, a bounding sphere or a place (heading 35°, pitch -30°).
   * A model frames where it stands (`bounds`); clamped and still settling
   * on the ground, it frames again once it has (`Clamp.whenSettled`),
   * unless something else was framed or someone moved the camera since.
   * Planet-scale content frames the whole globe, north up, from above the
   * ground under the camera.
   */
  zoomTo(target: ZoomTarget, heading = 35 * deg, pitch = -30 * deg): void {
    zoomTo(this, target, heading, pitch);
  }

  /**
   * Whether the credits show over the view (with `credits`, the default).
   * An application whose view shows no attributed data (a model on a
   * stage, the globe off) may hide them; one that shows such data must
   * credit it, here or elsewhere on the page.
   */
  get creditsShown(): boolean {
    return this.credits_?.shown ?? false;
  }

  set creditsShown(on: boolean) {
    this.credits_?.show(on);
  }

  /**
   * The sun follows the clock (default), or stays where `setSun` put it.
   * The time controls show while it follows the clock.
   */
  get sunFromClock(): boolean {
    return this.state.sunFromClock_;
  }

  set sunFromClock(on: boolean) {
    this.state.sunFromClock_ = on;
    this.state.time_?.show(on);
    if (on) {
      this.applyClockSun();
    }
  }

  /**
   * The reference frames' catalog (spec section 7.7): the sky's, the view's
   * rig's and the world's frame resolver's. Asking it for a reference frame
   * at "precise" loads that frame's data (from `ViewerOptions.frameData`, or
   * "/frames-data/" without it); `tree()` gives the whole tree at
   * "precise". `setFrameData` replaces it: reference frames added to it
   * (`add`) don't carry over to the new one.
   */
  get frames(): FrameCatalog {
    return this.state.frames_;
  }

  /**
   * The warnings so far, oldest first: frames data that didn't load or is
   * out of date (`ViewerWarning`). `events` emits `warning` for each; the
   * notice over the view lists them (`ViewerOptions.warningNotice`).
   */
  get warnings(): readonly ViewerWarning[] {
    return this.state.warningList;
  }

  /**
   * Give the sky frames data after creation, as `ViewerOptions.frameData`
   * does at creation: a new catalog over `data` (`frames`) for the sky, the
   * view's rig and the world's resolver, so the Moon and the Sun are placed
   * with DE440 once its providers' modules are in (from the next frame when
   * they were loaded before). `undefined` returns to the analytic models.
   *
   * What the application set carries over: a view whose rig the
   * application set keeps it (only the viewer's own ITRF rig moves to the
   * new ITRF), and each anchor's binding to a built-in reference frame
   * moves to the new catalog's frame of that name. A frame resolver the
   * application set stays. Reference frames added to the old catalog
   * (`frames.add`) don't carry over: with an anchor bound to one, this
   * throws, naming them, and changes nothing.
   *
   * The warnings start again from the new data's (`events` emits
   * `warningsCleared`). A load started by a `ViewerOptions.frameData` URL
   * that has not finished no longer drives the sky; `frameData` (the
   * promise) still reports the creation option.
   */
  setFrameData(data: FrameData | undefined): void {
    setFrameData(this, data);
  }

  /** The rig of the viewer's views (spec section 7.2's default): on ITRF, free. */
  private rig(): Rig {
    return this.state.ownRig!;
  }

  /** @internal The sun's direction at the clock's time. */
  applyClockSun(): void {
    applyClockSun(this);
  }

  /**
   * The sun by azimuth and elevation (degrees) at what is framed, instead
   * of from the clock (`sunFromClock` turns the clock back on).
   */
  setSun(azimuth: number, elevation: number): void {
    setSun(this, azimuth, elevation);
  }

  /** The views drawn: main, the split view's right half, the inset. */
  get views(): View[] {
    return [this.view, this.state.second, this.overview_].filter((v) => !!v);
  }

  // ------------------------------------------------------------- layout

  /**
   * Split view: a second, independent camera on the right half. Tiles are
   * selected per view from one shared cache and draw table.
   */
  get split(): boolean {
    return !!this.state.second;
  }
  set split(on: boolean) {
    if (on === this.split) {
      return;
    }
    if (on) {
      this.view.viewport = { x: 0, y: 0, width: 0.5, height: 1 };
      const second = (this.state.second = this.engine.addView({
        target: this.target,
        world: this.world,
        shadows: this.shadows,
        ambientOcclusion: this.ambientOcclusion,
        viewport: { x: 0.5, y: 0, width: 0.5, height: 1 },
      }));
      Object.assign(second.lighting, this.view.lighting);
      second.observer = this.view.observer;
      second.cityLights = this.view.cityLights;
      second.outputEncoding = this.view.outputEncoding;
      const controller = (this.state.secondController = new GlobeController(
        second,
        this.canvas,
        this.engine,
      ));
      this.engine.cameras.setRig(second, this.rig());
      second.camera.near = this.view.camera.near;
      controller.focus(
        this.controller.target,
        this.controller.heading + (150 * Math.PI) / 180,
        -0.25,
        this.controller.range * 0.4,
      );
      fromEarth(this, second);
    } else {
      this.state.secondController!.dispose();
      this.engine.removeView(this.state.second!);
      this.state.second = this.state.secondController = undefined;
      this.view.viewport = { x: 0, y: 0, width: 1, height: 1 };
    }
    if (this.overview_) {
      this.overview_.viewport = this.overviewViewport();
    }
  }

  /** A linked overview inset following the main view. */
  get overview(): boolean {
    return !!this.overview_;
  }
  set overview(on: boolean) {
    if (on === this.overview) {
      return;
    }
    if (on) {
      this.overview_ = this.engine.addView({
        target: this.target,
        world: this.world,
        viewport: this.overviewViewport(),
      });
      this.engine.cameras.setRig(this.overview_, this.rig());
      this.overviewLink = this.engine.link(this.view, this.overview_, {
        modes: ["follow", "footprint"],
        followScale: 4,
      });
    } else {
      this.engine.unlink(this.overviewLink!);
      this.engine.removeView(this.overview_!);
      this.overview_ = this.overviewLink = undefined;
    }
  }

  private overviewViewport() {
    return this.state.second
      ? { x: 0.27, y: 0.02, width: 0.21, height: 0.3 }
      : { x: 0.7, y: 0.02, width: 0.28, height: 0.3 };
  }

  // ------------------------------------------------------------- inspection

  /** The feature under a point, CSS pixels from the canvas's top-left. */
  async pick(x: number, y: number): Promise<PickResult | undefined> {
    const scale = this.canvas.width / Math.max(1, this.canvas.clientWidth);
    const px = x * scale;
    const py = y * scale;
    if (this.overview_?.contains(px, py)) {
      return undefined;
    }
    const view = this.state.second?.contains(px, py)
      ? this.state.second
      : this.view;
    const area = view.pixelRect();
    return view.pick(px - area.x, py - area.y);
  }

  /**
   * The tilesets with an item in the viewer's world that one of its views
   * shows, whoever added them (`viewer.addTileset` or `world.add`): what their
   * content requires is credited while they are. Not an item hidden, fully
   * transparent, or masked to no view of the viewer's.
   */
  private shownTilesets(): Tileset3D[] {
    let viewerViews = 0;
    for (const view of this.views) {
      viewerViews |= this.engine.viewBit(view);
    }
    const tilesets = new Set<Tileset3D>();
    for (const item of this.world.items) {
      if (
        item.tileset.show &&
        item.show &&
        item.opacity > 0 &&
        (item.viewMask & viewerViews) !== 0
      ) {
        tilesets.add(item.tileset);
      }
    }
    return [...tilesets];
  }

  /** The sky data pack in use, or undefined for 1.x's star map. */
  /**
   * Settles once the starting sky pack has loaded or been refused (with its
   * manifest, or undefined for the default map): the option's pack, or in
   * development the dev server's. Resolved at once when there is none.
   */
  skyPackReady: Promise<SkyPackManifest | undefined> =
    Promise.resolve(undefined);

  get skyPackManifest(): SkyPackManifest | undefined {
    return this.pack;
  }

  /**
   * Takes a sky data pack for the stars and background (`ViewerOptions.skyPack`);
   * null goes back to the default map. Resolves with its manifest, or with
   * undefined if it was refused (what is drawn stays, and one warning names
   * the file and the field). Nothing happens with `stars: false`.
   */
  async setSkyPack(
    url: string | URL | null,
  ): Promise<SkyPackManifest | undefined> {
    if (!this.starsOn || this.state.destroyed) {
      return undefined;
    }
    if (url === null) {
      this.pack = undefined;
      await this.engine.setSkyPack(null);
      return undefined;
    }
    const manifest = await this.engine.setSkyPack(url);
    if (manifest) {
      this.pack = manifest;
    }
    return manifest;
  }

  /** What the view must credit: providers' attributions and data credits. */
  credits(): {
    attributions: Attribution[];
    credits: string[];
    pinned: string[];
  } {
    const pinned = this.pack ? [...this.pack.credits] : [];
    return {
      pinned,
      attributions: [
        ...this.state.terrainAttributions,
        ...(this.state.imagery?.attributions ?? []),
        ...[...this.attributions.values()].flat(),
        ...this.shownTilesets().flatMap((t) => t.attributions),
      ],
      credits: [
        ...new Set([
          ...[this.state.globe_, ...this.shownTilesets()]
            .filter((t) => !!t)
            .flatMap((t) => t.credits()),
          ...pinned,
        ]),
      ],
    };
  }

  /** The viewer for the inspector (`widgets/inspector.ts`). */
  inspectable(
    name: string,
    options: { color?: string; loadStartedAt?: number } = {},
  ): Inspectable {
    return inspectEngine(this.engine, {
      name,
      ...(options.color ? { color: options.color } : {}),
      ...(options.loadStartedAt !== undefined
        ? { loadStartedAt: options.loadStartedAt }
        : {}),
      // Whoever added them (`viewer.addTileset` or `world.add`).
      tilesets: () =>
        [
          ...new Set([
            ...this.state.tilesets,
            ...this.world.items.map((item) => item.tileset),
            this.state.globe_,
          ]),
        ].filter((t) => !!t),
      views: () => {
        const views: Array<[string, View]> = [["main", this.view]];
        if (this.state.second) {
          views.push(["right", this.state.second]);
        }
        if (this.overview_) {
          views.push(["inset", this.overview_]);
        }
        return views;
      },
      world: this.world,
      canvas: this.canvas,
    });
  }

  /**
   * The camera's controls: "globe" (the default: spin the Earth, zoom to
   * the surface, kept above the ground) or "orbit" around the focus, for
   * looking at a model (drag orbits, right- or shift-drag pans, wheel
   * zooms; `InspectController`), the globe controls paused meanwhile.
   * `zoomTo` frames in either.
   *
   * `options` (`OrbitOptions`) say where to orbit: around a point in
   * space in a frame of its own, for one. Called again while orbiting, with
   * options, it re-focuses the same controller, fields left out keeping
   * their current values; without options it leaves the orbit as it is.
   * Throws a RangeError, changing nothing, on a degenerate frame or a
   * non-finite target, heading, pitch or range (`planOrbit`). `zoomTo` while
   * orbiting re-focuses the orbit on what it frames, keeping the frame
   * (`followZoom`); in a frame, a camera moved by other code is re-read at
   * the next drag or wheel instead of snapped back.
   */
  setControls(mode: "globe" | "orbit", options?: OrbitOptions): void {
    if (mode === "orbit") {
      let orbit = this.state.orbit_;
      if (orbit && !options) {
        return;
      }
      const plan = planOrbit(orbit && orbitState(orbit), options ?? {}, {
        focusCenter: this.state.focusCenter,
        cameraPosition: earthCamera(this).position,
        globeHeading: this.controller.heading,
      });
      if (!orbit) {
        orbit = new InspectController(this.view, this.canvas, plan);
        orbit.ignore = this.controller.ignore;
        orbit.onChange = () => this.onOrbitChange?.();
        this.state.orbit_ = orbit;
        this.controller.enabled = false;
      } else {
        orbit.frame = plan.frame;
        orbit.minRange = plan.minRange;
        orbit.maxRange = plan.maxRange;
      }
      orbit.focus(plan.target, plan.heading, plan.pitch, plan.range);
      fromEarth(this, this.view);
    } else if (mode === "globe" && this.state.orbit_) {
      this.state.orbit_.dispose();
      this.state.orbit_ = undefined;
      this.controller.enabled = true;
      this.onOrbitChange?.();
    }
  }

  /**
   * The point the orbit controls turn about (a copy), or undefined with the
   * globe controls: for drawing a pivot marker. `onOrbitChange` says when
   * it, or `orbitDragging`, may have changed.
   */
  get orbitPivot(): Float64Array | undefined {
    return (
      this.state.orbit_ && vec3.copy(vec3.vec3(), this.state.orbit_.target)
    );
  }

  /** Whether the orbit controls are being dragged (rotating or panning). */
  get orbitDragging(): boolean {
    return this.state.orbit_?.dragging ?? false;
  }

  /**
   * Called when the orbit controls move the camera, start or end a drag,
   * or are turned off.
   */
  onOrbitChange?: () => void;

  /**
   * Suspends presentation while a scene is set up in steps (load, place,
   * frame) that shouldn't be seen: the view isn't drawn, so the canvas
   * keeps its last frame (or shows the container's background before the
   * first), until every suspension is resumed. With `hide`, the canvas is
   * hidden meanwhile instead: for new content, where the last frame is of
   * what is going away (switching scenes or examples); without it, for an
   * edit of the scene in view, where the last frame is the right thing to
   * keep showing. While suspended the
   * container has `data-cesium-presentation-suspended`, for a loading
   * screen in CSS, and `onPresentationChange` is called. The pattern of
   * Android's `postponeEnterTransition` and Unity's
   * `allowSceneActivation`: the application decides when its scene is
   * ready to be seen.
   *
   * Returns `resume` (calling it twice does nothing), which is also
   * disposable, so `using _ = viewer.suspendPresentation();` resumes when
   * the block ends, setup errors included.
   */
  suspendPresentation(
    options: { hide?: boolean } = {},
  ): (() => void) & Disposable {
    return suspendPresentation(this, options);
  }

  /**
   * Suspends presentation until `work` settles (resolved or rejected) and
   * returns it: `await viewer.suspendPresentationUntil(loadScene())`.
   */
  async suspendPresentationUntil<T>(work: Promise<T>): Promise<T> {
    return suspendPresentationUntil(this, work);
  }

  /** Whether presentation is suspended (`suspendPresentation`). */
  get presentationSuspended(): boolean {
    return this.state.suspensions > 0;
  }

  /**
   * Ends the suspension `suspendPresentation: true` started with (once;
   * other suspensions still hold presentation back).
   */
  resumePresentation(): void {
    resumePresentation(this);
  }

  /** Called when presentation is suspended (true) or resumes (false). */
  onPresentationChange?: (suspended: boolean) => void;

  /** The current controls (`setControls`). */
  get controls(): "globe" | "orbit" {
    return this.state.orbit_ ? "orbit" : "globe";
  }

  /**
   * Removes the viewer: its canvas, controls and listeners, and its loads
   * (stopped). Its own engine is destroyed a task later unless a viewer made
   * on the same engine options takes it over first (see "Lifetime" on
   * `Engine`); a shared engine loses only this viewer's world and views.
   * Once is enough; again does nothing.
   */
  destroy(): void {
    if (this.state.destroyed) {
      return;
    }
    this.state.destroyed = true;
    this.offClock();
    this.moonMapLoad.abort();
    this.state.offFrames?.();
    this.state.framesAbort.abort();
    this.state.warnings_?.dispose();
    this.state.orbit_?.dispose();
    this.offTick();
    this.credits_?.dispose();
    this.inspector?.dispose();
    this.state.time_?.dispose();
    this.state.secondController?.dispose();
    this.controller.dispose();
    if (this.ownsEngine && this.engineKey === undefined) {
      this.engine.destroy();
    } else {
      // Its views first, the links on them with them: a world's end leaves
      // the views that show it (CS-1405), so they go by name. Then its world,
      // with everything in it (tilesets, items).
      for (const view of this.views) {
        this.engine.removeView(view);
      }
      this.engine.removeWorld(this.world);
      this.target.destroy();
      if (this.ownsEngine) {
        park(this.engine, this.engineKey!);
      }
    }
    this.canvas.remove();
  }
}

/** `Viewer.create` calls in flight, by container. */
const starting = new WeakMap<HTMLElement, Promise<Viewer>>();

/** An engine a destroyed viewer left, until the next task. */
interface Parked {
  readonly engine: Engine;
  readonly key: string;
  readonly timer: ReturnType<typeof setTimeout>;
}
const parked: Parked[] = [];

/** One task: what `setTimeout(0)` scheduled before it has run. */
const nextTask = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Engine options as a key a parked engine is matched by; undefined for
 * options that don't serialize (a function), whose engines aren't parked.
 */
function engineKey(options: EngineOptions | undefined): string | undefined {
  try {
    return JSON.stringify(options ?? {}, (_key, value: unknown) => {
      if (typeof value === "function") {
        throw new TypeError("not serializable");
      }
      return value;
    });
  } catch {
    return undefined;
  }
}

/**
 * Stops a destroyed viewer's engine and keeps it for one task: a viewer
 * made with the same engine options in that time takes it over (its
 * device, pipelines, workers and sky), else it is destroyed.
 */
function park(engine: Engine, key: string): void {
  engine.stop();
  const entry: Parked = {
    engine,
    key,
    timer: setTimeout(() => {
      const index = parked.indexOf(entry);
      if (index >= 0) {
        parked.splice(index, 1);
        engine.destroy();
      }
    }, 0),
  };
  parked.push(entry);
}

/** The engine parked under `key`, taken (its destruction canceled). */
function takeParked(key: string | undefined): Engine | undefined {
  const index =
    key === undefined ? -1 : parked.findIndex((entry) => entry.key === key);
  if (index < 0) {
    return undefined;
  }
  const [entry] = parked.splice(index, 1);
  clearTimeout(entry!.timer);
  return entry!.engine;
}

/**
 * Development only: the dev server's sky pack (the local store's, served by
 * scripts/vitePluginSkyPack.ts), when it offers one: its manifest answers.
 * No warning when it doesn't. Builds drop this with its caller
 * (`import.meta.env.DEV`), so no pack URL reaches a build.
 */
async function devSkyPack(): Promise<string | undefined> {
  const url = "/sky-pack/";
  try {
    // Scope-less reference data (CS-1626); the dev server answers it with
    // `Cache-Control: no-store` (vitePluginSkyPack.ts).
    const r = await engineFetch(`${url}manifest.json`, { kind: "data" });
    return r.ok ? url : undefined;
  } catch {
    return undefined;
  }
}
