// Requests a tileset's tiles and decodes them, within the tick's budget.
import { isCancel } from "../io/fetchFailure.ts";
import type { GltfAsset } from "../io/gltfTypes.ts";
import type { TilesetHost } from "./DrawSink.ts";
import type { RequestSample } from "./RequestScheduler.ts";
import type { RequestPurpose } from "./Stepwise.ts";
import { type Tile, fetchTilesetBytes } from "./Tile.ts";
import { displayUrl } from "../io/displayUrl.ts";
import type { Tileset3D } from "./Tileset3D.ts";
import { isCaster, closeImages } from "./tilesetCasters.ts";
import type { TilesetState } from "./tilesetState.ts";

/** Content side: requests and decoding. */
export interface TilesetLoad extends Pick<
  Tileset3D,
  | "changed"
  | "events"
  | "stats"
  | "undrawnReasons"
  | "undrawnTile"
  | "useOrigin"
  | "warnings"
> {
  readonly engine: TilesetHost;
  readonly state: Pick<
    TilesetState,
    | "destroyed"
    | "externals"
    | "inFlight"
    | "loading"
    | "policy"
    | "ready"
    | "source"
    | "wanted"
    | "wantedPaused"
  >;
}

/** The tileset's warning while a server's `Retry-After` holds its requests. */
export const PAUSED_WARNING =
  "requests paused: a server asked the engine to wait (Retry-After)";

/** Most distinct reasons kept for tiles that draw nothing. */
export const MAX_UNDRAWN_REASONS = 20;

/**
 * A reason a tile draws nothing, without the tile in it: URLs (which can
 * carry a query string) and an inner tile's number come out, so that a
 * thousand failed tiles are one reason, not a thousand.
 */
export function undrawnKind(reason: string): string {
  return reason
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s]*?(?=:\s|[\s;,)]|$)/gi, "<url>")
    .replace(/composite inner tile \d+/g, "composite inner tile");
}

export function request(
  tileset: TilesetLoad,
  requests: Map<Tile, number>,
  purposes: Map<Tile, RequestPurpose>,
): void {
  // A pass that found no caster to cancel for an origin finds none again:
  // scanning every tile in flight per wanted tile made this quadratic.
  const nothingToYield = new Set<string>();
  const yieldOnce = (origin: string) => {
    if (!nothingToYield.has(origin) && !yieldToView(tileset, origin)) {
      nothingToYield.add(origin);
    }
  };
  const order = [...requests.entries()].sort(
    (a, b) => a[1] - b[1] || a[0].depth - b[0].depth,
  );
  // A caster in flight that a view now wants is the view's from here on.
  for (const tile of requests.keys()) {
    const purpose = purposes.get(tile);
    if (tile.state === "loading" && isCaster(tile) && purpose !== "caster") {
      tile.purpose = purpose;
    }
  }
  const full = new Set<string>();
  // Prefetch after everything visible (`prefetchAfterVisible`).
  let visibleWaiting = false;
  if (tileset.state.policy.prefetchAfterVisible === true) {
    for (const tile of tileset.state.loading.keys()) {
      if (tile.purpose !== "prefetch" && tile.purpose !== "caster") {
        visibleWaiting = true;
        break;
      }
    }
  }
  // Casters wait as well for what a view has here and hasn't placed: its
  // next requests are a tick away, and a gap isn't the end of them.
  const casterWaiting =
    tileset.state.ready.some((r) => !isCaster(r.tile)) ||
    tileset.state.externals.some((e) => !isCaster(e.tile));
  for (const [tile, priority] of order) {
    // Its jobs follow it, loading or not (`Jobs`).
    tile.requestPriority = priority;
    if (tile.state !== "unloaded") {
      continue;
    }
    // Shadow casters wait with prefetch: never ahead of what views draw.
    const purpose = purposes.get(tile) ?? "view";
    const prefetch = purpose === "prefetch" || purpose === "caster";
    if (
      prefetch &&
      (visibleWaiting || (casterWaiting && purpose === "caster"))
    ) {
      continue;
    }
    const origin = tile.contentOrigin;
    if (full.has(origin)) {
      if (!prefetch) {
        yieldOnce(origin);
      }
      visibleWaiting ||=
        !prefetch && tileset.state.policy.prefetchAfterVisible === true;
      continue;
    }
    tileset.useOrigin(origin);
    if (!tileset.engine.requests.tryAcquire(origin)) {
      full.add(origin);
      if (!prefetch) {
        yieldOnce(origin);
      }
      visibleWaiting ||=
        !prefetch && tileset.state.policy.prefetchAfterVisible === true;
      continue;
    }
    tile.state = "loading";
    tile.fetchStartAt = performance.now();
    tile.arrivedAt = 0;
    tile.wantedAt = tileset.state.wanted.get(tile) ?? tile.fetchStartAt;
    tileset.state.wanted.delete(tile);
    tileset.state.inFlight++;
    tileset.stats.requestsTotal++;
    tile.purpose = purpose;
    if (!prefetch) {
      visibleWaiting ||= tileset.state.policy.prefetchAfterVisible === true;
    }
    tileset.stats.purposes[purpose].requests++;
    // Shown, never fetched (CS-1626): the own address, its values elided.
    tileset.events.emit("request", {
      url: displayUrl(tile.contentUrl!),
      purpose,
    });
    const controller = new AbortController();
    tileset.state.loading.set(tile, controller);
    void loadContent(tileset, tile, controller.signal)
      .then((sample) => tileset.engine.requests.release(origin, sample))
      .finally(() => {
        tileset.state.inFlight--;
        tileset.state.loading.delete(tile);
        // Any completion is a change, also one without content to upload
        // (an external tileset's children need selecting, a failure needs
        // reporting): stay active for the next updates.
        tileset.changed();
      });
  }
  countPaused(tileset);
}

