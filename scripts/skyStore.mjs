// Where the sky data store is: outside the repository, beside the frames
// store (docs/decisions/2026-11-08-owners-calls-for-later-plans.md). Packs live under `packs/<name>/`.
import { join } from "node:path";
import process from "node:process";
import { setupStorePath } from "./setupStore.mjs";

/** SKY_DATA_DIR, else `sky` in the setup store (scripts/setupStore.mjs). */
export function skyStoreDirectory() {
  return process.env.SKY_DATA_DIR ?? setupStorePath(process.env, "sky");
}

/** The pack the dev server offers: SKY_PACK's name, else "default". */
export function chosenPackDirectory() {
  return join(skyStoreDirectory(), "packs", process.env.SKY_PACK ?? "default");
}
