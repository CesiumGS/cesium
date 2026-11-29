// Promotions and demotions proposed for the public API review (CS-433, for
// CS-102; frames-5 design, section 15.2). Two lists, each entry with what
// it breaks among the examples and the bench:
//
// - PROMOTE: what the examples had to build, or reach past the public API
//   for, that every app will need.
// - DEMOTE: what is exported only because an example reaches into it, or
//   exposes internals.
//
// LEFT_FOR_THE_REVIEW holds the names and placements the item leaves to the
// review. Nothing here moves an export: the owner decides, and the review
// moves. Each entry's evidence is checked against the code, so an entry
// whose code changes under it fails here instead of going stale.
//
// The test also holds what the examples reach past the public API for
// ("Examples use the public API only", AGENTS.md). An import that names a
// package's source by path (`../../packages/core/src/…`) or an `/internal`
// entry point is a reach. What a reach takes is judged by where the name
// comes from, not by its spelling: a name is public through a module when a
// public entry point of a package re-exports that name from that module (so
// the camera layer's `Route` is public and the transform graph's `Route` is
// not). A reach to a name no public entry point exports is listed in
// KNOWN_REACHES with the promotion that mends it; a new one fails, and so
// does a listed one that is gone. Reaches by path to names that are public
// are a mechanical fix (import by the package's name), so each (file, name)
// pair is counted per example, and a new pair fails. The bench measures
// internals by design: the modules it reaches that no public entry point
// re-exports are listed per file; its imports of public names don't count.
//
// Like test/importBoundary.test.ts, this reads sources, and the detector is
// first shown to flag planted reaches. What it reads: static `import` and
// `export … from` statements in `.ts`, `.tsx` and `.mts` files. A dynamic
// `import()` and a `.js` or `.mjs` file are not read.
//
// What to update when a sibling change lands: nothing shared. The lists are
// fragments in test/registry/apiMoves/, one file per move, example area or
// bench file, so two branches that each add one merge in either order. A move
// of an export between entry points needs nothing (standing follows the entry
// points); a new example or bench import that reaches past the entry points
// needs its row in a fragment of KNOWN_REACHES (`reaches/`), PATH_REACH_PAIRS
// (`pathPairs/`) or BENCH_REACHES (`bench/`).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  namedPackage,
  packages,
  repo,
  resolveSpecifier,
} from "./packageGraph.ts";
import { loadApiMoves } from "./registry/apiMoves/index.ts";
import type { Move } from "./registry/apiMoves/types.ts";

// ---------------------------------------------------------------------------
// The detector.

/** An import or re-export that reaches past a package's public entry points. */
export interface Reach {
  readonly line: number;
  readonly specifier: string;
  /** The package's folder name (`core`) and what it reaches: a module under its `src/`, or `internal`. */
  readonly pkg: string;
  readonly module: string;
  /** The module's file, from the root. */
  readonly file: string;
  /** The names it takes: `default` for a default import, `*` for a namespace, `(effect)` for none. */
  readonly names: readonly string[];
}

