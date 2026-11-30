// The affected-tests gate (scripts/affectedTests.mjs, CS-1480, CS-1549):
// what a commit's gate runs and why, on fixture lists and a fake `vitest
// related`; which changes run the whole suite, from Vitest's own view of
// the repository's config; and which files a change touches, on a fixture
// git repository.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  HEAVY_ABOVE,
  INSTALL_TRIGGERS,
  UsageError,
  WORKERS,
  checkFiles,
  closureUnder,
  commitChanges,
  describePlan,
  fitsGlob,
  fullSuiteTrigger,
  labAdviceOf,
  main,
  mergeInputs,
  parseArgs,
  planOf,
  setupPathsOf,
  vitestGraph,
  type Plan,
} from "../scripts/affectedTests.mjs";

/** The tests a fake `vitest related` finds for each source file. */
const GRAPH: Record<string, string[]> = {
  "packages/core/src/math/vec3.ts": [
    "test/vec3.test.ts",
    "test/camera.test.ts",
    "test/data/frames.test.ts",
  ],
  "packages/core/src/scene/Camera.ts": ["test/camera.test.ts"],
  "packages/frames/src/sky.ts": ["test/sky.test.ts", "test/data/sky.test.ts"],
  "packages/core/src/shaders/surface.slang": [],
  "test/vec3.test.ts": ["test/vec3.test.ts"],
  "packages/core/src/flaky.ts": ["test/flaky.test.ts", "test/vec3.test.ts"],
};

/** A fake `vitest related`, which records what it was asked. */
function fakeRelated() {
  const asked: string[][] = [];
  const related = async (files: readonly string[]) => {
    asked.push([...files]);
    return [...new Set(files.flatMap((f) => GRAPH[f] ?? []))].sort();
  };
  return { asked, related };
}

const lists = {
  scans: [{ file: "test/seams.test.ts", why: "walks the packages" }],
  inputs: [
    {
      file: "test/shader.test.ts",
      why: "reads surface.slang as text",
      inputs: ["packages/core/src/shaders/surface.slang"],
    },
    {
      file: "test/work.test.ts",
      why: "reads the work items",
      inputs: ["work/**"],
    },
  ],
  quarantined: ["test/flaky.test.ts"],
  triggers: [
    { file: "vite.config.ts", why: "imported by the Vitest config" },
    { file: "test/unitSetup.ts", why: "a test project's setup" },
    { glob: "**/package.json/**", why: "one of Vitest's rerun triggers" },
    ...INSTALL_TRIGGERS,
  ],
};

const files = (plan: Plan) => plan.files.map((f) => f.file);
const why = (plan: Plan, file: string) =>
  plan.files.find((f) => f.file === file)?.why;

