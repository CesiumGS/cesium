// CS-1794: the three ways on the recorded inputs, compared, in Node; no
// timing (that is the Lab page's, through Dyno). Prints a summary as JSON.
//
//   node spikes/tile-decode/check.mjs
//
// The TypeScript modules load through Vite's SSR loader with the
// repository's own config, since 2.0's parse imports what only Vite
// resolves (its decoders' `?url` modules). Needs the store (store.mjs): the
// inputs (fetch.mjs) and the reader (build.mjs).
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { spikeStore } from "./store.mjs";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const vite = await createServer({
  root,
  configFile: join(root, "vite.config.ts"),
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
  logLevel: "error",
});
const load = (file) => vite.ssrLoadModule(`/spikes/tile-decode/${file}`);
const { Reader, MODE_POINTS } = await load("decoded.ts");
const { decodeGeojson, decodeMvt } = await load("tsDecoder.ts");
const { fromAsset, parseGlb } = await load("roundTrip.ts");
const { compareTiles } = await load("compare.ts");

const store = spikeStore();
const reader = await Reader.load(readFileSync(join(store, "build", "reader.wasm")));

/** @type {Array<{ name: string, bytes: Uint8Array, at?: { z: number, x: number, y: number } }>} */
const inputs = [];
for (const file of readdirSync(join(store, "data", "mvt")).sort()) {
  const m = /^(\d+)-(\d+)-(\d+)\.mvt$/.exec(file);
  if (m) {
    inputs.push({
      name: file,
      bytes: readFileSync(join(store, "data", "mvt", file)),
      at: { z: Number(m[1]), x: Number(m[2]), y: Number(m[3]) },
    });
  }
}
for (const file of readdirSync(join(store, "data")).sort()) {
  if (file.endsWith(".geojson")) {
    inputs.push({ name: file, bytes: readFileSync(join(store, "data", file)) });
  }
}

function counts(tile) {
  let vertices = 0;
  let indices = 0;
  let features = 0;
  for (const p of tile.primitives) {
    vertices += p.positions.length / 3;
    indices += p.indices.length;
  }
  for (const l of tile.layers) {
    features += l.featureCount;
  }
  return { layers: tile.layers.length, features, vertices, indices };
}

const summary = [];
const fold = (c) => ({
  same: c.same,
  differenceCount: c.differenceCount,
  differences: c.differences,
  retriangulated: c.retriangulated,
  triangleCountDifference: c.triangleCountDifference,
  areaDifference: c.areaDifference,
  featuresWithAreaDifference: c.featuresWithAreaDifference,
  missing: c.missing,
});
for (const input of inputs) {
  const handle = reader.decode(input.bytes, input.at);
  const glb = reader.glb(handle);
  // Read in place after packing: packing allocates, and a grown memory
  // detaches views taken before it.
  const inPlace = reader.view(handle);
  const asset = await parseGlb(glb);
  const ts = input.at ? decodeMvt(input.bytes, input.at) : decodeGeojson(input.bytes);
  const round = compareTiles(inPlace, fromAsset(asset), {
    names: false,
    skip: (p) => p.mode === MODE_POINTS,
  });
  const typescript = compareTiles(inPlace, ts);
  summary.push({
    input: input.name,
    records: counts(inPlace),
    glbBytes: glb.byteLength,
    parseWarnings: [...new Set(asset.warnings.map((w) => w.replace(/\d+/g, "#")))],
    glbRoundTrip: fold(round),
    typescriptDecoder: fold(typescript),
  });
  reader.drop(handle);
}
const all = summary;
console.log(
  JSON.stringify(
    {
      inputs: summary.length,
      glbRoundTripSame: all.filter((s) => s.glbRoundTrip.same).length,
      typescriptDecoderSame: all.filter((s) => s.typescriptDecoder.same).length,
      summary,
    },
    null,
    1,
  ),
);
await vite.close();
