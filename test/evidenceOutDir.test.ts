// The evidence report's output guard (CS-597, scripts/evidenceOutDir.mjs),
// on temporary folders: a stand-in repository and another git working tree,
// made with `git init`, and folders outside both. It refuses a folder inside
// either by its real path (through a symbolic link, a name that starts with
// "..", or other letter case on a volume that ignores case), and allows one
// outside every git working tree.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  gitTreeOf,
  ignoresCase,
  isWithin,
  refuseOutDir,
} from "../scripts/evidenceOutDir.mjs";

// Whether the temporary folder is itself outside every git working tree,
// which the "allowed" case relies on.
const tmpIsOutsideGit =
  spawnSync("git", ["rev-parse", "--git-dir"], {
    cwd: tmpdir(),
    env: Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
    ),
  }).status !== 0;

const base = mkdtempSync(join(tmpdir(), "evidence-out-"));
const checkout = join(base, "checkout");
const other = join(base, "other");
for (const dir of [checkout, other]) {
  mkdirSync(dir);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  const r = spawnSync("git", ["init", "-q"], { cwd: dir, env });
  if (r.status !== 0) {
    throw new Error(`git init failed in ${dir}: ${String(r.stderr)}`);
  }
}
mkdirSync(join(checkout, "..x"));
symlinkSync(checkout, join(base, "link"));

afterAll(() => rmSync(base, { recursive: true, force: true }));

describe("the evidence report's output folder", () => {
  it.skipIf(!tmpIsOutsideGit)(
    "is allowed outside every git working tree, existing or not (skipped when os.tmpdir() is inside a git tree)",
    () => {
      expect(refuseOutDir(join(base, "reports"), checkout)).toBeUndefined();
      expect(refuseOutDir(join(base, "a", "b", "c"), checkout)).toBeUndefined();
    },
  );

  it('is refused when git fails for any reason but "not a git repository"', () => {
    const dubious = () => ({
      status: 128,
      stdout: "",
      stderr: "fatal: detected dubious ownership in repository at '/x'\n",
    });
    expect(() => gitTreeOf(base, dubious)).toThrow(/dubious ownership/);
    expect(refuseOutDir(join(base, "reports"), checkout, dubious)).toMatch(
      /can't tell whether .* is inside a git working tree .*dubious ownership/,
    );
    const absent = () => ({
      status: 128,
      stdout: "",
      stderr:
        "fatal: not a git repository (or any of the parent directories)\n",
    });
    expect(gitTreeOf(base, absent)).toBeUndefined();
    const missing = () => ({ error: new Error("ENOENT"), status: null });
    expect(() => gitTreeOf(base, missing)).toThrow(/can't run git/);
  });

  it("is refused inside the repository, the old guard's bypass included", () => {
    expect(refuseOutDir(checkout, checkout)).toMatch(/inside the repository/);
    expect(refuseOutDir(join(checkout, "out"), checkout)).toMatch(
      /inside the repository/,
    );
    expect(refuseOutDir(join(checkout, "..x", "out"), checkout)).toMatch(
      /inside the repository/,
    );
  });

  it("is refused through a symbolic link into the repository", () => {
    expect(refuseOutDir(join(base, "link", "out"), checkout)).toMatch(
      /inside the repository/,
    );
  });

  it("is refused in other letter case on a volume that ignores case", () => {
    const upper = join(base, "CHECKOUT", "out");
    if (ignoresCase(base)) {
      expect(refuseOutDir(upper, checkout)).toMatch(/inside the repository/);
    } else {
      expect(refuseOutDir(upper, checkout)).toBeUndefined();
    }
    expect(isWithin("/a/Checkout", "/a/checkout/out", true)).toBe(true);
    expect(isWithin("/a/Checkout", "/a/checkout/out", false)).toBe(false);
  });

  it("is refused inside another git working tree or git folder", () => {
    expect(refuseOutDir(join(other, "reports"), checkout)).toMatch(
      /inside the git working tree at /,
    );
    expect(refuseOutDir(join(other, ".git", "reports"), checkout)).toMatch(
      /inside a git folder/,
    );
  });
});
