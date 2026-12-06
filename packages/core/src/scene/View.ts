import { shownWorld } from "./shownWorld.ts";
import { Container, NodeSlots, abortError } from "./containment.ts";
import {
  Camera,
  projectToPixel,
  type CameraPose,
  type CameraRecord,
} from "./Camera.ts";
import type { World } from "./World.ts";
import type { AnchorHandle, DrawHandle } from "./world/types.ts";
import type { Labels, PickBasis, StableId, StableKey } from "./identity.ts";
import type { FrameKey } from "../camera/frameResolver.ts";
import type { Route } from "../camera/route.ts";
import type { FeatureValue } from "../io/gltfTypes.ts";
import type { ViewLighting } from "../render/layout.ts";
import {
  debugLegend,
  debugModeId,
  type DebugLegend,
  type DebugView,
} from "../streaming/debugViews.ts";
import { EARTH, bodyKey, type Body } from "./Body.ts";
import type { CorePick } from "./pick.ts";
import {
  type ViewPicks,
  pickValue,
  requestPick,
} from "./query/picks/pickService.ts";
import type { SceneItem } from "./SceneItem.ts";
import { MAX_CLIP_SETS, type ClipSet, type WorldClip } from "./world/clips.ts";
import type { ClipCaps } from "./world/capFaces.ts";
import {
  type RenderTarget,
  type Viewport,
  type PixelRect,
  CanvasTarget,
} from "./renderTarget.ts";
import {
  syncAnchors,
  anchorPlacement,
  setAnchorPlacement,
  setAnchorRoute,
  anchorRoutes,
  anchorCamera,
  setCameraFromAnchor,
  pickPlacements,
  pointToRender,
} from "./viewAnchors.ts";
import { ViewAnchorState } from "./viewAnchorState.ts";
import { DEFAULT_LOD_EXPONENT } from "../streaming/tileCurvilinearMap.ts";
import {
  DAYLIGHT_EXPOSURE,
  type GlareTier,
  type ObserverReadout,
  type ObserverSettings,
  type ObserverStage,
  cameraObserver,
  ev100ToScale,
  observerReadout,
} from "./observer.ts";
import { PostStage, checkStageList } from "./postStage.ts";
import { cartographic } from "../math/ellipsoid.ts";
import { explain } from "../profile/resolve.ts";
import type {
  Context,
  EffectiveSettings,
  Reason,
  Step,
  SupportReport,
} from "../profile/types.ts";
import type { ViewProfile } from "../profile/viewProfile.ts";
import { PendingOperations } from "./pendingOperations.ts";
import {
  OcclusionFeedback,
  type OcclusionSwitch,
} from "./occlusionFeedback.ts";
import {
  checkInRange,
  checkParameterValue,
  type PlacementParameter,
} from "./placement.ts";

/**
 * A line list drawn on top of a view (`View.overlays`). The engine never
 * modifies an overlay object: a frozen or sealed one, or a class's instance
 * with getters, works as a plain object does.
 *
 * After changing an overlay (including its `positions`, written in place)
 * outside a tick, call `engine.wake()`; the next tick draws the view. A
 * change made in an `onTick` listener shows in that tick.
 *
 * @deprecated To be removed by CS-1858 once apps draw lines and points as
 * vector content in the overlay slot.
 */
export interface Overlay {
  /** Earth-fixed float64 endpoints, xyz per vertex, two per segment. */
  positions: Float64Array;
  /** Vertices in use (the array may have spare capacity). */
  count: number;
  color: readonly [number, number, number, number];
}

/** A view's scene-referred image (`View.readHdr`). */
export interface HdrImage {
  width: number;
  height: number;
  /**
   * Linear Rec. 709 RGBA per pixel, row by row from the top: the light in
   * the scene before exposure and tonemapping, in the scene's units
   * (cd/m² by default). Unlit content is display-referred and not in it.
   * Emission is display-relative (added after exposure), so it appears
   * divided by the exposure scale here. Alpha is not divided: it is the
   * share of the pixel's luminance that is scene light (1 without
   * emission). Where translucent layers draw it isn't: they blend coverage
   * into it, so it says nothing of their emission.
   */
  data: Float32Array;
}

export interface PickResult {
  /**
   * Its stable ID (`World.identity`): made from what the content is, never
   * from the order it loaded in, so the same across runs, and the same ID
   * ray hits and ID images give.
   */
  readonly id: StableId;
  /** How the ID was made (`StableKey`), with the feature-ID set it came from (`set`). */
  readonly key: StableKey;
  /** How far the ID holds: at every level of detail, or in its tile only. */
  readonly scope: "global" | "tile";
  /** Its labels, every taxonomy, each resolved by precedence (`Identity`). */
  readonly labels: Labels;
  name: string | undefined;
  /** Feature properties from the content's property or batch table. */
  properties?: Record<string, FeatureValue>;
  /** The item that drew it, if an item did (`World.add`). */
  item?: SceneItem;
  /** The draw that drew it, if it is still in the world when the readback maps. */
  readonly draw?: DrawHandle;
  /** How the answer was made: "surface" for meshes, "point" for points. */
  readonly basis: PickBasis;
  /**
   * For splats and fields: how much of the pixel this answer explains, 0 to
   * 1. Unset for surfaces and points, which explain the whole pixel.
   */
  readonly coverage?: number;
  /** The point or splat, when the answer is one sample of many and its content says which. */
  readonly sample?: { readonly index: number };
  /**
   * The camera record the pick used (`View.pick`): the camera at the tick
   * whose image was read, in the view's render root, for an image the
   * view's size in CSS pixels (as the pick's x and y).
   */
  readonly camera: CameraRecord;
  /** The scene time the pick's image was made at: the scene clock's seconds (0 without a clock). */
  readonly time: { readonly seconds: number };
}

/**
 * What is drawn under a pixel, where (`View.pickPosition`): the position and
 * the camera record the pick used, both in the body anchor's coordinates.
 */
export interface PickPositionResult {
  /** The body anchor's coordinates (Earth-fixed for the Earth), m, float64. */
  position: Float64Array;
  /**
   * The camera record the pick used: the camera at the tick whose image was
   * read, in the body anchor's coordinates (its `referenceFrame` is the body
   * anchor, or the render root while the view has none), for an image the
   * view's size in CSS pixels (as the pick's x and y).
   */
  camera: CameraRecord;
}

/** α clamped to [0, 1]; NaN is 1. */
function clampExponent(value: number): number {
  return Number.isNaN(value)
    ? DEFAULT_LOD_EXPONENT
    : Math.min(1, Math.max(0, value));
}

/** How a level of detail replaces another on screen (`View.lodTransitions`). */
export type LodTransitions = "smooth" | "pop";

