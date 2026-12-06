/**
 * One query interface for rays (spec section 7.10, plan 5a's call 38):
 * picking, snapping, lines of sight and height queries reach rays through
 * it, never `castTerrainRay`, `World.castRays` or a tileset's CPU triangles
 * directly (test/seams.test.ts enforces it for the examples and
 * `measure`). Today CPU structures answer (the drawn terrain's triangles,
 * `terrainBackend.ts`) and the GPU's brute-force cast (`drawBackend.ts`);
 * a hardware ray-query engine replaces those backends later, not the
 * callers. So the interface already has the shape such an engine needs:
 *
 * - asynchronous: every answer comes later (a promise), even when the CPU
 *   knows it at once, because a GPU engine reads results back a tick or
 *   more later;
 * - batched: a query carries many rays, and the queries asked in one task
 *   go to each backend together;
 * - standing queries: re-answered each tick, or when the revision of what
 *   they ask about goes up, to a subscriber;
 * - three-way answers: clear, blocked or unknown, with the spans it
 *   couldn't decide, why, and the accuracy of what it did decide;
 * - answers that improve: each carries a revision and says whether a
 *   better one may follow (`final`).
 *
 * The 5a backends take rays in one anchor's coordinates (Earth-fixed under
 * the Earth's anchor); carrying rays through the frame tree is 5b's.
 */
import type { PickBasis, StableId } from "../scene/identity.ts";
import type { FrameKey } from "../camera/frameResolver.ts";
import type { Body } from "../scene/Body.ts";
import type { View } from "../scene/View.ts";
import type { World } from "../scene/World.ts";
import type { AnchorHandle } from "../scene/world/types.ts";
import type { ClipsOption } from "../scene/world/clips.ts";
import type { Tileset3D } from "../streaming/Tileset3D.ts";
import { combineLimited } from "../streaming/thresholdRaise.ts";

/** The targets the anchor-level backends answer: the drawn terrain, or the world's draws. */
export type RayTargetName = "terrain" | "draws";

/**
 * What a ray may meet: the drawn terrain, or the world's draws (a string,
 * as in 5a); a body's ellipsoid; an impostor of a body (its ellipsoid with
 * the relief of its terrain band as the error); or a tileset's retained
 * geometry. The object kinds, and any query with a `frame`, are carried
 * through the frame tree (`castFrameRays`).
 */
export type RayTarget =
  | RayTargetName
  | { readonly kind: "body"; readonly body: Body }
  | { readonly kind: "impostor"; readonly body: Body }
  | { readonly kind: "tileset"; readonly tileset: Tileset3D };

/** A target's name for words: "terrain", "draws", "body Moon", "tileset". */
export function targetName(target: RayTarget | undefined): string {
  if (target === undefined) {
    return "no target";
  }
  if (typeof target === "string") {
    return target;
  }
  return target.kind === "tileset"
    ? "tileset"
    : `${target.kind} ${target.body.name}`;
}

/** A segment, meters in the query's anchor's coordinates. */
export interface QueryRay {
  readonly from: ArrayLike<number>;
  readonly to: ArrayLike<number>;
}

/** The terrain's own error and the observers' ground (`terrainLineOfSight`'s options). */
export interface TerrainQueryOptions {
  /**
   * The terrain source's own vertical accuracy: meters and the statistic
   * they are (`"1σ"`, `"LE90"`), added to the drawn tiles' geometric error.
   */
  readonly sourceAccuracy?: {
    readonly meters: number;
    readonly statistic: string;
  };
  /**
   * How far from each end (horizontal m) the ray counts as over its
   * observer's own ground, where the terrain's error doesn't count against
   * it (default 30).
   */
  readonly groundRadius?: number;
}

