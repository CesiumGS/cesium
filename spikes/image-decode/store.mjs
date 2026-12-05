// Where CS-1836's spike keeps what it fetches and builds, outside any git
// repository: IMAGE_DECODE_SPIKE_DIR, or ~/.cesium-bench/image-decode-spike.
//
//   data/<set>/<name>.<ext>   the recorded images, one folder per set (fetch.mjs)
//   data/sources.json         where each set came from, its license and the date read
//   build/decoder.wasm        the decoder, without WebAssembly SIMD (build.mjs)
//   build/decoder-simd.wasm   the same, built with +simd128 (build.mjs)
//   target/                   Cargo's build output
import { homedir } from "node:os";
import { join } from "node:path";

/** The spike's store. */
export function spikeStore(env = process.env) {
  return (
    env.IMAGE_DECODE_SPIKE_DIR ??
    join(homedir(), ".cesium-bench", "image-decode-spike")
  );
}
