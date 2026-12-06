import { shownWorld } from "./shownWorld.ts";
import * as v3 from "../math/vec3.ts";
import { Ellipsoid, cartographic } from "../math/ellipsoid.ts";
import type { Vec3 } from "../math/vec3.ts";
import { Camera } from "./Camera.ts";
import { earthAnchor } from "./earthAnchor.ts";
import type { Overlay, View } from "./View.ts";

export type ViewLinkMode =
  /** Target camera copies the source camera. */
  | "mirror"
  /** Target looks straight down at the point the source is looking at. */
  | "follow"
  /** Target draws the source view's ground footprint as an overlay. */
  | "footprint";

export interface ViewLinkOptions {
  modes: ViewLinkMode[];
  /** For "follow": target altitude as a multiple of the source's distance to its focus. */
  followScale?: number;
  footprintColor?: readonly [number, number, number, number];
}

/**
 * Relates two views. Links are evaluated once per tick before rendering, so
 * linked views always render from consistent cameras. Input routing ("control")
 * is done by pointing a camera controller at the source view's camera.
 *
 * Cameras are related through the Earth's anchor (plan 5a's call 22): the
 * target gets the source's pose in the source's Earth anchor
 * (`View.anchorCamera`), set in its own (`View.setCameraFromAnchor`), so
 * views whose Earth anchors are placed differently in their render spaces
 * still show the same Earth. The footprint and the follow target are
 * Earth-fixed: the footprint overlay is drawn in the target's body anchor,
 * the Earth's for a view of the Earth.
 */
export class ViewLink {
  private readonly overlay: Overlay;
  private readonly ellipsoid = Ellipsoid.WGS84;
  private readonly mirror: boolean;
  private readonly followMode: boolean;
  private readonly footprint: boolean;
  /** The source's camera in its Earth anchor, each evaluation. */
  private readonly sourceCamera = new Camera();
  /** The target's pose in its Earth anchor ("follow"). */
  private readonly targetCamera = new Camera();

  constructor(
    readonly source: View,
    readonly target: View,
    readonly options: ViewLinkOptions,
  ) {
    const [r, g, b, a] = options.footprintColor ?? [1, 0.8, 0.2, 1];
    this.overlay = {
      positions: new Float64Array(BORDER.length * 2 * 3),
      count: 0,
      // A copy: the host's tuple written later isn't the link's.
      color: [r, g, b, a],
    };
    this.mirror = options.modes.includes("mirror");
    this.followMode = options.modes.includes("follow");
    this.footprint = options.modes.includes("footprint");
    if (this.footprint) {
      target.overlays.push(this.overlay);
    }
  }

  evaluate(): void {
    // A view without a world (CS-1405) has no Earth to relate: the link
    // waits until both have one.
    if (this.source.world === undefined || this.target.world === undefined) {
      return;
    }
    this.source.anchorCamera(
      earthAnchor(shownWorld(this.source)),
      this.sourceCamera,
    );
    if (this.mirror) {
      const target = this.target;
      // Field of view and near plane as they are; the pose in the Earth.
      target.camera.copyFrom(this.sourceCamera);
      target.setCameraFromAnchor(
        earthAnchor(shownWorld(target)),
        this.sourceCamera,
      );
    }
    if (this.followMode) {
      this.follow();
    }
    if (this.footprint) {
      this.updateFootprint();
    }
  }

  /**
   * @internal Takes the link out of its engine (`Engine.link` sets it).
   */
  takeOut: (() => void) | undefined;

  /** The link was disposed (`dispose`, `Engine.unlink`, or either view's end). */
  get disposed(): boolean {
    return this.disposed_;
  }
  private disposed_ = false;

  /**
   * Ends the link: it leaves its engine and its footprint leaves the
   * target. A link also ends with either of its views (CS-1049, rule 3).
   * Does nothing a second time.
   */
  dispose(): void {
    if (this.disposed_) {
      return;
    }
    this.disposed_ = true;
    const takeOut = this.takeOut;
    this.takeOut = undefined;
    takeOut?.();
    const index = this.target.overlays.indexOf(this.overlay);
    if (index >= 0) {
      this.target.overlays.splice(index, 1);
    }
  }