describe("a commit's gate", () => {
  it("runs one module's related tests, the scans and the tests that read it, not the whole suite", async () => {
    const { asked, related } = fakeRelated();
    const camera = await planOf({
      changed: ["packages/core/src/scene/Camera.ts"],
      related,
      ...lists,
    });
    expect(asked).toEqual([["packages/core/src/scene/Camera.ts"]]);
    expect(camera.full).toBeNull();
    expect(files(camera)).toEqual([
      "test/camera.test.ts",
      "test/seams.test.ts",
    ]);
    expect(why(camera, "test/camera.test.ts")).toEqual([
      "reached by the changed files' imports",
    ]);
    expect(why(camera, "test/seams.test.ts")).toEqual([
      "scans the repository: walks the packages",
    ]);
    const shader = await planOf({
      changed: ["packages/core/src/shaders/surface.slang"],
      ...fakeRelated(),
      ...lists,
    });
    expect(files(shader)).toEqual([
      "test/seams.test.ts",
      "test/shader.test.ts",
    ]);
    expect(why(shader, "test/shader.test.ts")).toEqual([
      "reads packages/core/src/shaders/surface.slang: reads surface.slang as text",
    ]);
  });

  it("names a changed test file as changed", async () => {
    const plan = await planOf({
      changed: ["test/vec3.test.ts"],
      ...fakeRelated(),
      ...lists,
    });
    expect(why(plan, "test/vec3.test.ts")).toEqual(["changed"]);
  });

  it("runs the whole suite for a change to the Vitest config, a project's setup, a manifest or the lockfile", async () => {
    for (const [file, reason] of [
      ["vite.config.ts", "imported by the Vitest config"],
      ["test/unitSetup.ts", "a test project's setup"],
      ["package.json", "one of Vitest's rerun triggers"],
      ["packages/core/package.json", "one of Vitest's rerun triggers"],
      ["pnpm-lock.yaml", "the lockfile"],
    ] as const) {
      const { asked, related } = fakeRelated();
      const plan = await planOf({
        changed: ["packages/core/src/math/vec3.ts", file],
        related,
        ...lists,
      });
      expect(plan.full, file).toEqual({ file, why: reason });
      expect(plan.files).toEqual([]);
      expect(asked).toEqual([]);
      expect(describePlan(plan)).toContain(
        `the full suite: ${file} is ${reason}`,
      );
    }
  });

  it("never runs a data test unless frames, time or crs changed, and then only through test:data", async () => {
    const core = await planOf({
      changed: ["packages/core/src/math/vec3.ts"],
      ...fakeRelated(),
      ...lists,
    });
    expect(files(core).filter((f) => f.startsWith("test/data/"))).toEqual([]);
    expect(core.data).toEqual({ run: false, because: [] });
    const frames = await planOf({
      changed: ["packages/frames/src/sky.ts"],
      ...fakeRelated(),
      ...lists,
    });
    expect(files(frames)).toEqual(["test/seams.test.ts", "test/sky.test.ts"]);
    expect(frames.data).toEqual({
      run: true,
      because: ["packages/frames/src/sky.ts"],
    });
    expect(describePlan(frames)).toContain(
      "then the whole npm run test:data (it needs the setup store): packages/frames/src/sky.ts",
    );
  });

  it("plans the whole test:data for a change to a data test, and runs no data test in the first run", async () => {
    const plan = await planOf({
      changed: ["test/data/frames.test.ts"],
      ...fakeRelated(),
      ...lists,
    });
    expect(files(plan).filter((f) => f.startsWith("test/data/"))).toEqual([]);
    expect(plan.data).toEqual({
      run: true,
      because: ["test/data/frames.test.ts"],
    });
    expect(describePlan(plan)).toContain(
      "then the whole npm run test:data (it needs the setup store): test/data/frames.test.ts is in packages/frames, packages/time, packages/crs or test/data",
    );
    expect(describePlan(plan)).not.toContain("alone");
  });

  it("never runs a quarantined file", async () => {
    const plan = await planOf({
      changed: ["packages/core/src/flaky.ts"],
      ...fakeRelated(),
      ...lists,
    });
    expect(files(plan)).toEqual(["test/seams.test.ts", "test/vec3.test.ts"]);
  });

  it("calls a run above the bound heavy work, counting related and input tests, not the scans", async () => {
    const at = (heavyAbove: number) =>
      planOf({
        changed: ["packages/core/src/math/vec3.ts"],
        heavyAbove,
        ...fakeRelated(),
        ...lists,
      });
    // Two related tests (the data test doesn't run) and one scan.
    expect((await at(2)).heavy).toBe(false);
    expect((await at(1)).heavy).toBe(true);
    expect(describePlan(await at(1), { heavyAbove: 1 })).toContain(
      "more than 1 related and input tests: heavy work",
    );
  });

  it("runs the scans alone for a commit with nothing changed, and says so", async () => {
    const { asked, related } = fakeRelated();
    const plan = await planOf({ changed: [], related, ...lists });
    expect(plan.empty).toBe(true);
    expect(files(plan)).toEqual(["test/seams.test.ts"]);
    expect(asked).toEqual([]);
    expect(describePlan(plan)).toContain(
      "the change touches nothing against its base: the scans alone",
    );
  });

  it("merges the detector's inputs into the hand list, one entry a file, none for a scan", () => {
    expect(
      mergeInputs(
        [{ file: "test/a.test.ts", why: "hand", inputs: ["x/**"] }],
        [
          { file: "test/a.test.ts", why: "found", inputs: ["x/**", "y.ts"] },
          { file: "test/b.test.ts", why: "found", inputs: ["z.ts"] },
          { file: "test/seams.test.ts", why: "found", inputs: ["w.ts"] },
        ],
        lists.scans,
      ),
    ).toEqual([
      { file: "test/a.test.ts", why: "hand", inputs: ["x/**", "y.ts"] },
      { file: "test/b.test.ts", why: "found", inputs: ["z.ts"] },
    ]);
  });
});

