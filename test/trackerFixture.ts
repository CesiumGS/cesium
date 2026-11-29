// A tracker the board's tests read instead of this repository's (CS-1478):
// the live tracker moves while the suite runs (other sessions claim, merge
// and file), and reading all of it takes long on a loaded machine.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hitldPath } from "../scripts/workBoard.mjs";

/**
 * A small tracker in a repository of its own, with `root`'s hitld
 * settings: a long outcome over a milestone of one project, whose items are
 * done, ready, blocked, proposed, claimed on another branch, a decision, an
 * external item, dropped, needing a dropped item, in progress on main,
 * claimed stale and needing a milestone. Its state
 * moves only when a test moves it, so every read of it agrees, whatever
 * lands in this repository meanwhile. The caller removes it.
 */
export function trackerFixture(root: string): string {
  const repo = mkdtempSync(join(tmpdir(), "dyno-board-"));
  const g = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  g("init", "-q", "-b", "cesium-2.0-webgpu-poc");
  g("config", "user.email", "test@example.invalid");
  g("config", "user.name", "Test");
  g("config", "commit.gpgsign", "false");
  mkdirSync(join(repo, ".human-in-the-lead"));
  for (const name of ["policy.json", "tracker.json"]) {
    writeFileSync(
      join(repo, ".human-in-the-lead", name),
      readFileSync(join(root, ".human-in-the-lead", name)),
    );
  }
  const put = (
    folder: string,
    fields: Record<string, string>,
    body = "## Notes",
  ) => {
    mkdirSync(join(repo, "work", folder), { recursive: true });
    const head = Object.entries({ created: "2026-11-01", ...fields })
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n");
    writeFileSync(
      join(repo, "work", folder, `${fields.id}-fixture.md`),
      `---\n${head}\n---\n\n${body}\n`,
    );
  };
  const milestone = { kind: "milestone", state: "planned" };
  put("milestones", {
    id: "CS-1",
    title: "An outcome",
    ...milestone,
    owner: "owner",
    constraints: "[CS-2 c?]",
  });
  put("milestones", {
    id: "CS-2",
    title: "A milestone",
    ...milestone,
    project: "CS-3",
    outcome: "It holds.",
  });
  put("projects", {
    id: "CS-3",
    title: "A project",
    kind: "project",
    state: "planned",
    owner: "owner",
  });
  const item = { kind: "work", project: "CS-3" };
  put("items", { id: "CS-4", title: "Done", ...item, state: "done" });
  put("items", {
    id: "CS-5",
    title: "Ready",
    ...item,
    state: "planned",
    needs: "[CS-4]",
  });
  put("items", {
    id: "CS-6",
    title: "Blocked",
    ...item,
    state: "planned",
    needs: "[CS-5]",
  });
  put(
    "items",
    { id: "CS-7", title: "Proposed", ...item, state: "proposed" },
    "> **Proposal.** Source: a test.",
  );
  put("items", { id: "CS-8", title: "Claimed", ...item, state: "planned" });
  // The kinds and needs the board's readiness (readyOf) has to agree with
  // hitld on: a decision, an external item, a dropped need, an item in
  // progress on main, a stale claim and a need on a milestone.
  put("items", {
    id: "CS-9",
    title: "A decision",
    kind: "decision",
    project: "CS-3",
    state: "planned",
    decider: "owner",
  });
  put("items", {
    id: "CS-10",
    title: "Waiting outside",
    kind: "external",
    project: "CS-3",
    state: "planned",
    waiting_on: '"a vendor"',
  });
  put("items", {
    id: "CS-11",
    title: "Dropped",
    ...item,
    state: "dropped",
    reason: '"Not needed."',
  });
  put("items", {
    id: "CS-12",
    title: "Needs a dropped item",
    ...item,
    state: "planned",
    needs: "[CS-11]",
  });
  put("items", {
    id: "CS-13",
    title: "In progress on main",
    ...item,
    state: "in-progress",
    claimed_by: "test-0",
  });
  put("items", {
    id: "CS-14",
    title: "Stale claim",
    ...item,
    state: "planned",
  });
  put("items", {
    id: "CS-15",
    title: "Needs a milestone",
    ...item,
    state: "planned",
    needs: "[CS-2]",
  });
  g("add", "-A");
  g("commit", "-q", "-m", "items");
  const claim = (id: string, branch: string) => {
    g("checkout", "-q", "-b", branch);
    execFileSync(
      process.execPath,
      [hitldPath(), "work", "claim", id, "--dispatch", "test-1"],
      { cwd: repo, encoding: "utf8" },
    );
    g("checkout", "-q", "cesium-2.0-webgpu-poc");
  };
  // CS-14's claim reached main and was given back there, so its branch
  // carries a claim with no claim commit since main: a stale one.
  claim("CS-14", "hitld/CS-14-fixture");
  g("merge", "-q", "--ff-only", "hitld/CS-14-fixture");
  put("items", {
    id: "CS-14",
    title: "Stale claim",
    ...item,
    state: "planned",
  });
  g("commit", "-q", "-am", "CS-14 given back");
  // CS-8 is claimed on a branch of its own, as an executor claims.
  claim("CS-8", "hitld/CS-8-fixture");
  return repo;
}
