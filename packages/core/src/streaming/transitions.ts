// LOD transitions' clock: when a tile first drawn over a coarser one begins
// to morph in, and when it is done; the signed word, its reversal, and the
// clock's epoch (`View.lodTransitions` "smooth").
//
// A terrain tile carries the surface height of its nearest drawn ancestor
// (the parent, unless selection skipped levels) at each vertex
// (`HEIGHT_MORPH_ATTRIBUTE`). From the time its draw record says (the draw
// constants' `transition` word, set here through `DrawSink.setDrawTransition`),
// the vertex stage moves each vertex from that height to its own over
// `TRANSITION_SECONDS`. Selection and loading are not involved: the tile is
// chosen as ever, and only its look in the first moments differs.
//
// The word is signed: positive, the tile is coming in; negative, going out
// (`transitionShown`, `reversedStart`). Only coming in is started here: coarsening
// isn't transitioned yet (the leaving set, CS-122): when a view's selection
// drops a tile's children they leave at once (a pop).
import type { DrawSink } from "./DrawSink.ts";
import type { SelectionView } from "./Stepwise.ts";
import type { Tile } from "./Tile.ts";

/**
 * How long a transition (a geomorph, an imagery cross-fade) takes at least,
 * seconds. The one place these three numbers live: the shaders read the
 * duration from the view block (`View.transition.x`), which the engine
 * writes each tick from `transitionSeconds`.
 */
export const TRANSITION_SECONDS = 0.3;
/** A transition spans at least this many rendered frames (when slower than `TRANSITION_SECONDS` allows). */
export const TRANSITION_FRAMES = 8;
/** The longest a transition is stretched to, seconds. */
export const TRANSITION_MAX_SECONDS = 1.0;

/**
 * The duration of a transition given the smoothed interval between rendered
 * frames, ms (0 or NaN: unknown): `TRANSITION_SECONDS`, or `TRANSITION_FRAMES` frames
 * when that is longer, up to `TRANSITION_MAX_SECONDS`. So a slow GPU still shows
 * the transition over a few frames instead of as a pop.
 */
export function transitionSeconds(frameIntervalMs: number): number {
  const frames = Number.isFinite(frameIntervalMs)
    ? (TRANSITION_FRAMES * Math.max(frameIntervalMs, 0)) / 1000
    : 0;
  return Math.min(Math.max(TRANSITION_SECONDS, frames), TRANSITION_MAX_SECONDS);
}

/** The tileset's side of transitions: what `startTransitions` and `endTransitions` read and write. */
export interface TransitionHost {
  readonly world: Pick<DrawSink, "setDrawTransition">;
  readonly engine: {
    readonly scene: {
      readonly clock: Pick<TransitionClock, "seconds">;
      /** This tick's transition duration (`transitionSeconds`); absent: `TRANSITION_SECONDS`. */
      readonly transitionSeconds?: number;
    };
  };
  readonly state: {
    /** Tiles morphing in, with the time each is done (`performance.now()` ms). */
    readonly transitions: Map<Tile, number>;
  };
}

/** The shader's smoothstep of a transition's progress, `t` from 0 to 1. */
export function morphEase(t: number): number {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
}

/**
 * How far a tile coming in has morphed at `nowSeconds` (0: still its
 * ancestor's surface, 1: its own), as the vertex stage computes it from the
 * record's word (the word's size: a start time).
 */
export function morphFactor(
  startSeconds: number,
  nowSeconds: number,
  duration: number = TRANSITION_SECONDS,
): number {
  return morphEase((nowSeconds - startSeconds) / duration);
}

/**
 * How much of a tile shows at `nowSeconds` given its signed `word`
 * (`DrawRecord.transition`): a tile coming in (positive) shows
 * `e(t)` of itself, one going out (negative) `1 − e(t)`. A word of 0 is no
 * transition: all of it.
 */
export function transitionShown(
  word: number,
  nowSeconds: number,
  duration: number = TRANSITION_SECONDS,
): number {
  if (word === 0) {
    return 1;
  }
  const e = morphFactor(Math.abs(word), nowSeconds, duration);
  return word > 0 ? e : 1 - e;
}

/**
 * The word that turns a transition around at `nowSeconds` without a jump:
 * a tile at progress t in one direction restarts at 1 − t in the other, so
 * `start = now − (1 − t) · duration`, with the sign flipped. Smoothstep is
 * symmetric (e(1 − t) = 1 − e(t)), so the amount shown is the same just
 * before and just after. A word of 0 has nothing to reverse: 0.
 */
export function reversedStart(
  word: number,
  nowSeconds: number,
  duration: number = TRANSITION_SECONDS,
): number {
  if (word === 0) {
    return 0;
  }
  const t = Math.min(Math.max((nowSeconds - Math.abs(word)) / duration, 0), 1);
  // In the first moments of a clock the start can fall at or below 0, which
  // would lose the sign: the same floor `startTransitions` keeps.
  return -Math.sign(word) * Math.max(nowSeconds - (1 - t) * duration, 1e-3);
}

