// Every class's published constructor is the one its source declares
// (CS-269 round 2, docs/design/content-profiles.md, "The published-types
// test"). The declaration build strips `@internal` (`stripInternal`,
// scripts/build/declarations.mjs), and a class whose constructor is
// stripped gets an implicit public one, so a constructor meant for the
// engine alone would publish as `new X()` that compiles and fails at run
// time. Three rules, over every package's declarations emitted in memory
// as `npm run build` does:
//
// 1. A `private` or `protected` constructor in the source is declared with
//    the same modifier in the published declaration.
// 2. No constructor is tagged `@internal`, since stripping one leaves an
//    implicit public constructor. A constructor for the engine alone is
//    `private`, reached through a static or a module-level function.
// 3. A consumer's compiler agrees: against the published declarations,
//    `new X()` and `class Y extends X {}` fail for a private constructor
//    (TS2673, TS2675), and `new X()` for a protected one (TS2674).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { expect, it, vi } from "vitest";
import { declarationConfig } from "../scripts/build/declarations.mjs";
import { emittedDeclarations } from "./emittedDeclarations.ts";

// A hang guard, not a budget: the declaration emit takes minutes on a
// loaded machine (test/internalMembers.test.ts, CS-1605). Nothing here
// reads a clock.
const HANG_GUARD_MS = 600_000;
vi.setConfig({ testTimeout: HANG_GUARD_MS, hookTimeout: HANG_GUARD_MS });

const repo = join(import.meta.dirname, "..");
const packagesRoot = join(repo, "packages");
const slash = (path: string) => path.split(sep).join("/");

/** A class with a non-public constructor, or one tagged `@internal`, in a package's sources. */
interface SourceClass {
  /** `core/scene/Engine.d.ts`: where its declaration is emitted. */
  readonly emitted: string;
  /** `packages/core/src/scene/Engine.ts:12`, for messages. */
  readonly where: string;
  readonly name: string;
  readonly modifier: "private" | "protected" | "public";
  readonly internal: boolean;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === "node_modules" ? [] : sourceFiles(path);
    }
    return name.endsWith(".ts") && !name.endsWith(".d.ts") ? [path] : [];
  });
}

const modifierOf = (node: ts.Node): SourceClass["modifier"] => {
  const flags = ts.getCombinedModifierFlags(node as ts.Declaration);
  return flags & ts.ModifierFlags.Private
    ? "private"
    : flags & ts.ModifierFlags.Protected
      ? "protected"
      : "public";
};

const isInternal = (node: ts.Node) =>
  ts.getJSDocTags(node).some((tag) => tag.tagName.text === "internal");

