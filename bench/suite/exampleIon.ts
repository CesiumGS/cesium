// Dyno's ion loader for examples (CS-1750): the host side of `ExampleIon`
// (examples/types.ts). An example names an asset and gets back what loads it;
// the tokens stay in this module's closures. One rule, as the default content's
// (CS-1703, CS-1713): the account's token asks first, and CesiumJS's
// evaluation token only after ion answers 401 or 404. The retry is
// `askIon`'s (ionPublic.ts), the same one the profile and the Viewer page
// use. A load that fails for good is reported to `onFailed` (the host warns
// through the Viewer) and rejects, so the example can say what it can't show.
//
// No error or record here holds a token: ion's errors name the asset and the
// status only. `exampleIonContext` is everything ion-related a host puts in
// `ExampleContext`: the loader, whether there is a token of the person's
// own, and a scrub for messages. None of it holds or returns a token.

import { BingImagery, resolveIonAsset } from "../../packages/ion/src/index.ts";
import type { ExampleContext, ExampleIon } from "../../examples/types.ts";
import type { ContentRole } from "./ionContent.ts";
import { askIon } from "./ionPublic.ts";

/** The roles an example's ion loads are warned as. */
export type ExampleIonRole = Extract<ContentRole, "terrain" | "imagery">;

export interface ExampleIonOptions {
  /** The person's own token (pasted, or .env.local in development). */
  readonly token?: string;
  /**
   * CesiumJS's evaluation token, asked only after the account's token gets a
   * 401 or 404. Absent or the same as `token`: no second ask.
   */
  readonly evaluationToken?: string;
  /** Why there is no evaluation token, said with a denial that has no retry. */
  readonly evaluationMissing?: string;
  /** A load failed for good: the host warns through the Viewer. */
  readonly onFailed: (role: ExampleIonRole, error: unknown) => void;
  /** A load succeeded, with whose token (for tests and checks). */
  readonly onLoaded?: (
    role: ExampleIonRole,
    use: "account" | "evaluation",
  ) => void;
}

/** The loader an example gets in `ExampleContext.ion`. */
export function createExampleIon(options: ExampleIonOptions): ExampleIon {
  const { token, evaluationToken, evaluationMissing, onFailed, onLoaded } =
    options;
  // With no token of its own the account's step is ion's default, as the
  // profile's is; the evaluation token is the retry of an own token only.
  const retryWith = token ? evaluationToken : undefined;

  async function load<T>(
    role: ExampleIonRole,
    asset: number,
    ask: (accessToken: string | undefined) => Promise<T>,
  ): Promise<T> {
    try {
      return await askIon({
        asset,
        accountToken: token,
        evaluationToken: retryWith,
        ...(evaluationMissing !== undefined ? { evaluationMissing } : {}),
        withAccount: async () => {
          const value = await ask(token);
          onLoaded?.(role, "account");
          return value;
        },
        withEvaluation: async () => {
          const value = await ask(retryWith);
          onLoaded?.(role, "evaluation");
          return value;
        },
      });
    } catch (error) {
      onFailed(role, error);
      throw error;
    }
  }

  const accessTokenOf = (accessToken: string | undefined) =>
    accessToken !== undefined ? { accessToken } : {};

  const ion: ExampleIon = {
    terrain: (asset) =>
      load("terrain", asset, (accessToken) =>
        resolveIonAsset(asset, accessTokenOf(accessToken)),
      ),
    imagery: (asset) =>
      load("imagery", asset, (accessToken) =>
        BingImagery.fromIon(asset, accessTokenOf(accessToken)),
      ),
  };
  return Object.freeze(ion);
}

/** What a host puts in `ExampleContext` for ion: no token in any of it. */
export type ExampleIonContext = Readonly<
  Pick<ExampleContext, "ion" | "hasIonToken" | "scrubIonText">
>;

/** The shortest text taken as a token to scrub: a shorter one would redact ordinary words. */
const SCRUB_MIN_LENGTH = 8;

/**
 * `ExampleContext`'s ion fields, as Dyno's hosts fill them (Examples.tsx,
 * exampleDriver.ts): the loader, whether the person has a token of their
 * own, and a scrub that removes both tokens from a message. The tokens stay
 * in the closures here.
 */
export function exampleIonContext(
  options: ExampleIonOptions,
): ExampleIonContext {
  const secrets = [options.token, options.evaluationToken].filter(
    (s): s is string => s !== undefined && s.length >= SCRUB_MIN_LENGTH,
  );
  const scrubIonText = (message: string): string => {
    let text = String(message);
    for (const secret of secrets) {
      text = text.split(secret).join("[redacted]");
    }
    return text;
  };
  return Object.freeze({
    ion: createExampleIon(options),
    hasIonToken: options.token !== undefined && options.token.length > 0,
    scrubIonText,
  });
}