export interface ViewOptions {
  target: RenderTarget;
  world: World;
  camera?: Camera;
  viewport?: Viewport;
  /**
   * Who is looking (`ObserverSettings`): over `cameraObserver({ ev100: 15 })`,
   * a camera set for daylight.
   */
  observer?: Partial<ObserverSettings>;
  /**
   * The body whose sky and light the view sees. Default: the Earth. The
   * view shades in its body anchor's axes (`bodyAnchor`), and the sun, the
   * stars and the Moon are turned into them. A view on the Moon has no Moon
   * in its sky; on a body with no air it draws no sky, and its sun is the
   * light outside air.
   */
  body?: Body;
  /**
   * Behind the scene: the body's sky from its atmosphere (the default) or
   * `clearColor`.
   */
  background?: ViewBackground;
  /** The sun's disk in the sky. Default true. */
  sunDisk?: boolean;
  /**
   * The air between the camera and the scene (haze, the blue of distant
   * mountains, the orange of a low sun through it), from the atmosphere,
   * with background "atmosphere". Default true.
   */
  aerialPerspective?: boolean;
  /**
   * The sun's shadows (cascaded shadow maps, out to 20 times the camera's
   * height above the ground, 200 m to 150 km). Default false in the
   * engine (its tests compare with 1.x, which draws none); the `Viewer`
   * turns them on. A budgeted 3D tileset also loads tiles off screen that
   * may cast into view, coarser, and only with room in its cache
   * (`TilesetOptions.casterErrorScale`).
   */
  shadows?: boolean;
  /**
   * Ambient occlusion (GTAO from a depth and normal prepass): the sky's
   * light hidden by nearby surfaces, in corners, under eaves, between
   * buildings. Default false in the engine (as `shadows`); the `Viewer`
   * turns it on.
   */
  ambientOcclusion?: boolean;
  /** How far ambient occlusion looks for occluders, m. Default 3. */
  ambientOcclusionRadius?: number;
  /** How blended surfaces are put in order (`TranslucencyMethod`). */
  translucencyMethod?: TranslucencyMethod;
  /**
   * FXAA after tonemapping, on top of 4× MSAA: smooths the edges MSAA
   * leaves (within shading, and translucency's moments). Default false.
   */
  fxaa?: boolean;
  /**
   * The globe's night lights (`GlobeOptions.lights`), where it has them.
   * Default true.
   */
  cityLights?: boolean;
  /** A debug view (`View.debug`). Default "off". */
  debug?: DebugView;
  /** How a level of detail replaces another on screen (`View.lodTransitions`). Default "smooth". */
  lodTransitions?: LodTransitions;
  /** The error exponent (`View.lodExponent`), in [0, 1]. Default 0.3. */
  lodExponent?: number;
  /** Background color as displayed (already exposed), with "color". */
  clearColor?: readonly [number, number, number];
  /** Output transfer function. "gamma2.2" matches CesiumJS 1.x. */
  outputEncoding?: OutputEncoding;
  lighting?: Partial<ViewLighting>;
}

export type OutputEncoding = "srgb" | "gamma2.2";

/**
 * How blended surfaces (glTF alpha mode "BLEND": glass, water, ghosted
 * design) are put in order, whatever order they're drawn in:
 *
 * - "moments" (default): moment-based order-independent transparency. Two
 *   passes over them and a fixed 36 bytes a pixel; where many layers
 *   overlap, the light reaching each is estimated, so their order blurs.
 * - "exact": every layer kept per pixel and sorted, the nearest 32 blended
 *   in order. Memory grows with the layers on screen (16 bytes each); the
 *   reference "moments" is tested against.
 */
export type TranslucencyMethod = "moments" | "exact";

export type ViewBackground = "atmosphere" | "color";

/**
 * A copy of `value` whose writes call `changed`: a view's viewport and
 * lighting edited in place wake the engine's loop, as assigning them does.
 */
function watched<T extends object>(value: T, changed: () => void): T {
  return new Proxy(
    { ...value },
    {
      set(target, key, v) {
        (target as Record<PropertyKey, unknown>)[key] = v;
        changed();
        return true;
      },
      deleteProperty(target, key) {
        delete (target as Record<PropertyKey, unknown>)[key];
        changed();
        return true;
      },
    },
  );
}

/** An empty array whose writes (`push`, `splice`, an element) call `changed`. */
function watchedList<T>(changed: () => void): T[] {
  return new Proxy([] as T[], {
    set(target, key, v) {
      (target as unknown as Record<PropertyKey, unknown>)[key] = v;
      changed();
      return true;
    },
    deleteProperty(target, key) {
      delete (target as unknown as Record<PropertyKey, unknown>)[key];
      changed();
      return true;
    },
  });
}

/**
 * `watched`, for a value holding plain objects: those are copied and watched
 * too, however deep, on the way in and when written later. Arrays are copied
 * and frozen. Anything else, such as a class's instance, is kept as it is.
 * `check` may refuse a write to one of `value`'s own fields, by throwing.
 */
function watchedTree<T extends object>(
  value: T,
  changed: () => void,
  check?: (key: PropertyKey, value: unknown) => void,
): T {
  const copy = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      return Object.freeze([...(v as unknown[])]);
    }
    if (v === null || typeof v !== "object") {
      return v;
    }
    return Object.getPrototypeOf(v) === Object.prototype
      ? watchedTree(v, changed)
      : v;
  };
  const target: Record<PropertyKey, unknown> = {};
  for (const key of Object.keys(value)) {
    target[key] = copy((value as Record<string, unknown>)[key]);
  }
  return new Proxy(target, {
    set(t, key, v) {
      check?.(key, v);
      t[key] = copy(v);
      changed();
      return true;
    },
    deleteProperty(t, key) {
      delete t[key];
      changed();
      return true;
    },
  }) as T;
}

/** A view's drawing settings, behind its setters (`View.revision`). */
interface ViewSettings {
  shadows: boolean;
  ambientOcclusion: boolean;
  ambientOcclusionRadius: number;
  translucencyMethod: TranslucencyMethod;
  fxaa: boolean;
  cityLights: boolean;
  occlusionFeedback: OcclusionSwitch | undefined;
  occlusionCulling: OcclusionSwitch | undefined;
}

/**
 * A camera looking at a world through a rectangle of a target. Views are
 * cheap: they own no geometry, only per-view state.
 */
export class View {
  /** @internal Its anchors' placements (`viewAnchors.ts`). */
  readonly anchorState: ViewAnchorState = new ViewAnchorState();

