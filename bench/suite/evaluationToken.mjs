// CesiumJS's public evaluation token, for Dyno (CS-1701).
//
// Dyno falls back to it for the public ion assets a person's own token
// doesn't reach (viewerHost.ts, ionToken.ts). It is read from the pinned
// 1.x's own `Core/Ion.js`, so it stays current with the token workflow that
// updates it there, rather than copied into this repository.
//
// It reaches the page as a virtual module, `virtual:dyno-evaluation-token`,
// made by `evaluationToken()` below. Importing the file with `?raw` instead
// (what ionToken.ts did) breaks without warning: Vite's dependency optimizer
// may pre-bundle a package import with a query as a JavaScript module, and
// then the source has no `defaultAccessToken` to find. A virtual module is
// no package import, so the optimizer never sees it, and it works the same
// in the dev server, a build and Vitest.
//
// The token is public, but it never goes in a log or an error message
// here: a failure says what was wrong with the file, never what it held.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pinned1x } from "./pinned1x.mjs";

/** The id Dyno's code imports. */
export const EVALUATION_TOKEN_MODULE = "virtual:dyno-evaluation-token";

/** What a JWT-shaped ion token starts with (a header, base64url-encoded). */
const SHAPE = /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/;

/**
 * The evaluation token in `source`, the text of 1.x's `Core/Ion.js`, or
 * the reason there is none. The reason never includes the token.
 *
 * @param {string} source
 * @returns {{ token: string } | { error: string }}
 */
export function evaluationTokenIn(source) {
  const token = /defaultAccessToken =\s*"([^"]+)"/.exec(source)?.[1];
  if (token === undefined) {
    return {
      error: "Core/Ion.js has no `defaultAccessToken = \"…\"` assignment",
    };
  }
  if (!SHAPE.test(token)) {
    return { error: "Core/Ion.js's defaultAccessToken isn't a JWT" };
  }
  return { token };
}

/**
 * The evaluation token of the pinned 1.x (or of the engine package at
 * `engineDirectory`), or why it can't be read.
 *
 * @param {string} [engineDirectory] the `Source/` folder of @cesium/engine
 * @returns {{ token: string } | { error: string }}
 */
export function readEvaluationToken(engineDirectory) {
  try {
    const dir = engineDirectory ?? pinned1x().engine.dir;
    return evaluationTokenIn(readFileSync(join(dir, "Core", "Ion.js"), "utf8"));
  } catch (error) {
    return {
      error: `the pinned 1.x's Core/Ion.js can't be read (${
        error instanceof Error ? error.message.split("\n")[0] : "unknown error"
      })`,
    };
  }
}

/**
 * The virtual module `virtual:dyno-evaluation-token`:
 * `EVALUATION_TOKEN` (the token, or `undefined`) and
 * `EVALUATION_TOKEN_ERROR` (why there is none, or `undefined`). The dev
 * server warns once at start when there is none.
 *
 * @param {string} [engineDirectory]
 * @returns {import("vite").Plugin}
 */
export function evaluationToken(engineDirectory) {
  const resolved = `\0${EVALUATION_TOKEN_MODULE}`;
  return {
    name: "dyno-evaluation-token",
    resolveId: (id) => (id === EVALUATION_TOKEN_MODULE ? resolved : undefined),
    load(id) {
      if (id !== resolved) {
        return undefined;
      }
      const found = readEvaluationToken(engineDirectory);
      if ("error" in found) {
        this.warn(
          `No evaluation token: ${found.error}. Public ion assets outside the account won't load.`,
        );
      }
      return [
        `export const EVALUATION_TOKEN = ${JSON.stringify("token" in found ? found.token : undefined)};`,
        `export const EVALUATION_TOKEN_ERROR = ${JSON.stringify("error" in found ? found.error : undefined)};`,
      ].join("\n");
    },
  };
}
