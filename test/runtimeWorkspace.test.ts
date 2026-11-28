// The runtime's Rust workspace stays self-contained (CS-1324; the owner's
// Q6 answer in CS-258's design): it lives at cesium-runtime/ for now and
// moves out to its own repository later, so nothing under packages/ reaches
// into it by path, and 2.0 uses only its built WebAssembly package, by name
// (`@cesium/runtime-wasm`) and only through the files the package exports.
// The other way round, nothing in cesium-runtime/ reaches outside it.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repo = resolve(import.meta.dirname, "..");
const RUNTIME = join(repo, "cesium-runtime");
const PACKAGE = "@cesium/runtime-wasm";

/** Files that can import, under `dir`, skipping installs and build output. */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "dist", ".tsbuild", "target"].includes(entry.name)) {
      continue;
    }
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...sources(path));
    } else if (/\.(?:[cm]?[jt]sx?)$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

/** A module specifier in a file, with its line. */
interface Specifier {
  readonly line: number;
  readonly text: string;
}

/**
 * Every specifier `text` loads or locates: imports and re-exports, `import()`,
 * `import("…").T` types, `require()`, and `new URL("…", import.meta.url)`.
 */
function specifiersOf(file: string, text: string): Specifier[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: Specifier[] = [];
  const add = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node)) {
      out.push({
        line:
          source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        text: node.text,
      });
    }
  };
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier
    ) {
      add(node.moduleSpecifier);
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg)) {
        add(arg.literal);
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === "require")
      ) {
        if (node.arguments[0]) {
          add(node.arguments[0]);
        }
      }
    } else if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "URL" &&
      node.arguments?.length === 2 &&
      node.arguments[1]!.getText(source) === "import.meta.url"
    ) {
      add(node.arguments[0]!);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** The package's exported subpaths (`./cesium_runtime_jobs.js`, …). */
function exportedSubpaths(): Set<string> {
  const manifest = JSON.parse(
    readFileSync(join(RUNTIME, "wasm", "package.json"), "utf8"),
  ) as { exports: Record<string, unknown> };
  return new Set(Object.keys(manifest.exports));
}

/**
 * Why `specifier` in `file` breaks the workspace's boundary, or undefined:
 * a path into cesium-runtime/, or the package by a subpath it doesn't export.
 * A query (`?url`) doesn't change what is reached.
 */
function packagesProblem(
  file: string,
  specifier: string,
  exported: ReadonlySet<string> = exportedSubpaths(),
): string | undefined {
  const bare = specifier.replace(/[?#].*$/, "");
  if (bare === PACKAGE || bare.startsWith(`${PACKAGE}/`)) {
    const subpath = `.${bare.slice(PACKAGE.length)}`;
    return exported.has(subpath)
      ? undefined
      : `${PACKAGE} doesn't export "${subpath}"`;
  }
  if (bare.startsWith(".") || bare.startsWith("/")) {
    const target = bare.startsWith("/")
      ? join(repo, bare)
      : resolve(dirname(file), bare);
    if (target === RUNTIME || target.startsWith(RUNTIME + sep)) {
      return "a path into cesium-runtime/; use the built package by name";
    }
  }
  return undefined;
}

/** Why `specifier` in `file` (under cesium-runtime/) reaches outside it, or undefined. */
function runtimeProblem(file: string, specifier: string): string | undefined {
  const bare = specifier.replace(/[?#].*$/, "");
  if (bare.startsWith("node:") || !/^[./]/.test(bare)) {
    // Node's built-ins only; the workspace has no npm dependencies.
    return bare.startsWith("node:")
      ? undefined
      : `an outside package ("${bare}"); the workspace depends on none`;
  }
  const target = bare.startsWith("/") ? bare : resolve(dirname(file), bare);
  return target === RUNTIME || target.startsWith(RUNTIME + sep)
    ? undefined
    : "a path outside cesium-runtime/";
}

const show = (file: string, line: number, why: string) =>
  `${relative(repo, file).split(sep).join("/")}:${line}: ${why}`;

describe("the runtime's workspace stays self-contained", () => {
  it("finds a path into cesium-runtime/ and an unexported subpath, from a package's file", () => {
    const file = join(repo, "packages", "core", "src", "io", "x.ts");
    const text = [
      'import a from "../../../../cesium-runtime/wasm/cesium_runtime_jobs.js?url";',
      'export * from "/cesium-runtime/crates/styling/src/lib.rs";',
      'const b = await import("@cesium/runtime-wasm/scripts/build.mjs");',
      'const c = new URL("../../../../cesium-runtime/wasm/cesium_runtime.wasm", import.meta.url);',
      'import ok from "@cesium/runtime-wasm/cesium_runtime.wasm?url";',
      'import fine from "./Jobs.ts";',
    ].join("\n");
    const found = specifiersOf(file, text)
      .map((s) => [s.line, packagesProblem(file, s.text)] as const)
      .filter(([, why]) => why !== undefined);
    expect(found.map(([line]) => line)).toEqual([1, 2, 3, 4]);
  });

  it("finds a path out of cesium-runtime/, and an outside package, from the workspace's file", () => {
    const file = join(RUNTIME, "scripts", "build.mjs");
    expect(runtimeProblem(file, "../../packages/core/src/io/Jobs.ts")).toMatch(
      /outside/,
    );
    expect(runtimeProblem(file, "vite")).toMatch(/outside package/);
    expect(runtimeProblem(file, "node:fs")).toBeUndefined();
    expect(
      runtimeProblem(file, "../wasm/cesium_runtime_jobs.js"),
    ).toBeUndefined();
  });

  it("nothing under packages/ imports cesium-runtime/'s source, or the package past its exports", () => {
    const problems: string[] = [];
    let uses = 0;
    for (const file of sources(join(repo, "packages"))) {
      const text = readFileSync(file, "utf8");
      for (const { line, text: specifier } of specifiersOf(file, text)) {
        if (specifier.startsWith(PACKAGE)) {
          uses++;
        }
        const why = packagesProblem(file, specifier);
        if (why) {
          problems.push(show(file, line, why));
        }
      }
    }
    expect(problems).toEqual([]);
    // 2.0 does use the package (io/stylingRuntime.ts), so the scan saw it.
    expect(uses).toBeGreaterThan(0);
  });

  it("nothing in cesium-runtime/ reaches outside it", () => {
    const problems: string[] = [];
    for (const file of sources(RUNTIME)) {
      const text = readFileSync(file, "utf8");
      for (const { line, text: specifier } of specifiersOf(file, text)) {
        const why = runtimeProblem(file, specifier);
        if (why) {
          problems.push(show(file, line, why));
        }
      }
    }
    // Cargo's path dependencies stay inside the workspace too.
    for (const crate of readdirSync(join(RUNTIME, "crates"))) {
      const manifest = join(RUNTIME, "crates", crate, "Cargo.toml");
      const text = readFileSync(manifest, "utf8");
      for (const match of text.matchAll(/path\s*=\s*"([^"]+)"/g)) {
        const target = resolve(dirname(manifest), match[1]!);
        if (!target.startsWith(RUNTIME + sep)) {
          problems.push(`${relative(repo, manifest)}: ${match[1]} is outside`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
