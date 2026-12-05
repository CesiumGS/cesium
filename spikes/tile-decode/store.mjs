// Where CS-1794's spike keeps what it fetches and builds, outside any git
// repository: TILE_DECODE_SPIKE_DIR, or ~/.cesium-bench/tile-decode-spike.
//
//   data/mvt/<z>-<x>-<y>.mvt   the recorded MVT tiles (fetch.mjs)
//   data/<name>.geojson        the recorded GeoJSON file (fetch.mjs)
//   data/sources.json          where each came from, its license and the date read
//   build/reader.wasm          the reader (build.mjs)
//   target/                    Cargo's build output
import { homedir } from "node:os";
import { join } from "node:path";

/** The spike's store. */
export function spikeStore(env = process.env) {
  return (
    env.TILE_DECODE_SPIKE_DIR ??
    join(homedir(), ".cesium-bench", "tile-decode-spike")
  );
}
