// Dyno's public ion samples, and which token asks first (CS-1713).
//
// A public sample is one ion serves to CesiumJS's evaluation token (the
// Sandcastle gallery's assets). Asking with the account's token first costs
// a second endpoint round trip when the account doesn't reach it (a 401 or a
// 404, then the retry): about two fifths of NYC buildings' time to first
// pixel in a production build (CS-1702). For the samples listed here the
// first request uses the evaluation token. The account's token is asked
// only when the evaluation token is turned away, so it is never sent where
// the evaluation token would do. The one rule (the owner, CS-1713): default
// content (the viewer page's defaults; the gallery's terrain, imagery, night
// lights and Moon map) and anything outside the list ask with the account's
// token first, and the evaluation token only after a 401 or 404
// (viewerHost.ts, ionContent.ts); only this list asks the evaluation token
// first.
//
// No browser, no engine: a test can feed it. No error or record here holds
// a token; ion's errors name the asset and the status only.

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

/** An error's message, or the value as text. */
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Public ion 3D Tiles assets (all from the Sandcastle gallery), as [id, name]. */
export const ION_ASSETS = [
  ["2275207", "Google Photorealistic 3D Tiles"],
  ["96188", "Cesium OSM Buildings"],
  ["75343", "New York City buildings"],
  ["40866", "Photogrammetry sample"],
  ["69380", "Photogrammetry (3D Tiles Compare)"],
  ["2464651", "BIM design model"],
  ["2887123", "Architectural design model"],
  ["2887129", "Architectural design site"],
  ["4665927", "Design model with edge visibility"],
  ["1670818", "Proposed building (Clipping Regions)"],
] as const;

/** Whether `asset` is one of Dyno's own public ion samples (`ION_ASSETS`). */
export function isPublicSample(asset: number | string): boolean {
  return ION_ASSETS.some(([id]) => id === String(asset));
}

export interface IonAssetAsk<T> {
  /** The ion asset's id. */
  readonly asset: number | string;
  /** The account's token now (the person's own, or the evaluation token when they have none). */
  readonly accountToken: string | undefined;
  /** CesiumJS's evaluation token, or none (`DEFAULT_ION_TOKEN`). */
  readonly evaluationToken: string | undefined;
  /** Why there is no evaluation token (`EVALUATION_TOKEN_MISSING`), said with a denial. */
  readonly evaluationMissing?: string | undefined;
  /** Asks ion with the account's token. */
  readonly withAccount: () => Promise<T>;
  /** Asks ion with the evaluation token. */
  readonly withEvaluation: () => Promise<T>;
}

/**
 * Asks ion for `asset`.
 *
 * - A public sample, with an evaluation token that isn't the account's:
 *   the evaluation token asks first, in one round trip. Only if ion turns it
 *   away does the account's token ask.
 * - Anything else: the account's token asks first, as before. If ion turns
 *   it away from a public asset (401, 404), the evaluation token retries;
 *   without one, the error says why.
 */
export async function askIon<T>(ask: IonAssetAsk<T>): Promise<T> {
  const { accountToken, evaluationToken, evaluationMissing } = ask;
  const separate =
    evaluationToken !== undefined && accountToken !== evaluationToken;
  if (separate && isPublicSample(ask.asset)) {
    try {
      return await ask.withEvaluation();
    } catch (error) {
      if (!isDenied(error) || accountToken === undefined) {
        throw error;
      }
      return ask.withAccount();
    }
  }
  try {
    return await ask.withAccount();
  } catch (error) {
    if (!isDenied(error) || accountToken === evaluationToken) {
      throw error;
    }
    if (!separate) {
      throw new Error(
        evaluationMissing
          ? `${messageOf(error)}; ${evaluationMissing}`
          : messageOf(error),
        { cause: error },
      );
    }
    return ask.withEvaluation();
  }
}
