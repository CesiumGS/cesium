// Dyno's iTwin loader for examples (CS-1746): the host side of `ExampleITwin`
// (examples/types.ts). An example names an iModel and gets back its tileset
// in the example's viewer; the share key stays here (shareKeys.ts reads it
// when a load starts, so a key pasted since the example began counts), and
// never enters the example, a message or the signed export link's
// description. A failure rejects with an `ExampleITwinError`: a `reason` the
// example can branch on and a sentence it can show.

import {
  resolveITwinIModel,
  type Tileset3D,
} from "../../packages/core/src/index.ts";
import type { Viewer } from "../../packages/cesium/src/ui.ts";
import type {
  ExampleITwin,
  ExampleITwinError,
  ExampleITwinReason,
} from "../../examples/types.ts";

export interface ExampleITwinOptions {
  /** The viewer the iModel is added to. */
  readonly viewer: Pick<Viewer, "addTileset">;
  /** The share key in use now, or undefined (shareKeys.ts `itwinShareKey`). */
  readonly shareKey: () => string | undefined;
  /** Replaces the platform request (tests); the default is the real one. */
  readonly resolve?: typeof resolveITwinIModel;
}

/** The shortest text taken as a key to scrub: a shorter one would redact ordinary words. */
const SCRUB_MIN_LENGTH = 8;

function failure(
  reason: ExampleITwinReason,
  message: string,
  status?: number,
): ExampleITwinError {
  return Object.assign(new Error(message), {
    name: "ExampleITwinError",
    reason,
    ...(status !== undefined ? { status } : {}),
  });
}

/** The platform's status in `resolveITwinIModel`'s message, "(401)". */
function statusOf(error: unknown): number | undefined {
  const match = /request failed \((\d{3})\)/.exec(
    error instanceof Error ? error.message : String(error),
  );
  return match === null ? undefined : Number(match[1]);
}

/** A `FetchError` of this kind (core's io/fetchFailure.ts), by its record. */
function isFailure(error: unknown, kind: string): boolean {
  const failure =
    typeof error === "object" && error !== null
      ? (error as { failure?: { kind?: unknown } }).failure
      : undefined;
  return failure?.kind === kind;
}

/**
 * Names why a load failed, in a sentence with no key in it. `key` is the key
 * that was used, scrubbed from whatever the platform's text says.
 */
export function classifyITwinFailure(
  error: unknown,
  key: string | undefined,
): ExampleITwinError {
  if (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "ExampleITwinError"
  ) {
    return error as ExampleITwinError;
  }
  const status = statusOf(error);
  const text = error instanceof Error ? error.message : String(error);
  if (status === 401 || status === 403) {
    return failure(
      "refused",
      `The iTwin Platform refused the share key (HTTP ${status}).`,
      status,
    );
  }
  if (status === 404) {
    return failure(
      "not-found",
      "The iTwin Platform has no such iModel for this share key (HTTP 404).",
      status,
    );
  }
  if (
    error instanceof TypeError ||
    isFailure(error, "network") ||
    isFailure(error, "timeout")
  ) {
    return failure(
      "no-answer",
      "The iTwin Platform gave no readable answer: the network failed, or the browser blocked the request. A browser can't tell that from a refused or expired share key.",
    );
  }
  if (/no complete 3D Tiles export|every export .* invalid/.test(text)) {
    return failure(
      "no-export",
      "The iModel has no complete 3D Tiles export to show.",
    );
  }
  // Scrub the whole text, then cut it: a key longer than the cut would
  // otherwise never match, and part of it could show.
  let shown = text;
  if (key !== undefined && key.length >= SCRUB_MIN_LENGTH) {
    shown = shown.split(key).join("[redacted]");
  }
  shown = shown.slice(0, 160);
  return failure(
    "unavailable",
    `The iTwin Platform couldn't be reached or answered badly${status !== undefined ? ` (HTTP ${status})` : ""}: ${shown}`,
    status,
  );
}

/** The loader an example gets in `ExampleContext.itwin`. */
export function createExampleITwin(options: ExampleITwinOptions): ExampleITwin {
  const { viewer, shareKey, resolve = resolveITwinIModel } = options;
  const itwin: ExampleITwin = {
    async addIModel(
      iModelId: string,
      loadOptions: { maximumScreenSpaceError?: number } = {},
    ): Promise<Tileset3D> {
      const key = shareKey();
      if (key === undefined) {
        throw failure(
          "no-key",
          "There is no iTwin share key: paste one in the Viewer's Open content dialog (iTwin tab), or set VITE_ITWIN_SHARE_KEY in .env.local for the dev server.",
        );
      }
      try {
        const { url } = await resolve(iModelId, { shareKey: key });
        return await viewer.addTileset(url, loadOptions);
      } catch (error) {
        throw classifyITwinFailure(error, key);
      }
    },
  };
  return Object.freeze(itwin);
}