  readonly camera: Camera;
  readonly target: RenderTarget;
  /**
   * @internal The multiplier from the light in the scene to what is
   * tonemapped, as of the last tick (automatic exposure moves it). Shading
   * applies it before writing the HDR target (pre-exposure: fp16 stops at
   * 65,504, and a sunny day spans about 20 stops from night). `readout`
   * gives it to an application.
   */
  exposureScale: number;
  /**
   * @internal Automatic exposure's EV100, or the eye's adaptation (log10
   * cd/m², the cones' photopic and the rods' scotopic), and when it last
   * moved.
   */
  autoExposure?: {
    ev100: number;
    cones: number;
    rods: number;
    time: number;
    /** A reading is in flight. */
    pending: boolean;
    /**
     * A rendered tick skipped its meter pass because a reading was in
     * flight: the reading that lands asks for a tick to meter it.
     */
    skipped: boolean;
    /** At least one reading arrived (the first is taken as is). */
    metered: boolean;
  };
  /** The body whose sky and light the view sees (`ViewOptions.body`). */
  readonly body: Body;
  /** Whether the sun's (or at night the Moon's) shadows are drawn. */
  get shadows(): boolean {
    return this.settings.shadows;
  }
  set shadows(value: boolean) {
    this.setting("shadows", value);
  }
  /** Whether screen-space ambient occlusion darkens creases and corners. */
  get ambientOcclusion(): boolean {
    return this.settings.ambientOcclusion;
  }
  set ambientOcclusion(value: boolean) {
    this.setting("ambientOcclusion", value);
  }
  /** How far ambient occlusion looks for what occludes, meters. */
  get ambientOcclusionRadius(): number {
    return this.settings.ambientOcclusionRadius;
  }
  set ambientOcclusionRadius(value: number) {
    this.setting("ambientOcclusionRadius", value);
  }
  /** How blended surfaces are put in order (`TranslucencyMethod`). */
  get translucencyMethod(): TranslucencyMethod {
    return this.settings.translucencyMethod;
  }
  set translucencyMethod(value: TranslucencyMethod) {
    this.setting("translucencyMethod", value);
  }
  /** Whether the image is anti-aliased with FXAA. */
  get fxaa(): boolean {
    return this.settings.fxaa;
  }
  set fxaa(value: boolean) {
    this.setting("fxaa", value);
  }
  /** Whether the globe's night lights show. */
  get cityLights(): boolean {
    return this.settings.cityLights;
  }
  set cityLights(value: boolean) {
    this.setting("cityLights", value);
  }
  /** The settings above, behind their setters. */
  private readonly settings = {} as ViewSettings;
  /** Sets a setting, counting it in `revision` only if its value changed. */
  private setting<K extends keyof ViewSettings>(
    key: K,
    value: ViewSettings[K],
  ): void {
    if (Object.is(this.settings[key], value)) {
      return;
    }
    this.settings[key] = value;
    this.revise();
  }
  private revision_ = 0;
  /**
   * Counts changes to the view's settings outside the rest of its on-demand
   * fingerprint (`shadows`, `fxaa`, `overlays`...), and to engine state the
   * view alone reads (its exposure's meter): the engine draws the view
   * when it moves (CS-1775).
   */
  get revision(): number {
    return this.revision_;
  }
  /**
   * @internal Something the view draws changed: counts it in `revision`
   * and wakes the engine's loop.
   */
  revise(): void {
    this.revision_++;
    this.wake?.();
  }
  /**
   * @internal Wakes the engine's frame loop (it sleeps on demand when
   * nothing changes): set by `Engine.addView`, called when what the view's
   * on-demand fingerprint reads is set (`viewport`, `observer` and
   * `lighting` also when written in place), and for a pick.
   */
  wake?: () => void;
  /**
   * @internal The view's render root (the camera layer's,
   * `CameraLayer.root`): set by `Engine.addView`, read by the frames
   * module's placement query (`placementOf`), which is given the view.
   */
  renderRoot?: () => FrameKey;
  private readonly state = {} as {
    world: World | undefined;
    viewport: Viewport;
    observer: ObserverSettings;
    background: ViewBackground;
    sunDisk: boolean;
    aerialPerspective: boolean;
    clearColor: readonly [number, number, number];
    outputEncoding: OutputEncoding;
    enabled: boolean;
    lighting: ViewLighting;
    debug: DebugView;
    lodTransitions: LodTransitions;
    lodExponent: number;
  };
  private readonly changed = () => this.wake?.();
  private readonly observerChanged = () => {
    this.observerRevision_++;
    this.syncStages();
    this.wake?.();
  };
  private observerRevision_ = 0;
  /** The stages it listens to: their changes wake the loop too. */
  private stages_: readonly ObserverStage[] = [];
  /** What glare's passes were when `stagesRevision` last moved. */
  private glareShape_ = "";
  /**
   * @internal Counts changes to what's in the view's chain, each of which
   * rebuilds its graph: the list of stages, and glare's shape: on or off, its tier,
   * whether it has a veil and spikes, and whether it's on the eye. A value within them,
   * a share, doesn't.
   */
  stagesRevision = 0;

  /**
   * The world it shows, or undefined while it has none. A view stays when
   * its world is disposed (CS-1405): it then has no world, and draws only
   * its background until it is given one. Setting a disposed world, or a
   * world of another engine, throws. A new world drops what the view held
   * from the old one: its clip mask and its placement parameters.
   */
  get world(): World | undefined {
    const world = this.state.world;
    return world === undefined || world.destroyed ? undefined : world;
  }
  set world(value: World | undefined) {
    if (value !== undefined) {
      if (value.destroyed) {
        throw new Error("View.world: the world is disposed.");
      }
      if (this.owner !== undefined && value.owner !== this.owner) {
        throw new Error(
          "View.world: the world is another engine's; a view shows a world of its own engine.",
        );
      }
    }
    const old = this.state.world;
    if (old !== value) {
      if (old !== undefined) {
        // What the view derived from its old world goes with it: a mask's
        // bits name the old world's clips, and its parameters are the old
        // world's.
        if (!old.destroyed) {
          this.releaseParameters();
        }
        this.parameterValues.clear();
        this.clipMask_ = 0;
        this.clipMaskRevision++;
      }
    }
    this.state.world = value;
    this.wake?.();
  }
  /**
   * @internal The engine the view is in (`Engine.addView`), and the one its
   * world's `owner` must match.
   */
  owner: object | undefined;
  /**
   * @internal The world it draws: its world, or its engine's empty world
   * while it has none (CS-1405), so a view without a world draws its
   * background through the same passes. Throws for a view without a world
   * that no engine holds.
   */
  get shownWorld(): World {
    return shownWorld(this);
  }
  /**
   * @internal Its number in its engine (0 to 31, its bit in view masks) and
   * that number's generation (CS-1049, rule 2), while it is in an engine.
   */
  viewSlot: { readonly index: number; readonly generation: number } | undefined;
  /** @internal Whether `world` is the world it was given, ended or not. */
  showsWorld(world: World): boolean {
    return this.state.world === world;
  }
  /** @internal Its engine's empty world (`Engine.addView`). */
  emptyWorld: (() => World) | undefined;

  /**
   * @internal The view's containment (CS-1049, rule 1): the waits on it
   * (`whenReady`, picks) end when it ends, newest first.
   */
  readonly container = new Container("view");
  /** @internal State other modules keep on the view (rule 5), cleared when it ends. */
  readonly slots = new NodeSlots();
  /**
   * @internal Takes the view out of its engine (`Engine.addView` sets it):
   * the engine's own state for it, and the links on it, go.
   */
  takeOut: (() => void) | undefined;
  /** @internal Where an error a child throws as it ends goes (its engine's errors). */
  reportEnd: ((error: unknown) => void) | undefined;

