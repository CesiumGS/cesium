// The engine's dirty flags for state outside any one view or world (CS-1775).
//
// On demand, the loop sleeps until something wakes it, and a tick draws a
// view only when what its image reads changed: the view's own fingerprint
// (`Engine.viewChanged`), its world's changed views, or this engine-wide
// state. Each kind of engine-wide state has a counter here, bumped by the
// code that changes it, which also wakes the loop. The tick compares the
// counters with those it last drew (`Engine.globalChanged`), as it compares a
// view's fingerprint: there is no "render anyway" request, only state that
// changed.

/**
 * The kinds of engine-wide state a view's image reads beyond its own
 * fingerprint and its world's draws:
 *
 * - "sky": the star field, the Moon's map, the haze, a star upload finished;
 * - "environment": the image-based lighting's procedural sky
 *   (`Engine.environment.setSky`);
 * - "kernels": pipelines or kernels a draw went without were made;
 * - "features": render features added, refreshed or removed, and their stages;
 * - "occlusion": what drawn depth hides, read back (selection reads it);
 * - "translucency": the per-pixel lists grew to what a tick needed;
 * - "cityLights": the night lights' brightness at the camera, read back;
 * - "captures": a height capture was added;
 * - "rows": rows a render feature reads, put or removed by a source;
 * - "imagery": a globe's imagery or night lights resolved;
 * - "ready": a `whenReady` waits for a frame drawn with what is loaded;
 * - "capture": a recorder, or the bench's example driver, waits for the next
 *   drawn image;
 * - "settings": the engine's own drawing settings (`occlusionCulling`,
 *   `occlusionFeedback`).
 */
export const REVISION_NAMES = [
  "sky",
  "environment",
  "kernels",
  "features",
  "occlusion",
  "translucency",
  "cityLights",
  "captures",
  "rows",
  "imagery",
  "ready",
  "capture",
  "settings",
] as const;

export type RevisionName = (typeof REVISION_NAMES)[number];

/** What reaches an engine's revisions (the engine's `scene`, internal). */
export interface RevisionHost {
  readonly scene: { readonly revisions: Pick<Revisions, "bump"> };
}

/** One counter per kind of engine-wide state (`REVISION_NAMES`). */
export class Revisions {
  /** The counters, in `REVISION_NAMES` order. */
  readonly values = new Float64Array(REVISION_NAMES.length);
  /** Wakes the engine's loop: set by the engine when it is made. */
  wake: () => void = () => {};

  /** `name`'s state changed: counts it, and wakes the loop to draw it. */
  bump(name: RevisionName): void {
    this.values[REVISION_NAMES.indexOf(name)]!++;
    this.wake();
  }

  /** `name`'s counter. */
  get(name: RevisionName): number {
    return this.values[REVISION_NAMES.indexOf(name)]!;
  }
}

/**
 * A recorder (`@cesium/ui`'s `captureNext`) or a harness waits for the next
 * drawn image: bumps `engine`'s "capture" revision, so its enabled views
 * draw at the next tick. Core's internal entry only.
 */
export function captureWanted(engine: RevisionHost): void {
  engine.scene.revisions.bump("capture");
}
