// The per-package type check (scripts/typecheck.mjs, CS-1521): which
// checks a change calls for, on fixture package graphs; the configs it
// writes; and its run, with a fake compiler and a fixture folder.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  CONFIG_DIR,
  commandFor,
  configFor,
  describe as describePlan,
  effectiveLib,
  planOf,
  readPackages,
  runChecks,
  shimPath,
  withDependents,
  type Check,
  type PackageNode,
} from "../scripts/typecheck.mjs";

/** The repository's graph, as of this item: core under everything. */
const PACKAGES: PackageNode[] = [
  { name: "@cesium/core", dir: "packages/alpha", dependencies: [] },
  {
    name: "@cesium/time",
    dir: "packages/beta",
    dependencies: ["@cesium/core"],
  },
  {
    name: "@cesium/frames",
    dir: "packages/gamma",
    dependencies: ["@cesium/core", "@cesium/time"],
  },
  {
    name: "@cesium/ion",
    dir: "packages/delta",
    dependencies: ["@cesium/core"],
  },
  {
    name: "@cesium/crs",
    dir: "packages/epsilon",
    dependencies: ["@cesium/core", "@cesium/frames"],
  },
  {
    name: "@cesium/cesium",
    dir: "packages/omega",
    dependencies: ["@cesium/core", "@cesium/frames", "@cesium/ion"],
  },
];

const INCLUDE = [
  "demo",
  "bench",
  "test",
  "fixture.config.ts",
  "packages/alpha/src/io/vendor.d.ts",
];

/** The handbook's own project, as the planner names it. */
const HANDBOOK_PROJECT = ["handbook", "tsconfig.json"].join("/");

const names = (checks: Check[]) => checks.map((c) => c.name);

describe("the packages a change reaches", () => {
  it("is the package and the ones that depend on it, directly or not", () => {
    const plan = planOf({
      changed: ["packages/beta/src/Clock.ts"],
      packages: PACKAGES,
      rootInclude: INCLUDE,
    });
    expect(names(plan.checks)).toEqual([
      "@cesium/time",
      "@cesium/frames",
      "@cesium/crs",
      "@cesium/cesium",
    ]);
    // ion and core are not above or beside time's dependents.
    expect(names(plan.checks)).not.toContain("@cesium/ion");
    expect(names(plan.checks)).not.toContain("@cesium/core");
  });

  it("says why each package is checked", () => {
    const plan = planOf({
      changed: ["packages/beta/src/Clock.ts"],
      packages: PACKAGES,
      rootInclude: INCLUDE,
    });
    expect(plan.checks.map((c) => c.why)).toEqual([
      "changed: packages/beta/src/Clock.ts",
      "depends on @cesium/time, which is checked",
      "depends on @cesium/frames, which is checked",
      "depends on @cesium/frames, which is checked",
    ]);
  });

  it("is only a leaf package when nothing depends on it", () => {
    const plan = planOf({
      changed: ["packages/omega/src/index.ts"],
      packages: PACKAGES,
      rootInclude: INCLUDE,
    });
    expect(names(plan.checks)).toEqual(["@cesium/cesium"]);
  });

  it("reaches every package from the lowest one", () => {
    const plan = planOf({
      changed: ["packages/alpha/src/math/vec3.ts"],
      packages: PACKAGES,
      rootInclude: INCLUDE,
    });
    expect(names(plan.checks)).toEqual(PACKAGES.map((p) => p.name));
  });

  it("reads a package's JSON and manifest, not its prose or shaders", () => {
    const plan = planOf({
      changed: [
        "packages/delta/README.md",
        "packages/delta/src/shader.slang",
        "packages/beta/src/leap.json",
      ],
      packages: PACKAGES,
      rootInclude: INCLUDE,
    });
    expect(names(plan.checks)[0]).toBe("@cesium/time");
    expect(names(plan.checks)).not.toContain("@cesium/ion");
    expect(plan.skipped).toEqual([
      "packages/delta/README.md",
      "packages/delta/src/shader.slang",
    ]);
  });

  it("follows a cycle-free graph to its end and stops on its own", () => {
    const reached = withDependents(PACKAGES, ["@cesium/ion"]);
    expect([...reached.keys()].sort()).toEqual([
      "@cesium/cesium",
      "@cesium/ion",
    ]);
    expect(reached.get("@cesium/ion")).toBeNull();
    expect(reached.get("@cesium/cesium")).toBe("@cesium/ion");
  });
});

describe("a change that reaches every package", () => {
  for (const file of [
    "tsconfig.base.json",
    "tsconfig.json",
    "packages/delta/tsconfig.json",
  ]) {
    it(`${file} checks all of them`, () => {
      const plan = planOf({
        changed: [file],
        packages: PACKAGES,
        rootInclude: INCLUDE,
      });
      expect(names(plan.checks)).toEqual(PACKAGES.map((p) => p.name));
      expect(plan.all).toHaveLength(1);
      expect(plan.checks.every((c) => c.why.length > 0)).toBe(true);
    });
  }
});

