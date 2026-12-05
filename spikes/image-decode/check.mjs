// CS-1836's check in Node (no timing): decodes every recorded image with the
// spike's WebAssembly decoders, and checks that
//
//   - every image decodes (the sizes are printed, not checked);
//   - the two builds (without and with SIMD) give the same pixels;
//   - each lossless WebP is compared pixel for pixel with the PNG it was made from.
//
//   node spikes/image-decode/check.mjs
//
// The browser's own decoder is compared on the Lab page
// (spikes/imageDecode.ts), which reads its pixels back from the texture.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest } from "./serve.mjs";
import { spikeStore } from "./store.mjs";

const KIND = { png: 1, jpg: 2, jpeg: 2, webp: 3 };
const store = spikeStore();
const list = manifest(join(store, "data"), join(store, "build"));

async function load(name) {
  const path = join(store, "build", `${name}.wasm`);
  if (!existsSync(path)) {
    return undefined;
  }
  const { instance } = await WebAssembly.instantiate(readFileSync(path), {});
  const e = instance.exports;
  return (bytes, kind) => {
    const ptr = e.image_alloc(bytes.byteLength);
    new Uint8Array(e.memory.buffer, ptr, bytes.byteLength).set(bytes);
    const status = e.decode(kind, ptr, bytes.byteLength);
    e.image_free(ptr, bytes.byteLength);
    if (status !== 0) {
      throw new Error(`status ${status}`);
    }
    const out = {
      width: e.out_width(),
      height: e.out_height(),
      rgba: new Uint8Array(e.memory.buffer, e.out_ptr(), e.out_len()).slice(),
    };
    e.release();
    return out;
  };
}

const scalar = await load("decoder");
const simd = await load("decoder-simd");
if (!scalar) {
  throw new Error("Build the decoder first: node spikes/image-decode/build.mjs");
}
const same = (a, b) =>
  a.width === b.width &&
  a.height === b.height &&
  a.rgba.length === b.rgba.length &&
  a.rgba.every((v, i) => v === b.rgba[i]);

let failures = 0;
const decoded = {};
for (const [set, files] of Object.entries(list.sets)) {
  let simdSame = 0;
  for (const file of files) {
    const bytes = readFileSync(join(store, "data", set, file));
    const kind = KIND[file.split(".").pop().toLowerCase()];
    const out = scalar(bytes, kind);
    decoded[`${set}/${file.replace(/\.[^.]+$/, "")}`] = out;
    if (simd && same(out, simd(bytes, kind))) {
      simdSame++;
    }
  }
  const sizes = [
    ...new Set(
      files.map((f) => {
        const d = decoded[`${set}/${f.replace(/\.[^.]+$/, "")}`];
        return `${d.width}x${d.height}`;
      }),
    ),
  ];
  console.log(
    `${set}: ${files.length} decoded (${sizes.join(", ")}); SIMD same as scalar: ${simd ? `${simdSame} of ${files.length}` : "not built"}`,
  );
  if (simd && simdSame !== files.length) {
    failures++;
  }
}
for (const [lossless, png] of [
  ["terrain-webp", "terrain-png"],
  ["texture-webp-lossless", "texture-png"],
]) {
  let ok = 0;
  let n = 0;
  for (const key of Object.keys(decoded)) {
    if (!key.startsWith(`${lossless}/`)) {
      continue;
    }
    n++;
    const source = decoded[key.replace(lossless, png)];
    if (source && same(decoded[key], source)) {
      ok++;
    }
  }
  console.log(`${lossless} same pixels as ${png}: ${ok} of ${n}`);
  if (ok !== n) {
    failures++;
  }
}
if (failures) {
  console.error(`${failures} checks failed`);
  process.exit(1);
}