/** A batch of rays, named by their reference frame and scene time. */
export interface RayQuery {
  /**
   * The anchor whose coordinates the rays are in (the Earth's anchor:
   * Earth-fixed); undefined for the transform table's root. Ignored when
   * `frame` is given.
   */
  readonly anchor: AnchorHandle | undefined;
  /**
   * The reference frame the rays are in. With it, `world` is required, and
   * the rays are carried into each target's anchor through the world's
   * frame resolver (`castFrameRays`).
   */
  readonly frame?: FrameKey;
  readonly world?: World;
  /**
   * `"lightTime"` places each target where it was when the light left it:
   * at `seconds − τ`, with τ the light time to the ray's closest point to
   * the target's anchor origin (iterated twice). Default `"geometric"`.
   */
  readonly correction?: "geometric" | "lightTime";
  /** The reference frame the answers' positions are in (default `frame`, or the anchor). */
  readonly reportIn?: FrameKey;
  /** The scene time the rays are at, UTC seconds since 1970. */
  readonly seconds: number;
  readonly rays: readonly QueryRay[];
  /** What they may meet, each once; each ray's answer covers all of them. */
  readonly targets: readonly RayTarget[];
  /**
   * The view whose drawn content the rays meet: its world, and only what it
   * draws (default: what any view draws, in the anchor's world).
   */
  readonly view?: View;
  /**
   * The clips the rays apply: surface they remove isn't met (a hit there is
   * passed over, the ray goes on to what is kept). `"view"`: those of
   * `view` (`View.clipMask`); a `ClipSet` or list of them; `"none"`. Default:
   * `"view"` when the query names a `view` (picks and snaps), else `"none"`
   * (world questions: distance, clearance, line of sight). `"view"` without
   * a `view` is refused. Every target honors it: the drawn terrain, the
   * world's draws, a tileset's geometry (not a body's ellipsoid or an
   * impostor, which are no drawn surface).
   */
  readonly clips?: ClipsOption;
  /** For the terrain target. */
  readonly terrain?: TerrainQueryOptions;
}

/** A ray's answer: the whole segment clears, something blocks it, or it can't tell. */
export type RayVerdict = "clear" | "blocked" | "unknown";

/**
 * Why a span is undecided: its content isn't loaded (or isn't drawn in the
 * views asked about); only a coarser stand-in is drawn while finer content
 * loads; the ray passes within the content's error; the span lies outside
 * the data; or no engine here answers that target there.
 */
export type UnknownReason =
  | "notLoaded"
  | "notRefined"
  | "withinError"
  | "outsideData"
  | "unsupported"
  | "route";

/** A stretch of a ray (fractions of the way from `from` to `to`) it couldn't decide. */
export interface UnknownSpan {
  readonly from: number;
  readonly to: number;
  readonly reason: UnknownReason;
}

export interface RayAnswer {
  readonly verdict: RayVerdict;
  /**
   * The nearest point where the ray meets a target: the fraction `t` of the
   * way, and the position in the query's anchor's coordinates. Present
   * when blocked.
   */
  readonly hit?: {
    readonly t: number;
    readonly position: Float64Array;
    /** The reference frame `position` is in (frame rays: `reportIn`). */
    readonly frame?: FrameKey;
    /** What was hit (frame rays). */
    readonly target?: RayTarget;
    /** When the target was placed, UTC seconds since 1970 (frame rays). */
    readonly seconds?: number;
    /**
     * The stable ID of what was hit (`World.identity`), the one a pick there
     * gives: draws only. Labels come from `identify`, so a large batch of
     * rays carries IDs only.
     */
    readonly id?: StableId;
    /** How the hit was found: "surface" for triangles (draws, terrain, the ellipsoid). */
    readonly basis?: PickBasis;
  };
  /**
   * The spans it couldn't decide, nearest first. A ray that is blocked may
   * have some (beyond, or before, the block); "unknown" has at least one.
   */
  readonly unknown: readonly UnknownSpan[];
  /**
   * How far what it decided may be off, m, when stated, and in words.
   *
   * `limited` is there when the memory limit had raised the screen-space
   * error threshold of streamed content the answer rests on (over its
   * budget, a tileset draws coarser tiles rather than none): an upper
   * bound, m, on the error the raise may have added (at most the geometric
   * error of that content drawn coarser than configured; 0 when none was),
   * with no `meters` when the engine can't tell, and the same in words.
   * It never exceeds `meters` when both are stated. Like `meters`, it is in
   * the target's own coordinates: across a curvilinear route through the
   * frame tree it is not scaled by the route's stretch at the hit.
   */
  readonly accuracy: {
    readonly meters?: number;
    readonly note: string;
    readonly limited?: { readonly meters?: number; readonly note: string };
  };
  /**
   * Heights above the surface the ray was traced against, when the engine
   * measures them (the drawn terrain's does): the lowest over the decided
   * spans (`min`, m, at fraction `t`), and the deciding one away from each
   * end's own ground less the error under it (`margin`: positive is room
   * to spare).
   */
  readonly clearance?: {
    readonly min?: { readonly meters: number; readonly t: number };
    readonly margin?: {
      readonly meters: number;
      readonly clearance: number;
      readonly error: number;
      readonly t: number;
    };
  };
}

