// CS-1836's dev server: Vite with the repository's own config, plus the
// read-only routes the Lab page (spikes/imageDecode.html) needs from the
// spike's store (store.mjs), on a port of its own. Nothing in the shared Vite
// config changes.
//
//   node spikes/image-decode/serve.mjs [--port 5241]
//
// Routes:
//   /image-decode/manifest.json          the recorded sets and the modules
//   /image-decode/data/<set>/<file>      the images
//   /image-decode/build/<module>.wasm    the decoders (build.mjs)
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { spikeStore } from "./store.mjs";

const pkg = resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const at = process.argv.indexOf("--port");
const port = at > 0 ? Number(process.argv[at + 1]) : 5241;
const store = spikeStore();
const data = join(store, "data");

/** The sets in the order the page measures them, and their sources. */
export const SETS = [
  "imagery-jpeg",
  "imagery-webp",
  "terrain-png",
  "terrain-webp",
  "texture-jpeg",
  "texture-webp",
  "texture-png",
  "texture-webp-lossless",
];
const MODULES = ["decoder", "decoder-simd"];
const IMAGE = /^[\w.-]+\.(png|jpe?g|webp)$/i;

/** The images in the store, by set, and the modules built. */
export function manifest(dir = data, build = join(store, "build")) {
  const sets = {};
  for (const set of SETS) {
    const folder = join(dir, set);
    sets[set] = existsSync(folder)
      ? readdirSync(folder)
          .filter((f) => IMAGE.test(f))
          .sort()
      : [];
  }
  const modules = MODULES.filter((m) => existsSync(join(build, `${m}.wasm`)));
  const sources = existsSync(join(dir, "sources.json"))
    ? JSON.parse(readFileSync(join(dir, "sources.json"), "utf8"))
    : {};
  return { sets, modules, sources };
}

/**
 * The routes' files, read once when the server starts (about 30 MB): the
 * store's images by their manifest names, and the modules. A request names
 * one of these or gets a 404; it never reaches the file system.
 */
function allowlist() {
  const list = manifest();
  const files = new Map();
  for (const [set, names] of Object.entries(list.sets)) {
    for (const file of names) {
      files.set(
        `/image-decode/data/${set}/${file}`,
        readFileSync(join(data, set, file)),
      );
    }
  }
  for (const m of list.modules) {
    files.set(
      `/image-decode/build/${m}.wasm`,
      readFileSync(join(store, "build", `${m}.wasm`)),
    );
  }
  return { listed: JSON.stringify(list), files };
}

function routes() {
  const { listed, files } = allowlist();
  return {
    name: "image-decode-routes",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url ?? "/", "http://localhost").pathname;
        if (!path.startsWith("/image-decode/")) {
          next();
          return;
        }
        const send = (body, type) => {
          res.setHeader("Content-Type", type);
          res.setHeader("Cache-Control", "no-store");
          res.end(body);
        };
        if (path === "/image-decode/manifest.json") {
          send(listed, "application/json");
          return;
        }
        const bytes = files.get(path);
        if (bytes) {
          send(
            bytes,
            path.endsWith(".wasm")
              ? "application/wasm"
              : "application/octet-stream",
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
    server: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      hmr: false,
      watch: null,
    },
    plugins: [routes()],
  });
  await server.listen();
  console.log(`image decode: http://127.0.0.1:${port}/spikes/imageDecode.html`);
}
