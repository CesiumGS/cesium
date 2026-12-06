import * as v3 from "../math/vec3.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { Ellipsoid } from "../math/ellipsoid.ts";
import type { Tileset3D } from "../streaming/Tileset3D.ts";
import type { Rectangle } from "../globe/quantizedMesh.ts";
import type { World } from "./World.ts";
import type { AnchorHandle, TransformHandle } from "./world/types.ts";
import { EARTH, type Body } from "./Body.ts";
import { earthAnchor } from "./earthAnchor.ts";

/**
 * How content's height relates to the ground (1.x `HeightReference`):
 *
 * - `"none"`: as placed.
 * - `"clampToGround"` / `"relativeToGround"`: on (or `height` above) the
 *   highest of the globe and the tilesets with `enableCollision`.
 * - `"clampToTerrain"` / `"relativeToTerrain"`: the globe only.
 * - `"clampTo3DTiles"` / `"relativeTo3DTiles"`: those tilesets only.
 */
export type HeightReference =
  | "none"
  | "clampToGround"
  | "relativeToGround"
  | "clampToTerrain"
  | "relativeToTerrain"
  | "clampTo3DTiles"
  | "relativeTo3DTiles";

export interface ClampOptions {
  heightReference: HeightReference;
  /** Where the content is anchored: radians; `height` is its own height. */
  longitude: number;
  latitude: number;
  height: number;
  /**
   * Meters above the ground for the "relative" references (default: the
   * anchor's own `height`), and added to the "clamp" ones (default 0).
   */
  offset?: number;
  /**
   * The anchor the content hangs under (default the Earth's): the position
   * is geodetic on its body's ellipsoid, and the ground is the collision
   * tilesets under it, and the globe only on the Earth. An anchor with no
   * body refuses every `heightReference` but `"none"`, naming the anchor.
   */
  anchor?: AnchorHandle;
}

export interface Clamp {
  readonly options: ClampOptions;
  /** Height of the anchor now (meters above the ellipsoid). */
  readonly height: number;
  /** How far the content moved from where it was placed (body-fixed). */
  readonly displacement: Vec3;
  /**
   * The content stands where it will: the ground's most detailed height
   * under the anchor is known and applied. Until then it stays where it
   * was placed (the surfaces loaded first can be kilometers off), also
   * while there is nothing under it to stand on. False again while it
   * settles on changed surfaces (another globe).
   */
  readonly settled: boolean;
  /**
   * Resolves once `settled`. Rejects with an `AbortError` (`DOMException`)
   * if the clamp is removed (`remove`) or the engine is destroyed before it
   * settles, or already was: it will never settle then (CS-1469, CS-1865).
   * Test `error.name === "AbortError"`, never the message.
   */
  whenSettled(): Promise<void>;
  remove(): void;
}

/**
 * The ground's most detailed heights at places on `body`'s ellipsoid, from
 * these surfaces.
 */
export type SampleHeights = (
  world: World,
  positions: ReadonlyArray<{ longitude: number; latitude: number }>,
  tilesets: readonly Tileset3D[],
  body: Body,
) => Promise<Array<number | undefined>>;

interface Entry extends Clamp {
  world: World;
  transform: TransformHandle;
  /** The anchor its content hangs under. */
  anchor: AnchorHandle;
  /** Its body (the Earth's for an anchor with none, which only keeps `"none"`). */
  body: Body;
  /** Where the anchor is now; the transform moves by the difference. */
  current: number;
  /** Settling: its most detailed ground is wanted, requested or applied. */
  phase: "wanted" | "sampling" | "sampled" | "settled";
  /** The most detailed ground found (undefined: none under it). */
  sampled?: number;
  /** The highest exactly known surface under it (the ellipsoid), if any. */
  exact?: number;
  /** Who waits for it to settle (`whenSettled`). */
  waiters: Array<{ resolve: () => void; reject: (error: unknown) => void }>;
  /** Highest 3D Tiles surface under the anchor (ray cast), if any. */
  tilesHeight?: number;
  up: Float64Array;
  dirty: boolean;
  /** Needs a 3D Tiles ray cast (new, or the tilesets changed). */
  cast: boolean;
}

/** Radians a degree (`Tileset3D.terrainClipped` takes degrees). */
const DEGREES = Math.PI / 180;
/** 3D Tiles rays start this far above the anchor (1.x: 9000 m, fixed). */
const RAY_START = 10000;
/** ...and reach this far below the ellipsoid. */
const RAY_DEPTH = 12000;
/** Frames between ray casts while collision tilesets change. */
const CAST_INTERVAL = 10;

