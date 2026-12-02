// Where `npm run setup` puts what it downloads, outside the repository.
//
// One root holds every store: BENCH_STORE when it is set, else
// ~/.cesium-bench. Each store is a folder under it (`cesium`, `slang-native`,
// `slang-wasm`, `smlib`, `emsdk`, `occt`, `step`, `frames`, `sky`), so an
// empty BENCH_STORE is a fresh machine. The benchmark datasets keep their own
// folder under it (`datasets`, bench/suite/store.mjs), which no store here
// shares. A store's own variable (BENCH_CESIUM_DIR, FRAMES_DATA_DIR,
// SKY_DATA_DIR, and for what a person brings themselves SLANGC,
// SLANG_WASM_DIR, SMLIB_DIR, OCCT_DIR, STEP_SAMPLES_DIR) still wins over the
// root, for that store only.
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";

/** BENCH_STORE, else ~/.cesium-bench. */
export function setupStoreRoot(env = process.env) {
  return env.BENCH_STORE || join(homedir(), ".cesium-bench");
}

/** A store's folder under the root: `setupStorePath("frames")`. */
export function setupStorePath(env, ...names) {
  return join(setupStoreRoot(env), ...names);
}
