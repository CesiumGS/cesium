// The affected-tests gate's lists (test/affected.ts, CS-1480): every test
// that reads or runs the repository's files from disk is in one, an
// OWN_FILES entry reads nothing beyond its value imports, and each list
// names files and inputs that exist. A SCANS or INPUTS entry is found by
// the detector or marked as kept by hand. The detector is checked on fixture
// trees first.
import { existsSync, globSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  foundInputs,
  INPUTS,
  kindUnder,
  LISTED_IN,
  listedProblems,
  OWN_FILES,
  ownFilesProblems,
  readsRepository,
  SCANS,
} from "./affected.ts";
import { readUnder, testFiles, type ReadFile } from "./projects.ts";

const root = join(import.meta.dirname, "..");

/** A ReadFile over files given by path. */
const tree =
  (files: Record<string, string>): ReadFile =>
  (path) =>
    files[path];

/** A call, built so this file's own text has none. */
const call = (name: string, args: string) => `${name}(${args});\n`;

describe("what the detector finds", () => {
  const files: Record<string, string> = {
    "test/walk.test.ts": `const repo = new URL("..", import.meta.url);\n${call("readdir" + "Sync", "join(repo, 'packages')")}`,
    "test/helper.test.ts": 'import { all } from "./walker.ts";\n',
    "test/walker.ts": `const src = join(import.meta.dirname, "../packages/core/src");\n${call("readdir" + "Sync", "src")}`,
    "test/shader.test.ts": call(
      "readFile" + "Sync",
      'new URL("../packages/core/src/shaders/surface.slang", import.meta.url)',
    ),
    "test/text.test.ts": `import type { X } from "../packages/core/src/x.ts";\n${call("readFile" + "Sync", 'new URL("../packages/core/src/x.ts", import.meta.url)')}`,
    "test/imported.test.ts": `import { x } from "../packages/core/src/x.ts";\n${call("readFile" + "Sync", 'new URL("../packages/core/src/x.ts", import.meta.url)')}`,
    "test/spawn.test.ts": `const cli = new URL("../bench/cli.mjs", import.meta.url);\n${call("execFile" + "Sync", "process.execPath, [cli]")}`,
    "test/joined.test.ts": `const root = new URL("..", import.meta.url);\n${call("readFile" + "Sync", 'join(root, "packages", "ui", "src", "Viewer.ts")')}`,
    "test/temp.test.ts": call("readdir" + "Sync", "mkdtempSync(tmp)"),
    "test/pure.test.ts": 'import { x } from "../packages/core/src/x.ts";\n',
  };
  const kinds: Record<string, "file" | "dir"> = {
    packages: "dir",
    "packages/core/src": "dir",
    "packages/core/src/x.ts": "file",
    "packages/core/src/shaders/surface.slang": "file",
    "bench/cli.mjs": "file",
  };
  const kindOf = (p: string) => kinds[p];
  const found = readsRepository(Object.keys(files), tree(files), kindOf);

  it("finds a walk of the repository, in the file or a test/ helper", () => {
    expect(found.get("test/walk.test.ts")).toMatchObject({
      kind: "walks",
      via: "test/walk.test.ts",
    });
    expect(found.get("test/helper.test.ts")).toMatchObject({
      kind: "walks",
      via: "test/walker.ts",
      paths: ["packages/core/src"],
    });
  });

  it("finds a read of any repository file, a module's text included, and a script it runs", () => {
    expect(found.get("test/shader.test.ts")).toMatchObject({
      kind: "reads",
      paths: ["packages/core/src/shaders/surface.slang"],
    });
    expect(found.get("test/text.test.ts")).toMatchObject({
      paths: ["packages/core/src/x.ts"],
      imports: [],
    });
    expect(found.get("test/spawn.test.ts")?.paths).toEqual(["bench/cli.mjs"]);
  });

  it("leaves out walks of other folders and plain imports", () => {
    expect(found.has("test/temp.test.ts")).toBe(false);
    expect(found.has("test/pure.test.ts")).toBe(false);
  });

  it("lets an OWN_FILES entry stand only when it reads nothing beyond its value imports", () => {
    const own = [
      "test/imported.test.ts",
      "test/text.test.ts",
      "test/spawn.test.ts",
      "test/helper.test.ts",
    ].map((file) => ({ file, why: "planted" }));
    expect(ownFilesProblems(found, own, kindOf)).toEqual([
      "test/text.test.ts reads packages/core/src/x.ts, which it doesn't import",
      "test/spawn.test.ts reads bench/cli.mjs, which it doesn't import",
      "test/helper.test.ts reads packages/core/src, which it doesn't import",
    ]);
  });

  it("refuses a stale OWN_FILES entry, and one whose paths the detector can't name", () => {
    expect(found.get("test/joined.test.ts")).toMatchObject({ paths: [] });
    const own = ["test/pure.test.ts", "test/joined.test.ts"].map((file) => ({
      file,
      why: "planted",
    }));
    expect(ownFilesProblems(found, own, kindOf)).toEqual([
      "test/pure.test.ts isn't found by the detector: the entry is stale",
      "test/joined.test.ts reads paths the detector can't name: list it in SCANS or INPUTS",
    ]);
  });

  it("refuses a stale SCANS or INPUTS entry, and a hand mark on a test the detector finds", () => {
    const listed = [
      { file: "test/walk.test.ts", why: "found" },
      { file: "test/pure.test.ts", why: "stale: not found" },
      { file: "test/pure.test.ts", why: "kept by hand", hand: true as const },
      {
        file: "test/walk.test.ts",
        why: "marked but found",
        hand: true as const,
      },
    ];
    expect(listedProblems(found, listed)).toEqual([
      "test/pure.test.ts isn't found by the detector: the entry is stale, or mark it hand",
      "test/walk.test.ts is found by the detector: drop its hand mark",
    ]);
  });

  it("gives the gate each found test's paths, a folder as a glob, a top-level folder left out", () => {
    const inputs = foundInputs(found, kindOf);
    expect(inputs.find((i) => i.file === "test/walk.test.ts")).toBeUndefined();
    expect(
      inputs.find((i) => i.file === "test/helper.test.ts")?.inputs,
    ).toEqual(["packages/core/src/**"]);
    expect(inputs.find((i) => i.file === "test/text.test.ts")?.inputs).toEqual([
      "packages/core/src/x.ts",
    ]);
  });
});

