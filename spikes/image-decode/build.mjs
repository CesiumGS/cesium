// Builds CS-1836's throwaway decoder (decoder/, a Cargo workspace of its own)
// for wasm32-unknown-unknown twice, without and with WebAssembly SIMD
// (+simd128, which every current browser runs), and copies both modules into
// the spike's store, outside the repository. Nothing built is committed.
//
//   node spikes/image-decode/build.mjs
//
// The store is IMAGE_DECODE_SPIKE_DIR, or ~/.cesium-bench/image-decode-spike.
// The build is --locked to decoder/Cargo.lock, which pins every crate.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spikeStore } from "./store.mjs";

const decoder = join(dirname(fileURLToPath(import.meta.url)), "decoder");
const store = spikeStore();
mkdirSync(join(store, "build"), { recursive: true });

for (const [name, flags] of [
  ["decoder", ""],
  ["decoder-simd", "-C target-feature=+simd128"],
]) {
  const target = join(store, "target", name);
  execFileSync(
    "cargo",
    [
      "build",
      "--release",
      "--locked",
      "--target",
      "wasm32-unknown-unknown",
      "--lib",
    ],
    {
      cwd: decoder,
      stdio: "inherit",
      env: { ...process.env, CARGO_TARGET_DIR: target, RUSTFLAGS: flags },
    },
  );
  copyFileSync(
    join(
      target,
      "wasm32-unknown-unknown",
      "release",
      "cs1836_image_decoder.wasm",
    ),
    join(store, "build", `${name}.wasm`),
  );
  console.log(`wrote ${join(store, "build", `${name}.wasm`)}`);
}