  /**
   * Ends the view: it is marked dead, then what it contains ends, newest
   * first (its waits reject with an `AbortError`), then it leaves its
   * engine (`Engine.removeView`), with the links on it. Its world stays.
   * Does nothing a second time.
   */
  dispose(): void {
    if (this.container.dead) {
      return;
    }
    let first: unknown;
    let failed = false;
    const report =
      this.reportEnd ??
      ((error: unknown) => {
        if (!failed) {
          failed = true;
          first = error;
        }
      });
    this.container.end(abortError("the view was disposed"), report);
    const takeOut = this.takeOut;
    this.takeOut = undefined;
    takeOut?.();
    this.slots.clear();
    if (failed) {
      throw first;
    }
  }

  /** The view was disposed (`dispose`, or `Engine.removeView`). */
  get disposed(): boolean {
    return this.container.dead;
  }
  private clipMask_ = 0;
  /** @internal Counts changes to `clipMask`: a standing query's revision (`RayQuery.clips`). */
  clipMaskRevision = 0;
  /**
   * The clips this view cuts with: a bit per `WorldClip` of its world (the
   * clip's `bit`), as a draw's `viewMask` names views. 0 (the default) is
   * none. A view uses at most `MAX_CLIP_SETS` (8) clips. Every fragment stage
   * that writes color, depth, a shadow, ambient occlusion's prepass or a pick
   * leaves out what the clips remove; a view without any keeps pipelines
   * without the test (and early depth).
   */
  get clipMask(): number {
    return this.clipMask_;
  }
  set clipMask(mask: number) {
    if (!Number.isInteger(mask) || mask < 0 || mask > 0xffffffff) {
      throw new RangeError(
        `View.clipMask: ${mask} is not a 32-bit mask of clip bits.`,
      );
    }
    const used = this.shownWorld.clipSets.inMask(mask).length;
    if (used > MAX_CLIP_SETS) {
      throw new RangeError(
        `View.clipMask: ${used} clips; a view uses at most ${MAX_CLIP_SETS}.`,
      );
    }
    if (mask !== this.clipMask_) {
      this.clipMask_ = mask >>> 0;
      this.clipMaskRevision++;
      this.revise();
    }
  }
  /** Sets `clipMask` to these clips (none: no clips). */
  setClips(clips: readonly WorldClip[]): void {
    let mask = 0;
    for (const clip of clips) {
      if (this.shownWorld.clipOf(clip) === undefined) {
        throw new Error("View.setClips: a clip is not in this view's world.");
      }
      mask |= clip.bit;
    }
    this.clipMask = mask >>> 0;
  }
  /** The clip sets this view cuts with now: those of its mask that are still in the world. */
  clipSets(): readonly ClipSet[] {
    return this.clipMask_ === 0
      ? []
      : this.shownWorld.clipSets.setsInMask(this.clipMask_);
  }
  private clipCaps_: ClipCaps | undefined;
  /**
   * Closes the cut of this view's clips with a cap, wherever a clip passes
   * through a solid draw (`DrawOptions.solid`): drawn by the GPU every frame
   * from the clips as they are, so a clip that moves leaves no frame without
   * its caps. A view without clips, or without solids, has none. Caps are made
   * for the sets of planes or of one box that the view tests in true space;
   * none while a curvilinear clip is in the view. Not pickable: ask the geometry
   * (`BrepCaps`, `MeshCaps`) for exact caps to measure or pick. Off (undefined)
   * by default.
   */
  get clipCaps(): ClipCaps | undefined {
    return this.clipCaps_;
  }
  set clipCaps(value: ClipCaps | undefined) {
    this.clipCaps_ = value && { ...value };
    this.revise();
  }
  /** What the view's caps left out last frame, and why (undefined: nothing). */
  capNote: string | undefined;
  /** Faces the view's caps were made of last frame (0: no caps). */
  capFaces = 0;
  get viewport(): Viewport {
    return this.state.viewport;
  }
  set viewport(value: Viewport) {
    this.state.viewport = watched(value, this.changed);
    this.wake?.();
  }
  /**
   * Who is looking: everything between the scene's light and a pixel. A
   * copy of what is set, over what it has, which belongs to this view alone:
   * written in place too, at any depth (`view.observer.exposure.ev100 = 12`),
   * it wakes the engine's loop. A stage in the list can be in another view's
   * list too (`PostStage`).
   */
  get observer(): ObserverSettings {
    return this.state.observer;
  }
  set observer(value: Partial<ObserverSettings>) {
    const settings = { ...this.state.observer, ...value };
    checkStageList(settings.stages);
    this.state.observer = watchedTree(
      settings,
      this.observerChanged,
      (key, stages) => {
        if (key === "stages") {
          checkStageList(stages as readonly ObserverStage[]);
        }
      },
    );
    this.observerChanged();
  }
  /** Follows the observer's list of stages, if it's a different list. */
  private syncStages(): void {
    const stages = this.state.observer.stages;
    const old = this.stages_;
    const { glare, exposure } = this.state.observer;
    const shape = glare
      ? `${glare.tier}|${glare.veil ? 1 : 0}|${glare.spikes ? 1 : 0}|${"eye" in exposure ? 1 : 0}`
      : "";
    if (shape !== this.glareShape_) {
      this.glareShape_ = shape;
      this.stagesRevision++;
    }
    if (
      stages.length === old.length &&
      stages.every((stage, i) => stage === old[i])
    ) {
      return;
    }
    for (const stage of old) {
      if (stage instanceof PostStage) {
        stage.unwatch(this.observerChanged);
      }
    }
    for (const stage of stages) {
      if (stage instanceof PostStage) {
        stage.watch(this.observerChanged);
      }
    }
    this.stages_ = stages;
    this.stagesRevision++;
  }
  /** @internal The view is gone: its stages may outlive it. */
  releaseStages(): void {
    for (const stage of this.stages_) {
      if (stage instanceof PostStage) {
        stage.unwatch(this.observerChanged);
      }
    }
  }
  /** Counts changes to `observer`, assigned or written in place, and its stages'. */
  get observerRevision(): number {
    return this.observerRevision_;
  }
  /**
   * What the observer is doing now: its exposure in EV100, and the eye's
   * adaptation. An adapting exposure reads as of the last tick.
   */
  readout(): ObserverReadout {
    return observerReadout(
      this.state.observer.exposure,
      this.exposureScale,
      this.autoExposure?.metered ? this.autoExposure : undefined,
      this.glareResolved,
    );
  }
  /**
   * The sun's illuminance and image-based lighting factors. Like
   * `viewport` and `observer`, a copy of what is set: written in place
   * too, it wakes the engine's loop.
   */
  get lighting(): ViewLighting {
    return this.state.lighting;
  }
  set lighting(value: ViewLighting) {
    this.state.lighting = watched(value, this.changed);
    this.wake?.();
  }
  get background(): ViewBackground {
    return this.state.background;
  }
  set background(value: ViewBackground) {
    this.state.background = value;
    this.wake?.();
  }
  get sunDisk(): boolean {
    return this.state.sunDisk;
  }
  set sunDisk(value: boolean) {
    this.state.sunDisk = value;
    this.wake?.();
  }
  get aerialPerspective(): boolean {
    return this.state.aerialPerspective;
  }
  set aerialPerspective(value: boolean) {
    this.state.aerialPerspective = value;
    this.wake?.();
  }
  get clearColor(): readonly [number, number, number] {
    return this.state.clearColor;
  }
  set clearColor(value: readonly [number, number, number]) {
    this.state.clearColor = value;
    this.wake?.();
  }
  get outputEncoding(): OutputEncoding {
    return this.state.outputEncoding;
  }
  set outputEncoding(value: OutputEncoding) {
    this.state.outputEncoding = value;
    this.wake?.();
  }
  /**
   * A debug shading of this view: the opaque pass draws flat colors in
   * place of lighting, and keeps its depth, so the picture shows how the
   * streamed tiles were chosen. Off ("off", the default) costs one uniform
   * read per fragment and nothing else.
   *
   * - "level": each tile colored by its level in its tree (eight colors,
   *   repeating; color-blind safe), for terrain and 3D Tiles alike.
   * - "tiles": each tile its own color, and terrain tiles' boundaries
   *   darkened.
   * - "error": each tile's screen-space error as a multiple of the
   *   threshold (viridis). Over 1 is detail the view still wants.
   * - "state": a tile drawn normally, as a mixed-level placeholder, as a
   *   stand-in for finer tiles still loading, or held back by occlusion.
   * - "stretch": how much the curvilinear map under the tile stretches its error
   *   (cividis); 1 where there is no curvilinear map.
   * - "skirts": terrain skirts magenta, everything else shaded as normal.
   * - "cascade": everything shaded as normal and tinted by the sun's shadow
   *   cascade it reads (four colors, nearest first); untinted past the
   *   shadows' reach. For looking into shadow artifacts. The tint reaches the
   *   exposure meter too, so exposure shifts a little in this mode.
   *
   * A tile's numbers (error, state, stretch) are from this view's own
   * selection; when several views of one world have a mode on, the first
   * of them writes the tiles' numbers. Translucent content, points and
   * lines are not recolored. `debugLegend()` says what the colors mean.
   */
  get debug(): DebugView {
    return this.state.debug;
  }
  set debug(value: DebugView) {
    this.state.debug = value;
    this.wake?.();
  }
  /** @internal The shader's number for `debug` (`debugModeId`); 0: off. */
  get debugMode(): number {
    return debugModeId(this.state.debug);
  }
  /**
   * What the colors of this view's current debug mode mean, for an
   * application to draw beside the view. "off" has no entries.
   */
  debugLegend(): DebugLegend {
    return debugLegend(this.state.debug);
  }
  /**
   * The error policy, α in [0, 1] (clamped; default 0.3, `DEFAULT_LOD_EXPONENT`). Under a curvilinear map that
   * stretches content, tile selection measures a tile's error as drawn: its
   * geometric error times the curvilinear map's stretch s. With an exponent it uses
   * s^α instead. 1 is exact as drawn: a vertical exaggeration of 10 refines
   * terrain until the 10-times-taller error is small, with the most tiles.
   * 0 measures the error as if affine, as for 1.x: far fewer tiles, and
   * the error on screen is s times the threshold. In between trades one for
   * the other. A curvilinear map's own `lodExponent` (`CurvilinearMap.lodExponent`), where it sets
   * one, wins over this. Changing it reselects.
   */
  get lodExponent(): number {
    return this.state.lodExponent;
  }
  set lodExponent(value: number) {
    this.state.lodExponent = clampExponent(value);
    this.wake?.();
  }

