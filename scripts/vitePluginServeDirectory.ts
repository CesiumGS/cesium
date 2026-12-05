// The dev server's static handler for a local directory, behind
// `serveDirectory` in vite.config.ts: the 1.x build, Dyno's results folder,
// the frames data and the like are served from where they live, never copied
// into the package. It sits in a module of its own so a test can run the
// handler itself (CS-1571).
import { createReadStream, existsSync, realpathSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  extname,
  join,
  normalize,
  resolve as resolvePath,
  sep,
} from "node:path";

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".tif": "image/tiff",
};

type Next = () => void;

/**
 * The static handler's Connect middleware for a directory (a path, or a
 * function asked per request): a path inside it that `exclude` refuses
 * (given as an absolute path) is a 404, as is a URL that doesn't decode.
 * What isn't a file inside the directory goes to `next`.
 */
export function directoryMiddleware(
  root: string | (() => string | undefined),
  { exclude }: { exclude?: (path: string) => boolean } = {},
) {
  return (
    req: Pick<IncomingMessage, "url">,
    res: ServerResponse,
    next: Next,
  ) => {
    // A function is asked per request: a store keyed by its inputs (SMLib's
    // build) moves when they change, without restarting the server.
    const folder = typeof root === "string" ? root : root();
    if (!folder) {
      res.statusCode = 404;
      res.end();
      return;
    }
    // Absolute, without a trailing separator, so `base + sep` is the prefix of
    // everything inside it and of nothing beside it (`/a/frames-old`).
    const base = resolvePath(folder);
    let decoded: string;
    try {
      decoded = decodeURIComponent((req.url ?? "/").split("?")[0]!);
    } catch {
      res.statusCode = 404;
      res.end();
      return;
    }
    const path = normalize(join(base, decoded));
    if (exclude && path.startsWith(base + sep) && exclude(path)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    if (
      !(path === base || path.startsWith(base + sep)) ||
      !existsSync(path) ||
      statSync(path).isDirectory()
    ) {
      next();
      return;
    }
    // The file's real path, as the file system spells it (`.native`: plain
    // realpathSync doesn't canonicalize case). The exclusion runs on it too,
    // since APFS folds Unicode case that toLowerCase doesn't (`\u017Ftore/`
    // opens `store/`) and a symlink can point into the store (CS-1571).
    const real = realpathSync.native(path);
    if (exclude && exclude(real)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader(
      "Content-Type",
      contentTypes[extname(path)] ?? "application/octet-stream",
    );
    // The size, so a page can show a fetch's progress against its total
    // (the frames explorer's R9 bars), as a static host would.
    res.setHeader("Content-Length", statSync(path).size);
    createReadStream(real).pipe(res);
  };
}