/** A problem line that starts with a test file, with the fragments that list it. */
const naming = (lines: readonly string[]): string[] =>
  lines.map((line) => {
    const file = /^\S+\.test\.ts/.exec(line)?.[0];
    const fragments = file ? LISTED_IN.get(file) : undefined;
    return fragments
      ? `${line} (edit test/registry/affected/${fragments.join(" or test/registry/affected/")})`
      : line;
  });

describe("the lists, on the repository's own tests", () => {
  const tests = testFiles(root);
  const listed = [...SCANS, ...INPUTS, ...OWN_FILES];
  const found = readsRepository(tests, readUnder(root), kindUnder(root));

  it("hold every test that reads the repository from disk", () => {
    const named = new Set(listed.map((l) => l.file));
    const missing = [...found]
      .filter(([file]) => !named.has(file))
      .map(([file, r]) => `${file} (${r.kind}, in ${r.via})`);
    // Add each to a fragment of your own in test/registry/affected/scans/,
    // inputs/ or ownFiles/, by what it reads.
    expect(missing).toEqual([]);
  });

  it("keep in OWN_FILES only tests that read nothing beyond their value imports", () => {
    // Move each to a fragment in test/registry/affected/scans/ or inputs/: `vitest related` never finds what it reads.
    expect(naming(ownFilesProblems(found, OWN_FILES, kindUnder(root)))).toEqual(
      [],
    );
  });

  it("keep in SCANS and INPUTS only tests the detector finds, or marks as kept by hand", () => {
    // Drop a stale entry from its fragment, or mark one the detector can't read with `hand`.
    expect(naming(listedProblems(found, [...SCANS, ...INPUTS]))).toEqual([]);
  });

  it("name each file once, and only files that exist", () => {
    const files = listed.map((l) => l.file);
    // Each repeat names the fragments in test/registry/affected/ that list it.
    expect(
      files
        .filter((f, i) => files.indexOf(f) !== i)
        .map((f) => `${f} is in ${LISTED_IN.get(f)?.join(" and ")}`),
    ).toEqual([]);
    expect(naming(files.filter((f) => !existsSync(join(root, f))))).toEqual([]);
  });

  it("give each input a glob that matches a file", () => {
    const stale = INPUTS.flatMap((i) =>
      i.inputs
        .filter((glob) => globSync(glob, { cwd: root }).length === 0)
        .map((glob) => `${i.file}: ${glob}`),
    );
    expect(naming(stale)).toEqual([]);
  });

  it("scan with the source-scanning tests CS-1442 missed, and their neighbors", () => {
    const scans = SCANS.map((s) => s.file);
    for (const file of [
      "test/seams.test.ts",
      "test/importBoundary.test.ts",
      "test/gpuDestroySeam.test.ts",
      "test/threadProtocol.test.ts",
      "test/handbookData.test.ts",
      "test/layerKnowledge.test.ts",
      "test/packedChecks.test.ts",
      "test/renderFeatureSeams.test.ts",
      "test/apiMoves.test.ts",
      "test/lazyIr.test.ts",
      "test/work.test.ts",
    ]) {
      expect(scans).toContain(file);
    }
  });
});