describe("the Lab advice", () => {
  it("prints the Lab suites a rendering change calls for", async () => {
    const plan = await planOf({
      changed: [
        "packages/core/src/shaders/surface.slang",
        "packages/core/src/globe/Globe.ts",
      ],
      ...fakeRelated(),
      ...lists,
    });
    const suites = plan.lab.map((l) => l.suite);
    expect(suites).toEqual(
      expect.arrayContaining([
        "parity",
        "models",
        "suite images",
        "globe",
        "imagery",
      ]),
    );
    expect(suites).not.toContain("tileset");
    const text = describePlan(plan);
    expect(text).toContain(
      "dyno lab parity: packages/core/src/shaders/surface.slang",
    );
    expect(text).toContain("dyno suite images:");
    expect(text).toContain("dyno lab globe: packages/core/src/globe/Globe.ts");
  });

  it("calls for parity on any engine change outside the non-rendering files", () => {
    const suites = (file: string) => labAdviceOf([file]).map((l) => l.suite);
    for (const file of [
      "packages/core/src/webgl2/device.ts",
      "packages/core/src/scene/RenderContext.ts",
      "packages/core/src/scene/pick.ts",
      "packages/core/src/vector/ModelPool.ts",
      "packages/core/src/io/composite.ts",
      "packages/core/src/profile/look.ts",
      "packages/core/src/profile/webgl2Rules.ts",
      "packages/core/src/query/drawBackend.ts",
      "parity/flip.ts",
    ]) {
      expect(suites(file), file).toContain("parity");
    }
    expect(suites("packages/core/src/gltf/GltfSource.ts")).toContain("models");
    expect(suites("packages/core/src/scene/CustomShader.ts")).toContain(
      "customShader",
    );
    expect(suites("packages/core/src/scene/tileSelection.ts")).toContain(
      "selection",
    );
    expect(suites("parity/customShader.ts")).toEqual([
      "parity",
      "customShader",
    ]);
    for (const file of [
      "packages/core/src/thread/protocol.ts",
      "packages/core/src/core/Emitter.ts",
      "packages/core/src/query/terrainBackend.ts",
      "packages/frames/src/sky.ts",
      "scripts/staleNames.mjs",
    ]) {
      expect(suites(file), file).toEqual([]);
    }
  });
});

describe("the whole suite's triggers, from Vitest's view of the config", () => {
  let graph: Awaited<ReturnType<typeof vitestGraph>>;
  beforeAll(async () => {
    graph = await vitestGraph(join(import.meta.dirname, ".."));
  });
  afterAll(() => graph.close());

  it("name the config's imports, each project's setup and Vitest's rerun triggers", () => {
    const named = graph.triggers.flatMap((t) =>
      t.file !== undefined ? [t.file] : [],
    );
    for (const file of [
      "vite.config.ts",
      "test/projects.ts",
      "test/quarantine.ts",
      "test/unitSetup.ts",
      "test/globalsSnapshot.ts",
    ]) {
      expect(named, file).toContain(file);
    }
    for (const file of [
      "package.json",
      "packages/core/package.json",
      "pnpm-lock.yaml",
    ]) {
      expect(fullSuiteTrigger([file], graph.triggers), file).not.toBeNull();
    }
    expect(
      fullSuiteTrigger(["packages/core/src/math/vec3.ts"], graph.triggers),
    ).toBeNull();
  });
});

describe("the setup files' closure", () => {
  const tree: Record<string, string> = {
    "test/setup.ts": `import { a } from "../scripts/helper.mjs";\nimport type { T } from "./types.ts";\nimport "./side";\n`,
    "scripts/helper.mjs": `import "./deep";\nexport const a = 1;\n`,
    "scripts/deep.ts": `import { z } from "bare-package";\n`,
    "test/side.ts": "",
    "test/types.ts": "",
    "test/other.ts": "",
  };
  const read = (path: string) => tree[path];

  it("follows a setup file's relative imports wherever they land, and leaves out type imports and packages", () => {
    expect(closureUnder("/unused", ["test/setup.ts"], read)).toEqual([
      "scripts/deep.ts",
      "scripts/helper.mjs",
      "test/setup.ts",
      "test/side.ts",
    ]);
  });

  it("takes each project's setupFiles and globalSetup, in any form, inside the repository", () => {
    const inside = (path: string) => (path.startsWith("/") ? undefined : path);
    expect(
      setupPathsOf(
        [
          { setupFiles: ["a.ts"], globalSetup: "g.ts" },
          { setupFiles: "b.ts", globalSetup: ["h.ts", "/outside/i.ts"] },
          {},
        ],
        inside,
      ),
    ).toEqual(["a.ts", "g.ts", "b.ts", "h.ts"]);
  });
});