  /**
   * How terrain refines on screen: "smooth" (the default) eases each new
   * tile's surface from the nearest ancestor that was drawn, over 0.3 seconds
   * (selection can skip levels, so that is not always the parent), so a tile
   * replacing a coarser one doesn't jump (geomorphing; most visible when a curvilinear map such as
   * vertical exaggeration magnifies the difference). "pop" swaps at once,
   * as before, and costs nothing per vertex.
   *
   * The transitions take 0.3 seconds, or 8 rendered frames when that is
   * longer (a slow GPU), at most 1 second: the engine works the duration out
   * once per render from the smoothed interval between renders
   * (`transitionSeconds`). A transition already running when the duration
   * changes may jump slightly.
   *
   * Globe imagery cross-fades over the same duration when a drawn tile's
   * imagery changes on refinement (its own slice replacing an ancestor's);
   * night lights still pop.
   *
   * Only terrain morphs, and only when it refines: tiles that coarsen leave
   * at once, and 3D Tiles content pops. A tile drawn in several views
   * morphs if any of them says "smooth". Tiles carry the data (their nearest drawn
   * ancestor's height per vertex) from when they load: a view that turns "smooth" on later
   * morphs the tiles that load after.
   */
  get lodTransitions(): LodTransitions {
    return this.state.lodTransitions;
  }
  set lodTransitions(value: LodTransitions) {
    this.state.lodTransitions = value;
    this.wake?.();
  }
  /**
   * Whether the view takes part (default true). A disabled view isn't drawn,
   * and tileset selection skips it: at the next update it selects no tiles
   * and asks for no content (its `TilesetStats.selected` entry goes), and
   * the tiles it drew lose its mask bit. Content already loaded stays in the
   * tileset's cache until the cache needs the room. The view keeps its
   * number and its bit (`Engine.viewBit`), so it still counts toward
   * `EngineOptions.maxViews`. Turning it back on selects again from its
   * camera.
   * Its pending picks settle at once. Use it for an offscreen view between captures.
   */
  get enabled(): boolean {
    return this.state.enabled;
  }
  set enabled(value: boolean) {
    this.state.enabled = value;
    if (!value) {
      // What it has queued or in flight settles now (CS-1501).
      this.pickSlot?.disabled();
    }
    this.wake?.();
  }
  /**
   * Lines drawn on top of the view. After changing an overlay or this list
   * outside a tick, call `engine.wake()`; the next tick draws the view
   * (`Overlay`).
   *
   * @deprecated To be removed by CS-1858 once apps draw lines and points as
   * vector content in the overlay slot.
   */
  readonly overlays: Overlay[] = watchedList<Overlay>(() => this.revise());
  /**
   * @internal The view's own pick state, in its slot (lifetime rule 5): set
   * by its engine's pick query service when the view is added
   * (scene/query/picks/pickService.ts), the only place a pick settles.
   */
  pickSlot: ViewPicks | undefined;
  /**
   * @internal What its drawn depth says of the tile boxes selection asks
   * about (`OcclusionFeedback`).
   */
  readonly occlusionState = new OcclusionFeedback();
  /**
   * Whether selection reads what this view's own drawn depth hides
   * (`Engine.occlusionFeedback`): undefined takes the engine's. "off" builds
   * no pyramid and runs no queries for the view.
   */
  get occlusionFeedback(): OcclusionSwitch | undefined {
    return this.settings.occlusionFeedback;
  }
  set occlusionFeedback(value: OcclusionSwitch | undefined) {
    this.setting("occlusionFeedback", value);
  }
  /**
   * Whether this view skips drawing what its own drawn depth hides
   * (`Engine.occlusionCulling`): undefined takes the engine's. "off" culls
   * its draws by the frustum alone.
   */
  get occlusionCulling(): OcclusionSwitch | undefined {
    return this.settings.occlusionCulling;
  }
  set occlusionCulling(value: OcclusionSwitch | undefined) {
    this.setting("occlusionCulling", value);
  }
  /** @internal The glare tier at the last render, and why (`readout`). */
  glareResolved?: { tier: GlareTier; reason: string };
  /**
   * @internal Its look resolved on the engine's device, and the device's
   * support report: set by `Engine.addView`, cleared by `removeView`.
   */
  profile?: {
    readonly resolver: ViewProfile;
    support(): SupportReport | undefined;
  };
  /**
   * @internal Every `readHdr` (CS-1469): each settles once, through this
   * registry, with its image, its readback's failure, or an `AbortError`
   * when the view is removed or the engine destroyed (`close`).
   */
  readonly hdrReads = new PendingOperations<HdrImage>();
  /** @internal The reads waiting for the view's next render (`readHdr`), by number. */
  pendingHdrReads: number[] = [];
  /** @internal The same, after glare. */
  pendingGlareReads: number[] = [];