/**
 * What a rebase takes off the clock, seconds: an hour (an f32 step is then
 * 0.0002 s at most), or a whole number of them when renders came late. A
 * period that divides 3,600 (1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 60 s…)
 * runs on through a rebase without a visible jump.
 */
export const CLOCK_REBASE_SECONDS = 3600;
/**
 * What a rebase leaves on the clock at least, seconds: longer than any
 * transition (`TRANSITION_MAX_SECONDS`), so a start from before it is still
 * positive. The clock rebases once it reads `CLOCK_REBASE_SECONDS` plus this.
 */
export const CLOCK_KEEP_SECONDS = 2;

/**
 * The shader clock: what `View.time.x` and the records' transition and imagery
 * fade starts share, seconds since an epoch kept on the CPU in float64
 * (`performance.now()` ms). The shader sees float32, which loses steps after
 * long sessions (at 10⁶ seconds, about 11 days, a step is 0.06 s). So once the
 * clock reads an hour the epoch moves forward (`rebase`), and every nonzero
 * start in the records moves back by the same (`DrawConstants.rebaseClock`,
 * `rebasedStart`, render/layout.ts): the shader's times stay small and every
 * transition keeps its progress. Only the shader clock moves: `Engine.time`
 * and the clocks of points, tracks and sources count up, and compare their own
 * state against themselves.
 */
export class TransitionClock {
  constructor(public epochMs: number) {}

  /** The clock now (`performance.now()` ms), seconds since the epoch. */
  seconds(nowMs: number): number {
    return (nowMs - this.epochMs) / 1000;
  }

  /**
   * Moves the epoch forward when the clock at `nowMs` has passed
   * `CLOCK_REBASE_SECONDS` plus `CLOCK_KEEP_SECONDS`: by as many whole hours
   * as leave at least `CLOCK_KEEP_SECONDS`. Returns by how many seconds it
   * moved (0: it didn't). The caller moves every record's starts by it,
   * before the next view block is written.
   */
  rebase(nowMs: number): number {
    const now = this.seconds(nowMs);
    if (now < CLOCK_REBASE_SECONDS + CLOCK_KEEP_SECONDS) {
      return 0;
    }
    const hours = Math.floor((now - CLOCK_KEEP_SECONDS) / CLOCK_REBASE_SECONDS);
    const shift = hours * CLOCK_REBASE_SECONDS;
    this.epochMs += shift * 1000;
    return shift;
  }
}

/** Some ancestor of `tile` has been drawn: there is a coarser surface to morph from. */
function ancestorDrawn(tile: Tile): boolean {
  for (let up = tile.parent; up; up = up.parent) {
    if (up.drawnOnce) {
      return true;
    }
  }
  return false;
}

/**
 * Begins the morph of each tile of `drawn` that has its first drawn tick in
 * a view that morphs (`SelectionView.smooth`) and carries its nearest drawn
 * ancestor's heights (`GlobeTile.morphs`), when a coarser ancestor was drawn before it:
 * nothing popped in, if nothing stood there. Every drawn tile is noted as
 * drawn after, for its children's.
 */
export function startTransitions(
  tileset: TransitionHost,
  views: readonly SelectionView[],
  drawn: Iterable<Tile>,
  nowMs: number,
): void {
  const seconds = Math.max(tileset.engine.scene.clock.seconds(nowMs), 1e-3);
  const morphing = (tile: Tile): boolean => {
    for (const view of views) {
      if (view.smooth && ((tile.viewMask >>> view.id) & 1) !== 0) {
        return true;
      }
    }
    return false;
  };
  const first: Tile[] = [];
  for (const tile of drawn) {
    if (tile.drawnOnce) {
      continue;
    }
    first.push(tile);
    if (
      tile.globe?.morphs &&
      tile.placement &&
      morphing(tile) &&
      ancestorDrawn(tile)
    ) {
      tile.transitionStart = nowMs;
      tileset.state.transitions.set(
        tile,
        nowMs +
          (tileset.engine.scene.transitionSeconds ?? TRANSITION_SECONDS) * 1000,
      );
      for (const draw of tile.placement.draws) {
        tileset.world.setDrawTransition?.(draw, seconds);
      }
    }
  }
  for (const tile of first) {
    tile.drawnOnce = true;
  }
}

/**
 * Ends the morphs finished by `nowMs`: the draw's word goes back to 0, and
 * the vertex stage reads nothing more. True while some tile is still
 * morphing. A morph's end was fixed when it began; if the duration has
 * changed since, the shader and the end disagree and the tile may jump a
 * little.
 */
export function endTransitions(
  tileset: TransitionHost,
  nowMs: number,
): boolean {
  for (const [tile, end] of tileset.state.transitions) {
    if (end <= nowMs || !tile.placement) {
      tileset.state.transitions.delete(tile);
      for (const draw of tile.placement?.draws ?? []) {
        tileset.world.setDrawTransition?.(draw, 0);
      }
    }
  }
  return tileset.state.transitions.size > 0;
}

/** Forgets a tile that left (unloaded). */
export function forgetTransition(
  tileset: Pick<TransitionHost, "state">,
  tile: Tile,
) {
  tileset.state.transitions.delete(tile);
  tile.transitionStart = undefined;
  tile.drawnOnce = undefined;
}
