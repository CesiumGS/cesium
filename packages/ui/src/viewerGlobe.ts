// The Viewer's content: its globe and the tilesets added to it, from its
// content profile (viewerContent.ts).
import type { Viewer, GlobeKind, TilesetSource } from "./Viewer.ts";
import type {
  ImageryProvider,
  Globe,
  Attribution,
  FetchProvider,
  TilesetOptions,
  Tileset3D,
} from "@cesium/core";
import { RequestScope } from "@cesium/core/internal";
import type { ViewerState } from "./viewerState.ts";
import {
  contentFailedMessage,
  contentFailureReason,
  imageryEntry,
  loadPiece,
  resolveReference,
  type ContentRole,
  type LoaderAsset,
} from "./viewerContent.ts";
import { warn, type ViewerWarningsContext } from "./viewerWarnings.ts";

/** The globe and tilesets. */
export interface ViewerGlobeContext
  extends
    Pick<Viewer, "engine" | "policy" | "setGlobe" | "world">,
    ViewerWarningsContext {
  readonly state: Pick<
    ViewerState,
    | "content"
    | "contentFailed"
    | "destroyed"
    | "early"
    | "globeKind"
    | "globeShown"
    | "globeToken"
    | "globe_"
    | "imagery"
    | "imageryLoading"
    | "lightsProvider"
    | "terrainAttributions"
    | "tilesets"
    | "warningList"
    | "warnings_"
  >;
}

/**
 * A `"contentFailed"` warning for `role`: its role, the reason read from
 * `error`'s status (`contentFailureReason`) and what to do, never the
 * reference, the URL or the error's text. Once per role for the profile's
 * pieces; the `"tileset"` role warns for every failure (CS-1740), each with
 * its own reason. Not while destroyed.
 */
export function contentFailed(
  viewer: Pick<ViewerGlobeContext, "events" | "state">,
  role: ContentRole,
  error?: unknown,
): void {
  if (viewer.state.destroyed) {
    return;
  }
  // A tileset is one the application added, so each failed one warns.
  if (role !== "tileset") {
    if (viewer.state.contentFailed.has(role)) {
      return;
    }
    viewer.state.contentFailed.add(role);
  }
  const reason = contentFailureReason(error);
  warn(
    viewer,
    {
      kind: "contentFailed",
      message: contentFailedMessage(role, reason),
      role,
      reason,
    },
    true,
  );
}

/** The profile's terrain, resolved now; undefined when it has none. */
export function terrainOf(
  viewer: Pick<ViewerGlobeContext, "engine" | "state">,
): Promise<LoaderAsset> | undefined {
  const entry = viewer.state.content.globe?.terrain;
  if (entry === undefined) {
    return undefined;
  }
  return typeof entry === "function"
    ? loadPiece(entry, new AbortController().signal).then(
        (value) => value as LoaderAsset,
      )
    : resolveReference(viewer.state.content, entry, viewer.engine);
}

/** The profile's base imagery, loading now; undefined when it has none. */
export function imageryOf(viewer: {
  readonly state: Pick<ViewerState, "content">;
}): Promise<ImageryProvider> | undefined {
  const entry = imageryEntry(viewer.state.content);
  return entry === undefined
    ? undefined
    : loadPiece(entry, new AbortController().signal).then(
        (value) => value as ImageryProvider,
      );
}

export async function buildGlobe(
  viewer: ViewerGlobeContext,
  imagery: ImageryProvider | boolean,
): Promise<void> {
  if (imagery === true) {
    // Imagery and the terrain endpoint at once, not one after the other;
    // the globe's tiles load while the imagery resolves (1.x starts
    // terrain without waiting for it).
    if (viewer.state.globeKind === "terrain") {
      viewer.state.early.terrain ??= terrainOf(viewer);
    }
    const loading = viewer.state.early.imagery ?? imageryOf(viewer);
    if (loading) {
      viewer.state.imageryLoading = loading.then(
        (provider) => (viewer.state.imagery = provider),
      );
      // A failed piece warns and the Viewer goes on without it.
      viewer.state.imageryLoading.catch((error: unknown) =>
        contentFailed(viewer, "imagery", error),
      );
    }
  } else if (imagery) {
    viewer.state.imagery = imagery;
  }
  await viewer.setGlobe(viewer.state.globeKind);
  await viewer.state.imageryLoading?.catch(() => undefined);
}