/** Every reach in `file` (a path from the root). Syntax only. */
export function reachesOf(file: string, text: string): Reach[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: Reach[] = [];
  for (const node of source.statements) {
    const decl =
      ts.isImportDeclaration(node) ||
      (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined)
        ? node
        : undefined;
    if (!decl || !ts.isStringLiteral(decl.moduleSpecifier!)) {
      continue;
    }
    const specifier = (decl.moduleSpecifier as ts.StringLiteral).text;
    let pkg: string | undefined;
    let module: string | undefined;
    let target: string | undefined;
    const named = namedPackage(specifier.replace(/\?.*$/, ""));
    if (named) {
      if (named.entry.endsWith("/internal")) {
        pkg = named.pkg.dir.replace(/^packages\//, "");
        module = "internal";
        target = named.pkg.entries[named.entry];
      }
    } else if (specifier.startsWith(".")) {
      target = resolveSpecifier(file, specifier);
      const m = target?.match(/^packages\/([^/]+)\/src\/(.+)$/);
      if (m) {
        pkg = m[1]!;
        module = m[2]! + (specifier.match(/\?.*$/)?.[0] ?? "");
      }
    }
    if (pkg === undefined || module === undefined || target === undefined) {
      continue;
    }
    const names: string[] = [];
    if (ts.isImportDeclaration(decl)) {
      const clause = decl.importClause;
      if (clause?.name) {
        names.push("default");
      }
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          names.push((el.propertyName ?? el.name).text);
        }
      } else if (bindings) {
        names.push("*");
      }
      if (clause === undefined) {
        names.push("(effect)");
      }
    } else {
      const clause = decl.exportClause;
      if (clause && ts.isNamedExports(clause)) {
        for (const el of clause.elements) {
          names.push((el.propertyName ?? el.name).text);
        }
      } else {
        names.push("*");
      }
    }
    out.push({
      line:
        source.getLineAndCharacterOfPosition(decl.getStart(source)).line + 1,
      specifier,
      pkg,
      module,
      file: target.replace(/\?.*$/, ""),
      names,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// What the entry points export, and from which modules.

/** Each module's exported names, and for each the modules it passes through on its way from where it is declared. */
type ExportMap = Map<string, Set<string>>;

const exportCache = new Map<string, ExportMap>();

/** Whether a statement carries an `export` modifier. */
const exported = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some(
    (m) => m.kind === ts.SyntaxKind.ExportKeyword,
  ) &&
  !(ts.getModifiers(node) ?? []).some(
    (m) => m.kind === ts.SyntaxKind.DefaultKeyword,
  );

/**
 * What `file` exports: each name, with the modules it passes through (the
 * file that declares it, and each file that re-exports it on the way,
 * `file` itself included). Syntax only: declarations with `export`,
 * `export { … } from`, `export * from`, `export * as ns from` and
 * `export { … }` of an imported name. A re-export from one of our packages
 * by name goes through that package's entry point.
 */
export function exportsOf(file: string, seen = new Set<string>()): ExportMap {
  const cached = exportCache.get(file);
  if (cached) {
    return cached;
  }
  const out: ExportMap = new Map();
  exportCache.set(file, out);
  if (seen.has(file) || !existsSync(join(repo, file))) {
    return out;
  }
  seen.add(file);
  const add = (name: string, modules: Iterable<string>) => {
    const set = out.get(name) ?? new Set<string>();
    for (const m of modules) {
      set.add(m);
    }
    set.add(file);
    out.set(name, set);
  };
  const resolve = (specifier: string) => {
    try {
      const target = resolveSpecifier(file, specifier);
      return target !== undefined && existsSync(join(repo, target))
        ? target
        : undefined;
    } catch {
      return undefined;
    }
  };
  const source = ts.createSourceFile(
    file,
    readFileSync(join(repo, file), "utf8"),
    ts.ScriptTarget.Latest,
  );
  /** Names this file imports, with the module each came from and its original name. */
  const imported = new Map<string, { from: string; name: string }>();
  for (const node of source.statements) {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const from = resolve(node.moduleSpecifier.text);
      const bindings = node.importClause?.namedBindings;
      if (from !== undefined && bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          imported.set(el.name.text, {
            from,
            name: (el.propertyName ?? el.name).text,
          });
        }
      }
    }
  }
  for (const node of source.statements) {
    if (ts.isExportDeclaration(node)) {
      const from =
        node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
          ? resolve(node.moduleSpecifier.text)
          : undefined;
      if (node.moduleSpecifier !== undefined) {
        if (from === undefined) {
          continue;
        }
        const theirs = exportsOf(from, seen);
        if (!node.exportClause) {
          for (const [name, via] of theirs) {
            if (name !== "default") {
              add(name, via);
            }
          }
        } else if (ts.isNamespaceExport(node.exportClause)) {
          add(node.exportClause.name.text, [from]);
        } else {
          for (const el of node.exportClause.elements) {
            add(el.name.text, [
              from,
              ...(theirs.get((el.propertyName ?? el.name).text) ?? []),
            ]);
          }
        }
      } else if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const el of node.exportClause.elements) {
          const local = (el.propertyName ?? el.name).text;
          const came = imported.get(local);
          add(
            el.name.text,
            came
              ? [
                  came.from,
                  ...(exportsOf(came.from, seen).get(came.name) ?? []),
                ]
              : [],
          );
        }
      }
    } else if (exported(node)) {
      if (ts.isVariableStatement(node)) {
        for (const d of node.declarationList.declarations) {
          if (ts.isIdentifier(d.name)) {
            add(d.name.text, []);
          }
        }
      } else if (
        (ts.isFunctionDeclaration(node) ||
          ts.isClassDeclaration(node) ||
          ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) ||
          ts.isEnumDeclaration(node) ||
          ts.isModuleDeclaration(node)) &&
        node.name &&
        ts.isIdentifier(node.name)
      ) {
        add(node.name.text, []);
      }
    }
  }
  return out;
}