  private follow(): void {
    const camera = this.sourceCamera;
    const focus = this.groundPoint(0, 0, scratchFocus);
    const distance = v3.distance(camera.position, focus);
    const range = Math.max(500, distance * (this.options.followScale ?? 3));
    const target = this.target;
    const pose = this.targetCamera.copyFrom(target.camera);
    pose.lookAt(focus, 0, -Math.PI / 2 + 1e-4, range, this.ellipsoid);
    target.setCameraFromAnchor(earthAnchor(shownWorld(target)), pose);
  }

  /** Walks the source viewport's border and connects consecutive ground hits. */
  private updateFootprint(): void {
    const positions = this.overlay.positions;
    let count = 0;
    const n = BORDER.length;
    let previous = this.groundPoint(
      BORDER[n - 1]![0],
      BORDER[n - 1]![1],
      scratchHitA,
    );
    let current = scratchHitB;
    let moved = false;
    const put = (index: number, value: number): void => {
      if (!Object.is(positions[index], value)) {
        positions[index] = value;
        moved = true;
      }
    };
    for (let i = 0; i < n; i++) {
      const hit = this.groundPoint(BORDER[i]![0], BORDER[i]![1], current);
      {
        const o = count * 3;
        put(o, previous[0]!);
        put(o + 1, previous[1]!);
        put(o + 2, previous[2]!);
        put(o + 3, hit[0]!);
        put(o + 4, hit[1]!);
        put(o + 5, hit[2]!);
        count += 2;
      }
      // Swap scratch points: this hit is the next segment's start.
      current = current === scratchHitA ? scratchHitB : scratchHitA;
      previous = hit;
    }
    this.overlay.count = count;
    // Written in place, inside the tick before its views are compared:
    // counted in the target's revision, it redraws in this tick, and only
    // when they moved. The tick swallows the wake (`Engine.tick`).
    if (moved) {
      this.target.revise();
    }
  }

  /**
   * Where a viewport ray meets the ground, continuously: a ray that misses
   * the ellipsoid (above the horizon) or hits beyond a cap (20× the camera's
   * altitude, at least 5 km) uses the point at the cap dropped onto the surface.
   * Grazing rays would otherwise jump thousands of kilometers between
   * frames (or drop out), making the footprint and the follow target flicker.
   */
  private groundPoint(ndcX: number, ndcY: number, out: Vec3): Vec3 {
    const camera = this.sourceCamera;
    // The ray through the point: from the camera's position through one
    // eye point, from across the view for parallel rays.
    camera.ray(ndcX, ndcY, this.source.aspect, scratchOrigin, scratchDirection);
    const direction = scratchDirection;
    const origin = scratchOrigin;
    const altitude = Math.max(
      this.ellipsoid.cartesianToCartographic(camera.position, scratchCarto)
        ?.height ?? 0,
      1,
    );
    // A floor keeps level, near-ground views on their real ground hits.
    const cap = Math.max(altitude * 20, 5000);
    const hit = this.ellipsoid.rayIntersection(origin, direction, out);
    if (hit && v3.distance(hit, origin) <= cap) {
      return hit;
    }
    v3.scaleAndAdd(out, origin, direction, cap);
    return this.subPoint(out, out);
  }

  private subPoint(position: Vec3, out: Vec3): Vec3 {
    return (
      this.ellipsoid.scaleToGeodeticSurface(position, out) ??
      v3.copy(out, position)
    );
  }
}

/** Normalized viewport border, counter-clockwise from the bottom-left corner. */
const BORDER: ReadonlyArray<readonly [number, number]> = (() => {
  const steps = 12;
  const points: Array<[number, number]> = [];
  for (let i = 0; i < steps; i++) {
    points.push([-1 + (2 * i) / steps, -1]);
  }
  for (let i = 0; i < steps; i++) {
    points.push([1, -1 + (2 * i) / steps]);
  }
  for (let i = 0; i < steps; i++) {
    points.push([1 - (2 * i) / steps, 1]);
  }
  for (let i = 0; i < steps; i++) {
    points.push([-1, 1 - (2 * i) / steps]);
  }
  return points;
})();

const scratchHitA = v3.vec3();
const scratchHitB = v3.vec3();
const scratchFocus = v3.vec3();
const scratchCarto = cartographic();
const scratchDirection = v3.vec3();
const scratchOrigin = v3.vec3();
