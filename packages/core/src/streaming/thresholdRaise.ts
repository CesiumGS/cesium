/**
 * What a memory limit's raise of a streamed selection's screen-space error
 * threshold does to the answers queries give (the engine-profiles plan,
 * docs/superpowers/plans/2026-11-13-engine-profiles.md: section 4's notice
 * `limited`, an accuracy-class effect, and its question 5).
 *
 * Over its memory budget, a tileset raises its selection's threshold
 * (`TileSelection.memoryAdjustedScreenSpaceError`) above the configured one
 * (`maximumScreenSpaceError`) rather than leave tiles blank, so views draw
 * coarser tiles than they asked for. A query answered from such a tile says
 * how much of its error the raise may account for: at most the geometric
 * error of the tiles it rests on that the views drew above the configured
 * threshold and that have finer content. Tiles drawn within the configured
 * threshold, and tiles with nothing finer, would be drawn the same without
 * the raise.
 *
 * It reads the thresholds each view's selection pass used
 * (`TilesetState.selectedThresholds`), not the policy's live one: the upload
 * after the pass moves that in the same tick, while the tiles drawn are the
 * pass's.
 *
 * A stated limit: like the answer's other meters, the bound is in the
 * target's own coordinates. Rays carried through the frame tree across a
 * curvilinear route don't scale it by the route's stretch at the hit.
 */

/** A selection's thresholds, px (`TileSelection`). */
export interface SelectionThresholds {
  /** The configured threshold. */
  readonly maximumScreenSpaceError: number;
  /** The threshold in force: above the configured one while the memory limit raises it. */
  readonly memoryAdjustedScreenSpaceError: number;
}

/**
 * A tile as the tally reads it (`Tile` satisfies it): its per-view
 * selection state (its screen-space error, px, from the selection pass that
 * drew it), and the thresholds each view's pass used, by view id.
 */
export interface RaiseTile {
  readonly views?: readonly ({ readonly sse: number } | undefined)[];
  readonly children: readonly unknown[];
  readonly geometricError: number;
  readonly tileset?: {
    readonly state?: {
      readonly selectedThresholds: readonly (SelectionThresholds | undefined)[];
    };
  };
}

/**
 * The effect a raise had on an answer: an upper bound, m, on the error it
 * may have added (0: none of the content the answer rests on was coarsened
 * by it), or no `meters` when the engine can't tell; and the same in words.
 */
export interface LimitedAccuracy {
  readonly meters?: number;
  readonly note: string;
}

/** One tile's part, as `RaiseTally.add` takes it. */
export interface RaisedDraw {
  /**
   * The largest raise among the passes that drew it; undefined when a view
   * drawing it kept no record of the thresholds it was selected under.
   */
  readonly thresholds: SelectionThresholds | undefined;
  /**
   * The largest screen-space error, px, at which the views whose passes ran
   * under a raise drew it; undefined when one of them, or any view drawing
   * it, kept no record (the engine can't tell).
   */
  readonly sse: number | undefined;
  /** It has finer content: the configured threshold may have drawn that instead. */
  readonly refinable: boolean;
  /** The geometric error, m, the answer states for it. */
  readonly geometricError: number;
}

/**
 * `tile`'s part as drawn in the views of `views` (a view mask: the views
 * the caller counts it as drawn in), when a pass that drew it ran under a
 * raised threshold, or kept no record; undefined when no pass did, when
 * `views` is empty, or when its tileset keeps no records at all.
 */
export function raisedDraw(
  tile: RaiseTile,
  views: number,
  geometricError = tile.geometricError,
  refinable = tile.children.length > 0,
): RaisedDraw | undefined {
  const records = tile.tileset?.state?.selectedThresholds;
  const mask = views >>> 0;
  if (!records || mask === 0) {
    return undefined;
  }
  let thresholds: SelectionThresholds | undefined;
  let sse = -Infinity;
  let untold = false;
  for (let bit = 0; bit < 32; bit++) {
    if ((mask & (1 << bit)) === 0) {
      continue;
    }
    const used = records[bit];
    if (!used) {
      untold = true;
      continue;
    }
    if (!raised(used)) {
      continue;
    }
    if (!thresholds || ratio(used) > ratio(thresholds)) {
      thresholds = used;
    }
    const state = tile.views?.[bit];
    if (!state || !Number.isFinite(state.sse)) {
      untold = true;
      continue;
    }
    sse = Math.max(sse, state.sse);
  }
  if (!thresholds && !untold) {
    return undefined;
  }
  return {
    thresholds,
    sse: untold ? undefined : sse,
    refinable,
    geometricError,
  };
}

