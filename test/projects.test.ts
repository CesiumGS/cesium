// The suite's Vitest projects (CS-1479): what puts a file in `integration`
// or keeps its isolation in `unit-isolated`, on trees of fixture files, and
// the hand lists' entries on the repository's own tests.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  HEAVY,
  ISOLATED,
  isolatedFiles,
  reachesOutside,
  readUnder,
  testFiles,
  testProjects,
  type ReadFile,
} from "./projects.ts";

const root = join(import.meta.dirname, "..");

/** A ReadFile over files given by path. */
const tree =
  (files: Record<string, string>): ReadFile =>
  (path) =>
    files[path];

/** An import line, built so this file's own text has none. */
const from = (specifier: string, names = "x") =>
  `import { ${names} } from ${JSON.stringify(specifier)};\n`;

describe("what puts a file in integration", () => {
  const files = {
    "test/a.test.ts": 'import { helper } from "./helper.ts";\n',
    "test/helper.ts": 'export { run } from "../scripts/run.mjs";\n',
    "scripts/run.mjs": from("node:" + "child_process"),
    "test/b.test.ts":
      'import type { T } from "./typed.ts";\nimport { x } from "../packages/core/src/x.ts";\nimport data from "./data.json";\n',
    "test/typed.ts": from("node:" + "child_process"),
    "packages/core/src/x.ts": from("type" + "script"),
    "test/data.json": from("node:" + "worker_threads"),
    "test/c.test.ts": 'const m = await import("./lazy.ts");\n',
    "test/lazy.ts": from("vi" + "te", "build"),
    "test/d.test.ts": 'import { y } from "./cycle1.ts";\n',
    "test/cycle1.ts": 'import { z } from "./cycle2.ts";\n',
    "test/cycle2.ts":
      'import { y } from "./cycle1.ts";\nimport { w } from "./threads.ts";\n',
    "test/threads.ts": from("node:" + "worker_threads", "Worker"),
    "test/e.test.ts": `const ts = await import(${JSON.stringify("type" + "script")});\n`,
    "test/g.test.ts": `// reads "${"type" + "script"}" and "node:${"child_process"}" in a comment\n`,
    "test/f.test.ts": 'import { gone } from "./missing.ts";\n',
    // A bare name, esbuild, and helpers of the other extensions.
    "test/h.test.ts": from("worker_" + "threads", "Worker"),
    "test/i.test.ts": from("es" + "build", "build"),
    "test/j.test.ts": 'import { k } from "./component.tsx";\n',
    "test/component.tsx": 'import { l } from "./legacy.cjs";\n',
    "test/legacy.cjs": from("node:" + "child_process"),
  };
  const tests = Object.keys(files).filter((f) => f.endsWith(".test.ts"));
  const reached = reachesOutside(tests, tree(files));

  it("follows relative imports through test/ and scripts/, naming the way", () => {
    expect(reached.get("test/a.test.ts")).toEqual({
      reach: "starts processes",
      through: ["test/a.test.ts", "test/helper.ts", "scripts/run.mjs"],
    });
    expect(reached.get("test/e.test.ts")).toEqual({
      reach: "builds TypeScript programs",
      through: ["test/e.test.ts"],
    });
  });

  it("follows dynamic imports and import cycles", () => {
    expect(reached.get("test/c.test.ts")?.reach).toBe(
      "starts Vite (a server or a build)",
    );
    expect(reached.get("test/d.test.ts")).toEqual({
      reach: "starts worker threads",
      through: [
        "test/d.test.ts",
        "test/cycle1.ts",
        "test/cycle2.ts",
        "test/threads.ts",
      ],
    });
  });

  it("takes a bare worker_threads, esbuild, and helpers in .tsx and .cjs", () => {
    expect(reached.get("test/h.test.ts")?.reach).toBe("starts worker threads");
    expect(reached.get("test/i.test.ts")?.reach).toBe(
      "starts esbuild (a child process)",
    );
    expect(reached.get("test/j.test.ts")).toEqual({
      reach: "starts processes",
      through: ["test/j.test.ts", "test/component.tsx", "test/legacy.cjs"],
    });
  });

  it("skips type-only imports, the engine packages, data files, missing files and names that aren't imports", () => {
    expect(reached.has("test/b.test.ts")).toBe(false);
    expect(reached.has("test/f.test.ts")).toBe(false);
    expect(reached.has("test/g.test.ts")).toBe(false);
  });
});