/** The entry files, public and internal, of every package: from package.json's `exports`. */
const entryFiles = packages.flatMap((p) =>
  Object.entries(p.entries).map(([key, file]) => ({
    key,
    file,
    internal: key.endsWith("/internal"),
  })),
);

/** For each module, the names a public entry point exports through it, and the names only an `/internal` one does. */
const throughModule = (internal: boolean) => {
  const out = new Map<string, Set<string>>();
  for (const entry of entryFiles.filter((e) => e.internal === internal)) {
    for (const [name, via] of exportsOf(entry.file)) {
      for (const module of [entry.file, ...via]) {
        const set = out.get(module) ?? new Set<string>();
        set.add(name);
        out.set(module, set);
      }
    }
  }
  return out;
};
const publicThrough = throughModule(false);
const internalThrough = throughModule(true);

/**
 * Where a reached name stands, by the module it is taken from: public when
 * a public entry point of a package exports it through that module, or when
 * that module re-exports it from a module a public entry point exports it
 * through (a package's internal file that passes on another package's type
 * is as public as that type); internal when only an `/internal` entry point
 * does; none otherwise. A same-named declaration in another module doesn't
 * count: the camera layer's `Route` is public, the transform graph's isn't.
 */
export function standing(
  module: string,
  name: string,
): "public" | "internal" | "none" {
  const via = exportsOf(module).get(name) ?? new Set<string>();
  if (
    publicThrough.get(module)?.has(name) ||
    [...via].some((m) => publicThrough.get(m)?.has(name))
  ) {
    return "public";
  }
  return internalThrough.get(module)?.has(name) ||
    [...via].some((m) => internalThrough.get(m)?.has(name))
    ? "internal"
    : "none";
}

// ---------------------------------------------------------------------------
// The surface, and what the repository holds.

const surfaceRows = readFileSync(join(repo, "api/surface.txt"), "utf8")
  .split("\n")
  .slice(1)
  .filter((l) => l.trim() !== "")
  .map((l) => l.split("\t") as [string, string, string, string]);

/**
 * Whether `entry` (as api/surface.txt writes it) exports `name`. The entry
 * `public:@cesium/core` means any public entry point of that package (not its
 * `/internal` one), so a move of the name between entry points keeps the fact.
 */
const exportsName = (entry: string, name: string) =>
  surfaceRows.some(
    ([e, n]) =>
      n === name &&
      (entry.startsWith("public:")
        ? (e === entry.slice(7) || e.startsWith(`${entry.slice(7)}/`)) &&
          !e.endsWith("/internal")
        : e === entry),
  );

/** The TypeScript sources under `dir`: `.ts`, `.tsx` and `.mts`, without declarations, dependencies or output. */
function listSources(dir: string): string[] {
  if (!existsSync(join(repo, dir))) {
    return [];
  }
  const out: string[] = [];
  for (const entry of readdirSync(join(repo, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "dist") {
        out.push(...listSources(path));
      }
    } else if (
      /\.(ts|tsx|mts)$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(path);
    }
  }
  return out.sort();
}

const read = (file: string) => readFileSync(join(repo, file), "utf8");

/** The application side: the examples and the pages that use the API as an app would. */
const APP_DIRS = ["examples", "demo", "standalone", "lab"];
const appFiles = APP_DIRS.flatMap(listSources);
const benchFiles = listSources("bench");
/** Where a move's users are looked for: the application side, the bench and the widgets. */
const userFiles = [
  ...appFiles,
  ...benchFiles,
  ...listSources("packages/ui/src"),
];

/** An example's folder (`examples/csg`), or the top folder for the rest. */
const areaOf = (file: string) =>
  file.startsWith("examples/")
    ? file.split("/").slice(0, 2).join("/")
    : file.split("/")[0]!;

// ---------------------------------------------------------------------------
// The lists. Each entry is a fragment, a file of its own in
// test/registry/apiMoves/ (CS-1496): `moves/` holds one move each, with the
// list it is on; `reaches/`, `pathPairs/` and `bench/` hold the rows below.

const registry = await loadApiMoves();

/** What the examples had to build that every app will need. */
export const PROMOTE: readonly Move[] = registry.promote;

/** What is exported only because an example reaches into it, or exposes internals. */
export const DEMOTE: readonly Move[] = registry.demote;

/** Names and placement the item leaves to the review, checked as they stand today. */
export const LEFT_FOR_THE_REVIEW: readonly Move[] = registry.leftForTheReview;

