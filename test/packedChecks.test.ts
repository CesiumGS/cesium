// The packed result's checks (scripts/build/pack.mjs) and each package's
// `sideEffects` (CS-612). The bundle check (scripts/checkBundle.mjs) proves
// the side-effect modules survive an application's build; this proves every
// module with effects of its own in a package's sources is listed, however
// it is reached (a bare import, an `export * from`, a dynamic `import()`
// whose namespace is dropped), so a new one can't be dropped unnoticed.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { BROWSER_ENTRIES } from "../scripts/build/browser.mjs";
import {
  browserExportProblems,
  bundledProblems,
  missingFiles,
  missingFilesVerdict,
} from "../scripts/build/pack.mjs";

// A hang guard, not a budget (CS-1605). Its sideEffects walk hit its 30 s
// limit at a load average near 100 on 2026-11-29. The limit is a few times
// the slowest loaded run, for every test and hook in the file; nothing it
// asserts reads a clock.
const HANG_GUARD_MS = 300_000;
vi.setConfig({ testTimeout: HANG_GUARD_MS, hookTimeout: HANG_GUARD_MS });

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packages = join(repo, "packages");

describe("missingFiles", () => {
  const packed = [
    "package.json",
    "dist/index.js",
    "dist/types/index.d.ts",
    "README.md",
  ];
  it("finds a listed file the tarball lacks, and none it holds", () => {
    expect(missingFiles(["dist", "LICENSE.md", "README.md"], packed)).toEqual([
      "LICENSE.md",
    ]);
  });
  it("matches a folder by its files, with or without ./ and a trailing slash", () => {
    expect(missingFiles(["./dist/", "dist/types", "docs"], packed)).toEqual([
      "docs",
    ]);
  });
  it("leaves a glob to npm", () => {
    expect(missingFiles(["*.md", "dist/**/*.css"], packed)).toEqual([]);
  });
});

describe("bundledProblems: the runtime's package in core's tarball (CS-1324)", () => {
  const source: Record<string, Buffer> = {
    "package.json": Buffer.from(JSON.stringify({ version: "0.1.0" })),
    "cesium_runtime.wasm": Buffer.from([0, 97, 115, 109, 1]),
    "cesium_runtime_jobs.js": Buffer.from("export default () => {};\n"),
  };
  const readSource = (dir: string, file: string) => {
    expect(dir).toBe("cesium-runtime/wasm");
    return source[file]!;
  };
  const packed: Record<string, Buffer> = {
    "dist/assets/cesium_runtime-AbC12_-x.wasm": source["cesium_runtime.wasm"]!,
    "dist/assets/cesium_runtime_jobs-Zz9.js": source["cesium_runtime_jobs.js"]!,
  };
  const files = ["package.json", "dist/index.js", ...Object.keys(packed)];
  const core = {
    name: "@cesium/core",
    devDependencies: { "@cesium/runtime-wasm": "0.1.0" },
  };
  const check = (
    manifest: typeof core,
    list = files,
    read = (f: string) => packed[f]!,
  ) => bundledProblems(manifest, list, read, readSource);

  it("passes each file once, byte for byte, with an exact pin", () => {
    expect(check(core)).toEqual([]);
  });
  it("ignores a package that pins nothing it bundles", () => {
    expect(
      bundledProblems(
        { name: "@cesium/time" },
        [],
        () => {
          throw new Error("read");
        },
        readSource,
      ),
    ).toEqual([]);
  });
  it("fails a range, or another version, as the pin", () => {
    for (const range of ["^0.1.0", "0.2.0", "workspace:*"]) {
      expect(
        check({ ...core, devDependencies: { "@cesium/runtime-wasm": range } }),
      ).toEqual([
        `@cesium/core: pins @cesium/runtime-wasm at "${range}", not its version 0.1.0 exactly`,
      ]);
    }
  });
  it("fails a missing file and a second copy", () => {
    expect(
      check(
        core,
        files.filter((f) => !f.endsWith(".wasm")),
      ),
    ).toEqual([
      "@cesium/core: the tarball holds 0 copies of @cesium/runtime-wasm's cesium_runtime.wasm, not 1",
    ]);
    expect(
      check(core, [...files, "dist/assets/cesium_runtime_jobs-Other.js"]),
    ).toEqual([
      "@cesium/core: the tarball holds 2 copies of @cesium/runtime-wasm's cesium_runtime_jobs.js, not 1",
    ]);
  });
  it("fails a file that isn't the pinned package's byte for byte", () => {
    expect(
      check(core, files, (f) =>
        f.endsWith(".wasm") ? Buffer.from([0, 97, 115, 109, 2]) : packed[f]!,
      ),
    ).toEqual([
      "@cesium/core: dist/assets/cesium_runtime-AbC12_-x.wasm isn't @cesium/runtime-wasm's cesium_runtime.wasm byte for byte",
    ]);
  });
});

