// The registry tests take their rows from fragments (CS-1496): a branch that
// adds a type, an example, a folder or a move adds a file of its own and edits
// no shared table, so sibling branches merge in either order and both stay
// green. This plays two such branches in a throwaway git repository and
// checks the merged rows.
//
// Hermetic: a temporary repository with its own identity, no network, no
// state of the real repository's git. The registries' folders are copied in
// whole, so the fragments that exist today are the base of both branches.
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  checkApiFragmentFiles,
  joinApiRows,
  type ApiRow,
} from "../handbook/src/apiMap.ts";
import {
  checkProtocol,
  type SurfaceRow,
} from "../packages/core/src/thread/protocol.ts";
import { loadGroupFragments } from "../scripts/apiGroups.mjs";
import { repo } from "./packageGraph.ts";
import { loadAffectedLists } from "./registry/affected/index.ts";
import { joinRecords, loadFragments } from "./registry/fragments.ts";
import { loadApiMoves } from "./registry/apiMoves/index.ts";
import { loadLayerKnowledge } from "./registry/layerKnowledge/index.ts";
import { loadThreadProtocol } from "./registry/threadProtocol/index.ts";

/** The folders a branch adds fragments to, from the repository root. */
const REGISTRY_DIRS = [
  "test/registry",
  "handbook/src/apiMap",
  "handbook/src/apiSources.ts",
  "scripts/apiGroups/rules",
];

const write = (root: string, path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

/** The registry's own files: its loaders and types, which no branch edits to add a row. */
const fragmentFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory()
      ? fragmentFiles(path)
      : entry.name.endsWith(".ts")
        ? [path]
        : [];
  });