  constructor(options: ViewOptions) {
    this.target = options.target;
    this.world = options.world;
    this.camera = options.camera ?? new Camera();
    this.viewport = options.viewport ?? { x: 0, y: 0, width: 1, height: 1 };
    this.observer = {
      ...cameraObserver(DAYLIGHT_EXPOSURE),
      ...options.observer,
    };
    const exposure = this.observer.exposure;
    this.exposureScale =
      "scale" in exposure
        ? exposure.scale
        : ev100ToScale("ev100" in exposure ? exposure.ev100 : 15);
    this.body = options.body ?? EARTH;
    this.background = options.background ?? "atmosphere";
    this.sunDisk = options.sunDisk ?? true;
    this.aerialPerspective = options.aerialPerspective ?? true;
    this.shadows = options.shadows ?? false;
    this.ambientOcclusion = options.ambientOcclusion ?? false;
    this.ambientOcclusionRadius = options.ambientOcclusionRadius ?? 3;
    this.translucencyMethod = options.translucencyMethod ?? "moments";
    this.fxaa = options.fxaa ?? false;
    this.cityLights = options.cityLights ?? true;
    this.state.debug = options.debug ?? "off";
    this.state.lodTransitions = options.lodTransitions ?? "smooth";
    this.state.lodExponent = clampExponent(
      options.lodExponent ?? DEFAULT_LOD_EXPONENT,
    );
    this.clearColor = options.clearColor ?? [0.004, 0.008, 0.02];
    this.outputEncoding = options.outputEncoding ?? "srgb";
    this.enabled = true;
    this.lighting = {
      sunIlluminance: "atmosphere",
      environment: "atmosphere",
      diffuseIbl: 1,
      specularIbl: 1,
      ...options.lighting,
    };
  }

  private readonly rect: PixelRect = { x: 0, y: 0, width: 1, height: 1 };
  private readonly context: Context = { pixels: 1, altitudeKm: 0 };
  private readonly cartographic = cartographic();

  private profileOf(): NonNullable<View["profile"]> {
    if (!this.profile) {
      throw new Error("The view isn't in an engine (Engine.addView).");
    }
    return this.profile;
  }

  /**
   * What this view can do on its engine's device, in the scene's terms: the
   * content it draws, the steps each feature of the look offers here (best
   * first), its outputs, queries and update model, and the implementation
   * paths chosen for the device. The paths' strings are diagnostic, and their
   * wording may change. Made again after device loss.
   */
  get support(): SupportReport {
    const report = this.profileOf().support();
    if (!report) {
      throw new Error("This view's renderer has no support report yet.");
    }
    return report;
  }

  /**
   * The look made effective on this device, at this view's size and camera
   * height: per feature what was asked (`false`, `true` or a pinned step),
   * the step given, its importance and scope, and the rules behind it
   * (`because`), and the notices raised. The look is read from the view's
   * options (`shadows`, `ambientOcclusion`, `translucencyMethod`, `fxaa`,
   * `cityLights`, `sunDisk`, `aerialPerspective`, `lodTransitions`, and
   * `observer.glare`, whose `tier: "auto"` is the engine's pick). Resolved
   * again when an option, the size, the camera's height band or the device
   * changes; otherwise the same object.
   */
  get effective(): EffectiveSettings {
    return this.profileOf().resolver.effective(this, this.profileContext());
  }

  /**
   * One feature of `effective`: what was asked, what was given, and the
   * trail of rules that decided it, each with its layer, its reason and
   * whether it applied. Throws for a feature the catalog doesn't know.
   */
  explain(feature: string): {
    asked: Step | boolean;
    given: Step | "off";
    trail: readonly Reason[];
  } {
    return explain(this.effective, feature);
  }

  /**
   * @internal What the look is resolved for: the view's pixels and the
   * camera's height above the body's ellipsoid, km. The object is reused.
   */
  profileContext(): Readonly<Context> {
    const rect = this.pixelRect();
    const context = this.context;
    context.pixels = rect.width * rect.height;
    const c = this.body.ellipsoid.cartesianToCartographic(
      this.camera.position,
      this.cartographic,
    );
    context.altitudeKm = (c?.height ?? 0) / 1000;
    return context;
  }
  /** `bodyKey(body)`, for `bodyAnchor`. */
  private bodyKey_: string | undefined;

  /**
   * Counts changes to this view's anchor placements: a placement set to a
   * new value (`setAnchorPlacement`; one set to the value it has doesn't
   * count), an anchor removed from the world (`World.removeAnchor`), and
   * the view moved to another world.
   */
  get anchorRevision(): number {
    syncAnchors(this);
    return this.anchorState.anchorRevision_;
  }

  /**
   * The view's body's anchor (`World.bodyAnchor(view.body)`) if the world
   * has made it; undefined until then (content is then in render space).
   */
  get bodyAnchor(): AnchorHandle | undefined {
    return this.shownWorld.findBodyAnchor(
      (this.bodyKey_ ??= bodyKey(this.body)),
    );
  }

  /**
   * Render space ← `anchor` for this view (column-major float64, rigid):
   * the identity until set. `undefined` is no anchor: the transform
   * table's root.
   */
  anchorPlacement(
    anchor: AnchorHandle | undefined,
    out = new Float64Array(16),
  ): Float64Array {
    return anchorPlacement(this, anchor, out);
  }