describe("browserExportProblems: the umbrella's browser export condition (CS-1444)", () => {
  const entries = ["cesium", "cesium-time", "cesium-ion"];
  const files = entries.map((name) => `dist/browser/${name}.mjs`);
  const manifest = (exports: Record<string, unknown>) => ({
    name: "cesium",
    exports,
  });
  const good = {
    ".": {
      types: "./dist/types/index.d.ts",
      browser: "./dist/browser/cesium.mjs",
      default: "./dist/index.js",
    },
    "./time": {
      types: "./dist/types/time.d.ts",
      browser: "./dist/browser/cesium-time.mjs",
      default: "./dist/time.js",
    },
    "./ion": {
      types: "./dist/types/ion.d.ts",
      browser: "./dist/browser/cesium-ion.mjs",
      default: "./dist/ion.js",
    },
    "./package.json": "./package.json",
  };

  it("passes entry points that each name their browser build file", () => {
    expect(browserExportProblems(manifest(good), entries, files)).toEqual([]);
  });
  it("checks only the umbrella", () => {
    expect(
      browserExportProblems({ name: "@cesium/time", exports: {} }, entries, []),
    ).toEqual([]);
  });
  it("fails an entry point with no browser condition, or another file's", () => {
    const bare = { ...good["./time"], browser: undefined };
    delete bare.browser;
    expect(
      browserExportProblems(
        manifest({ ...good, "./time": bare }),
        entries,
        files,
      ),
    ).toEqual([
      'cesium: exports "./time" has the browser condition undefined, not "./dist/browser/cesium-time.mjs"',
    ]);
    expect(
      browserExportProblems(
        manifest({
          ...good,
          "./time": { ...good["./time"], browser: "./dist/browser/cesium.mjs" },
        }),
        entries,
        files,
      ),
    ).toEqual([
      'cesium: exports "./time" has the browser condition "./dist/browser/cesium.mjs", not "./dist/browser/cesium-time.mjs"',
    ]);
  });
  it("fails a condition out of order", () => {
    expect(
      browserExportProblems(
        manifest({
          ...good,
          ".": {
            types: "./dist/types/index.d.ts",
            default: "./dist/index.js",
            browser: "./dist/browser/cesium.mjs",
          },
        }),
        entries,
        files,
      ),
    ).toEqual([
      'cesium: exports "." must list "browser" after "types" and before "default"',
    ]);
  });
  it("fails a file the tarball lacks, and an entry the build doesn't write or no export names", () => {
    expect(
      browserExportProblems(manifest(good), entries, files.slice(1)),
    ).toEqual(["cesium: the tarball lacks ./dist/browser/cesium.mjs"]);
    expect(
      browserExportProblems(manifest(good), ["cesium", "cesium-time"], files),
    ).toEqual([
      'cesium: exports "./ion" names cesium-ion.mjs, which the browser build doesn\'t write',
    ]);
    const fewer: Record<string, unknown> = { ...good };
    delete fewer["./ion"];
    expect(browserExportProblems(manifest(fewer), entries, files)).toEqual([
      "cesium: the browser build writes cesium-ion.mjs, and no export names it",
    ]);
  });
  it("holds for the real manifest: all thirteen entry points, each once", () => {
    const real = JSON.parse(
      readFileSync(join(packages, "cesium", "package.json"), "utf8"),
    );
    const names = Object.keys(BROWSER_ENTRIES);
    expect(names).toHaveLength(13);
    expect(
      browserExportProblems(
        real,
        names,
        names.map((name) => `dist/browser/${name}.mjs`),
      ),
    ).toEqual([]);
    // `@cesium/source` stays first, so the repository's own tools keep
    // resolving to sources, and the browser build never shadows them.
    for (const [key, target] of Object.entries(real.exports)) {
      if (key !== "./package.json") {
        expect(Object.keys(target as object)[0]).toBe("@cesium/source");
      }
    }
  });
});