// ---------------------------------------------------------------------------
// What the examples reach past the public API for, and the bench by module.

/**
 * Each application file's reaches to names no public entry point exports,
 * and the promotion that would mend them. Sorted names.
 */
const KNOWN_REACHES = registry.knownReaches;

/**
 * The imports, per example, of names that are public through a path into a
 * package's sources: a mechanical fix, to import them by the package's
 * name. Each import is a (file, name) pair, so a name added to a file that
 * already reaches by path counts, and a second statement for a name the
 * file already takes doesn't. A count may only fall: lower it when it does.
 */
const PATH_REACH_PAIRS = registry.pathReachPairs;

/**
 * The modules each bench file reaches by path that no public entry point
 * re-exports for the names it takes, by package and module. The bench
 * measures internals (the IR's emitters, the device probes, the GPU timer),
 * so these are allowed; the list shows what a move would break. A bench
 * import of a public name isn't listed, whichever entry point it goes
 * through.
 */
const BENCH_REACHES = registry.benchReaches;

const appReaches = new Map(
  appFiles.map((file) => [file, reachesOf(file, read(file))] as const),
);

// ---------------------------------------------------------------------------

/** The names `reach` takes that no public entry point exports through its module. */
const beyondOf = (r: Reach) =>
  r.names.filter((n) => standing(r.file, n) !== "public");

describe("what the examples reach past the public API for", () => {
  /** Each application file's reached names that no public entry point exports, sorted. */
  const beyond = new Map<string, string[]>();
  for (const [file, reaches] of appReaches) {
    const names = [...new Set(reaches.flatMap(beyondOf))].sort();
    if (names.length > 0) {
      beyond.set(file, names);
    }
  }

  it("reaches no name past the public API but those listed", () => {
    expect(appFiles.length).toBeGreaterThan(100);
    const unlisted = [...beyond].flatMap(([file, names]) =>
      names
        .filter((n) => !KNOWN_REACHES[file]?.names.includes(n))
        .map(
          (n) =>
            `${file} reaches ${n}, which no public entry point exports: import it by name once it is exported, or list it with its promotion`,
        ),
    );
    expect(unlisted).toEqual([]);
  });

  it("has no listed reach that is gone", () => {
    const gone = Object.entries(KNOWN_REACHES).flatMap(([file, { names }]) =>
      names
        .filter((n) => !beyond.get(file)?.includes(n))
        .map(
          (n) =>
            `${file}: ${n} is no longer reached; delete it from KNOWN_REACHES`,
        ),
    );
    expect(gone).toEqual([]);
  });

  it("ties each listed reach to a promotion", () => {
    const ids = new Set(PROMOTE.map((m) => m.id));
    for (const [file, { move }] of Object.entries(KNOWN_REACHES)) {
      expect(ids.has(move), `${file}: ${move}`).toBe(true);
    }
  });

  it("imports no more public names by path than before", () => {
    const pairs = new Set<string>();
    for (const [file, reaches] of appReaches) {
      for (const r of reaches) {
        for (const n of r.names) {
          if (standing(r.file, n) === "public") {
            pairs.add(`${areaOf(file)}\t${file}\t${n}`);
          }
        }
      }
    }
    const counts: Record<string, number> = {};
    for (const pair of pairs) {
      const area = pair.split("\t")[0]!;
      counts[area] = (counts[area] ?? 0) + 1;
    }
    expect(
      counts,
      "(file, name) pairs that import a public name by a path into a package's sources: import them by the package's name, and lower PATH_REACH_PAIRS when a count falls",
    ).toEqual(PATH_REACH_PAIRS);
  });

  it("the bench reaches only the modules listed", () => {
    const found: Record<string, string[]> = {};
    for (const file of benchFiles) {
      const modules = [
        ...new Set(
          reachesOf(file, read(file))
            .filter((r) => beyondOf(r).length > 0)
            .map((r) => `${r.pkg}/${r.module}`),
        ),
      ].sort();
      if (modules.length > 0) {
        found[file] = modules;
      }
    }
    expect(found).toEqual(BENCH_REACHES);
  });
});

