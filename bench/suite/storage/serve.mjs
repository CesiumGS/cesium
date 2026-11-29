// The dev server's view of the store (CS-734): Dyno's pages keep their URLs
// (`/bench-results/…`), and the server reads the union of legacy files and
// the store behind them. Read-only; the writes (triage, image reviews) stay
// in vite.config.ts and go through judgments.mjs.
//
//   <prefix>/index.json                 every run's record and summary name
//   <prefix>/<run file>                 a store run's record, summary, report
//   <prefix>/<run id>/<asset>           a store run's asset, from its blob
//   <prefix>/images/index.json          every image-check run
//   <prefix>/images/<run>.json          an image run, its reviews applied
//   <prefix>/images/<run id>/<asset>    an image run's asset
//   <prefix>/annotations.json           the legacy file's and the events'
//
// Anything else, and a legacy run's files, fall through to the static
// handler, as before.
import { createReadStream, readFileSync } from "node:fs";
import { isRunFile } from "../identity.mjs";
import { mediaType } from "./blobs.mjs";
import { readAnnotations, reviewState, withReviews } from "./judgments.mjs";
import { findRunAsset, findRunFile, runIdOfFile, unionFiles } from "./runs.mjs";
import { storeOf } from "./paths.mjs";

const TEXT_TYPES = {
  json: "application/json",
  html: "text/html; charset=utf-8",
  xml: "application/xml",
  md: "text/markdown; charset=utf-8",
};

/** The run index: record and summary names in the union, newest first. */
export function runIndex(results) {
  const runs = [...unionFiles(results).keys()].sort().reverse();
  const summaries = [
    ...unionFiles(results, { filter: (n) => n.endsWith(".summary.json") }).keys(),
  ];
  return { runs, summaries, store: storeOf(results) };
}

/** The image-check runs in the union, newest first. */
export const imageRunIndex = (results) => ({
  runs: [...unionFiles(results, { images: true, filter: isRunFile }).keys()]
    .sort()
    .reverse(),
});

/** An image run's record with every device's reviews applied, or undefined. */
export function imageRun(results, name) {
  const file = isRunFile(name)
    ? findRunFile(results, name, { images: true })
    : undefined;
  if (!file) {
    return undefined;
  }
  return withReviews(
    JSON.parse(readFileSync(file, "utf8")),
    name,
    reviewState(results),
  );
}

// Every response is data, never a page to run: its type is fixed by the
// server, and the browser is told not to guess another.
const send = (res, type, body) => {
  res.setHeader("Content-Type", type);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(body);
};

const stream = (res, path, type) => {
  res.setHeader("Content-Type", type);
  res.setHeader("X-Content-Type-Options", "nosniff");
  createReadStream(path).pipe(res);
};

/** Connect middleware for `prefix` (mount it before the static handler). */
export function storeMiddleware(prefix, results) {
  return (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    let path;
    try {
      path = decodeURIComponent(new URL(req.url ?? "", "http://x").pathname);
    } catch {
      next();
      return;
    }
    if (!path.startsWith(`${prefix}/`)) {
      next();
      return;
    }
    const parts = path.slice(prefix.length + 1).split("/");
    const images = parts[0] === "images";
    const rest = images ? parts.slice(1) : parts;
    try {
      if (!images && rest.length === 1 && rest[0] === "annotations.json") {
        send(res, TEXT_TYPES.json, JSON.stringify({ annotations: readAnnotations(results) }));
        return;
      }
      if (images && rest.length === 1 && isRunFile(rest[0])) {
        const run = imageRun(results, rest[0]);
        if (run) {
          send(res, TEXT_TYPES.json, JSON.stringify(run));
          return;
        }
      } else if (rest.length === 1 && runIdOfFile(rest[0])) {
        const file = findRunFile(results, rest[0], { images });
        if (file) {
          const ext = rest[0].split(".").pop();
          stream(res, file, TEXT_TYPES[ext] ?? "application/octet-stream");
          return;
        }
      } else if (rest.length === 2) {
        const asset = findRunAsset(results, rest[0], rest[1], { images });
        if (asset) {
          // From the name only (blobs.mjs, mediaType), never the record.
          stream(res, asset.path, mediaType(rest[1]));
          return;
        }
      }
    } catch {
      // Nothing about the failure goes to the page; the store is read again
      // on the next request.
      res.statusCode = 500;
      res.end("the results store couldn't be read");
      return;
    }
    next();
  };
}