describe("code outside the packages", () => {
  it("checks the changed files of the root project as one project", () => {
    const plan = planOf({
      changed: ["bench/suite/a.ts", "test/b.test.ts", "bench/readme.md"],
      packages: PACKAGES,
      rootInclude: INCLUDE,
    });
    expect(plan.checks).toEqual([
      {
        kind: "files",
        name: "the root project's changed files",
        files: ["bench/suite/a.ts", "test/b.test.ts"],
        declarations: ["packages/alpha/src/io/vendor.d.ts"],
        why: "changed: bench/suite/a.ts, test/b.test.ts",
      },
    ]);
    expect(plan.skipped).toEqual(["bench/readme.md"]);
  });

  it("checks no package for it", () => {
    const plan = planOf({
      changed: ["demo/fixture.ts"],
      packages: PACKAGES,
      rootInclude: INCLUDE,
    });
    expect(plan.checks.map((c) => c.kind)).toEqual(["files"]);
  });

  it("does not check a file that is gone", () => {
    const plan = planOf({
      changed: ["test/gone.test.ts"],
      packages: PACKAGES,
      rootInclude: INCLUDE,
      exists: () => false,
    });
    expect(plan.checks).toEqual([]);
  });

  it("checks the handbook through its own project", () => {
    const plan = planOf({
      changed: ["handbook/src/tabs/a.tsx"],
      packages: PACKAGES,
      rootInclude: INCLUDE,
    });
    expect(plan.checks).toEqual([
      {
        kind: "project",
        name: "handbook",
        project: HANDBOOK_PROJECT,
        why: "changed: handbook/src/tabs/a.tsx",
      },
    ]);
  });

  it("leaves what no project includes to the train, and says so", () => {
    const plan = planOf({
      changed: ["scripts/fixture.mjs", "docs/plan.md", "work/items/CS-1.md"],
      packages: PACKAGES,
      rootInclude: INCLUDE,
    });
    expect(plan.checks).toEqual([]);
    expect(plan.skipped).toHaveLength(3);
    expect(describePlan(plan)).toMatch(/nothing to check/);
    expect(describePlan(plan)).toMatch(
      /no project of its own: scripts\/fixture\.mjs/,
    );
  });
});

describe("the plan as text", () => {
  it("lists each check with its reason, and what it does not check", () => {
    const text = describePlan(
      planOf({
        changed: ["packages/delta/src/a.ts"],
        packages: PACKAGES,
        rootInclude: INCLUDE,
      }),
    );
    expect(text).toMatch(/2 check\(s\), one at a time/);
    expect(text).toMatch(/@cesium\/ion: changed: packages\/delta\/src\/a\.ts/);
    expect(text).toMatch(/@cesium\/cesium: depends on @cesium\/ion/);
    expect(text).toMatch(/not checked here/);
    expect(text).toMatch(/tsc --noEmit -p \./);
  });
});

describe("the configs it writes", () => {
  const root = "/repo";

  it("reads a package as source, with no references and no output", () => {
    const check: Check = {
      kind: "package",
      name: "@cesium/time",
      dir: "packages/beta",
      why: "x",
    };
    expect(configFor(check, root)).toEqual({
      extends: "/repo/packages/beta/tsconfig.json",
      compilerOptions: {
        composite: false,
        declaration: false,
        emitDeclarationOnly: false,
        incremental: false,
        noEmit: true,
        rootDir: "/repo",
      },
      references: [],
    });
  });

  describe("lib", () => {
    const configs: Record<string, unknown> = {
      "/repo/tsconfig.base.json": {
        compilerOptions: { lib: ["ES2023", "DOM"] },
      },
      "/repo/packages/alpha/tsconfig.json": {
        extends: "../../tsconfig.base.json",
        compilerOptions: { lib: ["ES2023", "ESNext.Disposable", "DOM"] },
      },
      "/repo/packages/beta/tsconfig.json": {
        extends: "../../tsconfig.base.json",
        compilerOptions: {},
      },
      "/repo/packages/omega/tsconfig.json": {
        extends: "../../tsconfig.base.json",
      },
    };
    const env = {
      packages: PACKAGES,
      libOf: (dir: string) =>
        effectiveLib(`/repo/${dir}/tsconfig.json`, {
          readJson: (p: string) => configs[p],
        }),
    };
    const pkg = (name: string, dir: string): Check => ({
      kind: "package",
      name,
      dir,
      why: "x",
    });
    const libOf = (check: Check) =>
      (configFor(check, "/repo", env).compilerOptions as { lib?: string[] })
        .lib;

    it("follows extends to the effective lib", () => {
      expect(env.libOf("packages/alpha")).toEqual([
        "ES2023",
        "ESNext.Disposable",
        "DOM",
      ]);
      expect(env.libOf("packages/beta")).toEqual(["ES2023", "DOM"]);
    });

    it("sets none for a package with no source dependencies", () => {
      expect(libOf(pkg("@cesium/core", "packages/alpha"))).toBeUndefined();
    });

    it("sets none when no environment is given", () => {
      expect(
        configFor(pkg("@cesium/cesium", "packages/omega"), "/repo")
          .compilerOptions,
      ).not.toHaveProperty("lib");
    });

    it("adds the source dependencies' entries to the package's own, once", () => {
      expect(libOf(pkg("@cesium/cesium", "packages/omega"))).toEqual([
        "ES2023",
        "DOM",
        "ESNext.Disposable",
      ]);
      expect(libOf(pkg("@cesium/time", "packages/beta"))).toEqual([
        "ES2023",
        "DOM",
        "ESNext.Disposable",
      ]);
    });

    it("takes dependencies through other packages too", () => {
      expect(libOf(pkg("@cesium/crs", "packages/epsilon"))).toContain(
        "ESNext.Disposable",
      );
    });
  });

  it("names the changed files and the ambient declarations, and no others", () => {
    const check: Check = {
      kind: "files",
      name: "the root project's changed files",
      files: ["bench/a.ts"],
      declarations: ["packages/alpha/src/io/vendor.d.ts"],
      why: "x",
    };
    const config = configFor(check, root);
    expect(config.extends).toBe("/repo/tsconfig.json");

    expect(config.files).toEqual([
      "/repo/bench/a.ts",
      "/repo/packages/alpha/src/io/vendor.d.ts",
      shimPath("/repo"),
    ]);
    expect(config.include).toEqual([]);
  });

  it("runs the handbook through its own tsconfig.json", () => {
    expect(
      commandFor(
        {
          kind: "project",
          name: "handbook",
          project: HANDBOOK_PROJECT,
          why: "x",
        },
        root,
      ),
    ).toEqual({ project: `/repo/${HANDBOOK_PROJECT}`, config: null });
  });

  it("keeps a config under node_modules, one a process", () => {
    const { project } = commandFor(
      { kind: "package", name: "@cesium/time", dir: "packages/beta", why: "x" },
      root,
    );
    expect(project.startsWith(`/repo/${CONFIG_DIR}/cesium-time-`)).toBe(true);
    expect(CONFIG_DIR.startsWith("node_modules")).toBe(true);
  });
});