describe("the gate's glob matcher", () => {
  it("agrees with Node's matchesGlob on the gate's, the lists' and Vitest's globs, a trailing /** taking its folder too", () => {
    const globs = [
      "packages/core/src/**",
      "packages/core/src/**/*.slang",
      "examples/**/*.slang",
      "packages/core/src/io/gltf*.ts",
      "**/package.json/**",
      "**/{vitest,vite}.config.*/**",
      "pnpm-lock.yaml",
      "packages/*/package.json",
      "test/fixtures/1x/**",
      "bench/suite/commands/*.mjs",
      "work/**",
      "src/?.ts",
      "src/a?.ts",
      "src/**/*.slang",
      "a/**/b/**/c.ts",
      "src/**/x",
      "?",
    ];
    const paths = [
      "packages/core/src/a.ts",
      "packages/core/src/shaders/surface.slang",
      "examples/a/b.slang",
      "packages/core/src/io/gltfParse.ts",
      "packages/core/src/io/glb.ts",
      "package.json",
      "packages/core/package.json",
      "vite.config.ts",
      "a/vitest.config.mjs",
      "pnpm-lock.yaml",
      "pnpm-lockXyaml",
      "test/fixtures/1x/a/b.b3dm",
      "bench/suite/commands/x.mjs",
      "bench/suite/commands/a/x.mjs",
      "work/items/CS-1.md",
      "work",
      "src/a.ts",
      "src/ab.ts",
      "src/abc.ts",
      "src/a.slang",
      "src/x/y/a.slang",
      "src/x",
      "src/y/x",
      "a/b/c.ts",
      "a/q/b/r/c.ts",
      "a/b/b/c.ts",
      "x",
      "xy",
    ];
    const differ = globs.flatMap((glob) =>
      paths
        .filter((path) => {
          // A trailing /** takes the folder itself too, as Vitest means it.
          const node =
            matchesGlob(path, glob) ||
            (glob.endsWith("/**") && matchesGlob(path, glob.slice(0, -3)));
          return fitsGlob(path, glob) !== node;
        })
        .map((path) => `${glob} on ${path}`),
    );
    expect(differ).toEqual([]);
  });

  it("matches dotfiles with a wildcard, as Vitest's rerun triggers do (dot: true)", () => {
    // Node's matchesGlob skips them, so these are stated, not compared.
    expect(fitsGlob(".eslintrc", "*")).toBe(true);
    expect(fitsGlob("src/.hidden.ts", "src/*")).toBe(true);
    expect(fitsGlob("a/.hidden/x.ts", "**/*.ts")).toBe(true);
    expect(fitsGlob("pkg/.eslintrc", "**/.eslintrc")).toBe(true);
    expect(fitsGlob(".github/workflows/x.yml", ".github/**")).toBe(true);
    expect(fitsGlob(".md", "*.md")).toBe(true);
    expect(fitsGlob("x/.md", "*.md")).toBe(false);
  });
});

describe("the gate's arguments", () => {
  it("gives the gate two workers and the bound by default", () => {
    expect(parseArgs([])).toMatchObject({
      maxWorkers: WORKERS,
      heavyAbove: HEAVY_ABOVE,
    });
  });

  it("takes files, a bound, a plan, and Vitest's arguments after --", () => {
    expect(
      parseArgs([
        "--files",
        "a.ts",
        "./b/c.ts",
        "--heavy-above",
        "9",
        "--plan",
        "--json",
        "--",
        "--bail=1",
      ]),
    ).toMatchObject({
      files: ["a.ts", "b/c.ts"],
      heavyAbove: 9,
      plan: true,
      json: true,
      vitest: ["--bail=1"],
    });
  });

  it("refuses what it doesn't take, a train's options among them, saying how it is used", () => {
    for (const argv of [
      ["--nope"],
      ["--train", "a"],
      ["--tip", "y"],
      ["--files"],
      ["--files", "a", "--base", "x"],
      ["--heavy-above", "many"],
      ["--files", "../outside.ts"],
      ["--files", ".."],
      ["--files", "."],
      ["--files", "a/../.."],
      ["--files", "a\nb.ts"],
      ["--files", "x".repeat(2000)],
    ]) {
      expect(() => parseArgs(argv), argv.join(" ")).toThrow(UsageError);
    }
    expect(() => parseArgs(["--nope"])).toThrow(
      /usage: node scripts\/affectedTests\.mjs/,
    );
  });
});