  /**
   * Places `anchor` (or, with `undefined`, the table's root) in this view's
   * render space: `matrix` is render space ← anchor, column-major float64,
   * a rotation (columns orthonormal within 10⁻⁹) and a translation. Refuses
   * any other matrix, naming the anchor. Stored, and drawn from the
   * following render; `anchorRevision` counts it only when a value changes.
   */
  setAnchorPlacement(
    anchor: AnchorHandle | undefined,
    matrix: ArrayLike<number>,
  ): void {
    setAnchorPlacement(this, anchor, matrix);
  }

  /**
   * @internal Marks `anchor` (or, with `undefined`, the table's root) as
   * placed across a curvilinear map by `route` (its placement is then the route's
   * affine part), or as affine again with no route. The camera layer sets it.
   */
  setAnchorRoute(
    anchor: AnchorHandle | undefined,
    route: Route | undefined,
  ): void {
    setAnchorRoute(this, anchor, route);
  }

  /** @internal The routes of anchors placed across a curvilinear map, by slot (0: the table's root), as this view draws them: a slider this view sets for itself (`setParameter`) reads its value here. */
  anchorRoutes(): ReadonlyArray<Route | undefined> {
    return anchorRoutes(this);
  }

  /** The values this view sets for itself, by placement parameter (`setParameter`). */
  private readonly parameterValues = new Map<PlacementParameter, number>();
  /** @internal Counts the parameters this view sets or follows again: bound routes are made again when it moves. */
  parameterRevision = 0;

  /**
   * The value of `parameter` in this view: its own (`setParameter`), else the
   * parameter's (`PlacementParameter.value`).
   */
  parameterValue(parameter: PlacementParameter): number {
    return this.parameterValues.get(parameter) ?? parameter.value;
  }

  /**
   * Whether `parameter` (a `PlacementParameter`, or the `CurvilinearScale` that is
   * one) has a value of this view's own. @internal
   */
  hasParameterValue(parameter: object): boolean {
    return this.parameterValues.has(parameter as PlacementParameter);
  }

  /**
   * Sets a placement parameter for this view alone: the world's one float
   * stays what every other view sees (and what `parameter.value` says), and
   * this view draws what the parameter moves (a vertical exaggeration's
   * slider, a blend's `t`) at `value`, which must lie in the parameter's
   * `range`. `undefined` makes the view follow the parameter again. Content
   * the route compiles to the GPU takes it as a uniform of this view's, so
   * moving it writes a few floats; one that is fitted, or whose parameter
   * moves per-vertex terms (a draw's `PlacementBlend`), follows the world's
   * value. While any view sets a parameter, terrain's exact height term (one
   * weight for every view) gives way to the compiled route.
   */
  setParameter(parameter: PlacementParameter, value: number | undefined): void {
    if (!this.shownWorld.scene.parameters.has(parameter)) {
      throw new Error(
        "View.setParameter: the parameter isn't one of this view's world (World.createPlacementParameter).",
      );
    }
    const had = this.parameterValues.has(parameter);
    if (value === undefined) {
      if (!had) {
        return;
      }
      this.parameterValues.delete(parameter);
    } else {
      checkParameterValue("View.setParameter", value);
      checkInRange("View.setParameter", parameter.range, value);
      if (had && this.parameterValues.get(parameter) === value) {
        return;
      }
      this.parameterValues.set(parameter, value);
    }
    const overridden = this.shownWorld.scene.overridden;
    const has = this.parameterValues.has(parameter);
    if (has !== had) {
      this.parameterRevision++;
    }
    const count =
      (overridden.get(parameter) ?? 0) + (has === had ? 0 : has ? 1 : -1);
    if (count > 0) {
      overridden.set(parameter, count);
    } else {
      overridden.delete(parameter);
    }
    // The routes this view draws read it live; its draws are seen again.
    this.shownWorld.version++;
    this.shownWorld.changedViews = 0xffffffff;
    this.wake?.();
  }

  /** @internal The view is going: its parameters stop counting as set for it. */
  releaseParameters(): void {
    for (const parameter of [...this.parameterValues.keys()]) {
      this.setParameter(parameter, undefined);
    }
  }

  /** The route that places `anchor` (or the table's root) when it crosses a curvilinear edge: its curvilinear maps, as this view draws them, and its revision. Undefined for an affine anchor. */
  anchorRoute(anchor: AnchorHandle | undefined): Route | undefined {
    if (anchor && this.shownWorld.anchorOf(anchor) !== anchor) {
      return undefined;
    }
    return anchorRoutes(this)[anchor?.slot ?? 0];
  }

  /**
   * This view's camera re-expressed in `anchor`'s coordinates (`undefined`:
   * the table's root), through its placement: written into `out` (a new
   * camera by default), its lens copied (field of view, near plane,
   * principal point and pixel aspect). With `setCameraFromAnchor` the round trip is exact, to the float64 step of
   * the camera's coordinates, near the anchor; far from it, about one
   * float64 step of the placement's translation (about 60 nm at 400,000 km).
   */
  anchorCamera(anchor: AnchorHandle | undefined, out = new Camera()): Camera {
    return anchorCamera(this, anchor, out);
  }

  /**
   * Sets this view's camera from a pose in `anchor`'s coordinates
   * (`undefined`: the table's root): `anchorCamera`'s inverse, with the same
   * round trip (exact near the anchor; about 60 nm far from it at 400,000
   * km).
   */
  setCameraFromAnchor(
    anchor: AnchorHandle | undefined,
    pose: CameraPose,
  ): void {
    setCameraFromAnchor(this, anchor, pose);
  }

  /**
   * @internal This view's placements now, for a pick to keep (render space
   * ← anchor, copied): the table root's (key `undefined`) and each anchor
   * of its world's, `undefined` at the identity; with the routes of those
   * drawn across a curvilinear map, scales frozen (`routes`, by anchor slot).
   */
  pickPlacements(): ReturnType<typeof pickPlacements> {
    return pickPlacements(this);
  }

  /**
   * Viewport in target pixels. The returned object is reused: it is current
   * until the next call.
   */
  pixelRect(): Readonly<PixelRect> {
    const { width: targetWidth, height: targetHeight } = this.target;
    // At least a pixel, inside the target: a canvas squeezed to 0 width is 1
    // across, where a viewport off its middle rounded to no size at all (a
    // texture without size, and every frame rejected).
    const x = Math.max(
      Math.min(Math.round(this.viewport.x * targetWidth), targetWidth - 1),
      0,
    );
    const y = Math.max(
      Math.min(Math.round(this.viewport.y * targetHeight), targetHeight - 1),
      0,
    );
    const rect = this.rect;
    rect.x = x;
    rect.y = y;
    rect.width = Math.max(
      Math.min(Math.round(this.viewport.width * targetWidth), targetWidth - x),
      1,
    );
    rect.height = Math.max(
      Math.min(
        Math.round(this.viewport.height * targetHeight),
        targetHeight - y,
      ),
      1,
    );
    return rect;
  }

