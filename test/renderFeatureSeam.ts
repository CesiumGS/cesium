// The render feature context's detectors (test/renderFeatureSeams.test.ts,
// CS-968's answer A): a feature, which may be a module from outside the
// engine, reaches the GPU only through the seams. They read modules
// through the TypeScript checker, as the ray seam's detector does
// (test/raySeam.ts), so they follow what a name resolves to, not how it
// is spelled.
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { withSourceFileCache } from "./sourceFileCache.ts";

const repo = fileURLToPath(new URL("..", import.meta.url));
const src = join(repo, "packages", "core", "src");

/** The context's module: its types are the feature's whole view of the engine. */
export const CONTEXT_MODULE = join(src, "render", "features", "context.ts");
/** The context's type, by name. */
export const CONTEXT_TYPE = "RenderFeatureContext";
/** The render feature contract's module (CS-848): a feature names its types. */
export const FEATURE_MODULE = join(src, "render", "features", "feature.ts");
/** Types a render feature's module names: the context's, or the contract's. */
const FEATURE_TYPES: ReadonlyMap<string, string> = new Map([
  [CONTEXT_TYPE, CONTEXT_MODULE],
  ["RenderFeature", FEATURE_MODULE],
  ["RenderFeatureInstance", FEATURE_MODULE],
  ["RenderFeaturePassRegistrar", FEATURE_MODULE],
]);

/**
 * The engine's classes that hold its GPU objects, by their module: named so
 * a finding says why, though the walk would reach their GPU members too.
 */
const HOLDERS: Readonly<Record<string, string>> = {
  [join(src, "scene", "Engine.ts")]: "Engine",
  [join(src, "scene", "World.ts")]: "World",
  [join(src, "scene", "View.ts")]: "View",
  [join(src, "scene", "RenderContext.ts")]: "RenderContext",
};

/** The GPU layer and the renderer: nothing declared there reaches a feature, but the context itself. */
function inGpuTiers(file: string): boolean {
  return (
    file !== CONTEXT_MODULE &&
    (file.startsWith(join(src, "gpu") + sep) ||
      (file.startsWith(join(src, "render") + sep) &&
        !file.startsWith(join(src, "render", "features") + sep)))
  );
}

const OPTIONS: ts.CompilerOptions = {
  noEmit: true,
  skipLibCheck: true,
  types: [],
  lib: ["lib.esnext.d.ts", "lib.dom.d.ts"],
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  customConditions: ["@cesium/source"],
  allowImportingTsExtensions: true,
  strict: true,
};

/**
 * A program over `roots` and the WebGPU types, with `virtual` modules
 * (path → text) served as if on disk (the detectors' own snippets).
 */
export function featureProgram(
  roots: readonly string[],
  virtual: Readonly<Record<string, string>> = {},
): ts.Program {
  const host = withSourceFileCache(ts.createCompilerHost(OPTIONS, true));
  const getSourceFile = host.getSourceFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  const served: Readonly<Record<string, string>> = Object.fromEntries(
    Object.entries(virtual).map(([name, text]) => [
      name.replaceAll("\\", "/"),
      text,
    ]),
  );
  host.getSourceFile = (name, version, ...rest) =>
    name in served
      ? ts.createSourceFile(name, served[name]!, version, true)
      : getSourceFile(name, version, ...rest);
  host.fileExists = (name) => name in served || fileExists(name);
  host.readFile = (name) => served[name] ?? readFile(name);
  // The WebGPU types, as the engine's tsconfig has them.
  const webgpu = join(
    repo,
    "node_modules",
    "@webgpu",
    "types",
    "dist",
    "index.d.ts",
  );
  return ts.createProgram(
    [...roots, webgpu, ...Object.keys(served)],
    OPTIONS,
    host,
  );
}

const normal = (file: string): string => file.replaceAll("/", sep);

/** Whether a declaration is the platform's (lib.dom, lib.esnext, @webgpu/types), not the engine's. */
function platform(program: ts.Program, d: ts.Declaration): boolean {
  const file = d.getSourceFile();
  return (
    program.isSourceFileDefaultLibrary(file) ||
    file.fileName.includes("/node_modules/")
  );
}

/**
 * What is wrong with a type by its own name, before its members are looked
 * at, and whether its members are left alone (`leaf`).
 */