describe("the files a change touches, on a fixture repository", () => {
  let repo: string;
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.test",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  const commit = (file: string, text: string) => {
    writeFileSync(join(repo, file), text);
    git("add", "--", file);
    git("commit", "-q", "-m", `change ${file}`, "--", file);
  };

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), "affected-tests-"));
    git("init", "-q", "-b", "trunk");
    commit("a.ts", "a\n");
    commit("b.ts", "b\n");
    git("switch", "-q", "-c", "one");
    commit("a.ts", "a1\n");
    git("mv", "b.ts", "moved.ts");
    git("commit", "-q", "-m", "move b");
    git("switch", "-q", "trunk");
    commit("c.ts", "c\n"); // main moves on: not the branch's change
    git("switch", "-q", "one");
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it("a commit's change is the working tree against the merge base, both sides of a move, untracked files too", () => {
    writeFileSync(join(repo, "a.ts"), "a changed, not committed\n");
    writeFileSync(join(repo, "new.ts"), "untracked\n");
    try {
      expect(commitChanges(repo, "trunk")).toEqual([
        "a.ts",
        "b.ts",
        "moved.ts",
        "new.ts",
      ]);
    } finally {
      git("checkout", "-q", "--", "a.ts");
      rmSync(join(repo, "new.ts"));
    }
  });

  it("refuses --files that are neither in the tree nor in git", () => {
    expect(() => checkFiles(repo, ["a.ts", "moved.ts"])).not.toThrow();
    git("rm", "-q", "moved.ts");
    try {
      // Deleted in the tree, still in git at HEAD: its importers still run.
      expect(() => checkFiles(repo, ["moved.ts"])).not.toThrow();
      expect(() => checkFiles(repo, ["a.ts", "moved.tss"])).toThrow(
        /neither in the tree nor in git: moved\.tss/,
      );
    } finally {
      git("reset", "-q", "HEAD", "--", "moved.ts");
      git("checkout", "-q", "--", "moved.ts");
    }
  });
});

describe("the gate's run", () => {
  /** What a run started, and what the environment held when it started. */
  interface Started {
    command: string;
    args: string[];
    framesData: string | undefined;
  }

  /** `main` over a fake Vitest graph and a fake process runner. */
  async function gate(argv: string[], related: string[]) {
    const started: Started[] = [];
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const before = process.env.FRAMES_DATA;
    delete process.env.FRAMES_DATA;
    try {
      const code = await main(argv, {
        run: async (command: string, args: string[]) => {
          started.push({
            command,
            args: [...args],
            framesData: process.env.FRAMES_DATA,
          });
          return 0;
        },
        graph: async () => ({
          triggers: INSTALL_TRIGGERS,
          related: async () => related,
          close: async () => {},
        }),
        wait: async () => {},
        nice: () => {},
      });
      return { code, started, after: process.env.FRAMES_DATA };
    } finally {
      log.mockRestore();
      if (before === undefined) {
        delete process.env.FRAMES_DATA;
      } else {
        process.env.FRAMES_DATA = before;
      }
    }
  }

  it("sets no FRAMES_DATA, and keeps every data file out of its first run", async () => {
    const run = await gate(
      ["--files", "packages/frames/src/index.ts"],
      ["test/a.test.ts", "test/data/skyPack.test.ts"],
    );
    expect(run.code).toBe(0);
    expect(run.started.map((s) => s.command)).toEqual([
      process.execPath,
      "npm",
    ]);
    const [tests, data] = run.started;
    expect(tests!.args).toEqual(
      expect.arrayContaining([
        "run",
        "--project",
        "unit",
        "--project",
        "unit-isolated",
        "--project",
        "integration",
        "test/a.test.ts",
      ]),
    );
    expect(tests!.args.filter((a) => a.startsWith("test/data/"))).toEqual([]);
    expect(data!.args.slice(0, 3)).toEqual(["run", "test:data", "--"]);
    // The package script sets FRAMES_DATA for its own run; the gate sets none.
    expect(run.started.map((s) => s.framesData)).toEqual([
      undefined,
      undefined,
    ]);
    expect(run.after).toBeUndefined();
  });

  it("runs the whole test:data, no data file named, for a changed data test", async () => {
    const run = await gate(["--files", "test/data/skyPack.test.ts"], []);
    const [tests, data] = run.started;
    expect(tests!.args.filter((a) => a.startsWith("test/data/"))).toEqual([]);
    expect(data!.command).toBe("npm");
    expect(data!.args).toEqual([
      "run",
      "test:data",
      "--",
      expect.stringMatching(/^--maxWorkers=\d+$/),
    ]);
    expect(run.started.map((s) => s.framesData)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it("runs no test:data for a change outside frames, time and crs", async () => {
    const run = await gate(["--files", "packages/core/src/math/vec3.ts"], []);
    expect(run.started.map((s) => s.command)).toEqual([process.execPath]);
  });
});
