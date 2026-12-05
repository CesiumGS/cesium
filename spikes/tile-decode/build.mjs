// Builds CS-1794's throwaway reader (reader/, a Cargo workspace of its own)
// for wasm32-unknown-unknown and copies the module into the spike's store,
// outside the repository: <store>/build/reader.wasm. Nothing built is
// committed.
//
//   node spikes/tile-decode/build.mjs
//
// The store is TILE_DECODE_SPIKE_DIR, or ~/.cesium-bench/tile-decode-spike.
// The build is --locked to reader/Cargo.lock, which pins every crate.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spikeStore } from "./store.mjs";

const reader = join(dirname(fileURLToPath(import.meta.url)), "reader");
const store = spikeStore();
const target = join(store, "target");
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
    cwd: reader,
    stdio: "inherit",
    env: { ...process.env, CARGO_TARGET_DIR: target },
  },
);
mkdirSync(join(store, "build"), { recursive: true });
copyFileSync(
  join(target, "wasm32-unknown-unknown", "release", "cs1794_tile_reader.wasm"),
  join(store, "build", "reader.wasm"),
);
console.log(`wrote ${join(store, "build", "reader.wasm")}`);
