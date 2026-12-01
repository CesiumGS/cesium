// Dyno's ion content profile with the evaluation-token fallback (CS-1703).
//
// The Viewer's default content (terrain, imagery, night lights, the Moon's
// map: `ContentRole` in packages/ui/src/viewerContent.ts) is public ion
// assets. A person's own token may belong to an account that can't reach
// them: ion answers 401 or 404. As the viewer page does (viewerHost.ts,
// CS-1701), each piece then retries with CesiumJS's evaluation token.
//
// The profile's pieces are loaders (a piece has no source kind yet, except
// terrain's reference, which a loader can stand in for), so the retry lives
// here, in Dyno, and the Viewer's content profile stays as it is: the
// profile design is CS-269's. The tokens stay in closures. No error or
// record here holds one: ion's errors name the asset and the status only.

import type {
  ContentEntry,
  ContentLoader,
  ContentProfile,
} from "../../packages/core/src/index.ts";
import { ionProfile, ionResolver } from "../../packages/ion/src/index.ts";

/** The roles of a profile's pieces, as the Viewer names them in a warning. */
export type ContentRole = "terrain" | "imagery" | "nightLights" | "moonMap";

/** Whose token loaded a piece. */
export type ContentTokenUse = "account" | "evaluation";

export interface DynoIonProfileOptions {
  /** The person's own token (pasted, or .env.local in development). */
  readonly token?: string;
  /**
   * CesiumJS's evaluation token, for a piece the account's token gets a 401
   * or 404 for. Absent or the same as `token`: no retry.
   */
  readonly evaluationToken?: string;
  /**
   * Why there is no evaluation token (`EVALUATION_TOKEN_MISSING`): said in
   * the error of a piece the account's token can't load, which ion's own
   * wouldn't explain.
   */
  readonly evaluationMissing?: string;
  /** Called when a piece loads, with whose token loaded it (for tests and checks). */
  readonly onLoaded?: (role: ContentRole, use: ContentTokenUse) => void;
}

/**
 * Whether `error` is ion turning a token away from a public asset (401) or
 * not finding it for the account (404): what the evaluation token may fix.
 */
export function isDenied(error: unknown): boolean {
  return (
    error instanceof Error &&
    /ion asset \d+: endpoint request failed \((401|404)\)/.test(error.message)
  );
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * The Viewer's default content from ion with `options.token`, each piece
 * retried with the evaluation token when the account's is turned away.
 * With no retry possible (no own token, or the own token is the evaluation
 * one) it is `ionProfile({ token })` itself.
 */
export function dynoIonProfile(
  options: DynoIonProfileOptions = {},
): ContentProfile {
  const { token, evaluationToken, evaluationMissing, onLoaded } = options;
  const primary = ionProfile(token ? { token } : {});
  if (!token || token === evaluationToken) {
    return primary;
  }
  const evaluation =
    evaluationToken !== undefined
      ? ionProfile({ token: evaluationToken })
      : undefined;

  /** `account` first; on a denial, `retry` (or the error, with why there's no retry). */
  async function withFallback<T>(
    role: ContentRole,
    account: () => Promise<T>,
    retry: (() => Promise<T>) | undefined,
  ): Promise<T> {
    try {
      const value = await account();
      onLoaded?.(role, "account");
      return value;
    } catch (error) {
      if (!isDenied(error)) {
        throw error;
      }
      if (!retry) {
        throw new Error(
          evaluationMissing
            ? `${messageOf(error)}; ${evaluationMissing}`
            : messageOf(error),
          { cause: error },
        );
      }
      const value = await retry();
      onLoaded?.(role, "evaluation");
      return value;
    }
  }

  const loader = (
    role: ContentRole,
    entry: ContentEntry | undefined,
    fallback: ContentEntry | undefined,
  ): ContentLoader | undefined => {
    if (typeof entry !== "function") {
      return undefined;
    }
    return (init) =>
      withFallback(
        role,
        () => entry(init),
        typeof fallback === "function" ? () => fallback(init) : undefined,
      );
  };

  const terrain: ContentLoader = ({ signal }) =>
    withFallback(
      "terrain",
      () => resolveTerrain(token, signal),
      evaluationToken !== undefined
        ? () => resolveTerrain(evaluationToken, signal)
        : undefined,
    );

  const imagery = loader(
    "imagery",
    primary.globe?.imagery?.[0],
    evaluation?.globe?.imagery?.[0],
  );
  const nightLights = loader(
    "nightLights",
    primary.nightLights,
    evaluation?.nightLights,
  );
  const moonMap = loader("moonMap", primary.moonMap, evaluation?.moonMap);

  return Object.freeze({
    ...primary,
    globe: Object.freeze({
      terrain,
      ...(imagery ? { imagery: Object.freeze([imagery]) } : {}),
    }),
    ...(nightLights ? { nightLights } : {}),
    ...(moonMap ? { moonMap } : {}),
  });
}

/** Cesium World Terrain, resolved with `token`, as the loader asset the Viewer takes. */
async function resolveTerrain(token: string, signal: AbortSignal) {
  const asset = await ionResolver({ token }).resolve({ ion: 1 }, { signal });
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