/**
 * Keeps clamped content on the ground as terrain and tilesets load (1.x
 * `Scene.updateHeight` with its per-surface callbacks), event-driven:
 *
 * - First it settles: the ground's most detailed height under each anchor
 *   is sampled (the tiles there load, whatever the views show; batched per
 *   world) and applied once, so content moves once to where it stands.
 *   1.x clamps to whatever has loaded, starting with the coarsest level
 *   (kilometers off), so content and anything framing it ride every
 *   refinement; 2.0 doesn't move content on those heights.
 * - Terrain announces the rectangles whose heights changed; only content
 *   anchored there is re-clamped, against the drawn surface (1.x
 *   `Globe.getHeight`).
 * - 3D Tiles with `enableCollision` are ray cast on the GPU
 *   (`World.castRays`, in the content's anchor) down the geodetic normal,
 *   against the tiles the
 *   views drew, nearest hit from above (1.x: CPU picking of the first
 *   tile hit along a geocentric ray). Casts are batched for all anchors and
 *   repeat only while those tilesets change.
 * - Ground is the highest of the surfaces the reference allows.
 * - A globe's terrain regions that aren't ground (`TerrainRegion.ground`,
 *   false for a cut) are holes: inside one the globe gives no ground, so content there stands on collision
 *   tilesets (`clampToGround`, `clampTo3DTiles`), or keeps its height with
 *   only terrain allowed (`clampToTerrain`). Adding, removing or changing the ground of a region
 *   re-clamps the content under it.
 *
 * Content moves along the local vertical only, as 1.x models do: its root
 * transform (body-fixed, under the body's anchor without a parent, e.g.
 * `ModelPlacement.transform`) is translated, so everything placed by it
 * follows.
 *
 * The ground is the content's anchor's: only tilesets under it
 * (`Tileset3D.anchor`) give it, and globes only under the Earth's.
 */
export class HeightClamping {
  private readonly entries = new Set<Entry>();
  /**
   * The tilesets whose height changes it listens to, and each one's
   * remover: a list, not a table keyed by a tileset (rule 5). A tileset
   * leaves it when it leaves the engine.
   */
  private readonly listening: { tileset: Tileset3D; unlisten: () => void }[] =
    [];
  /**
   * Tilesets and their show/collision state at the last update: its world,
   * itself, `show` and `enableCollision`, four items a tileset.
   */
  private surfaces: readonly unknown[] = [];
  /** Change frames of the collision tilesets at the last cast. */
  private castSignature = "";
  private casting = false;
  private frame = 0;
  private lastCast = -CAST_INTERVAL;
  /** `end` ran (the engine was destroyed): no wait settles by clamping again. */
  private ended = false;

  constructor(
    private readonly tilesets: () => readonly Tileset3D[],
    /** View bits of the enabled views of a world (what they draw). */
    private readonly viewMask: (world: World) => number,
    /** Most detailed ground heights (`Engine.sampleHeightMostDetailed`). */
    private readonly sample: SampleHeights,
    /**
     * Wakes the engine's frame loop (it sleeps on demand once nothing
     * changes): new content to clamp, and heights that arrived.
     */
    private readonly wake: () => void = () => {},
  ) {}

