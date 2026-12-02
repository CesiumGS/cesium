// The sky pack's step in `npm run setup` (CS-1706): fetch the default
// recipe's sources and build the pack, when the local pack is missing or was
// built in an older format than this code reads. A current pack is left alone.
//
// The rules of 2026-11-08 stand as they were: the pack is derived data for
// local use only. It stays in the sky store outside the repository, its
// manifest says `distributable: false` (scripts/skyPack.mjs writes that; a
// person edits it after review), and the builds refuse it
// (scripts/build/vitePluginSkyPack.ts). This step changes none of that.
//
// A failed fetch or build is a warning, not an error: the other steps of
// setup are not held up by a network that is down or a source that moved.
// `--no-sky` leaves the step out.
import { join } from "node:path";
import { SKY_PACK_BUILD_COMMAND } from "../packages/core/src/atmosphere/skyPack.ts";
import { datasetStatus } from "./dataFormats.mjs";
import { DEFAULT_RECIPE, RECIPES } from "./skyPack/recipes.mjs";
import { skyStoreDirectory } from "./skyStore.mjs";

/** The flag that leaves the sky pack out of setup. */
export const NO_SKY_FLAG = "--no-sky";

/** Whether setup's arguments ask to leave the sky pack out. */
export function skyDisabled(argv) {
  return argv.includes(NO_SKY_FLAG);
}

/** The name of the pack setup builds, in `<store>/packs/`. */
export const SETUP_PACK_NAME = "default";

/**
 * Fetches and builds the sky pack when it is missing or out of date.
 *
 * Resolves with `{ state, warning? }` and never rejects: `state` is `skipped`
 * (the flag), `current` (nothing to do), `built`, or `failed`, and a failed
 * step carries its `warning`, one line that names the step and the command to
 * retry.
 *
 * @param {object} [options]
 * @param {readonly string[]} [options.argv]  setup's arguments.
 * @param {string} [options.store]  the sky store; SKY_DATA_DIR by default.
 * @param {string} [options.recipe]  the recipe id; the default recipe if not given.
 * @param {(recipe: string, store: string, log: (line: string) => void) => Promise<Record<string, string>>} [options.fetchSources]
 * @param {(options: object) => object} [options.buildPack]
 * @param {(path: string) => boolean} [options.insideWorktree]  the build's own guard, checked before the fetch.
 * @param {(line: string) => void} [options.log]
 */
export async function ensureSkyPack(options = {}) {
  const {
    argv = [],
    store = skyStoreDirectory(),
    recipe: recipeId = DEFAULT_RECIPE,
    log = console.log,
  } = options;
  if (skyDisabled(argv)) {
    log(`sky pack: skipped (${NO_SKY_FLAG})`);
    return { state: "skipped" };
  }
  const outDir = join(store, "packs", SETUP_PACK_NAME);
  const status = datasetStatus("sky", outDir);
  if (status.state === "current") {
    log(
      `sky pack: format ${status.found}, current (${outDir}; for local use only)`,
    );
    return { state: "current" };
  }
  const recipe = RECIPES[recipeId];
  log(
    status.state === "missing"
      ? `sky pack: not built; fetching the ${recipeId} recipe's sources`
      : `sky pack: ${status.message} Fetching the ${recipeId} recipe's sources`,
  );
  let step = "fetch";
  try {
    const insideWorktree =
      options.insideWorktree ?? (await import("./skyPack.mjs")).insideWorktree;
    if (insideWorktree(outDir)) {
      step = "build";
      throw new Error(
        `${outDir} is inside a git worktree: sky data stays outside the repository, so nothing was fetched`,
      );
    }
    const fetchSources =
      options.fetchSources ?? (await import("./skyPack.mjs")).fetchSources;
    const buildPack =
      options.buildPack ?? (await import("./skyPack.mjs")).buildPack;
    const files = await fetchSources(recipeId, store, log);
    step = "build";
    buildPack({
      outDir,
      files,
      recipe: recipeId,
      backgroundSize: 1024,
      log,
    });
    for (const source of recipe.sources) {
      log(`  fetched: ${source.name} (${new URL(source.url).host})`);
    }
    log(
      `sky pack: built into ${outDir}. For local use only: the manifest says distributable: false, it stays outside the repository, and builds refuse it.`,
    );
    return { state: "built" };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const warning = `warning: sky pack ${step} failed (${reason}). Setup's other steps are done; retry with \`${SKY_PACK_BUILD_COMMAND}\`, or leave the pack out with \`${NO_SKY_FLAG}\`.`;
    log(warning);
    return { state: "failed", step, warning };
  }
}

/** The last line of setup: what happened, in one sentence. */
export function setupSummary(sky) {
  return sky.state === "failed"
    ? `setup finished with 1 warning: the sky pack's ${sky.step} failed (see above). Everything else is in place. Retry with \`${SKY_PACK_BUILD_COMMAND}\`.`
    : "setup finished.";
}
