// The build a Lab results file records (CS-983): the commit, whether the
// tree it served had uncommitted changes, and the renderer. A verdict is
// only comparable with a run on the same renderer class (labVerdict.mjs).
import { execFileSync } from "node:child_process";
import { rendererClass } from "./labVerdict.mjs";

/**
 * Runs git in `root` and returns its output; throws when git fails.
 * Replaceable, so a test needs no repository.
 */
const git = (root, args) =>
  execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });

/**
 * The build that made a run.
 *   source "snapshot": a commit served from a snapshot worktree (`sha`):
 *     clean by construction.
 *   source "worktree": the checkout at `root`, with its uncommitted and
 *     untracked (not ignored) changes counted as dirty.
 *   source "url": a server the runner didn't start: what it serves isn't
 *     known, so the commit and the dirty flag are null.
 * A tree git can't read has a null commit and dirty flag, never a guess.
 */
export function buildRecord({ source, root, sha, adapter }, run = git) {
  const renderer = {
    vendor: adapter?.vendor ?? null,
    architecture: adapter?.architecture ?? null,
    description: adapter?.description ?? null,
    class: rendererClass(adapter),
  };
  if (source === "snapshot") {
    return { commit: sha, dirty: false, source, renderer };
  }
  if (source !== "worktree") {
    return { commit: null, dirty: null, source, renderer };
  }
  try {
    const commit = run(root, ["rev-parse", "HEAD"]).trim();
    const dirty = run(root, ["status", "--porcelain"]).trim().length > 0;
    return { commit, dirty, source, renderer };
  } catch {
    return { commit: null, dirty: null, source, renderer };
  }
}