export interface QueryAnswer {
  /** One per ray, in order. */
  readonly rays: readonly RayAnswer[];
  /**
   * The revision of what was asked about when it was answered: it goes up
   * as content loads, unloads or moves. A standing query is answered again
   * when it does.
   */
  readonly revision: number;
  /**
   * False when a better answer may follow: content it may meet was loading
   * when it was asked. A standing query asks again when that ends.
   */
  readonly final: boolean;
}

/** A standing query's subscription. */
export interface StandingQuery {
  dispose(): void;
}

export interface SpatialQueries {
  /**
   * Answers the rays later, together with the other queries asked in this
   * task. Rejects with the signal's reason when it is aborted first, and
   * for a query it can't route (a target named twice, an anchor of no
   * world here, a world removed before the answer); the other queries of
   * the batch are answered.
   */
  castRays(
    query: RayQuery,
    options?: { signal?: AbortSignal },
  ): Promise<QueryAnswer>;
  /**
   * Answers `query()` now (later, as every answer), then again each tick
   * with `everyTick`, else on a tick where its revision went up, or where
   * the content that was loading for an answer not `final` has finished.
   * What changes while an answer is in flight is looked at when it lands,
   * so an improved answer comes even if no tick follows. Answers come in
   * order, one at a time; none after `dispose`.
   */
  standing(
    query: () => RayQuery,
    listener: (answer: QueryAnswer) => void,
    options?: { everyTick?: boolean },
  ): StandingQuery;
  /**
   * @internal Ends each standing query whose query names a node that has
   * ended (`QueryHost.ended`): the engine calls it when a view or a world
   * of its own ends, a scan of its own standing queries (rule 3).
   */
  sweep?(): void;
}

/**
 * An engine behind the interface for one target: it answers every query
 * routed to it in one batch (one answer per ray, per query, in order).
 */
export interface RayBackend {
  answer(queries: readonly RayQuery[]): Promise<RayAnswer[][]> | RayAnswer[][];
}

/** What the interface asks of the scene it answers in. */
export interface QueryHost {
  /** The revision of what `query` asks about (monotonic). */
  revision(query: RayQuery): number;
  /** Whether content `query` may meet is still loading. */
  loading(query: RayQuery): boolean;
  /** Calls `listener` each tick; returns the remover. */
  onTick(listener: () => void): () => void;
  /** Throws for a query it can't route (another world's anchor). */
  check?(query: RayQuery): void;
  /** Reports a standing query's failure or its listener's error. */
  report?(error: unknown): void;
  /**
   * Why a query can't be answered again, because a node it names has ended
   * (its view removed, its world disposed, its anchor gone with its
   * world), or undefined. A standing query whose query says so ends, and
   * that is reported once (CS-1049, rule 3).
   */
  ended?(query: RayQuery): string | undefined;
  /**
   * Whether a query names a view that has no world now (CS-1405): it is
   * asked nothing, and asked again once the view has a world.
   */
  idle?(query: RayQuery): boolean;
  /** The world a query resolves to now, if any: an answer's revision is that world's. */
  worldOf?(query: RayQuery): object | undefined;
  /** Takes a standing query into the host's container, which ends it; returns its release. */
  contain?(child: { dispose(): void }): () => void;
  /**
   * Answers a query carried through the frame tree (one with a `frame`, or
   * a target that is an object): `castFrameRays`.
   */
  frameRays?(
    query: RayQuery,
    signal: AbortSignal | undefined,
  ): Promise<QueryAnswer>;
}