describe("missingFilesVerdict", () => {
  it("says nothing when nothing listed is missing", () => {
    expect(missingFilesVerdict({ name: "@x/a", private: true }, [])).toEqual({
      verdict: "none",
    });
    expect(missingFilesVerdict({ name: "@x/a" }, [])).toEqual({
      verdict: "none",
    });
  });
  it("reports, and doesn't fail, a private package's missing files", () => {
    expect(
      missingFilesVerdict({ name: "@x/a", private: true }, ["LICENSE.md"]),
    ).toEqual({
      verdict: "report",
      line: "@x/a: `files` lists LICENSE.md, not in the package folder, so not in the tarball (private, so reported, not failed)",
    });
  });
  it("fails a public package's missing files", () => {
    for (const manifest of [
      { name: "@x/a" },
      { name: "@x/a", private: false },
    ]) {
      expect(
        missingFilesVerdict(manifest, ["LICENSE.md", "README.md"]),
      ).toEqual({
        verdict: "fail",
        line: "@x/a: `files` lists LICENSE.md, README.md, not in the package folder, so not in the tarball",
      });
    }
  });
});

/** Every non-test TypeScript file under `dir` (`.ts` and `.tsx`), recursively. */
function walkSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return walkSources(path);
    }
    return /\.tsx?$/.test(entry.name) && !/\.(test|d)\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

// Each package's source list, each file's text and its effects, read once
// for the file (CS-1615): the sideEffects tests of one package read the same
// sources, and the test of effects asks for a file's effects twice.
const walked = new Map<string, string[]>();
function sources(dir: string): string[] {
  let files = walked.get(dir);
  if (!files) {
    files = walkSources(dir);
    walked.set(dir, files);
  }
  return files;
}

const texts = new Map<string, string>();
function textOf(file: string): string {
  let text = texts.get(file);
  if (text === undefined) {
    text = readFileSync(file, "utf8");
    texts.set(file, text);
  }
  return text;
}

/** A side-effect-only import: `import "./x.ts";`, with no bindings. */
const BARE_IMPORT = /^\s*import\s+["'](\.{1,2}\/[^"']+)["']/gm;

/** A module's `./src/…` and `./dist/….js` paths, as `sideEffects` lists them. */
function listedPaths(dir: string, file: string): string[] {
  const target = relative(dir, file).split("\\").join("/");
  return [
    `./${target}`,
    `./${target.replace(/^src\//, "dist/").replace(/\.tsx?$/, ".js")}`,
  ];
}

/**
 * The top-level statements of a module that do something when it is
 * evaluated: expression statements (calls, assignments), and `if`, loops,
 * blocks and `try`. Declarations, imports and exports don't count, and
 * neither does a `const` with a call in it, which the bundlers treat as
 * pure only with an annotation, so it is no effect a package relies on.
 */
function effectLines(fileName: string, text: string): number[] {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  return source.statements
    .filter(
      (s) =>
        ts.isExpressionStatement(s) ||
        ts.isIfStatement(s) ||
        ts.isForStatement(s) ||
        ts.isForOfStatement(s) ||
        ts.isForInStatement(s) ||
        ts.isWhileStatement(s) ||
        ts.isDoStatement(s) ||
        ts.isBlock(s) ||
        ts.isTryStatement(s),
    )
    .map((s) => source.getLineAndCharacterOfPosition(s.getStart()).line + 1);
}

/** A source file's effects, as `path:line`. */
const effectsOf = new Map<string, string[]>();
function effects(file: string): string[] {
  let found = effectsOf.get(file);
  if (!found) {
    found = effectLines(file, textOf(file)).map(
      (line) => `${relative(repo, file).split("\\").join("/")}:${line}`,
    );
    effectsOf.set(file, found);
  }
  return found;
}