/** Exported classes with a declared constructor that isn't public, or is tagged `@internal`, in `files` (path → text). */
export function constructorsOf(
  files: ReadonlyMap<string, string>,
): SourceClass[] {
  const out: SourceClass[] = [];
  for (const [path, text] of files) {
    const match = /^packages\/([^/]+)\/src\/(.+)\.ts$/.exec(path);
    if (!match) {
      continue;
    }
    const source = ts.createSourceFile(
      path,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    for (const node of source.statements) {
      if (
        !ts.isClassDeclaration(node) ||
        !node.name ||
        !(ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export)
      ) {
        continue;
      }
      for (const member of node.members) {
        if (!ts.isConstructorDeclaration(member)) {
          continue;
        }
        const modifier = modifierOf(member);
        const internal = isInternal(member);
        if (modifier !== "public" || internal) {
          const { line } = source.getLineAndCharacterOfPosition(
            member.getStart(source),
          );
          out.push({
            emitted: `${match[1]}/${match[2]}.d.ts`,
            where: `${path}:${line + 1}`,
            name: node.name.text,
            modifier,
            internal,
          });
        }
      }
    }
  }
  return out;
}

/** The constructor modifiers each emitted class declares: none, when it declares no constructor. */
function emittedModifiers(
  text: string,
): Map<string, SourceClass["modifier"] | "none"> {
  const out = new Map<string, SourceClass["modifier"] | "none">();
  const source = ts.createSourceFile(
    "x.d.ts",
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  for (const node of source.statements) {
    if (ts.isClassDeclaration(node) && node.name) {
      const ctor = node.members.find(ts.isConstructorDeclaration);
      out.set(node.name.text, ctor ? modifierOf(ctor) : "none");
    }
  }
  return out;
}

/** Rules 1 and 2 for `classes` against `emitted` declarations: each break as text. */
export function constructorBreaks(
  classes: readonly SourceClass[],
  emitted: ReadonlyMap<string, string>,
): string[] {
  const out: string[] = [];
  for (const c of classes) {
    if (c.internal) {
      out.push(
        `${c.where}: ${c.name}'s constructor is tagged @internal, which leaves a public one when it is stripped; make it private`,
      );
    }
    const text = emitted.get(c.emitted);
    if (text === undefined || c.modifier === "public") {
      continue;
    }
    const published = emittedModifiers(text).get(c.name);
    if (published !== undefined && published !== c.modifier) {
      out.push(
        `${c.where}: ${c.name}'s constructor is ${c.modifier} in its source and ${published === "none" ? "public (implicit)" : published} in its published declaration`,
      );
    }
  }
  return out;
}

/** Every package's sources, by path from the repository. */
function repoSources(): Map<string, string> {
  const files = new Map<string, string>();
  for (const pkg of readdirSync(packagesRoot)) {
    const src = join(packagesRoot, pkg, "src");
    try {
      statSync(src);
    } catch {
      continue;
    }
    for (const path of sourceFiles(src)) {
      files.set(slash(relative(repo, path)), readFileSync(path, "utf8"));
    }
  }
  return files;
}

/**
 * Every package's declarations, emitted in memory as the build does: once per
 * run and set of sources, shared with the other tests that read them
 * (test/emittedDeclarations.ts, CS-1615).
 */
function emitted(): ReadonlyMap<string, string> {
  return emittedDeclarations().files;
}

/**
 * Rule 3: a probe compiled against `declarations` (path → text) writes
 * `new X()` (and `class Y extends X {}` for a private constructor) for each
 * of `classes`, and reports each one whose expected error didn't come.
 */
function consumerAgrees(
  classes: readonly SourceClass[],
  declarations: ReadonlyMap<string, string>,
): string[] {
  const OUT = slash(join(packagesRoot, "never-written-probe"));
  const { options } = declarationConfig();
  const virtual = new Map<string, string>();
  for (const [file, text] of declarations) {
    virtual.set(`${OUT}/${file}`, text);
  }
  const probes: { file: string; c: SourceClass; codes: number[] }[] = [];
  classes
    .filter((c) => c.modifier !== "public" && declarations.has(c.emitted))
    .forEach((c, i) => {
      const file = `${OUT}/probe${i}.ts`;
      const from = `./${c.emitted.replace(/\.d\.ts$/, ".js")}`;
      // `new X()`: the constructor's access is checked before its
      // arguments, so its error comes whatever they are.
      const lines = [
        `import { ${c.name} as X } from "${from}";`,
        "const made = new X();",
        "void made;",
      ];
      if (c.modifier === "private") {
        lines.push("export class Y extends X {}");
      }
      virtual.set(file, lines.join("\n"));
      probes.push({
        file,
        c,
        codes: c.modifier === "private" ? [2673, 2675] : [2674],
      });
    });
  if (probes.length === 0) {
    return [];
  }
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (f) => virtual.has(slash(f)) || fileExists(f);
  host.readFile = (f) => virtual.get(slash(f)) ?? readFile(f);
  const directoryExists = host.directoryExists?.bind(host);
  host.directoryExists = (d) =>
    `${slash(d)}/`.startsWith(`${OUT}/`) || (directoryExists?.(d) ?? false);
  host.getSourceFile = (f, v, ...rest) =>
    virtual.has(slash(f))
      ? ts.createSourceFile(f, virtual.get(slash(f))!, v, true)
      : getSourceFile(f, v, ...rest);
  const program = ts.createProgram(
    probes.map((p) => p.file),
    {
      ...options,
      declaration: false,
      emitDeclarationOnly: false,
      noEmit: true,
      rootDir: undefined,
      skipLibCheck: true,
      paths: {
        "@cesium/*": [`${OUT}/*/index.d.ts`],
        "@cesium/core/internal": [`${OUT}/core/internal.d.ts`],
        "@cesium/frames/internal": [`${OUT}/frames/internal.d.ts`],
        "@cesium/crs/internal": [`${OUT}/crs/internal.d.ts`],
        "@cesium/core/gpu": [`${OUT}/core/gpu.d.ts`],
        "@cesium/core/brep": [`${OUT}/core/brep.d.ts`],
        "@cesium/core/caps": [`${OUT}/core/caps.d.ts`],
        "@cesium/core/georeference": [`${OUT}/core/georeference.d.ts`],
        "@cesium/core/geometry": [`${OUT}/core/geometry.d.ts`],
        "@cesium/core/transforms": [`${OUT}/core/transforms.d.ts`],
      },
      types: ["@webgpu/types"],
    },
    host,
  );
  const out: string[] = [];
  for (const probe of probes) {
    const source = program.getSourceFile(probe.file)!;
    const codes = new Set(
      program.getSemanticDiagnostics(source).map((d) => d.code),
    );
    for (const code of probe.codes) {
      if (!codes.has(code)) {
        out.push(
          `${probe.c.where}: ${probe.c.name}: a consumer's compiler gave no TS${code} for its ${probe.c.modifier} constructor`,
        );
      }
    }
  }
  return out;
}

it("keeps every non-public constructor in the published declarations, and tags none @internal", () => {
  const classes = constructorsOf(repoSources());
  // The detector works only if it finds the classes it guards.
  expect(classes.map((c) => c.name)).toEqual(
    expect.arrayContaining(["Engine", "Viewer"]),
  );
  const declarations = emitted();
  expect(constructorBreaks(classes, declarations)).toEqual([]);
  expect(consumerAgrees(classes, declarations)).toEqual([]);
});

it("fails each rule, naming the class, for round 1's protected @internal constructor on the Viewer", () => {
  const path = "packages/ui/src/Viewer.ts";
  const text = readFileSync(join(repo, path), "utf8");
  const planted = text.replace(
    "  /** Use `Viewer.create`: the only way to build one. */\n  private constructor(",
    "  /** @internal Use `Viewer.create`. */\n  protected constructor(",
  );
  expect(planted).not.toBe(text);
  const classes = constructorsOf(new Map([[path, planted]])).filter(
    (c) => c.name === "Viewer",
  );
  expect(classes).toHaveLength(1);
  // What the build emits for it: stripped, so no constructor at all.
  const declarations = new Map([
    [
      "ui/Viewer.d.ts",
      "export declare class Viewer {\n  readonly id: string;\n}\n",
    ],
  ]);
  const breaks = constructorBreaks(classes, declarations);
  expect(breaks).toEqual([
    expect.stringMatching(/Viewer's constructor is tagged @internal/),
    expect.stringMatching(
      /Viewer's constructor is protected in its source and public \(implicit\) in its published declaration/,
    ),
  ]);
  expect(consumerAgrees(classes, declarations)).toEqual([
    expect.stringMatching(/Viewer: a consumer's compiler gave no TS2674/),
  ]);
});