describe("what keeps a unit file isolated", () => {
  it("is a module mock or a module reset, vi.mock, vi.doMock or vi.resetModules, and not vi.mocked", () => {
    const files = {
      // Built so this file's own text mocks nothing.
      "test/a.test.ts": `vi.${"mock"}("node:fs", async () => ({}));\n`,
      "test/b.test.ts": `vi.${"doMock"}("./x.ts");\n`,
      "test/c.test.ts": "vi.mocked(fetch).mockResolvedValue(r);\n",
      "test/d.test.ts": "expect(1).toBe(1);\n",
      "test/e.test.ts": `vi.${"resetModules"}();\n`,
    };
    const tests = Object.keys(files).filter((f) => f.endsWith(".test.ts"));
    expect(isolatedFiles(tests, tree(files))).toEqual(
      [
        "test/a.test.ts",
        "test/b.test.ts",
        "test/e.test.ts",
        ...ISOLATED.map((i) => i.file),
      ].sort(),
    );
  });
});

describe("what keeps a heap-measuring unit file alone", () => {
  const files = {
    // Built so this file's own text reads no heap.
    "test/a.test.ts": `const used = process.${"memory" + "Usage"}().heapUsed;\n`,
    "test/b.test.ts": 'import { heap } from "./heapHelper.ts";\n',
    "test/heapHelper.ts": `export const heap = () => v8.${"getHeap" + "Statistics"}();\n`,
    "test/c.test.ts": "expect(1).toBe(1);\n",
    "test/d.test.ts": 'import { n } from "./plain.ts";\n',
    "test/plain.ts": "export const n = 1;\n",
  };

  it("is a read of the process heap, in the file or in a helper it imports", () => {
    const tests = Object.keys(files).filter((f) => f.endsWith(".test.ts"));
    expect(isolatedFiles(tests, tree(files))).toEqual(
      [
        "test/a.test.ts",
        "test/b.test.ts",
        ...ISOLATED.map((i) => i.file),
      ].sort(),
    );
  });

  it("puts the repository's own heap-measuring files in unit-isolated", () => {
    const { isolated } = testProjects(root);
    for (const file of [
      "test/trustBoundary.test.ts",
      "test/identity.test.ts",
    ]) {
      expect(isolated, file).toContain(file);
    }
  });
});

describe("which test files there are", () => {
  it("walks test/ into folders, leaves test/data out, and takes only .test.ts", () => {
    const dir = mkdtempSync(join(tmpdir(), "projects-"));
    try {
      for (const file of [
        "test/a.test.ts",
        "test/sub/deeper/b.test.ts",
        "test/sub/helper.ts",
        "test/sub/c.test.tsx",
        "test/data/d.test.ts",
        "scripts/e.test.ts",
      ]) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), "");
      }
      expect(testFiles(dir)).toEqual([
        "test/a.test.ts",
        "test/sub/deeper/b.test.ts",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the hand lists", () => {
  const { integration, isolated } = testProjects(root);

  it("name real test files, once each, each with a reason", () => {
    const listed = [...HEAVY, ...ISOLATED];
    expect(new Set(listed.map((l) => l.file)).size).toBe(listed.length);
    for (const l of listed) {
      expect(l.file).toMatch(/^test\/[^/]+\.test\.ts$/);
      expect(existsSync(join(root, l.file)), l.file).toBe(true);
      expect(l.why.length, l.file).toBeGreaterThan(0);
    }
  });

  it("HEAVY holds only what the rule leaves out, and ISOLATED only unit files", () => {
    const reached = reachesOutside(
      HEAVY.map((h) => h.file),
      readUnder(root),
    );
    expect([...reached.keys()]).toEqual([]);
    for (const h of HEAVY) {
      expect(integration).toContain(h.file);
    }
    for (const i of ISOLATED) {
      expect(isolated).toContain(i.file);
      expect(integration).not.toContain(i.file);
    }
  });

  it("puts no file in both integration and unit-isolated", () => {
    expect(integration.filter((f) => isolated.includes(f))).toEqual([]);
  });
});

describe("the projects together", () => {
  it("take every test file in exactly one of unit, unit-isolated, integration and test/data", () => {
    const { unit, isolated, integration } = testProjects(root);
    const taken = new Map<string, string[]>();
    const take = (project: string, files: readonly string[]) => {
      for (const f of files) {
        taken.set(f, [...(taken.get(f) ?? []), project]);
      }
    };
    take("unit", unit);
    take("unit-isolated", isolated);
    take("integration", integration);
    // test/data is `integration` as a whole, by its own include.
    take("test/data", dataTests(join(root, "test", "data")));
    const everyFile = [
      ...testFiles(root),
      ...dataTests(join(root, "test", "data")),
    ];
    const wrong = everyFile.filter((f) => taken.get(f)?.length !== 1);
    expect(
      wrong.map((f) => `${f}: ${taken.get(f)?.join(", ") ?? "none"}`),
    ).toEqual([]);
    expect([...taken.keys()].filter((f) => !everyFile.includes(f))).toEqual([]);
  });
});

/** The test files under test/data, from the root. */
function dataTests(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      out.push(...dataTests(join(dir, entry.name)));
    } else if (entry.name.endsWith(".test.ts")) {
      out.push(relative(root, join(dir, entry.name)).replaceAll("\\", "/"));
    }
  }
  return out.sort();
}