/** Whether `query` goes through the frame tree rather than a backend. */
const viaFrames = (query: RayQuery): boolean =>
  query.frame !== undefined || query.targets.some((t) => typeof t !== "string");

interface Pending {
  query: RayQuery;
  resolve: (answer: QueryAnswer) => void;
  reject: (error: unknown) => void;
  signal: AbortSignal | undefined;
  onAbort: (() => void) | undefined;
  settled: boolean;
}

/** Settles `p` once, letting go of its signal. */
function settle(p: Pending): boolean {
  if (p.settled) {
    return false;
  }
  p.settled = true;
  if (p.onAbort) {
    p.signal?.removeEventListener("abort", p.onAbort);
  }
  return true;
}

/**
 * The query interface over `backends` (a target without one answers
 * "unknown", `"unsupported"`), in the scene `host` describes.
 */
export function createSpatialQueries(
  backends: Partial<Record<RayTargetName, RayBackend>>,
  host: QueryHost,
): SpatialQueries {
  let pending: Pending[] = [];
  let scheduled = false;

  /** Rejects `p` with `error` unless it has settled. */
  const fail = (p: Pending, error: unknown): void => {
    if (settle(p)) {
      p.reject(error);
    }
  };

  /**
   * `routed`'s answers from `backend`, in one batch; when the batch
   * throws, query by query, so one bad query fails only itself.
   */
  const answerAll = async (
    backend: RayBackend,
    routed: readonly RayQuery[],
  ): Promise<Array<RayAnswer[] | { error: unknown }>> => {
    try {
      return await backend.answer(routed);
    } catch (error) {
      if (routed.length === 1) {
        return [{ error }];
      }
      return Promise.all(
        routed.map(async (query) => {
          try {
            return (await backend.answer([query]))[0]!;
          } catch (one) {
            return { error: one };
          }
        }),
      );
    }
  };

  const flush = async (queued: readonly Pending[]): Promise<void> => {
    // What each answer reflects: the state at dispatch. A query whose
    // route no longer holds (its world removed since it was asked) fails
    // alone.
    const batch: Pending[] = [];
    const revisions: number[] = [];
    /** Loading at dispatch: an answer made then may be bettered later. */
    const loadings: boolean[] = [];
    for (const p of queued) {
      if (p.settled) {
        continue;
      }
      try {
        host.check?.(p.query);
        const revision = host.revision(p.query);
        const loading = host.loading(p.query);
        revisions.push(revision);
        loadings.push(loading);
        batch.push(p);
      } catch (error) {
        fail(p, error);
      }
    }
    if (batch.length === 0) {
      return;
    }
    const targets = [...new Set(batch.flatMap((p) => p.query.targets))].filter(
      (t): t is RayTargetName => typeof t === "string",
    );
    const parts = new Map<
      RayTargetName,
      Array<RayAnswer[] | { error: unknown }>
    >();
    await Promise.all(
      targets.map(async (target) => {
        const routed = batch
          .filter((p) => p.query.targets.includes(target))
          .map((p) => p.query);
        const backend = backends[target];
        parts.set(
          target,
          backend
            ? await answerAll(backend, routed)
            : routed.map((q) => q.rays.map(() => unsupported(target))),
        );
      }),
    );
    const index = new Map<RayTargetName, number>();
    batch.forEach((p, i) => {
      const { query } = p;
      const answers: RayAnswer[][] = [];
      let failed: { error: unknown } | undefined;
      for (const target of query.targets as readonly RayTargetName[]) {
        const k = index.get(target) ?? 0;
        index.set(target, k + 1);
        const part = parts.get(target)![k]!;
        if ("error" in part) {
          failed ??= part;
        } else {
          answers.push(part);
        }
      }
      if (p.settled) {
        return;
      }
      if (failed) {
        fail(p, failed.error);
        return;
      }
      const final = !loadings[i]!;
      const answer: QueryAnswer = {
        rays: query.rays.map((_, r) =>
          query.targets.length === 0
            ? unsupported(undefined)
            : combineRayAnswers(
                answers.map((a) => a[r]!),
                query.targets,
              ),
        ),
        revision: revisions[i]!,
        final,
      };
      if (settle(p)) {
        p.resolve(answer);
      }
    });
  };

  const castRays: SpatialQueries["castRays"] = (query, options = {}) => {
    const signal = options.signal;
    if (signal?.aborted) {
      return Promise.reject(signal.reason);
    }
    if (viaFrames(query)) {
      if (!host.frameRays) {
        return Promise.reject(
          new Error(
            "castRays: this engine does not carry rays through reference frames",
          ),
        );
      }
      try {
        host.check?.(query);
      } catch (error) {
        return Promise.reject(error);
      }
      return host.frameRays(query, signal);
    }
    try {
      if (new Set(query.targets).size !== query.targets.length) {
        throw new Error(
          `castRays: a target is listed twice (${query.targets.join(", ")}); name each once.`,
        );
      }
      host.check?.(query);
    } catch (error) {
      return Promise.reject(error);
    }
    return new Promise<QueryAnswer>((resolve, reject) => {
      const entry: Pending = {
        query,
        resolve,
        reject,
        signal,
        onAbort: undefined,
        settled: false,
      };
      if (signal) {
        entry.onAbort = () => fail(entry, signal.reason);
        signal.addEventListener("abort", entry.onAbort, { once: true });
      }
      pending.push(entry);
      if (!scheduled) {
        scheduled = true;
        // A task of its own: the caller's code after the call runs first,
        // and every query asked meanwhile joins the batch.
        queueMicrotask(() => {
          scheduled = false;
          const queued = pending;
          pending = [];
          flush(queued).catch((error: unknown) => {
            // A fault of the interface itself: no query waits for ever.
            for (const p of queued) {
              fail(p, error);
            }
            (host.report ?? console.error)(error);
          });
        });
      }
    });
  };

  const standing: SpatialQueries["standing"] = (
    query,
    listener,
    options = {},
  ) => {
    let disposed = false;
    let busy = false;
    let asked = -Infinity;
    /** The world `asked` was that of: a revision of another world means nothing. */
    let askedWorld: object | undefined;
    let lastFinal = true;
    const report = host.report ?? console.error;
    /**
     * Ends the query when a node it names has ended, reported once. True
     * when it ended, or when its view has no world to ask (CS-1405).
     */
    const gone = (q: RayQuery): boolean => {
      const why = host.ended?.(q);
      if (why !== undefined) {
        subscription.dispose();
        report(new Error(`queries: a standing query ended: ${why}.`));
        return true;
      }
      return host.idle?.(q) ?? false;
    };
    const ask = (q: RayQuery): void => {
      if (gone(q)) {
        return;
      }
      try {
        const world = host.worldOf?.(q);
        if (world !== askedWorld) {
          // Re-pointed: what was asked of the old world says nothing here.
          askedWorld = world;
          asked = -Infinity;
        }
        asked = host.revision(q);
      } catch (error) {
        report(error);
        return;
      }
      busy = true;
      castRays(q).then(
        (answer) => {
          busy = false;
          if (disposed) {
            return;
          }
          lastFinal = answer.final;
          try {
            listener(answer);
          } catch (error) {
            report(error);
          }
          // What changed while it was in flight asks again now: the ticks
          // that saw it skipped it, and an engine settled since sends no
          // more (a GPU engine answers a tick or more late).
          if (!disposed) {
            again();
          }
        },
        (error) => {
          busy = false;
          // A cast a destroy ended (an AbortError) is no failure to report.
          if (
            !disposed &&
            (error as { name?: unknown })?.name !== "AbortError"
          ) {
            report(error);
          }
        },
      );
    };
    /** Asks again if its revision rose, or loading ended after an answer not final. */
    const again = (everyTick = false): void => {
      try {
        const q = query();
        if (gone(q)) {
          return;
        }
        if (
          everyTick ||
          host.worldOf?.(q) !== askedWorld ||
          host.revision(q) > asked ||
          (!lastFinal && !host.loading(q))
        ) {
          ask(q);
        }
      } catch (error) {
        report(error);
      }
    };
    const off = host.onTick(() => {
      if (disposed || busy) {
        return; // the answer in flight looks again when it lands
      }
      again(options.everyTick);
    });
    const sweep = () => {
      if (disposed) {
        return;
      }
      try {
        gone(query());
      } catch {
        // A query that can't be built now is reported at its next tick.
      }
    };
    const subscription: StandingQuery = {
      dispose: () => {
        if (disposed) {
          return;
        }
        disposed = true;
        off();
        release?.();
        const at = sweeps.indexOf(sweep);
        if (at >= 0) {
          sweeps.splice(at, 1);
        }
      },
    };
    // Its host contains it: the host's end ends it (rule 1).
    const release = host.contain?.(subscription);
    sweeps.push(sweep);
    try {
      ask(query());
    } catch (error) {
      report(error);
    }
    return subscription;
  };

  /** Each live standing query's check of what it names (`sweep`). */
  const sweeps: (() => void)[] = [];
  const sweep = (): void => {
    for (const check of [...sweeps]) {
      check();
    }
  };

  return { castRays, standing, sweep };
}