/**
 * The files a package's sources start as workers (`?worker` imports and
 * `new Worker(new URL("./x.ts", import.meta.url))`): each is an entry of
 * its own in an application's build, so `sideEffects` doesn't apply.
 */
function workerEntries(files: readonly string[]): Set<string> {
  const entries = new Set<string>();
  for (const file of files) {
    const text = textOf(file);
    for (const [, specifier] of text.matchAll(
      /from\s+["'](\.{1,2}\/[^"'?]+)\?worker/g,
    )) {
      entries.add(resolve(dirname(file), specifier!));
    }
    for (const [, specifier] of text.matchAll(
      /new\s+URL\(\s*["'](\.{1,2}\/[^"']+)["']\s*,\s*import\.meta\.url/g,
    )) {
      entries.add(resolve(dirname(file), specifier!));
    }
  }
  return entries;
}

describe("each package's sideEffects", () => {
  for (const folder of readdirSync(packages)) {
    const manifest = JSON.parse(
      readFileSync(join(packages, folder, "package.json"), "utf8"),
    ) as { name: string; sideEffects?: boolean | string[] };
    it(`${manifest.name} lists every module its sources import only for its effects`, () => {
      const dir = join(packages, folder);
      const wanted = new Set<string>();
      for (const file of sources(join(dir, "src"))) {
        for (const [, specifier] of textOf(file).matchAll(BARE_IMPORT)) {
          if (/\.css$/.test(specifier!)) {
            continue; // covered by a "*.css" pattern where a package has CSS
          }
          const target = relative(dir, resolve(dirname(file), specifier!))
            .split("\\")
            .join("/");
          wanted.add(`./${target}`);
          wanted.add(
            `./${target.replace(/^src\//, "dist/").replace(/\.tsx?$/, ".js")}`,
          );
        }
      }
      const listed = Array.isArray(manifest.sideEffects)
        ? manifest.sideEffects
        : [];
      expect([...wanted].filter((path) => !listed.includes(path))).toEqual([]);
    });
  }

  for (const folder of readdirSync(packages)) {
    const dir = join(packages, folder);
    const manifest = JSON.parse(
      readFileSync(join(dir, "package.json"), "utf8"),
    ) as {
      name: string;
      sideEffects?: boolean | string[];
    };
    it(`${manifest.name} lists every module with effects of its own, however it is reached`, () => {
      const files = sources(join(dir, "src"));
      const workers = workerEntries(files);
      const listed = Array.isArray(manifest.sideEffects)
        ? manifest.sideEffects
        : [];
      const unlisted = files
        .filter((file) => !workers.has(file))
        .filter((file) => effects(file).length > 0)
        .filter(
          (file) =>
            manifest.sideEffects !== true &&
            !listedPaths(dir, file).every((p) => listed.includes(p)),
        )
        .map((file) => effects(file)[0]);
      expect(unlisted).toEqual([]);
    });
  }

  it("finds the effects a module can have, and none in declarations or re-exports", () => {
    expect(
      effectLines(
        "probe.ts",
        'import { installIrPasses } from "./lazyIr.ts";\ninstallIrPasses(passes);\nif (!globalThis.x) {\n  globalThis.x = 1;\n}\nfor (const n of ["a"]) {}\ntry {\n  f();\n} catch {}\n',
      ),
    ).toEqual([2, 3, 6, 7]);
    expect(
      effectLines(
        "probe.tsx",
        'export * from "./x.ts";\nexport const a = 1;\nconst b = () => <div />;\nfunction f() {\n  g();\n}\nexport default class C {}\n',
      ),
    ).toEqual([]);
  });

  it("core's list names its dispose polyfill and the IR passes, in dist/ and src/", () => {
    const { sideEffects } = JSON.parse(
      readFileSync(join(packages, "core", "package.json"), "utf8"),
    ) as { sideEffects: string[] };
    expect(sideEffects).toEqual(
      expect.arrayContaining([
        "./dist/core/disposeShim.js",
        "./dist/transform/irPasses.js",
        "./src/core/disposeShim.ts",
        "./src/transform/irPasses.ts",
      ]),
    );
  });
});