/**
 * How many wanted tiles wait on an origin a `Retry-After` paused, with the
 * tileset's warning while any does. Those don't keep the loop ticking:
 * the scheduler wakes it when the pause ends.
 */
function countPaused(tileset: TilesetLoad): void {
  const requests = tileset.engine.requests;
  let paused = 0;
  if (requests.anyPaused) {
    for (const tile of tileset.state.wanted.keys()) {
      if (
        tile.state === "unloaded" &&
        requests.pausedUntil(tile.contentOrigin) > 0
      ) {
        paused++;
      }
    }
  }
  tileset.state.wantedPaused = paused;
  // The warning says what holds now: it goes when the pause does.
  if (paused > 0) {
    tileset.warnings.add(PAUSED_WARNING);
  } else {
    tileset.warnings.delete(PAUSED_WARNING);
  }
}

/**
 * A view's request found the origin's window, which tilesets share, full:
 * cancels one shadow caster in flight there, whose slot comes back for it.
 * Only one still on the network: a caster whose content has arrived gives
 * its slot back at the next apply phase, and canceling it would throw its
 * bytes away.
 */
function yieldToView(owner: TilesetLoad, origin: string): boolean {
  for (const tileset of owner.engine.tilesets) {
    for (const [tile, controller] of tileset.state.loading) {
      if (
        !controller.signal.aborted &&
        tile.arrivedAt === 0 &&
        tile.contentOrigin === origin &&
        isCaster(tile)
      ) {
        cancelLoad(tileset, tile, controller);
        return true;
      }
    }
  }
  return false;
}

