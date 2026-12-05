// CS-1794's dev server: Vite with the repository's own config, plus the
// read-only routes the Lab page (spikes/tileDecode.html) needs from the
// spike's store (store.mjs), on a port of its own. Nothing in the shared
// Vite config changes.
//
//   node spikes/tile-decode/serve.mjs [--port 4103]
//
// Routes:
//   /tile-decode/manifest.json      the recorded inputs
//   /tile-decode/data/…             the inputs (MVT tiles, the GeoJSON file)
//   /tile-decode/build/reader.wasm  the reader (build.mjs)
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { spikeStore } from "./store.mjs";

const pkg = resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const at = process.argv.indexOf("--port");
const port = at > 0 ? Number(process.argv[at + 1]) : 4103;
const store = spikeStore();
const data = join(store, "data");

/** The inputs in the store: MVT tiles by address, then GeoJSON files. */
export function manifest(dir = data) {
  const tiles = existsSync(join(dir, "mvt"))
    ? readdirSync(join(dir, "mvt"))
        .map((file) => {
          const m = /^(\d+)-(\d+)-(\d+)\.mvt$/.exec(file);
          return m && { file, z: +m[1], x: +m[2], y: +m[3] };
        })
        .filter(Boolean)
        .sort((a, b) => a.z - b.z || a.x - b.x || a.y - b.y)
    : [];
  const geojson = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".geojson"))
        .sort()
    : [];
  return { mvt: tiles, geojson };
}

/**
 * The routes' files, read once when the server starts (about 50 MB): the
 * store's inputs by their manifest names, and the reader. A request names
 * one of these or gets a 404; it never reaches the file system.
 */
function allowlist() {
  const list = manifest();
  const files = new Map();
  for (const t of list.mvt) {
    files.set(
      `/tile-decode/data/mvt/${t.file}`,
      readFileSync(join(data, "mvt", t.file)),
    );
  }
  for (const file of list.geojson) {
    files.set(`/tile-decode/data/${file}`, readFileSync(join(data, file)));
  }
  const reader = join(store, "build", "reader.wasm");
  if (existsSync(reader)) {
    files.set("/tile-decode/build/reader.wasm", readFileSync(reader));
  }
  return { listed: JSON.stringify(list), files };
}

function routes() {
  const { listed, files } = allowlist();
  return {
    name: "tile-decode-routes",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url ?? "/", "http://localhost").pathname;
        if (!path.startsWith("/tile-decode/")) {
          next();
          return;
        }
        const send = (body, type) => {
          res.setHeader("Content-Type", type);
          res.setHeader("Cache-Control", "no-store");
          res.end(body);
        };
        if (path === "/tile-decode/manifest.json") {
          send(listed, "application/json");
          return;
        }
        const bytes = files.get(path);
        if (bytes) {
          send(
            bytes,
            path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream",
          );
          return;
        }
        res.statusCode = 404;
        res.end();
      });
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await createServer({
    root: pkg,
    configFile: join(pkg, "vite.config.ts"),
    server: { host: "127.0.0.1", port, strictPort: true, hmr: false, watch: null },
    plugins: [routes()],
  });
  await server.listen();
  console.log(`tile decode: http://127.0.0.1:${port}/spikes/tileDecode.html`);
}