  get aspect(): number {
    const rect = this.pixelRect();
    return rect.width / rect.height;
  }

  /**
   * Where a position in `anchor`'s coordinates shows in this view with its
   * current camera: CSS pixels from the view's top-left (as `pickDesign`
   * takes them), or undefined when the position is behind the camera or
   * nearer than its near plane (not drawn). Off-screen positions in front
   * of it give pixels outside the view.
   *
   * The position is carried to render space as the view draws that anchor:
   * through its rigid placement, or, where the anchor is drawn across a curvilinear map
   * (a vertical exaggeration, a reprojection: `anchorRoute`), through its
   * route, each curvilinear map at the scale it has now. So a point of the Earth in
   * true coordinates (the body anchor's, ITRF) lands on the pixel its
   * content is drawn at. A position a curvilinear map doesn't map (outside its domain)
   * is not drawn.
   *
   * Without `anchor`, the view's body anchor (`bodyAnchor`: Earth-fixed
   * for the Earth), or the world's `root` while the world has none.
   * `world.root` is the transform table's root: render space while its
   * placement (`setAnchorPlacement(undefined, …)`) is the identity and it
   * crosses no curvilinear map. An explicit `undefined` is refused, so it can't be
   * read as either.
   */
  toPixel(
    position: ArrayLike<number>,
    ...anchor: [] | [anchor: AnchorHandle | World["root"]]
  ): Float64Array | undefined {
    if (anchor.length > 0 && anchor[0] === undefined) {
      throw new Error(
        "toPixel: the anchor is undefined; pass world.root for the transform table's root, or omit it for the body anchor.",
      );
    }
    const p = pointToRender(
      this,
      anchor.length > 0 ? anchor[0] : (this.bodyAnchor ?? this.shownWorld.root),
      position,
      new Float64Array(3),
      "toPixel",
    );
    if (!p) {
      return undefined;
    }
    position = p;
    const rect = this.pixelRect();
    const ratio =
      this.target instanceof CanvasTarget ? this.target.pixelRatio : 1;
    const out = new Float64Array(2);
    const width = rect.width / ratio,
      height = rect.height / ratio;
    // Through the camera's record: its projection matrix, any kind.
    const depth = projectToPixel(
      this.camera.record(width, height, this.shownWorld.root, 0),
      position,
      out,
    );
    return depth >= this.camera.near && depth <= this.camera.far
      ? out
      : undefined;
  }

  /** True when a point in target pixels falls inside this view. */
  contains(targetX: number, targetY: number): boolean {
    const r = this.pixelRect();
    return (
      targetX >= r.x &&
      targetX < r.x + r.width &&
      targetY >= r.y &&
      targetY < r.y + r.height
    );
  }

  /**
   * Feature under a pixel of this view (pixels relative to the view's
   * top-left). Resolves a few frames later; no extra render is needed.
   *
   * Every pick settles, here and in `pickPosition` and `pickPoint`. A pick
   * that finds nothing resolves undefined, and so does one that can't be
   * answered without the view or the engine ending: on a disabled view, a
   * device that can't answer picks (WebGL 2 for now), a view with 64 picks
   * already waiting, or one that fails (reported in `Engine.errors` with
   * the kind `"pick"`). Teardown rejects with an `AbortError`
   * (`DOMException`), as every other call does: the view removed
   * (`removeView`), its world destroyed or the engine destroyed, before the
   * pick is read or already. Test `error.name === "AbortError"`, never the
   * message. A pick on a view disabled while it waits resolves undefined.
   *
   * The pick kernels compile after `Engine.create` (CS-1720). A pick asked
   * before they are made starts them, waits in its queue and is served by
   * a tick rendered once they are: the running loop renders it by itself.
   * A host that renders its own ticks (`engine.stop()`, then
   * `renderFrame()`) renders again until the pick settles, or awaits
   * `engine.pipelinesReady` before its first pick. If they failed, each
   * pick fails, as above (the engine's errors also have the pipeline).
   *
   * What a pick sees through, here and in `pickPosition` and `pickPoint`:
   * blended surfaces (glass, ghosts) are not picked; what lies behind them
   * is. Terrain drawn below full opacity by a region is the exception
   * (`Globe.terrain.addRegion`): where it is ground, picks stop at it as
   * at opaque terrain, unless the region has `pickThrough`, when they go
   * on to what shows through it (a tunnel under the ground).
   */
  pick(x: number, y: number): Promise<PickResult | undefined> {
    return requestPick(this.pickSlot, "pick", x, y).then(pickValue);
  }

  /**
   * This view's scene-referred image (before exposure and tonemapping),
   * from its next render: for measurements and references, not display.
   * `Engine.renderFrame` renders now; the running loop renders for it,
   * also on demand. `after: "glare"` reads after the view's glare, for
   * checks; it's the same image in a view with none.
   *
   * It settles (`Engine`, "Every asynchronous call settles"): it rejects
   * if its readback fails (the device lost, say), with an `AbortError`
   * (`DOMException`) if the view is removed or the engine destroyed
   * before it is read, or already was, and at once on a WebGL 2 engine,
   * which has no HDR readback. A disabled view isn't rendered, so its
   * read waits until it is enabled.
   */
  readHdr(options?: { after?: "glare" }): Promise<HdrImage> {
    const op = this.hdrReads.open();
    if (!this.hdrReads.isClosed) {
      (options?.after === "glare"
        ? this.pendingGlareReads
        : this.pendingHdrReads
      ).push(op.id);
      this.wake?.();
    }
    return op.promise;
  }

  /**
   * Earth-fixed position of what is drawn under a pixel of this view
   * (float64, from the depth buffer): the body anchor's coordinates
   * (`bodyAnchor`), whatever the render root, with the camera record the
   * pick used (`PickPositionResult`). Undefined over the sky. Resolves a few
   * ticks later, with the camera of the tick it was read in. Translucent
   * terrain stops it unless made with `pickThrough` (`pick`).
   *
   * It resolved to the bare position before CS-814: a caller now reads
   * `.position` (`const hit = await view.pickPosition(x, y); hit?.position`).
   */
  pickPosition(x: number, y: number): Promise<PickPositionResult | undefined> {
    return requestPick(this.pickSlot, "position", x, y).then(pickValue);
  }

  /**
   * What is drawn under a pixel of this view (pixels relative to its
   * top-left, as `pick`): the position in render space (the rig's position
   * reference frame) and in the hit draw's anchor, the draw and the
   * feature, with the camera, the render root and the scene time. All of it
   * is from the tick whose image was read, however many ticks later it
   * resolves; only the draw and the feature are looked up when the
   * readback maps. Undefined over the sky. A pick interpreter turns it into
   * a point tagged with its reference frame (`createFramesPickInterpreter`).
   * Translucent terrain stops it unless made with `pickThrough` (`pick`).
   */
  pickPoint(x: number, y: number): Promise<CorePick | undefined> {
    return requestPick(this.pickSlot, "point", x, y).then(pickValue);
  }
}