describe("a fragment loads from any folder", () => {
  it("imports types only, and the handbook's rows only the shared sources", () => {
    const plainImport = /^import\s+(?!type\b)[^;]*from\s+["']([^"']+)["']/gm;
    const offenders: string[] = [];
    for (const dir of ["test/registry", "handbook/src/apiMap"]) {
      for (const file of fragmentFiles(join(repo, dir))) {
        const name = file.slice(repo.length + 1);
        const isLoader = /\/(index|fragments)\.ts$/.test(name);
        const text = readFileSync(file, "utf8");
        for (const [, specifier] of text.matchAll(plainImport)) {
          const allowed =
            isLoader ||
            (name.startsWith("handbook/src/apiMap/") &&
              specifier === "../apiSources.ts");
          if (!allowed) {
            offenders.push(`${name} imports ${specifier} (use import type)`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("the joins", () => {
  it("name a key two fragments both list", () => {
    const { joined, duplicateKeys } = joinRecords([
      { file: "a.ts", rows: { x: 1, y: 2 } },
      { file: "b.ts", rows: { y: 3, z: 4 } },
    ]);
    expect(joined).toEqual({ x: 1, y: 2, z: 4 });
    expect(duplicateKeys).toEqual(["y is in a.ts and b.ts"]);
  });

  it("put the handbook's rows in the groups' order, then by file", () => {
    const row = (group: ApiRow["group"], note: string): ApiRow => ({
      group,
      status: "same",
      note,
    });
    const rows = joinApiRows({
      "./apiMap/viewer.ts": [row("viewer", "v1"), row("viewer", "v2")],
      "./apiMap/CS-9.ts": [row("math", "m9"), row("viewer", "v9")],
      "./apiMap/math.ts": [row("math", "m1")],
    });
    expect(rows.map((r) => r.note)).toEqual(["v9", "v1", "v2", "m9", "m1"]);
  });
});

describe("a fragment that would be skipped fails the load", () => {
  const dirs = mkdtempSync(join(tmpdir(), "registry-refusals-"));
  afterAll(() => rmSync(dirs, { recursive: true, force: true }));
  const folder = (name: string, files: Record<string, string>) => {
    const dir = join(dirs, name);
    mkdirSync(dir, { recursive: true });
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), text);
    }
    return dir;
  };
  const ok = "export default { a: 1 };\n";

  it("reads the .ts files of a folder", async () => {
    const dir = folder("plain", { "b.ts": ok, "a.ts": ok });
    expect((await loadFragments(dir)).map((f) => f.file)).toEqual([
      "a.ts",
      "b.ts",
    ]);
  });

  it.each(["x.mts", "x.js", "x.tsx", "x.json"])(
    "refuses %s beside the fragments",
    async (file) => {
      const dir = folder(`stray-${file}`, { "a.ts": ok, [file]: ok });
      await expect(loadFragments(dir)).rejects.toThrow(
        new RegExp(`holds ${file.replace(".", "\\.")}`),
      );
    },
  );

  it("leaves a dotfile alone, and still refuses a .js file beside it", async () => {
    const quiet = folder("dotfile", { "a.ts": ok, ".DS_Store": "x" });
    expect((await loadFragments(quiet)).map((f) => f.file)).toEqual(["a.ts"]);
    const loud = folder("dotfile-and-js", {
      "a.ts": ok,
      ".DS_Store": "x",
      "b.js": ok,
    });
    await expect(loadFragments(loud)).rejects.toThrow(/holds b\.js/);
  });

  it("refuses a subfolder", async () => {
    const dir = folder("nested", { "a.ts": ok, "deeper/b.ts": ok });
    await expect(loadFragments(dir)).rejects.toThrow(/holds deeper/);
  });

  it("refuses a folder that isn't there, unless the caller says it may be missing", async () => {
    const missing = join(dirs, "no-such-folder");
    await expect(loadFragments(missing)).rejects.toThrow(/can't be read/);
    expect(await loadFragments(missing, { optional: true })).toEqual([]);
  });

  it("refuses a move on no list", async () => {
    const root = join(dirs, "moves-root");
    cpSync(join(repo, "test/registry/apiMoves"), root, { recursive: true });
    write(
      root,
      "moves/zz-typo.ts",
      `export default { list: "PROMOTES", move: {} };\n`,
    );
    await expect(loadApiMoves(root)).rejects.toThrow(
      /zz-typo\.ts says "PROMOTES"/,
    );
  });

  it("refuses what the handbook's glob would skip", () => {
    expect(() =>
      checkApiFragmentFiles(["./apiMap/viewer.ts", "./apiMap/math.ts"]),
    ).not.toThrow();
    expect(() => checkApiFragmentFiles(["./apiMap/a.tsx"])).toThrow(
      /holds \.\/apiMap\/a\.tsx/,
    );
    expect(() => checkApiFragmentFiles(["./apiMap/deeper/a.ts"])).toThrow(
      /deeper/,
    );
    expect(() =>
      checkApiFragmentFiles(["./apiMap/a.ts", "./apiMap/.DS_Store"]),
    ).not.toThrow();
    expect(() => checkApiFragmentFiles([])).toThrow(/no fragments/);
  });
});

describe("two branches that each add a fragment", () => {
  const work = mkdtempSync(join(tmpdir(), "registry-fragments-"));
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  const git = (cwd: string, ...args: string[]) => {
    const run = spawnSync(
      "git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      {
        cwd,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH ?? "",
          HOME: work,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
        },
      },
    );
    return { ok: run.status === 0, out: `${run.stdout}${run.stderr}` };
  };

  /** What one branch adds: a fragment in each registry, under its own names. */
  const addBranch = (root: string, tag: string) => {
    const reg = "test/registry";
    write(
      root,
      `${reg}/threadProtocol/names/zz-${tag}.ts`,
      `export default { ".": { type: "BrandNew${tag}" } };\n`,
    );
    // Both branches add a member of the same owner, in a fragment each.
    write(
      root,
      `${reg}/threadProtocol/members/zz-${tag}.ts`,
      `export default { ".": { Camera: { snapshot: "brandNew${tag}" } } };\n`,
    );
    write(
      root,
      `${reg}/layerKnowledge/outside/zz-${tag}.ts`,
      `export default { folder: "folder${tag}", why: "a new folder of the core, placed outside the chain" };\n`,
    );
    write(
      root,
      `${reg}/layerKnowledge/breaches/zz-${tag}.ts`,
      `export default { layer: "Scene core", leaks: { "packages/core/src/scene/new${tag}.ts": ["FrameKey"] }, move: "a move", breaks: "nothing" };\n`,
    );
    write(
      root,
      `${reg}/apiMoves/moves/zz-${tag}.ts`,
      `export default { list: "PROMOTE", move: { id: "P-${tag}", title: "t", today: "t", move: "m", breaks: "b", evidence: [] } };\n`,
    );
    write(
      root,
      `${reg}/apiMoves/reaches/zz-${tag}.ts`,
      `export default { "examples/new${tag}/main.ts": { names: ["X"], move: "P-${tag}" } };\n`,
    );
    write(
      root,
      `${reg}/apiMoves/pathPairs/zz-${tag}.ts`,
      `export default { "examples/new${tag}": 1 };\n`,
    );
    write(
      root,
      `${reg}/apiMoves/bench/zz-${tag}.ts`,
      `export default { "bench/new${tag}.ts": ["core/new${tag}.ts"] };\n`,
    );
    // The API reference's rules, and the affected-tests gate's lists (CS-1602).
    write(
      root,
      `scripts/apiGroups/rules/zz-${tag}.mjs`,
      `export default { rules: [{ entry: ".", from: "core/src/new${tag}/", group: "core.util" }], overrides: { "new${tag}": "core.util" } };\n`,
    );
    write(
      root,
      `${reg}/affected/scans/zz-${tag}.ts`,
      `export default [{ file: "test/new${tag}Scan.test.ts", why: "walks the sources" }];\n`,
    );
    write(
      root,
      `${reg}/affected/inputs/zz-${tag}.ts`,
      `export default [{ file: "test/new${tag}Inputs.test.ts", why: "reads a file", inputs: ["api/surface.txt"] }];\n`,
    );
    write(
      root,
      `${reg}/affected/ownFiles/zz-${tag}.ts`,
      `export default [{ file: "test/new${tag}Own.test.ts", why: "reads only its own folder" }];\n`,
    );
    write(
      root,
      `handbook/src/apiMap/zz-${tag}.ts`,
      `export default [{ group: "viewer", next: ["New${tag}"], status: "new", note: "${tag}" }];\n`,
    );
  };

  /** Everything the registries read, from a tree. */
  async function readAll(root: string) {
    const protocol = await loadThreadProtocol(
      join(root, "test/registry/threadProtocol"),
    );
    const layers = await loadLayerKnowledge(
      join(root, "test/registry/layerKnowledge"),
    );
    const moves = await loadApiMoves(join(root, "test/registry/apiMoves"));
    const apiFragments = await loadFragments<readonly ApiRow[]>(
      join(root, "handbook/src/apiMap"),
    );
    const apiRows = joinApiRows(
      Object.fromEntries(apiFragments.map((f) => [f.file, f.rows])),
    );
    const groups = await loadGroupFragments(
      join(root, "scripts/apiGroups/rules"),
    );
    const affected = await loadAffectedLists(
      join(root, "test/registry/affected"),
    );
    return { protocol, layers, moves, apiRows, groups, affected };
  }

  /** A surface that lists every row of the table, so only mismatches between fragments show. */
  const surfaceOf = (
    rows: readonly { entry: string; name: string }[],
  ): SurfaceRow[] =>
    rows.map(({ entry, name }) => ({ entry, name, kind: "interface" }));

  it("merge in either order with no conflict, and the merged rows hold both", async () => {
    const base = join(work, "base");
    for (const path of REGISTRY_DIRS) {
      cpSync(join(repo, path), join(base, path), { recursive: true });
    }
    expect(git(base, "init", "-q", "-b", "main").ok).toBe(true);
    expect(git(base, "add", "-A").ok).toBe(true);
    expect(git(base, "commit", "-q", "-m", "base").ok).toBe(true);

    for (const tag of ["A", "B"]) {
      expect(git(base, "checkout", "-q", "-b", tag, "main").ok).toBe(true);
      addBranch(base, tag);
      expect(git(base, "add", "-A").ok).toBe(true);
      expect(git(base, "commit", "-q", "-m", `branch ${tag}`).ok).toBe(true);
    }

    const merged: Awaited<ReturnType<typeof readAll>>[] = [];
    for (const [from, other] of [
      ["A", "B"],
      ["B", "A"],
    ] as const) {
      const into = `into-${from}`;
      expect(git(base, "checkout", "-q", "-b", into, from).ok).toBe(true);
      const merge = git(base, "merge", "--no-edit", other);
      expect(merge.out, `${other} into ${from}`).not.toMatch(/CONFLICT/);
      expect(merge.ok, merge.out).toBe(true);
      merged.push(await readAll(base));
    }

    // The same rows whichever branch merged first.
    expect(merged[0]!.groups.rules.length).toBe(merged[1]!.groups.rules.length);
    expect(merged[0]!.affected.scans.length).toBe(
      merged[1]!.affected.scans.length,
    );
    expect(merged[0]!.protocol.protocol.length).toBe(
      merged[1]!.protocol.protocol.length,
    );
    for (const m of merged) {
      const names = m.protocol.protocol.map((r) => r.name);
      expect(names).toEqual(expect.arrayContaining(["BrandNewA", "BrandNewB"]));
      const members = m.protocol.members.map((r) => `${r.owner}.${r.name}`);
      expect(members).toEqual(
        expect.arrayContaining(["Camera.brandNewA", "Camera.brandNewB"]),
      );
      // Every row is a name of the surface and listed once: both fragments agree.
      expect(
        checkProtocol(surfaceOf(m.protocol.protocol), m.protocol.protocol),
      ).toEqual({
        unclassified: [],
        stale: [],
        duplicated: [],
        misclassified: [],
      });
      expect(m.layers.outside.map((o) => o.folder)).toEqual(
        expect.arrayContaining(["folderA", "folderB"]),
      );
      expect(m.layers.known.length).toBeGreaterThanOrEqual(2);
      expect(m.moves.promote.map((p) => p.id)).toEqual(
        expect.arrayContaining(["P-A", "P-B"]),
      );
      expect(Object.keys(m.moves.knownReaches)).toEqual(
        expect.arrayContaining([
          "examples/newA/main.ts",
          "examples/newB/main.ts",
        ]),
      );
      expect(Object.keys(m.moves.pathReachPairs)).toEqual(
        expect.arrayContaining(["examples/newA", "examples/newB"]),
      );
      expect(Object.keys(m.moves.benchReaches)).toEqual(
        expect.arrayContaining(["bench/newA.ts", "bench/newB.ts"]),
      );
      expect(m.moves.duplicateKeys).toEqual([]);
      // Two branches that each add a rule, and each add an entry to a list.
      expect(m.groups.rules.map((r) => `${r.from} in ${r.fragment}`)).toEqual(
        expect.arrayContaining([
          "core/src/newA/ in zz-A.mjs",
          "core/src/newB/ in zz-B.mjs",
        ]),
      );
      expect(Object.keys(m.groups.overrides)).toEqual(
        expect.arrayContaining(["newA", "newB"]),
      );
      expect(m.groups.duplicates).toEqual([]);
      expect(m.affected.scans.map((e) => e.file)).toEqual(
        expect.arrayContaining([
          "test/newAScan.test.ts",
          "test/newBScan.test.ts",
        ]),
      );
      expect(m.affected.inputs.map((e) => e.file)).toEqual(
        expect.arrayContaining([
          "test/newAInputs.test.ts",
          "test/newBInputs.test.ts",
        ]),
      );
      expect(m.affected.ownFiles.map((e) => e.file)).toEqual(
        expect.arrayContaining([
          "test/newAOwn.test.ts",
          "test/newBOwn.test.ts",
        ]),
      );
      expect(m.apiRows.map((r) => r.note)).toEqual(
        expect.arrayContaining(["A", "B"]),
      );
    }
    expect(merged[0]!.apiRows.map((r) => r.note).sort()).toEqual(
      merged[1]!.apiRows.map((r) => r.note).sort(),
    );
  }, 60_000);

  it("a row for a name that isn't there fails, so a fragment can't go stale", async () => {
    const root = join(work, "stale");
    cpSync(join(work, "base/test/registry"), join(root, "test/registry"), {
      recursive: true,
    });
    const { protocol } = await loadThreadProtocol(
      join(root, "test/registry/threadProtocol"),
    );
    const surface = surfaceOf(protocol).filter((r) => r.name !== "Engine");
    expect(checkProtocol(surface, protocol).stale).toEqual([
      ". Engine is not in the surface map",
    ]);
  });

  it("a name two fragments both list fails by name", async () => {
    const root = join(work, "twice");
    cpSync(join(work, "base/test/registry"), join(root, "test/registry"), {
      recursive: true,
    });
    write(
      root,
      "test/registry/threadProtocol/names/zz-twice.ts",
      `export default { ".": { local: "Engine" } };\n`,
    );
    const { protocol } = await loadThreadProtocol(
      join(root, "test/registry/threadProtocol"),
    );
    expect(checkProtocol(surfaceOf(protocol), protocol).duplicated).toEqual([
      ". Engine is listed 2 times (engine, local)",
    ]);
  });

  it("a rule or an override two fragments both give fails, naming both files", async () => {
    const root = join(work, "rules-twice");
    cpSync(join(work, "base/scripts"), join(root, "scripts"), {
      recursive: true,
    });
    write(
      root,
      "scripts/apiGroups/rules/zz-twice.mjs",
      `export default { rules: [{ entry: "ui", from: "ui/src/Viewer.ts", group: "widgets.panels" }], overrides: { "frames:Precision": "frames.tree" } };\n`,
    );
    const { duplicates, rules, overrides } = await loadGroupFragments(
      join(root, "scripts/apiGroups/rules"),
    );
    expect(duplicates).toEqual([
      "the rule for ui ui/src/Viewer.ts is in widgets.viewer.mjs and zz-twice.mjs",
      "the override for frames:Precision is in frames.accuracy.mjs and zz-twice.mjs",
    ]);
    // The first fragment's rule stands.
    expect(rules.find((r) => r.from === "ui/src/Viewer.ts")?.group).toBe(
      "widgets.viewer",
    );
    expect(overrides["frames:Precision"]).toBe("frames.accuracy");
  });

  it("a rule fragment that would be skipped fails the load", async () => {
    const root = join(work, "rules-stray");
    cpSync(join(work, "base/scripts"), join(root, "scripts"), {
      recursive: true,
    });
    write(root, "scripts/apiGroups/rules/zz-stray.js", "export default {};\n");
    await expect(
      loadGroupFragments(join(root, "scripts/apiGroups/rules")),
    ).rejects.toThrow(/holds zz-stray\.js/);
  });

  it("a test two list fragments both name fails, naming both files", async () => {
    const root = join(work, "list-twice");
    cpSync(join(work, "base/test/registry"), join(root, "test/registry"), {
      recursive: true,
    });
    write(
      root,
      "test/registry/affected/ownFiles/zz-twice.ts",
      `export default [{ file: "test/shareKeys.test.ts", why: "twice" }];\n`,
    );
    const { fragmentsOf } = await loadAffectedLists(
      join(root, "test/registry/affected"),
    );
    expect(fragmentsOf.get("test/shareKeys.test.ts")).toEqual([
      "scans/CS-1480.ts",
      "ownFiles/zz-twice.ts",
    ]);
  });
});