/**
 * Whether the threshold in force is above the configured one, by more than
 * the rounding its relaxing leaves (dividing by 1.02 a tick can stop a few
 * units in the last place above it): a raise is 2% a step.
 */
export function raised(thresholds: SelectionThresholds): boolean {
  return (
    thresholds.memoryAdjustedScreenSpaceError >
    thresholds.maximumScreenSpaceError * (1 + 1e-9)
  );
}

const ratio = (t: SelectionThresholds): number =>
  t.memoryAdjustedScreenSpaceError / t.maximumScreenSpaceError;

/**
 * Collects the tiles an answer rests on, then says what the raise did to
 * it (`limited`).
 */
export class RaiseTally {
  /** The largest raise met: configured and raised thresholds, px. */
  private worst: SelectionThresholds | undefined;
  /** The largest geometric error, m, among tiles drawn above the configured threshold. */
  private meters = 0;
  /** The largest screen-space error, px, among them. */
  private sse = 0;
  /** Tiles drawn above the configured threshold with nothing finer. */
  private finest = 0;
  /** A tile whose screen-space error, or whose pass's thresholds, no view recorded. */
  private untold = false;

  /** Adds one tile's part (`raisedDraw`); undefined adds nothing. */
  add(draw: RaisedDraw | undefined): void {
    if (!draw) {
      return;
    }
    const t = draw.thresholds;
    if (t && (!this.worst || ratio(t) > ratio(this.worst))) {
      this.worst = t;
    }
    if (draw.sse === undefined || !t) {
      this.untold = true;
      return;
    }
    if (draw.sse <= t.maximumScreenSpaceError) {
      return;
    }
    if (!draw.refinable) {
      this.finest++;
      return;
    }
    this.meters = Math.max(this.meters, draw.geometricError);
    this.sse = Math.max(this.sse, draw.sse);
  }

  /** What the raise did to the answer; undefined when no raise was in force for what it rests on. */
  limited(): LimitedAccuracy | undefined {
    const t = this.worst;
    if (!t) {
      return this.untold
        ? {
            note: "a view drew content here with no record of the screen-space error threshold it was selected under, so the engine can't tell whether a memory limit's raise of it added error",
          }
        : undefined;
    }
    const raise = `the memory limit raised the screen-space error threshold from ${px(t.maximumScreenSpaceError)} px to ${px(t.memoryAdjustedScreenSpaceError)} px for the tiles drawn`;
    if (this.untold) {
      return {
        note: `${raise}; a view drew content here with no record of its screen-space error or of the threshold it was selected under, so the engine can't tell how much error the raise added`,
      };
    }
    if (this.meters > 0) {
      return {
        meters: this.meters,
        note: `${raise}; content here was drawn at up to ${px(this.sse)} px, coarser than configured, so the raise may account for up to ${m(this.meters)} m of the error (that content's geometric error, the most the configured threshold's finer tiles could have removed)`,
      };
    }
    return {
      meters: 0,
      note:
        this.finest > 0
          ? `${raise}; the content here has nothing finer to draw, so the raise added no error here`
          : `${raise}; the content here was drawn within the configured threshold, so the raise added no error here`,
    };
  }
}

/**
 * Two `limited` records as one: the larger bound, or none when either
 * can't tell; both notes.
 */
export function combineLimited(
  parts: readonly (LimitedAccuracy | undefined)[],
  labels?: readonly string[],
): LimitedAccuracy | undefined {
  const present = parts
    .map((p, i) => [p, labels?.[i]] as const)
    .filter((e): e is readonly [LimitedAccuracy, string | undefined] =>
      Boolean(e[0]),
    );
  if (present.length === 0) {
    return undefined;
  }
  if (present.length === 1) {
    return present[0]![0];
  }
  const told = present.every(([p]) => p.meters !== undefined);
  const note = present
    .map(([p, label]) => (label ? `${label}: ${p.note}` : p.note))
    .join("; ");
  return told
    ? { meters: Math.max(...present.map(([p]) => p.meters!)), note }
    : { note };
}

/** Pixels: whole numbers as they are, others to a tenth (a 2% raise shows). */
function px(x: number): string {
  return Number.isInteger(x) ? String(x) : x.toFixed(1);
}

function m(x: number): string {
  return Math.abs(x) >= 10 ? x.toFixed(0) : x.toFixed(1);
}