describe("the promotions and demotions hold against the code", () => {
  const all = [...PROMOTE, ...DEMOTE, ...LEFT_FOR_THE_REVIEW];

  it("lists each file, area and bench file in one fragment only", () => {
    expect(registry.duplicateKeys).toEqual([]);
  });

  it("gives each entry an ID once, a move and what it breaks", () => {
    const ids = all.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of all) {
      expect(m.today.length, `${m.id}: today`).toBeGreaterThan(40);
      expect(m.move.length, `${m.id}: its move`).toBeGreaterThan(5);
      expect(m.breaks.length, `${m.id}: what it breaks`).toBeGreaterThan(5);
      expect(m.evidence.length, `${m.id}: its evidence`).toBeGreaterThan(0);
    }
  });

  for (const m of all) {
    it(`${m.id}: ${m.title}`, () => {
      for (const e of m.evidence) {
        expect(existsSync(join(repo, e.file)), `${m.id}: ${e.file}`).toBe(true);
        expect(
          read(e.file),
          `${m.id}: ${e.file} no longer holds its evidence`,
        ).toContain(e.text);
      }
      for (const s of m.surface ?? []) {
        expect(
          exportsName(s.entry, s.name),
          `${m.id}: ${s.entry} ${s.exported ? "exports" : "doesn't export"} ${s.name}`,
        ).toBe(s.exported);
      }
      if (m.users) {
        const files = userFiles.filter((f) => m.users!.pattern.test(read(f)));
        expect(files, `${m.id}: what the move breaks`).toEqual(m.users.files);
      }
    });
  }
});

describe("the detector flags a planted reach", () => {
  it("a path into a package's sources, with its names", () => {
    expect(
      reachesOf(
        "examples/x/main.ts",
        [
          'import { formBounds, type FormBounds } from "../../packages/core/src/brep/formBounds.ts";',
          'import { Engine } from "@cesium/next";',
          'import shader from "../../packages/core/src/shaders/cesium.slang?raw";',
        ].join("\n"),
      ),
    ).toEqual([
      {
        line: 1,
        specifier: "../../packages/core/src/brep/formBounds.ts",
        pkg: "core",
        module: "brep/formBounds.ts",
        file: "packages/core/src/brep/formBounds.ts",
        names: ["formBounds", "FormBounds"],
      },
      {
        line: 3,
        specifier: "../../packages/core/src/shaders/cesium.slang?raw",
        pkg: "core",
        module: "shaders/cesium.slang?raw",
        file: "packages/core/src/shaders/cesium.slang",
        names: ["default"],
      },
    ]);
  });
  it("an internal entry point by name, and a re-export by path", () => {
    expect(
      reachesOf(
        "examples/x/main.ts",
        [
          'import * as inside from "@cesium/core/internal";',
          'export { frameTransform } from "../../packages/frames/src/Frame.ts";',
        ].join("\n"),
      ).map((r) => [r.pkg, r.module, r.names]),
    ).toEqual([
      ["core", "internal", ["*"]],
      ["frames", "Frame.ts", ["frameTransform"]],
    ]);
  });
  it("leaves the example's own modules and public entry points alone", () => {
    expect(
      reachesOf(
        "examples/x/main.ts",
        'import { a } from "./a.ts";\nimport { Frame } from "@cesium/next/frames";\nimport { createFrames } from "@cesium/frames";\n',
      ),
    ).toEqual([]);
  });
  it("a side-effect import is a reach with no names", () => {
    expect(
      reachesOf(
        "bench/x.ts",
        'import "../packages/core/src/core/disposeShim.ts";\n',
      ).map((r) => [r.pkg, r.module, r.names]),
    ).toEqual([["core", "core/disposeShim.ts", ["(effect)"]]]);
  });
  it("tells a public name from an internal one and from none, by its module", () => {
    const at = (file: string) => `packages/${file}`;
    expect(standing(at("core/src/index.ts"), "Engine")).toBe("public");
    expect(standing(at("core/src/scene/Engine.ts"), "Engine")).toBe("public");
    expect(standing(at("core/src/scene/Camera.ts"), "projectToPixel")).toBe(
      "internal",
    );
    expect(standing(at("core/src/brep/formBounds.ts"), "formBounds")).toBe(
      "none",
    );
  });
  it("tells two declarations of one name apart: the camera layer's Route and the transform graph's", () => {
    const camera = "packages/core/src/camera/route.ts";
    const graph = "packages/core/src/transform/route.ts";
    expect(standing(camera, "Route")).toBe("public");
    expect(standing(graph, "Route")).toBe("none");
  });
  it("a module that passes on another package's public type is public for it", () => {
    expect(standing("packages/crs/src/engineering/crs.ts", "CrsRef")).toBe(
      "public",
    );
  });
  it("a public entry point reached by path takes only the names it exports", () => {
    expect(standing("packages/core/src/index.ts", "formBounds")).toBe("none");
  });
});
