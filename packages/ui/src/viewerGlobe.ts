// The Viewer's content: its globe and the tilesets added to it, from its
// content profile (viewerContent.ts).
import type { Viewer, GlobeKind, TilesetSource } from "./Viewer.ts";
import type {
  ImageryProvider,
  Globe,
  Attribution,
  TilesetOptions,
  Tileset3D,
} from "@cesium/core";
import type { ViewerState } from "./viewerState.ts";
import {
  contentFailedMessage,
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
 * A `"contentFailed"` warning for `role`, once per role: its role only,
 * never the reference, the URL or the error's text. Not while destroyed.
 */
export function contentFailed(
  viewer: Pick<ViewerGlobeContext, "events" | "state">,
  role: ContentRole,
): void {
  if (viewer.state.destroyed || viewer.state.contentFailed.has(role)) {
    return;
  }
  viewer.state.contentFailed.add(role);
  warn(
    viewer,
    { kind: "contentFailed", message: contentFailedMessage(role) },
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
      viewer.state.imageryLoading.catch(() => contentFailed(viewer, "imagery"));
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
    terrain = await resolving?.catch(() => {
      contentFailed(viewer, "terrain");
      return undefined;
    });
    if (viewer.state.destroyed) {
      return; // disposed mid-startup: nothing to add it to
    }
  }
  if (terrain) {
    try {
      next = await viewer.engine.addTerrain(viewer.world, terrain.url, {
        ...(terrain.headers ? { headers: terrain.headers } : {}),
        ...(terrain.name !== undefined ? { name: terrain.name } : {}),
        ...options,
      });
      attributions = terrain.attributions;
    } catch {
      if (viewer.state.destroyed) {
        return; // its world went while the layer loaded
      }
      contentFailed(viewer, "terrain");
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
 */
export async function addTileset(
  viewer: ViewerGlobeContext,
  source: TilesetSource,
  options: TilesetOptions = {},
): Promise<Tileset3D> {
  let url: string | URL;
  let headers: Record<string, string> | undefined;
  let attributions: Attribution[] = [];
  let name: string | undefined;
  if (typeof source === "string" || source instanceof URL) {
    url = source;
  } else {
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
    url = asset.url;
    headers = asset.headers;
    attributions = asset.attributions;
    name = asset.name;
  }
  const tileset = await viewer.engine.addTileset(viewer.world, url, {
    policy: viewer.policy,
    ...(headers ? { headers } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(attributions.length > 0 ? { attributions } : {}),
    ...options,
  });
  viewer.state.tilesets.add(tileset);
  return tileset;
}