  /**
   * Work waits for a later `update`: re-clamps not yet applied, or a cast
   * held back by `CAST_INTERVAL` while collision tilesets changed. The
   * engine's loop keeps ticking meanwhile; what arrives asynchronously
   * (samples, casts) wakes it.
   */
  get busy(): boolean {
    if (this.entries.size === 0) {
      return false;
    }
    for (const e of this.entries) {
      if (e.dirty) {
        return true;
      }
    }
    if (this.casting) {
      return false; // its end wakes the loop
    }
    const colliders = this.tilesets().filter(isCollider);
    if (colliders.length === 0) {
      return false;
    }
    const changed =
      colliders.map((t) => t.changedAt).join("|") !== this.castSignature;
    for (const e of this.entries) {
      if (
        usesTiles(e.options.heightReference) &&
        (e.cast || changed) &&
        colliders.some((t) => under(t, e))
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * The engine was destroyed (CS-1469): every clamp's wait that hasn't
   * settled rejects with an `AbortError`, and so does every one after.
   */
  end(): void {
    this.ended = true;
    for (const e of this.entries) {
      if (e.phase !== "settled") {
        for (const { reject } of e.waiters.splice(0)) {
          reject(clampingEnded("the engine was destroyed"));
        }
      }
    }
  }

  /** Clamps what `transform` places (e.g. a model) per `options`. */
  add(world: World, transform: TransformHandle, options: ClampOptions): Clamp {
    const carto = {
      longitude: options.longitude,
      latitude: options.latitude,
      height: 0,
    };
    const none = options.heightReference === "none";
    const anchor = options.anchor ?? earthAnchor(world);
    // No `anchor`: the Earth's, whose body the world's anchor may not name
    // (a stand-in world).
    const body = options.anchor === undefined ? EARTH : options.anchor.body;
    if (body === undefined && !none) {
      throw new Error(
        `HeightClamping: ${anchor.name} has no body, so a heightReference other than "none" has no ellipsoid to stand on.`,
      );
    }
    const ellipsoid: Ellipsoid = (body ?? EARTH).ellipsoid;
    const entry: Entry = {
      options,
      world,
      transform,
      anchor,
      body: body ?? EARTH,
      current: options.height,
      phase: none ? "settled" : "wanted",
      waiters: [],
      up: ellipsoid.geodeticSurfaceNormalCartographic(carto, v3.vec3()),
      dirty: true,
      cast: usesTiles(options.heightReference),
      get height() {
        return this.current;
      },
      get displacement() {
        return v3.scale(v3.vec3(), this.up, this.current - options.height);
      },
      get settled() {
        return this.phase === "settled";
      },
      whenSettled: () => {
        if (entry.phase === "settled") {
          return Promise.resolve();
        }
        // Removed, or the engine ended: it won't settle.
        if (this.ended || !this.entries.has(entry)) {
          return Promise.reject(
            clampingEnded(
              this.ended ? "the engine was destroyed" : "the clamp was removed",
            ),
          );
        }
        return new Promise<void>((resolve, reject) =>
          entry.waiters.push({ resolve, reject }),
        );
      },
      remove: () => {
        this.entries.delete(entry);
        if (entry.phase === "settled") {
          settle(entry);
        } else {
          for (const { reject } of entry.waiters.splice(0)) {
            reject(clampingEnded("the clamp was removed"));
          }
        }
      },
    };
    this.entries.add(entry);
    this.wake();
    return entry;
  }

  /** Re-clamps what changed; once per frame, after tilesets update. */
  update(): void {
    this.frame++;
    if (this.entries.size === 0) {
      return;
    }
    const tilesets = this.tilesets();
    const listening = this.listening;
    for (let i = listening.length - 1; i >= 0; i--) {
      if (!tilesets.includes(listening[i]!.tileset)) {
        listening[i]!.unlisten();
        listening.splice(i, 1);
      }
    }
    for (const tileset of tilesets) {
      if (!listening.some((l) => l.tileset === tileset)) {
        listening.push({
          tileset,
          unlisten: tileset.onHeightsChanged((r) =>
            this.heightsChanged(tileset, r),
          ),
        });
      }
    }
    // A surface came, went, showed, hid or changed collision: everything
    // re-clamps, and tile heights are cast again from scratch. A tileset is
    // known by itself, never by its URL (CS-1626).
    const surfaces: unknown[] = [];
    for (const t of tilesets) {
      surfaces.push(t.world, t, t.show, t.enableCollision);
    }
    if (!sameItems(surfaces, this.surfaces)) {
      this.surfaces = surfaces;
      for (const e of this.entries) {
        e.dirty = true;
        e.tilesHeight = undefined;
        e.cast = usesTiles(e.options.heightReference);
        // Settles again on the new surfaces.
        if (e.options.heightReference !== "none" && e.phase !== "sampling") {
          e.phase = "wanted";
        }
      }
    }
    this.sampleWanted(tilesets);
    this.castTiles(tilesets);
    for (const entry of this.entries) {
      if (entry.dirty) {
        entry.dirty = false;
        this.clamp(entry);
      }
    }
  }

  /**
   * Samples the most detailed ground under the anchors that want it, one
   * request per world and set of surfaces. With no surface to stand on yet
   * (the globe still coming), content waits, unsettled.
   */
  private sampleWanted(tilesets: readonly Tileset3D[]): void {
    // One request per world, anchor and set of surfaces.
    const groups: {
      world: World;
      anchor: number;
      body: Body;
      surfaces: Tileset3D[];
      entries: Entry[];
    }[] = [];
    for (const e of this.entries) {
      if (e.phase !== "wanted") {
        continue;
      }
      const reference = e.options.heightReference;
      const { longitude, latitude } = e.options;
      const allowed = tilesets.filter(
        (t) =>
          t.world === e.world &&
          t.show &&
          t.anchor === e.anchor &&
          (t.isGlobe
            ? !/3DTiles/.test(reference)
            : t.enableCollision && usesTiles(reference)),
      );
      // A globe with a region here that is not ground has none to give.
      const surfaces = allowed.filter(
        (t) =>
          !t.isGlobe ||
          !t.terrainClipped(longitude / DEGREES, latitude / DEGREES),
      );
      if (surfaces.length === 0) {
        if (allowed.length > 0) {
          // Only clipped terrain: it settles where it is.
          e.exact = e.sampled = undefined;
          e.phase = "sampled";
          e.dirty = true;
        }
        continue; // nothing to stand on yet: waits for a surface
      }
      // Surfaces whose height is known exactly (the ellipsoid) answer at
      // once; sampling them would load ever finer tiles that never end.
      const exact = surfaces
        .map((t) => t.exactHeight(longitude, latitude))
        .filter((h): h is number => h !== undefined);
      const sampled = surfaces.filter(
        (t) => t.exactHeight(longitude, latitude) === undefined,
      );
      e.exact = exact.length > 0 ? Math.max(...exact) : undefined;
      if (sampled.length === 0) {
        e.sampled = e.exact;
        e.phase = "sampled";
        e.dirty = true;
        continue;
      }
      let group = groups.find(
        (g) =>
          g.world === e.world &&
          g.anchor === e.anchor.slot &&
          sameItems(g.surfaces, sampled),
      );
      if (!group) {
        group = {
          world: e.world,
          anchor: e.anchor.slot,
          body: e.body,
          surfaces: sampled,
          entries: [],
        };
        groups.push(group);
      }
      group.entries.push(e);
    }
    for (const { world, body, surfaces, entries } of groups) {
      for (const e of entries) {
        e.phase = "sampling";
      }
      void this.sample(
        world,
        entries.map((e) => e.options),
        surfaces,
        body,
      )
        .catch(() => entries.map(() => undefined))
        .then((heights) => {
          entries.forEach((e, i) => {
            if (this.entries.has(e) && e.phase === "sampling") {
              const h = heights[i];
              e.sampled =
                h === undefined
                  ? e.exact
                  : e.exact === undefined
                    ? h
                    : Math.max(h, e.exact);
              e.phase = "sampled";
              e.dirty = true;
            }
          });
          this.wake();
        });
    }
  }

  private heightsChanged(tileset: Tileset3D, r: Rectangle): void {
    for (const e of this.entries) {
      const { longitude, latitude } = e.options;
      if (
        e.world === tileset.world &&
        e.anchor === tileset.anchor &&
        longitude >= r.west &&
        longitude <= r.east &&
        latitude >= r.south &&
        latitude <= r.north
      ) {
        e.dirty = true;
      }
    }
  }

  /**
   * Ray casts for the anchors that use 3D Tiles: when new, and again
   * (every `CAST_INTERVAL` frames at most) while collision tilesets change
   * what they draw. One cast per world covers all of its anchors.
   */
  private castTiles(tilesets: readonly Tileset3D[]): void {
    if (this.casting || this.frame - this.lastCast < CAST_INTERVAL) {
      return;
    }
    const colliders = tilesets.filter(isCollider);
    const signature = colliders.map((t) => t.changedAt).join("|");
    const changed = signature !== this.castSignature;
    // One cast per world and anchor: its rays are in the anchor's body-fixed
    // coordinates and meet only the draws under it.
    const groups = new Map<string, { world: World; entries: Entry[] }>();
    for (const e of this.entries) {
      if (!usesTiles(e.options.heightReference)) {
        continue;
      }
      if ((e.cast || changed) && colliders.some((t) => under(t, e))) {
        e.cast = false;
        const key = `${e.world.id}|${e.anchor.slot}`;
        const group = groups.get(key) ?? { world: e.world, entries: [] };
        group.entries.push(e);
        groups.set(key, group);
      }
    }
    this.castSignature = signature;
    if (groups.size === 0) {
      return;
    }
    this.casting = true;
    this.lastCast = this.frame;
    const casts = [...groups.values()].map(async ({ world, entries }) => {
      const { anchor, body } = entries[0]!;
      const starts = entries.map((e) => Math.max(e.current, 0) + RAY_START);
      const rays = entries.map((e, i) => ({
        origin: body.ellipsoid.cartographicToCartesian(
          {
            longitude: e.options.longitude,
            latitude: e.options.latitude,
            height: starts[i]!,
          },
          v3.vec3(),
        ),
        direction: v3.negate(v3.vec3(), e.up),
        maxDistance: starts[i]! + RAY_DEPTH,
      }));
      // Not the globes' draws, even with collision: their ground comes
      // from `surfaceHeight`, which knows their clips; a cast would stand
      // content on the clipped terrain it can't see.
      const globes = tilesets.filter((t) => t.isGlobe && t.world === world);
      // No `clips`: clamping asks about the world's ground, which a view's
      // clips don't change (a cast applies none unless given).
      const hits = await world.castRays(rays, {
        // The rays are body-fixed: the content under the body's anchor.
        anchor,
        collisionOnly: true,
        viewMask: this.viewMask(world),
        exclude: (draw) => globes.some((t) => t.ownsDraw(draw)),
      });
      entries.forEach((e, i) => {
        const hit = hits[i];
        // Down the geodetic normal the height falls by the distance. No
        // hit keeps the last height (the tiles under it may be culled).
        if (hit !== undefined && this.entries.has(e)) {
          const height = starts[i]! - hit;
          if (e.tilesHeight !== height) {
            e.tilesHeight = height;
            e.dirty = true;
          }
        }
      });
    });
    void Promise.all(casts)
      .catch(() => {
        // A lost device or destroyed world: the next change casts again.
      })
      .finally(() => {
        this.casting = false;
        this.wake();
      });
  }

  private clamp(e: Entry): void {
    const reference = e.options.heightReference;
    if (reference === "none") {
      return;
    }
    // Settling: stays where it was placed until the most detailed ground
    // is known, then moves there once.
    if (e.phase === "wanted" || e.phase === "sampling") {
      return;
    }
    if (e.phase === "sampled") {
      e.phase = "settled";
      if (e.sampled !== undefined) {
        this.moveTo(e, e.sampled);
      }
      settle(e);
      return;
    }
    const { longitude, latitude } = e.options;
    let ground: number | undefined;
    if (!/3DTiles/.test(reference)) {
      // The globe: its drawn surface (1.x Globe.getHeight).
      for (const t of this.tilesets()) {
        if (t.world === e.world && t.show && t.anchor === e.anchor) {
          const h = t.surfaceHeight(longitude, latitude);
          if (h !== undefined) {
            ground = Math.max(ground ?? -Infinity, h);
          }
        }
      }
    }
    if (!/Terrain/.test(reference) && e.tilesHeight !== undefined) {
      ground = Math.max(ground ?? -Infinity, e.tilesHeight);
    }
    if (ground === undefined) {
      return; // nothing loaded there yet
    }
    this.moveTo(e, ground);
  }

  /** Moves the content to stand on (or above) the ground at this height. */
  private moveTo(e: Entry, ground: number): void {
    const relative = e.options.heightReference.startsWith("relative");
    const target =
      ground + (e.options.offset ?? (relative ? e.options.height : 0));
    const delta = target - e.current;
    if (Math.abs(delta) < 1e-4) {
      return;
    }
    if (!e.world.transformAlive(e.transform)) {
      this.entries.delete(e);
      return;
    }
    const m = e.world.localMatrix(e.transform);
    m[12] = m[12]! + e.up[0]! * delta;
    m[13] = m[13]! + e.up[1]! * delta;
    m[14] = m[14]! + e.up[2]! * delta;
    e.world.setTransform(e.transform, m);
    e.current = target;
  }
}

/** Resolves whoever waits for the entry to settle. */
function settle(e: Entry): void {
  for (const { resolve } of e.waiters.splice(0)) {
    resolve();
  }
}

/** What a clamp's wait rejects with once the clamp is removed or the engine destroyed. */
function clampingEnded(why: string): DOMException {
  return new DOMException(
    `Clamp.whenSettled: ${why} before the clamp settled`,
    "AbortError",
  );
}

/**
 * A tileset whose draws the casts stand content on: shown 3D Tiles with
 * `enableCollision`. Not a globe: its ground is sampled (`surfaceHeight`),
 * clips and all.
 */
function isCollider(t: Tileset3D): boolean {
  return t.show && t.enableCollision && !t.isGlobe;
}

/** Whether the tileset is under the entry's anchor: its ground is the entry's. */
function under(t: Tileset3D, e: Entry): boolean {
  return t.world === e.world && t.anchor === e.anchor;
}

function usesTiles(reference: HeightReference): boolean {
  return /Ground|3DTiles/.test(reference);
}

/**
 * Whether two lists hold the same items in the same order. Tilesets are
 * compared as objects, never by their URL (CS-1626), so two tilesets whose
 * roots differ only in their query are two surfaces.
 */
function sameItems(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}
