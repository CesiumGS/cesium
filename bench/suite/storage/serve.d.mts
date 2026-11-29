// Types for storage/serve.mjs (the dev server).
import type { IncomingMessage, ServerResponse } from "node:http";
export function runIndex(results: string): {
  runs: string[];
  summaries: string[];
  store: string;
};
export function imageRunIndex(results: string): { runs: string[] };
export function imageRun(results: string, name: string): unknown;
export function storeMiddleware(
  prefix: string,
  results: string,
): (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