function ownFinding(
  program: ts.Program,
  type: ts.Type,
): { finding?: string; leaf: boolean } {
  if (type.flags & ts.TypeFlags.Any) {
    return { finding: "any (could hold anything)", leaf: true };
  }
  if (type.flags & ts.TypeFlags.Unknown) {
    return { finding: "unknown (could hold anything)", leaf: true };
  }
  if (type.flags & ts.TypeFlags.NonPrimitive) {
    return { finding: "object (could hold anything)", leaf: true };
  }
  // A mapped or literal type (`Pick<T, K>`, `Partial<T>`, `{ a: T }`) is
  // its members, wherever the alias that made it is declared.
  const structural =
    !!(type.flags & ts.TypeFlags.Object) &&
    !!(
      (type as ts.ObjectType).objectFlags &
      (ts.ObjectFlags.Mapped | ts.ObjectFlags.Anonymous)
    );
  const symbol = type.getSymbol();
  const d = symbol?.declarations?.[0];
  if (structural || !symbol || !d) {
    return { leaf: false };
  }
  const name = symbol.getName();
  const file = normal(d.getSourceFile().fileName);
  if (platform(program, d)) {
    if (
      /^GPU/.test(name) ||
      name === "Navigator" ||
      name === "WorkerNavigator"
    ) {
      return {
        finding: `${name} (a WebGPU object, or the way to one)`,
        leaf: true,
      };
    }
    if (name === "Function" || name === "Object") {
      return { finding: `${name} (could hold anything)`, leaf: true };
    }
    // The platform's types are walked by their type arguments only: their
    // members are the platform's (a canvas's `getContext`), not the engine's.
    return { leaf: true };
  }
  if (file in HOLDERS) {
    return {
      finding: `${HOLDERS[file]} (holds the engine's GPU objects)`,
      leaf: true,
    };
  }
  // The GPU layer, and the renderer's classes: they hold its objects. Its
  // plain data (a layout's record) is walked like any other.
  if (
    inGpuTiers(file) &&
    (file.startsWith(join(src, "gpu") + sep) ||
      (symbol.flags & ts.SymbolFlags.Class) !== 0)
  ) {
    return {
      finding: `${name} (declared in ${relative(repo, file).replaceAll("\\", "/")}, the GPU layer or the renderer)`,
      leaf: true,
    };
  }
  return { leaf: false };
}

/**
 * Every way a WebGPU object, an object that holds one, or a type that could
 * hold anything is reachable from `type`: through properties (private ones
 * too: they are there at run time), methods' parameters and results,
 * callbacks' arguments, index signatures, unions and type arguments. Each
 * finding is "<path>: <what>", the first path to it.
 */