describe("the package graph from package.json files", () => {
  it("keeps only the siblings, in `dependencies`", () => {
    const files: Record<string, string> = {
      "/r/packages/a/package.json": JSON.stringify({
        name: "@x/a",
        dependencies: { react: "1", "@x/b": "1" },
        devDependencies: { "@x/c": "1" },
      }),
      "/r/packages/b/package.json": JSON.stringify({ name: "@x/b" }),
      "/r/packages/c/package.json": JSON.stringify({ name: "@x/c" }),
    };
    expect(
      readPackages("/r", {
        list: () => ["c", "b", "a", "notes"],
        read: (p) => {
          const text = files[p];
          if (text === undefined) {
            throw new Error("missing");
          }
          return text;
        },
      }),
    ).toEqual([
      { name: "@x/a", dir: "packages/a", dependencies: ["@x/b"] },
      { name: "@x/b", dir: "packages/b", dependencies: [] },
      { name: "@x/c", dir: "packages/c", dependencies: [] },
    ]);
  });
});

describe("running the checks", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) {
      rmSync(d, { recursive: true, force: true });
    }
  });
  const plan = planOf({
    changed: ["packages/delta/src/a.ts", "bench/x.ts"],
    packages: PACKAGES,
    rootInclude: INCLUDE,
  });

  it("runs them one at a time, each with its config on disk, and removes the configs", async () => {
    const root = mkdtempSync(join(tmpdir(), "typecheck-"));
    dirs.push(root);
    let running = 0;
    let most = 0;
    const written: string[] = [];
    const log: string[] = [];
    const code = await runChecks(plan, root, {
      log: (l) => log.push(l),
      run: async (_root, project) => {
        running++;
        most = Math.max(most, running);
        expect(existsSync(project)).toBe(true);
        written.push(project);
        if (project.includes("root-project")) {
          expect(existsSync(shimPath(root))).toBe(true);
        }
        await Promise.resolve();
        running--;
        return 0;
      },
    });
    expect(code).toBe(0);
    expect(most).toBe(1);
    expect(
      plan.checks.map((c) => commandFor(c, root).config?.extends ?? null),
    ).toEqual([
      join(root, "packages/delta/tsconfig.json"),
      join(root, "packages/omega/tsconfig.json"),
      join(root, "tsconfig.json"),
    ]);
    expect(log.filter((l) => l.startsWith("checking"))).toHaveLength(3);
    expect(written).toHaveLength(3);
    for (const file of [...written, shimPath(root)]) {
      expect(existsSync(file)).toBe(false);
    }
  });

  it("runs all of them after a failure and returns its code", async () => {
    const root = mkdtempSync(join(tmpdir(), "typecheck-"));
    dirs.push(root);
    let calls = 0;
    const log: string[] = [];
    const code = await runChecks(plan, root, {
      log: (l) => log.push(l),
      run: async () => (++calls === 1 ? 2 : 0),
    });
    expect(calls).toBe(3);
    expect(code).toBe(2);
    expect(log).toContain("  @cesium/ion: type errors");
  });
});