export async function setGlobe(
  viewer: ViewerGlobeContext,
  kind: GlobeKind,
): Promise<void> {
  const token = ++viewer.state.globeToken;
  viewer.state.globeKind = kind;
  let next: Globe | undefined;
  let attributions: Attribution[] = [];
  // A provider in hand, else the one loading (a failed load draws none).
  const imagery =
    viewer.state.imagery ?? viewer.state.imageryLoading?.catch(() => undefined);
  const options = {
    policy: viewer.policy,
    ...(imagery ? { imagery } : {}),
    ...(viewer.state.lightsProvider
      ? { lights: viewer.state.lightsProvider }
      : {}),
  };
  let terrain: LoaderAsset | undefined;
  if (kind === "terrain") {
    // A profile with no terrain shows the ellipsoid, its choice; a terrain
    // that fails warns, and the ellipsoid stands in.
    const resolving = viewer.state.early.terrain ?? terrainOf(viewer);
    viewer.state.early.terrain = undefined; // used once: later switches resolve anew
    terrain = await resolving?.catch((error: unknown) => {
      contentFailed(viewer, "terrain", error);
      return undefined;
    });
    if (viewer.state.destroyed) {
      return; // disposed mid-startup: nothing to add it to
    }
  }
  if (terrain) {
    try {
      // The bridge's scope (CS-1626): the resolved root and its
      // credential, no hook before CS-1618; released with the globe.
      next = await viewer.engine.addTerrain(viewer.world, terrain.url, {
        requestScope: bridgeScope(terrain),
        ...(terrain.name !== undefined ? { name: terrain.name } : {}),
        ...options,
      });
      attributions = terrain.attributions;
    } catch (error) {
      if (viewer.state.destroyed) {
        return; // its world went while the layer loaded
      }
      contentFailed(viewer, "terrain", error);
      next = viewer.engine.addEllipsoid(viewer.world, options);
    }
  } else if (kind === "ellipsoid" || kind === "terrain") {
    next = viewer.engine.addEllipsoid(viewer.world, options);
  }
  if (token !== viewer.state.globeToken || viewer.state.destroyed) {
    if (next) {
      viewer.engine.removeTileset(next);
    }
    return;
  }
  if (next) {
    next.show = viewer.state.globeShown;
  }
  if (viewer.state.globe_) {
    viewer.engine.removeTileset(viewer.state.globe_);
  }
  viewer.state.globe_ = next;
  viewer.state.terrainAttributions = attributions;
}

/**
 * A tileset by URL, or by reference: resolved with the profile's resolvers
 * first, then the engine's (`ViewerOptions.content`), and loaded by URL
 * until 3D Tiles loads through the seam (CS-554). A reference that isn't
 * 3D Tiles is refused.
 *
 * A reference that fails to resolve or load also warns `"contentFailed"`
 * with the role `"tileset"` and its own reason, once per failed tileset
 * (CS-1740), and the call rejects as before. A retry of the same one that
 * fails again warns again: it is a new failure. A URL has no account to blame, so it only
 * rejects.
 */
export async function addTileset(
  viewer: ViewerGlobeContext,
  source: TilesetSource,
  options: TilesetOptions = {},
): Promise<Tileset3D> {
  try {
    return await loadTileset(viewer, source, options);
  } catch (error) {
    if (
      typeof source === "object" &&
      !(source instanceof URL) &&
      !(error instanceof DOMException && error.name === "AbortError")
    ) {
      contentFailed(viewer, "tileset", error);
    }
    throw error;
  }
}

async function loadTileset(
  viewer: ViewerGlobeContext,
  source: TilesetSource,
  options: TilesetOptions,
): Promise<Tileset3D> {
  let url: string | URL;
  let requestScope: RequestScope | undefined;
  let attributions: Attribution[] = [];
  let name: string | undefined;
  if (typeof source === "string" || source instanceof URL) {
    url = source;
  } else {
    const { headers: given, ...rest } = options;
    if (given && !("url" in source)) {
      // A resolver's asset brings its own credential (CS-1626).
      const label =
        "ion" in source
          ? `ion asset ${source.ion}`
          : `${source.resolver} asset ${source.id}`;
      throw new Error(
        `Viewer.addTileset: ${label} brings its own credentials; headers can't be given with it`,
      );
    }
    const asset = await resolveReference(
      viewer.state.content,
      source,
      viewer.engine,
    );
    if (asset.kind !== undefined && asset.kind !== "3d-tiles") {
      throw new Error(
        `Viewer: the reference is ${asset.kind} content, not 3D Tiles`,
      );
    }
    // A URL reference's headers are the caller's for that URL's origin
    // only: a resolver that answered with a credential, with its own fetch
    // provider (whose transport would see them, CS-1564), or with another
    // origin, gets none of them (CS-1626).
    if (
      given &&
      "url" in source &&
      (asset.headers !== undefined ||
        asset.fetch !== undefined ||
        originOf(asset.url) === undefined ||
        originOf(asset.url) !== originOf(source.url))
    ) {
      throw new Error(
        "Viewer.addTileset: the reference resolved to another origin or brings its own credentials or fetch provider; headers can't be given with it",
      );
    }
    // The bridge's scope (CS-1626): the resolved root and its credential
    // (a URL reference's headers, if given), no hook before CS-1618;
    // released with the tileset.
    url = asset.url;
    requestScope = bridgeScope({
      url: asset.url,
      headers: asset.headers ?? given,
      ...(asset.fetch ? { fetch: asset.fetch } : {}),
    });
    attributions = asset.attributions;
    name = asset.name;
    options = rest;
  }
  const tileset = await viewer.engine.addTileset(viewer.world, url, {
    policy: viewer.policy,
    ...(requestScope ? { requestScope } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(attributions.length > 0 ? { attributions } : {}),
    ...options,
  });
  viewer.state.tilesets.add(tileset);
  return tileset;
}

/** `url`'s origin, if it parses as an absolute URL with one. */
function originOf(url: string | URL): string | undefined {
  try {
    const origin = new URL(url).origin;
    return origin === "null" ? undefined : origin;
  } catch {
    return undefined;
  }
}

/**
 * The Viewer's bridge's request scope for a resolved asset (CS-1626): its
 * root, keys as given, and its credential, with no hook until CS-1618 gives
 * the resolver's one to the bridge, and the asset's own fetch provider when
 * its resolver gave one (CS-1545 A). Released with the content it opens.
 */
function bridgeScope(asset: {
  readonly url: string;
  readonly headers?: Record<string, string> | undefined;
  readonly fetch?: FetchProvider | undefined;
}): RequestScope {
  return new RequestScope({
    root: asset.url,
    headers: asset.headers,
    ...(asset.fetch ? { provider: asset.fetch } : {}),
  });
}
