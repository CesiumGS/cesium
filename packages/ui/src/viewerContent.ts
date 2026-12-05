// The Viewer's default content, as a content profile (CS-269 round 2,
// docs/design/content-profiles.md): references by role and the resolvers
// they need. The ui package knows no provider: a Viewer with no `content`
// gets the offline profile, and ion is one line away
// (`content: ionProfile({ token })`, from `cesium/ion`). Nothing here
// holds module state, so two Viewers on one page use two profiles.
import {
  UrlResolver,
  type AssetRef,
  type Attribution,
  type ContentEntry,
  type ContentProfile,
  type Engine,
  type FetchProvider,
  type ResolvedAsset,
} from "@cesium/core";
import { failureOf } from "@cesium/core/internal";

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

/**
 * A profile's piece, as a warning names it.
 *
 * @experimental
 */
export type ContentRole =
  "terrain" | "imagery" | "nightLights" | "moonMap" | "tileset";

/** Each role in words, for a warning. */
const ROLE_WORDS: Readonly<Record<ContentRole, string>> = {
  terrain: "terrain",
  imagery: "imagery",
  nightLights: "night lights",
  moonMap: "Moon map",
  tileset: "tileset",
};

/**
 * Why a piece didn't load, in the four ways a host application can act on:
 * the content service refused the token (a 401 or 403), the asset isn't in
 * the token's account (a 404), the network couldn't reach it, or anything
 * else. Only ion's account lookup (the endpoint request) names the first
 * two; a later request's status reads `"other"`. `"unreachable"` also
 * covers a refusal the browser hides behind CORS, which reaches the page as
 * a network failure.
 *
 * @experimental
 */
export type ContentFailureReason =
  "refused" | "notInAccount" | "unreachable" | "other";

/**
 * The reason a piece failed, from the status or the kind of failure the
 * request path saw (`FetchError.failure`, CS-1626), never from text in a
 * response. A status from any request but the account lookup, a failure with
 * no status, or one the request path didn't make, is `"other"`.
 */
export function contentFailureReason(error: unknown): ContentFailureReason {
  const failure = failureOf(error);
  switch (failure?.kind) {
    case "http":
      // Only the account lookup says whose fault a status is; a later
      // request's 401 or 404 (a layer.json, Bing's key, a tile map) can't.
      if (failure.source !== "endpoint") {
        return "other";
      }
      return failure.status === 401 || failure.status === 403
        ? "refused"
        : failure.status === 404
          ? "notInAccount"
          : "other";
    case "network":
    case "timeout":
      return "unreachable";
    default:
      return "other";
  }
}

/** What to do about each reason, for the notice's expanded text. */
const REASON_TEXT: Readonly<
  Record<Exclude<ContentFailureReason, "other">, (piece: string) => string>
> = {
  refused: (piece) =>
    `The content service refused the access token for the ${piece}. Check the token.`,
  notInAccount: (piece) =>
    `The access token's account doesn't have the ${piece}. Add the asset to the account, or use a token whose account has it.`,
  unreachable: (piece) =>
    `The ${piece} couldn't be reached over the network. Try again.`,
};

/**
 * A `"contentFailed"` warning's text: the role, why in a few words and what
 * to do, never the reference, the URL, an asset ID, the token or the
 * error's text. The Viewer goes on without the piece.
 */
export function contentFailedMessage(
  role: ContentRole,
  reason: ContentFailureReason = "other",
): string {
  const piece = ROLE_WORDS[role];
  if (reason === "other") {
    // A tileset is one the application added by reference, not a piece of the profile.
    return role === "tileset"
      ? "Viewer: a tileset didn't load, so the Viewer goes on without it."
      : `Viewer: the content profile's ${piece} didn't load, so the Viewer goes on without it.`;
  }
  return `Viewer: ${REASON_TEXT[reason](piece)} The Viewer goes on without it.`;
}

/**
 * A resolved asset as today's loaders take it, until 3D Tiles and the globe
 * load through the seam (CS-554, CS-555): its URL, its credential's
 * `headers` record (updated in place, so renewals reach the loader), its
 * credits and its declared name, and the fetch provider its content uses
 * when its resolver gave one (`ResolvedAsset.fetch`, CS-1545 A).
 */
export interface LoaderAsset {
  readonly url: string;
  readonly kind?: string;
  readonly headers?: Record<string, string>;
  readonly fetch?: FetchProvider;
  readonly attributions: Attribution[];
  readonly name?: string;
}

function loaderAsset(asset: ResolvedAsset): LoaderAsset {
  return {
    url: asset.url.href,
    ...(asset.kind !== undefined ? { kind: asset.kind } : {}),
    ...(asset.credentials ? { headers: asset.credentials.headers } : {}),
    ...(asset.fetch ? { fetch: asset.fetch } : {}),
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