export function reachable(
  program: ts.Program,
  type: ts.Type,
  root: string,
): string[] {
  const checker = program.getTypeChecker();
  const seen = new Set<ts.Type>();
  const out: string[] = [];
  const reported = new Set<string>();
  const report = (path: string, finding: string): void => {
    if (!reported.has(finding)) {
      reported.add(finding);
      out.push(`${path}: ${finding}`);
    }
  };

  const walk = (t: ts.Type, path: string): void => {
    if (seen.has(t)) {
      return;
    }
    seen.add(t);
    if (t.isUnionOrIntersection()) {
      for (const member of t.types) {
        walk(member, path);
      }
      return;
    }
    // A tuple is its elements' types (`readonly [number, number, number]`).
    if (checker.isTupleType(t)) {
      checker
        .getTypeArguments(t as ts.TypeReference)
        .forEach((a, i) => walk(a, `${path}[${i}]`));
      return;
    }
    const own = ownFinding(program, t);
    if (own.finding) {
      report(path, own.finding);
    }
    // Type arguments, the platform's included: `Promise<X>`, `X[]`, `Map<K, V>`.
    const args = [
      ...(t.flags & ts.TypeFlags.Object &&
      (t as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference
        ? checker.getTypeArguments(t as ts.TypeReference)
        : []),
    ];
    args.forEach((a, i) => walk(a, `${path}<${i}>`));
    if (own.leaf || !(t.flags & ts.TypeFlags.Object)) {
      return;
    }
    for (const property of checker.getPropertiesOfType(t)) {
      const d = property.valueDeclaration ?? property.declarations?.[0];
      const pt = d
        ? checker.getTypeOfSymbolAtLocation(property, d)
        : checker.getTypeOfSymbol(property);
      walk(pt, `${path}.${property.getName()}`);
    }
    for (const kind of [ts.SignatureKind.Call, ts.SignatureKind.Construct]) {
      for (const signature of checker.getSignaturesOfType(t, kind)) {
        signature.getParameters().forEach((p) => {
          const d = p.valueDeclaration ?? p.declarations?.[0];
          walk(
            d
              ? checker.getTypeOfSymbolAtLocation(p, d)
              : checker.getTypeOfSymbol(p),
            `${path}(${p.getName()})`,
          );
        });
        walk(signature.getReturnType(), `${path}()`);
      }
    }
    for (const info of checker.getIndexInfosOfType(t)) {
      walk(info.type, `${path}[]`);
    }
  };
  walk(type, root);
  return out;
}

/** The context's type, as the checker sees it in `program`. */
export function contextType(
  program: ts.Program,
  module = CONTEXT_MODULE,
  name = CONTEXT_TYPE,
): ts.Type {
  const checker = program.getTypeChecker();
  const file = program.getSourceFile(module);
  if (!file) {
    throw new Error(`${module} isn't in the program`);
  }
  const symbol = checker
    .getExportsOfModule(checker.getSymbolAtLocation(file)!)
    .find((s) => s.getName() === name);
  if (!symbol) {
    throw new Error(`${module} exports no ${name}`);
  }
  return checker.getDeclaredTypeOfSymbol(symbol);
}

/** Whether a symbol, through any alias, is the context's type or one of the contract's (`FEATURE_TYPES`). */
function isContextSymbol(checker: ts.TypeChecker, symbol: ts.Symbol): boolean {
  const target =
    symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  const module = FEATURE_TYPES.get(target.getName());
  return (
    module !== undefined &&
    (target.declarations ?? []).some(
      (d) => normal(d.getSourceFile().fileName) === module,
    )
  );
}

/**
 * Whether `file` is a render feature's module: it names the context's type
 * or the contract's (`RenderFeature`, its instance, its pass registrar), by
 * any import or alias. The seams' bypass tests scan every one.
 */
export function isFeatureModule(
  program: ts.Program,
  file: ts.SourceFile,
): boolean {
  const checker = program.getTypeChecker();
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) {
      return;
    }
    if (ts.isIdentifier(node)) {
      const symbol = checker.getSymbolAtLocation(node);
      if (symbol && isContextSymbol(checker, symbol)) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/**
 * Lines of a render feature's module that reach the GPU around its
 * context, as "<line>: <what>":
 * - an import of the GPU layer or the renderer (the context's module
 *   aside), or of the classes that hold their objects;
 * - any expression or type whose type is a WebGPU object, the way to one
 *   (`navigator.gpu`), or such a class: `engine.gpu.device`, `io.device`,
 *   a `GPUDevice` parameter, a world kept from elsewhere;
 * - a cast to `any` or `unknown`, or a value typed `any` read from: the
 *   ways around the checker.
 */
export function featureBypasses(
  program: ts.Program,
  file: ts.SourceFile,
): string[] {
  const checker = program.getTypeChecker();
  const out = new Set<string>();
  const line = (node: ts.Node): number =>
    file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
  const flagType = (node: ts.Node, type: ts.Type): void => {
    for (const t of type.isUnion() ? type.types : [type]) {
      const own = ownFinding(program, t);
      if (own.finding && !/could hold anything/.test(own.finding)) {
        out.add(`${line(node)}: ${own.finding}`);
      }
    }
  };
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const resolved = ts.resolveModuleName(
        node.moduleSpecifier.text,
        file.fileName,
        OPTIONS,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      if (resolved) {
        const to = normal(resolved);
        if (inGpuTiers(to) || to in HOLDERS) {
          out.add(
            `${line(node)}: imports ${relative(repo, to).replaceAll("\\", "/")}`,
          );
        }
      }
    }
    if (
      (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
      (node.type.kind === ts.SyntaxKind.AnyKeyword ||
        node.type.kind === ts.SyntaxKind.UnknownKeyword)
    ) {
      out.add(`${line(node)}: casts to ${node.type.getText(file)}`);
    }
    if (
      (ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)) &&
      checker.getTypeAtLocation(node.expression).flags & ts.TypeFlags.Any
    ) {
      out.add(`${line(node)}: reads a member of a value typed any`);
    }
    if (
      ts.isIdentifier(node) ||
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node) ||
      ts.isCallExpression(node) ||
      ts.isTypeReferenceNode(node)
    ) {
      // Not the name of a declaration's own member, which says nothing by itself.
      if (!(
        ts.isIdentifier(node) &&
        ts.isPropertyAccessExpression(node.parent) &&
        node.parent.name === node
      )) {
        flagType(node, checker.getTypeAtLocation(node));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...out].sort(
    (a, b) => Number(a.split(":")[0]) - Number(b.split(":")[0]),
  );
}
