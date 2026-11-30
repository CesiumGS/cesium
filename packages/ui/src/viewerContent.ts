// The Viewer's default content, as a content profile (CS-269 round 2,
// docs/design/content-profiles.md): references by role and the resolvers
// they need. The ui package knows no provider: a Viewer with no `content`
// gets the offline profile, and ion is one line away
// (`content: ionProfile({ token })`, from `@cesium/next/ion`). Nothing here
// holds module state, so two Viewers on one page use two profiles.
import {
  UrlResolver,
  type AssetRef,
  type Attribution,
  type ContentEntry,
  type ContentProfile,
  type Engine,
  type ResolvedAsset,
} from "@cesium/core";

/**
 * The profile with nothing in it: the ellipsoid, the star map and the Moon
 * map this package ships, and no request for content. What a Viewer with
 * no `content` shows (CS-1547 A), with no warning.
 * @experimental
 */
export function offlineProfile(): ContentProfile {
  return OFFLINE;
}

const OFFLINE: ContentProfile = Object.freeze({
  id: "offline",
  resolvers: Object.freeze([]),
});

/** A profile's piece, as a warning names it. */
export type ContentRole = "terrain" | "imagery" | "nightLights" | "moonMap";

/** Each role in words, for a warning. */
const ROLE_WORDS: Readonly<Record<ContentRole, string>> = {
  terrain: "terrain",
  imagery: "imagery",
  nightLights: "night lights",
  moonMap: "Moon map",
};

/** A `"contentFailed"` warning's text: its role, never the reference, the URL or the error. */
export function contentFailedMessage(role: ContentRole): string {
  return `Viewer: the content profile's ${ROLE_WORDS[role]} didn't load, so the Viewer goes on without it.`;
}

/**
 * A resolved asset as today's loaders take it, until 3D Tiles and the globe
 * load through the seam (CS-554, CS-555): its URL, its credential's
 * `headers` record (updated in place, so renewals reach the loader), its
 * credits and its declared name.
 */
export interface LoaderAsset {
  readonly url: string;
  readonly kind?: string;
  readonly headers?: Record<string, string>;
  readonly attributions: Attribution[];
  readonly name?: string;
}

function loaderAsset(asset: ResolvedAsset): LoaderAsset {
  return {
    url: asset.url.href,
    ...(asset.kind !== undefined ? { kind: asset.kind } : {}),
    ...(asset.credentials ? { headers: asset.credentials.headers } : {}),
    attributions: asset.credits.map((c) => ({
      html: c.html,
      collapsible: c.collapsible === true,
    })),
    ...(asset.name !== undefined ? { name: asset.name } : {}),
  };
}

/**
 * `ref` resolved with `profile`'s resolvers first: through `engine`'s
 * resolvers when there is one (`SourceRuntime.resolve`), else, before the
 * engine exists, by the profile's and then plain URLs, as a new engine
 * would (it has no resolvers of its own yet).
 */
export async function resolveReference(
  profile: ContentProfile,
  ref: AssetRef,
  engine: Engine | undefined,
  signal?: AbortSignal,
): Promise<LoaderAsset> {
  const init = signal ? { signal } : {};
  if (engine) {
    return loaderAsset(
      await engine.sources.resolve(ref, {
        resolvers: profile.resolvers,
        ...init,
      }),
    );
  }
  const resolver =
    profile.resolvers.find((r) => r.accepts(ref)) ??
    (URL_RESOLVER.accepts(ref) ? URL_RESOLVER : undefined);
  if (!resolver) {
    throw new Error("open: no resolver accepts the reference.");
  }
  return loaderAsset(await resolver.resolve(ref, init));
}

const URL_RESOLVER = new UrlResolver();

/**
 * A piece of the profile that has no source kind yet (imagery, the night
 * lights, the Moon's map): its loader's result. A reference there has no
 * kind to load it until CS-555, so it fails as the piece does.
 */
export async function loadPiece(
  entry: ContentEntry,
  signal: AbortSignal,
): Promise<unknown> {
  if (typeof entry !== "function") {
    throw new Error(
      "Viewer: this piece has no source kind for a reference yet",
    );
  }
  return entry({ signal });
}

/** The profile's base imagery: its first layer (the globe takes one, until CS-555). */
export function imageryEntry(
  profile: ContentProfile,
): ContentEntry | undefined {
  return profile.globe?.imagery?.[0];
}