async function loadContent(
  tileset: TilesetLoad,
  tile: Tile,
  signal: AbortSignal,
): Promise<RequestSample | undefined> {
  try {
    if (tile.external) {
      // Fetched here and flattened in a job, at its tile's priority, by
      // the runtime's 3D Tiles decoder (CS-1437); its tile tree is built
      // from the table in update(), within the tick's budget (several
      // large files finishing at once stalled ticks).
      const bytes = await fetchTilesetBytes(tile.contentResource!, signal);
      let table;
      try {
        table = await tileset.engine.decodeTileset(bytes, {
          signal,
          priority: () => tile.requestPriority,
        });
      } catch (error) {
        if (isCancel(error)) {
          throw error;
        }
        // Refused as the old path refused a tree it couldn't build.
        tile.state = "failed";
        tileset.undrawnTile(`tileset JSON failed: ${refusalOf(error)}`);
        return undefined;
      }
      if (!tileset.state.destroyed) {
        tileset.state.externals.push({ tile, table });
      }
      return undefined;
    }
    if (tileset.state.source) {
      // A source's own jobs carry its tile's priority and cancellation
      // (`TerrainSource.loadTile`); its content is readied as it resolves.
      return arrived(
        tileset,
        tile,
        await tileset.state.source.loadTile(tile, signal),
      );
    }
    // A job at the priority the tile was requested at, canceled with its
    // load; its content goes in the upload queue in the engine's apply
    // phase (CS-87).
    return await tileset.engine.decodeContent(tile.contentResource!, {
      signal,
      priority: () => tile.requestPriority,
      arrived: () => {
        tile.arrivedAt = performance.now();
      },
      apply: (asset) => arrived(tileset, tile, asset),
    });
  } catch (error) {
    if (isCancel(error)) {
      // Canceled, not a timeout (a `TimeoutError` fails): request again
      // when needed.
      tile.state = "unloaded";
      return undefined;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (/unsupported tile format/.test(message)) {
      // Loaded but drawing nothing: selection and refinement behave as in
      // 1.x, which does decode these formats.
      tile.state = "ready";
      tileset.undrawnTile(`${message} (drawn empty)`);
      return undefined;
    }
    tile.state = "failed";
    tileset.undrawnTile(`content failed: ${message}`);
    return undefined;
  }
}

/**
 * A tile's decoded content joins the upload queue (`TilesetState.ready`),
 * which uploads within the tick's budget: the sample its request reports.
 * This is all its apply step does: the upload's own CPU work (the content
 * summary, the height-normal walk) runs in the upload, under its budget.
 */
function arrived(
  tileset: TilesetLoad,
  tile: Tile,
  asset: GltfAsset,
): RequestSample | undefined {
  if (tileset.state.destroyed) {
    closeImages(asset);
    return undefined;
  }
  tileset.stats.bytesReceived += asset.timing?.bytes ?? 0;
  if (tile.purpose) {
    tileset.stats.purposes[tile.purpose].bytes += asset.timing?.bytes ?? 0;
  }
  // When it reached the page, not when it was applied: the wait for the
  // apply phase is the upload's wait (`StageTimes.uploadWait`).
  tile.arrivedAt ||= performance.now();
  tileset.state.ready.push({ tile, asset, arrivedAt: tile.arrivedAt });
  return asset.timing
    ? {
        bytes: asset.timing.bytes,
        ...(asset.timing.protocol ? { protocol: asset.timing.protocol } : {}),
      }
    : undefined;
}

/** A decode job's error, without the job type's name before it. */
function refusalOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^cesium-runtime:tileset-decode: /, "");
}

export function undrawnTile(tileset: TilesetLoad, reason: string): void {
  tileset.stats.undrawn++;
  const kind = undrawnKind(reason);
  if (
    tileset.undrawnReasons.has(kind) ||
    tileset.undrawnReasons.size < MAX_UNDRAWN_REASONS
  ) {
    tileset.undrawnReasons.set(
      kind,
      (tileset.undrawnReasons.get(kind) ?? 0) + 1,
    );
    tileset.warnings.add(kind);
  }
}

export function cancelLoad(
  tileset: TilesetLoad,
  tile: Tile,
  controller: AbortController,
): void {
  controller.abort();
  tileset.engine.requests.canceled(tile.contentOrigin);
  tileset.stats.canceled++;
  if (tile.purpose) {
    tileset.stats.purposes[tile.purpose].canceled++;
  }
}
