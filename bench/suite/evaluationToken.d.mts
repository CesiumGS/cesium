import type { Plugin } from "vite";

/** The id Dyno's code imports. */
export const EVALUATION_TOKEN_MODULE: "virtual:dyno-evaluation-token";

/** The token, or why there is none (never what the file held). */
export type EvaluationTokenResult = { token: string } | { error: string };

/** The evaluation token in the text of 1.x's `Core/Ion.js`. */
export function evaluationTokenIn(source: string): EvaluationTokenResult;

/** The evaluation token of the pinned 1.x (or of `engineDirectory`). */
export function readEvaluationToken(
  engineDirectory?: string,
): EvaluationTokenResult;

/** The virtual module `virtual:dyno-evaluation-token`. */
export function evaluationToken(engineDirectory?: string): Plugin;
