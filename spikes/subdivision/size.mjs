// CS-577: what each route adds to a download. The TypeScript route's module
// (catmark.ts, what would ship) bundled and minified by esbuild, and
// OpenSubdiv's WebAssembly builds with their loaders, each raw, gzip
// (level 9) and brotli (quality 11). Sizes are deterministic, not timed.
//
//   node spikes/subdivision/size.mjs [OpenSubdiv build folder, default
//   $OPENSUBDIV_WASM_DIR or ~/.cache/cesium-spikes/opensubdiv/wasm]
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const named =
  process.argv[2] ??
  process.env.OPENSUBDIV_WASM_DIR ??
  join(homedir(), ".cache", "cesium-spikes", "opensubdiv", "wasm");
// The folder the person names, resolved; only the build's own file names
// are read inside it.
const osdDir = existsSync(named) ? realpathSync(named) : undefined;
if (osdDir && !statSync(osdDir).isDirectory()) {
  throw new Error(`${named} is not a folder`);
}
const FILES = ["opensubdiv.wasm", "opensubdiv.mjs"];
/** One of the build's files in a variant's folder, or undefined. */
function buildFile(variant, name) {
  if (!osdDir || !["o3", "oz"].includes(variant) || !FILES.includes(name)) {
    return undefined;
  }
  const path = join(osdDir, variant, basename(name));
  return existsSync(path) && dirname(dirname(path)) === osdDir
    ? readFileSync(path)
    : undefined;
}

const sizes = (bytes) => ({
  raw: bytes.length,
  gzip: gzipSync(bytes, { level: 9 }).length,
  brotli: brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).length,
});

const bundled = await build({
  entryPoints: [join(here, "catmark.ts")],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  write: false,
});
const out = {
  "TypeScript route (catmark.ts, esbuild --minify)": sizes(
    Buffer.from(bundled.outputFiles[0].contents),
  ),
};
for (const variant of ["o3", "oz"]) {
  const wasm = buildFile(variant, "opensubdiv.wasm");
  const loader = buildFile(variant, "opensubdiv.mjs");
  if (wasm && loader) {
    out[`OpenSubdiv ${variant} WebAssembly`] = sizes(wasm);
    out[`OpenSubdiv ${variant} loader`] = sizes(loader);
  }
}
console.log(JSON.stringify(out, null, 2));
