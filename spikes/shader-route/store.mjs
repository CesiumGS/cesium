// CS-32's store, outside the repository: the translator's Cargo target and
// its WebAssembly build. SHADER_ROUTE_SPIKE_DIR, or
// ~/.cesium-bench/shader-route-spike.
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";

export function spikeStore() {
  return (
    process.env.SHADER_ROUTE_SPIKE_DIR ??
    join(homedir(), ".cesium-bench", "shader-route-spike")
  );
}

/** The native translator: NAGA, as the route would find it, else the store's build. */
export function nagaPath() {
  return (
    process.env.NAGA ??
    join(spikeStore(), "target", "release", "naga-route")
  );
}

/** The translator built for wasm32-unknown-unknown (`build.mjs --wasm`). */
export function wasmPath() {
  return join(spikeStore(), "build", "naga-route.wasm");
}
