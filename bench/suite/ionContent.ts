// Dyno's ion content profile with the evaluation-token fallback (CS-1703).
//
// The Viewer's default content (terrain, imagery, night lights, the Moon's
// map: `ContentRole` in packages/ui/src/viewerContent.ts) is public ion
// assets. A person's own token may belong to an account that can't reach
// them: ion answers 401 or 404. Each piece asks with the account's token
// first, as the viewer page's defaults do, and with CesiumJS's evaluation
// token only if ion turns that away (CS-1703). One rule (the owner,
// CS-1713): default content asks the account's token first; only the public
// sample list (`ION_ASSETS`, ionPublic.ts) asks the evaluation token first.
//
// The profile's pieces are loaders (a piece has no source kind yet, except
// terrain's reference, which a loader can stand in for), so the retry lives
// here, in Dyno, and the Viewer's content profile stays as it is: the
// profile design is CS-269's. The tokens stay in closures. No error or
// record here holds one: ion's errors name the asset and the status only.

import {
  defineResolver,
  type AssetRef,
  type ContentEntry,
  type ContentLoader,
  type ContentProfile,
} from "../../packages/core/src/index.ts";
import { ionProfile, ionResolver } from "../../packages/ion/src/index.ts";
import { askIon, isDenied, isPublicSample, messageOf } from "./ionPublic.ts";

export { isDenied };

/** The roles of a profile's pieces, as the Viewer names them in a warning. */
export type ContentRole = "terrain" | "imagery" | "nightLights" | "moonMap";

/** Whose token loaded a piece. */
export type ContentTokenUse = "account" | "evaluation";

export interface DynoIonProfileOptions {
  /** The person's own token (pasted, or .env.local in development). */
  readonly token?: string;
  /**
   * CesiumJS's evaluation token, which a piece asks with only after the
   * account's token gets a 401 or 404 (public samples ask it first). Absent
   * or the same as `token`: no second ask.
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
 * The Viewer's default content from ion, each piece a public asset: with
 * `options.token` (the account's) first, and with the evaluation token only
 * when ion answers 401 or 404 (CS-1703, CS-1713). With no evaluation token a
 * denial says why there is no retry. With no retry possible (no own token,
 * or the own token is the evaluation one) it is `ionProfile({ token })`
 * itself. Public samples (`{ ion: N }` for an `ION_ASSETS` id) are the one
 * exception: they ask the evaluation token first.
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

  /** One way to load a piece, and whose token it uses. */
  interface Step<T> {
    readonly use: ContentTokenUse;
    readonly run: () => Promise<T>;
  }

  /** `first`; on a denial, `retry` (or the error, with why there's no retry). */
  async function withFallback<T>(
    role: ContentRole,
    first: Step<T>,
    retry: Step<T> | undefined,
  ): Promise<T> {
    try {
      const value = await first.run();
      onLoaded?.(role, first.use);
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
      const value = await retry.run();
      onLoaded?.(role, retry.use);
      return value;
    }
  }

  /** The account's step first, then the evaluation one, which retries a denial. */
  function steps<T>(
    account: () => Promise<T>,
    evaluate: (() => Promise<T>) | undefined,
  ): [Step<T>, Step<T> | undefined] {
    const accountStep: Step<T> = { use: "account", run: account };
    return [
      accountStep,
      evaluate ? { use: "evaluation", run: evaluate } : undefined,
    ];
  }

  const loader = (
    role: ContentRole,
    entry: ContentEntry | undefined,
    other: ContentEntry | undefined,
  ): ContentLoader | undefined => {
    if (typeof entry !== "function") {
      return undefined;
    }
    return (init) =>
      withFallback(
        role,
        ...steps(
          () => entry(init),
          typeof other === "function" ? () => other(init) : undefined,
        ),
      );
  };

  const terrain: ContentLoader = ({ signal }) =>
    withFallback(
      "terrain",
      ...steps(
        () => resolveTerrain(token, signal),
        evaluationToken !== undefined
          ? () => resolveTerrain(evaluationToken, signal)
          : undefined,
      ),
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

  // `{ ion: N }` for one of Dyno's public samples (`ION_ASSETS`), as an
  // example loads it (`viewer.addTileset({ ion: 96188 })`), asks with the
  // evaluation token first. It sits ahead of `primary.resolvers`, which ask
  // with the account's token alone; any other reference (the four default
  // pieces' ids 1, 2, 3812 and 2684829 among them, none in `ION_ASSETS`)
  // falls through.
  const publicSamples =
    evaluationToken !== undefined
      ? publicSampleResolver(token, evaluationToken, evaluationMissing)
      : undefined;

  return Object.freeze({
    ...primary,
    ...(publicSamples
      ? { resolvers: Object.freeze([publicSamples, ...primary.resolvers]) }
      : {}),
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

/**
 * A resolver for `{ ion: N }` where N is a public sample: it asks through
 * `askIon` (the evaluation token first, the account's after a 401 or 404).
 * The two tokens live in two ion resolvers' closures, named by `{ resolver,
 * id }` references; nothing here holds one in a property.
 */
function publicSampleResolver(
  token: string,
  evaluationToken: string,
  evaluationMissing: string | undefined,
) {
  const account = ionResolver({ id: "dyno-ion-account", token });
  const evaluation = ionResolver({
    id: "dyno-ion-evaluation",
    token: evaluationToken,
  });
  const named = (id: string, asset: number): AssetRef => ({
    resolver: id,
    id: String(asset),
  });
  return defineResolver({
    id: "dyno-ion-public",
    accepts: (ref) =>
      "ion" in ref && ref.server === undefined && isPublicSample(ref.ion),
    resolve: (ref, init) => {
      const asset = (ref as { readonly ion: number }).ion;
      return askIon({
        asset,
        accountToken: token,
        evaluationToken,
        ...(evaluationMissing !== undefined ? { evaluationMissing } : {}),
        withAccount: () =>
          account.resolve(named("dyno-ion-account", asset), init),
        withEvaluation: () =>
          evaluation.resolve(named("dyno-ion-evaluation", asset), init),
      });
    },
  });
}
