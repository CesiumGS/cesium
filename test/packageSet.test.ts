// The packages as one lockstep set (CS-617; docs/decisions/2026-11-17-release-plan-and-parity.md,
// "Packaging"): every first-party package is a scoped package in one fixed
// group at one version, and the umbrella depends on exactly that group and
// re-exports it. Version and pin consistency is test/release.test.ts's
// (`lineProblems`); the dependency rule and the umbrella's re-exports are
// test/importBoundary.test.ts's. This file ties the three: the standard set
// is the fixed group.
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { stableNames, readConfig } from "../scripts/release/lines.mjs";
import { packages, repo } from "./packageGraph.ts";

/** The umbrella's development name, until the owner publishes `cesium` (CS-616: `cesium@2.0.0`). */
const UMBRELLA_NAMES = ["@cesium/next", "cesium"];

const manifestOf = (dir: string) =>
  JSON.parse(readFileSync(join(repo, dir, "package.json"), "utf8")) as {
    name: string;
    version: string;
    private?: boolean;
    dependencies?: Record<string, string>;
  };

describe("the first-party packages", () => {
  const umbrella = packages.find((p) => UMBRELLA_NAMES.includes(p.name))!;

  it("are scoped, each named for its folder, but for the umbrella", () => {
    expect(umbrella.dir).toBe("packages/cesium");
    for (const pkg of packages) {
      if (pkg === umbrella) {
        continue;
      }
      expect(pkg.name, pkg.dir).toBe(`@cesium/${basename(pkg.dir)}`);
    }
  });

  it("are one fixed group: the umbrella and everything it depends on, and nothing else", () => {
    const siblings = umbrella.dependencies.filter((name) =>
      packages.some((p) => p.name === name),
    );
    expect([...stableNames(readConfig())].sort()).toEqual(
      [umbrella.name, ...siblings].sort(),
    );
    // So a package outside the group is no part of the standard set: it is on
    // the experimental line (CS-681), and the umbrella can't depend on it.
    expect(siblings.length).toBeGreaterThanOrEqual(7);
  });

  it("share one version, and the umbrella pins each dependency to it exactly", () => {
    const versions = new Set(packages.map((p) => manifestOf(p.dir).version));
    expect([...versions]).toHaveLength(1);
    const [version] = versions;
    const pinned = manifestOf(umbrella.dir).dependencies ?? {};
    expect(Object.keys(pinned).length).toBeGreaterThan(0);
    for (const [name, range] of Object.entries(pinned)) {
      expect(range, name).toBe(version);
    }
  });

  it("are all still private until the owner publishes them, so none can stage by accident", () => {
    // `scripts/release/stage.mjs` refuses a private package: making them
    // public is the owner's step (CS-613). This fails when one flips alone.
    const flags = new Set(
      packages.map((p) => manifestOf(p.dir).private === true),
    );
    expect(flags.size).toBe(1);
  });
});
