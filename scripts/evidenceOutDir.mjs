// Where the evidence report may write (CS-597): never inside the
// repository, nor inside any git working tree or git folder (the main
// checkout, another worktree, another repository), since a report is a
// run's output, not a source. scripts/evidenceReport.mjs refuses any other
// folder, and its own test checks this on temporary folders.
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

/**
 * `dir` with its symbolic links resolved and its letter case as on disk:
 * the real path of its nearest existing ancestor, with the parts that don't
 * exist yet appended. Also that ancestor, which git is asked about.
 */
export function realTarget(dir) {
  let existing = resolve(dir);
  const missing = [];
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) {
      break;
    }
    missing.unshift(basename(existing));
    existing = parent;
  }
  const real = realpathSync.native(existing);
  return { real: join(real, ...missing), existing: real };
}

/** Whether the volume holding `dir` (an existing folder) ignores letter case. */
export function ignoresCase(dir) {
  const flipped = dir.replace(/[A-Za-z]/g, (c) =>
    c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase(),
  );
  if (flipped === dir) {
    // No letters to test with: assume the platform's usual volumes.
    return process.platform === "darwin" || process.platform === "win32";
  }
  try {
    const a = statSync(dir);
    const b = statSync(flipped);
    return a.ino === b.ino && a.dev === b.dev;
  } catch {
    return false;
  }
}

/** Whether `inner` is `outer` or inside it, both real paths. */
export function isWithin(outer, inner, caseless) {
  const fold = (p) => (caseless ? p.toLowerCase() : p);
  const r = relative(fold(outer), fold(inner));
  return r === "" || !(r === ".." || r.startsWith(`..${sep}`) || isAbsolute(r));
}

/**
 * The git working tree or git folder `dir` (an existing folder) is inside,
 * or undefined when git says it is in no repository. Git's own environment
 * variables are cleared, so the answer is about the folder, not the caller.
 * Fails closed: any other refusal from git (a dubious-ownership one, say)
 * throws with git's own message. `run` is `spawnSync`, a parameter so a test
 * can make git fail.
 */
export function gitTreeOf(dir, run = spawnSync) {
  const env = { ...process.env, LC_ALL: "C" };
  for (const key of Object.keys(env)) {
    if (key.startsWith("GIT_")) {
      delete env[key];
    }
  }
  const ask = (...gitArgs) =>
    run("git", ["rev-parse", ...gitArgs], { cwd: dir, encoding: "utf8", env });
  const said = (r) => String(r.stderr ?? "").trim() || `exit ${r.status}`;
  const r = ask("--is-inside-git-dir", "--show-toplevel");
  if (r.error) {
    throw new Error(`can't run git: ${r.error.message}`);
  }
  if (r.status !== 0) {
    if (/not a git repository/i.test(String(r.stderr ?? ""))) {
      return undefined;
    }
    // Inside a git folder, --show-toplevel fails: ask about that alone.
    const inGit = ask("--is-inside-git-dir");
    if (inGit.error || inGit.status !== 0) {
      throw new Error(`git refused: ${said(r)}`);
    }
    if (String(inGit.stdout).trim() === "true") {
      return `a git folder (${dir})`;
    }
    throw new Error(`git refused: ${said(r)}`);
  }
  const [insideGitDir, top] = String(r.stdout).trim().split("\n");
  return insideGitDir === "true"
    ? `a git folder (${dir})`
    : `the git working tree at ${top}`;
}

/**
 * Why the report may not write to `dir`, or undefined when it may: it is
 * inside the repository at `root`, or inside any git working tree or git
 * folder, compared by real path and, on a volume that ignores case,
 * without case. When git can't say, the folder is refused.
 */
export function refuseOutDir(dir, root, run = spawnSync) {
  const { real, existing } = realTarget(dir);
  const repository = realpathSync.native(root);
  const caseless = ignoresCase(existing) || ignoresCase(repository);
  if (isWithin(repository, real, caseless)) {
    return `${real} is inside the repository (${repository})`;
  }
  let tree;
  try {
    tree = gitTreeOf(existing, run);
  } catch (error) {
    return `can't tell whether ${real} is inside a git working tree (${error.message})`;
  }
  if (tree) {
    return `${real} is inside ${tree}`;
  }
  return undefined;
}