/** A target no engine here answers: unknown over the whole ray. */
export function unsupported(target: RayTarget | undefined): RayAnswer {
  return {
    verdict: "unknown",
    unknown: [{ from: 0, to: 1, reason: "unsupported" }],
    accuracy: {
      note:
        target === undefined
          ? "no targets asked for: nothing traced"
          : `no engine here answers rays against the ${targetName(target)}: not traced`,
    },
  };
}

/**
 * One ray's answers from each of `targets`, as one: blocked when any is (at
 * the nearest hit), else unknown when any is, else clear; the undecided
 * spans of all; the largest error, stated only when every target states
 * one (a target that states none may be off by more, so the whole can't
 * tell, and the note names it); each target's note; the raise's effect
 * (`limited`: the largest bound, none when a target can't tell; it never
 * exceeds the error when both are stated, as in each target's answer); the
 * clearance only when its target's block decides, or nothing blocks. A
 * single target's answer is returned as it is.
 */
export function combineRayAnswers(
  parts: readonly RayAnswer[],
  targets: readonly RayTarget[],
): RayAnswer {
  if (parts.length === 1) {
    return parts[0]!;
  }
  let hit: RayAnswer["hit"];
  let decider: RayAnswer | undefined;
  for (const p of parts) {
    if (p.verdict === "blocked" && p.hit && (!hit || p.hit.t < hit.t)) {
      hit = p.hit;
      decider = p;
    }
  }
  const verdict: RayVerdict = parts.some((p) => p.verdict === "blocked")
    ? "blocked"
    : parts.some((p) => p.verdict === "unknown")
      ? "unknown"
      : "clear";
  const unknown = parts
    .flatMap((p) => p.unknown)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const stated = parts.map((p) => p.accuracy.meters);
  const told = stated.every((m) => m !== undefined);
  // Each target once: a target answered in several anchors joins as several
  // parts under one name.
  const silent = [
    ...new Set(
      parts
        .map((p, i) =>
          p.accuracy.meters === undefined ? targetName(targets[i]) : undefined,
        )
        .filter((name): name is string => name !== undefined),
    ),
  ];
  const note =
    (silent.length > 0
      ? `not bounded: ${silent.join(", ")} ${silent.length === 1 ? "states" : "state"} no accuracy; `
      : "") +
    parts
      .map((p, i) => `${targetName(targets[i])}: ${p.accuracy.note}`)
      .join("; ");
  const limited = combineLimited(
    parts.map((p) => p.accuracy.limited),
    targets.map((t) => targetName(t)),
  );
  // Heights above one target's surface: kept only when that target
  // decides (its block is the nearest), or when nothing blocks.
  const measured = parts.find((p) => p.clearance);
  const clearance =
    measured && (decider === undefined || decider === measured)
      ? measured.clearance
      : undefined;
  return {
    verdict,
    ...(hit && { hit }),
    unknown,
    accuracy: {
      ...(told && { meters: Math.max(...(stated as number[])) }),
      note,
      ...(limited && { limited }),
    },
    ...(clearance && { clearance }),
  };
}
