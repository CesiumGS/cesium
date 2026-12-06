// The lifetime rules' two type checks (docs/design/lifetime-and-boundary.md,
// rules 5 and 7, "The tests"; CS-1049, CS-1511). Rule 5: no table is keyed
// by a scene node. Rule 7: the device ends no scene node. Both read types
// through the checker, so they follow what a name resolves to, not how it
// is spelled.
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repo = fileURLToPath(new URL("..", import.meta.url));
const src = join(repo, "packages", "core", "src");

/** Forward slashes, as the compiler names files. */
const slash = (file: string): string => file.replaceAll(sep, "/");

/**
 * The node kinds, by the module that declares each. A subclass or an
 * extending interface is a node kind too (Globe is a Tileset3D).
 * RenderTarget and Tile aren't node kinds.
 */
export const NODE_KINDS: readonly {
  readonly name: string;
  readonly file: string;
}[] = [
  { name: "Engine", file: join(src, "scene", "Engine.ts") },
  { name: "World", file: join(src, "scene", "World.ts") },
  { name: "View", file: join(src, "scene", "View.ts") },
  { name: "ViewLink", file: join(src, "scene", "ViewLink.ts") },
  { name: "SourceContent", file: join(src, "source", "content.ts") },
  { name: "Tileset3D", file: join(src, "streaming", "Tileset3D.ts") },
  { name: "Globe", file: join(src, "globe", "Globe.ts") },
  // A render feature's registration.
  {
    name: "WorldFeatures",
    file: join(src, "render", "features", "registry.ts"),
  },
  { name: "StandingQuery", file: join(src, "query", "queries.ts") },
];

/** The platform's tables. */
const TABLES = new Set([
  "Map",
  "WeakMap",
  "Set",
  "WeakSet",
  "ReadonlyMap",
  "ReadonlySet",
]);
/** A table's methods that take a key first. */
const KEYED = new Set(["get", "set", "has", "add", "delete"]);
/** Calls that end a node. */
/** A call that ends its receiver. */
const ENDS_SELF = /^(?:dispose|destroy)$/;
/** A call that ends what it is given (`removeWorld(world)`, `unlink(link)`). */
const ENDS_ARGUMENT = /^(?:unlink|remove\w*|unregister\w*)$/;

/** The checks' reading of one program's types. */
function reader(program: ts.Program) {
  const checker = program.getTypeChecker();
  const kinds = new Map<string, Set<string>>();
  for (const { name, file } of NODE_KINDS) {
    const names = kinds.get(slash(file)) ?? new Set<string>();
    names.add(name);
    kinds.set(slash(file), names);
  }
  const libFile = (file: ts.SourceFile): boolean =>
    program.isSourceFileDefaultLibrary(file) ||
    /[\\/]typescript[\\/]lib[\\/]lib\.[^\\/]*\.d\.ts$/.test(file.fileName);
  /** Whether `symbol` is the platform's Map, WeakMap, Set or WeakSet. */
  const isTable = (symbol: ts.Symbol | undefined): boolean => {
    const s =
      symbol && symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    return (
      s !== undefined &&
      TABLES.has(s.name) &&
      (s.declarations ?? []).some((d) => libFile(d.getSourceFile()))
    );
  };
  /** The node kind a declared class or interface is, by its module. */
  const declared = (symbol: ts.Symbol | undefined): string | undefined => {
    for (const d of symbol?.declarations ?? []) {
      if (
        (ts.isClassDeclaration(d) || ts.isInterfaceDeclaration(d)) &&
        d.name &&
        kinds.get(slash(d.getSourceFile().fileName))?.has(d.name.text)
      ) {
        return d.name.text;
      }
    }
    return undefined;
  };
  const known = new Map<ts.Type, string | undefined>();
  /**
   * The node kind `type` is, or holds as a union or intersection member,
   * a type parameter's constraint or a base type; undefined for none.
   */
  const kindOf = (type: ts.Type): string | undefined => {
    if (known.has(type)) {
      return known.get(type);
    }
    // A cycle's guard: a type met again on its own path is no node.
    known.set(type, undefined);
    let found: string | undefined;
    if (type.isUnionOrIntersection()) {
      for (const member of type.types) {
        found ??= kindOf(member);
      }
    } else if (type.flags & ts.TypeFlags.TypeParameter) {
      const constraint = checker.getBaseConstraintOfType(type);
      found =
        constraint && constraint !== type ? kindOf(constraint) : undefined;
    } else if (type.flags & ts.TypeFlags.Object) {
      const object = type as ts.ObjectType;
      const target =
        object.objectFlags & ts.ObjectFlags.Reference
          ? (object as ts.TypeReference).target
          : object;
      if (target.objectFlags & ts.ObjectFlags.ClassOrInterface) {
        found = declared(target.getSymbol());
        for (const base of checker.getBaseTypes(target as ts.InterfaceType)) {
          found ??= kindOf(base);
        }
      }
    }
    known.set(type, found);
    return found;
  };
  /** The key types of the tables `type` is (its union members, its bases). */
  const keysOf = (type: ts.Type, depth = 0): ts.Type[] => {
    if (depth > 8) {
      return [];
    }
    if (type.isUnion()) {
      return type.types.flatMap((member) => keysOf(member, depth + 1));
    }
    if (!(type.flags & ts.TypeFlags.Object)) {
      return [];
    }
    const object = type as ts.ObjectType;
    if (object.objectFlags & ts.ObjectFlags.Reference) {
      const reference = object as ts.TypeReference;
      if (isTable(reference.target.getSymbol())) {
        const key = checker.getTypeArguments(reference)[0];
        return key ? [key] : [];
      }
    }
    const target =
      object.objectFlags & ts.ObjectFlags.Reference
        ? (object as ts.TypeReference).target
        : object;
    return target.objectFlags & ts.ObjectFlags.ClassOrInterface
      ? checker
          .getBaseTypes(target as ts.InterfaceType)
          .flatMap((base) => keysOf(base, depth + 1))
      : [];
  };
  return { checker, isTable, kindOf, keysOf };
}

/** `file`'s path from packages/core/src, with a node's line and text. */
function finding(file: ts.SourceFile, node: ts.Node): string {
  const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line;
  const text = node.getText(file).replace(/\s+/g, " ");
  const cut = text.length > 120 ? `${text.slice(0, 117)}...` : text;
  return `${slash(relative(src, file.fileName))}:${line + 1}: ${cut}`;
}

/**
 * Rule 5's table check: each `Map`, `WeakMap`, `Set` or `WeakSet` in
 * `files` whose key type is a node kind, where it is written (a type, a
 * base class, a `new` with type arguments, or a `new` whose key the
 * checker infers with no type written for it), and each `get`, `set`,
 * `has`, `add` or `delete` that hands a node to a table keyed by anything
 * else (`object`, `unknown`, a type parameter). A memo table over
 * non-nodes passes with no allowlist. Arrays and closures aren't tables.
 */
export function nodeTables(
  program: ts.Program,
  files: readonly string[],
): string[] {
  const { checker, isTable, kindOf, keysOf } = reader(program);
  const keyedByNode = (type: ts.Type): boolean =>
    keysOf(type).some((key) => kindOf(key) !== undefined);
  const out: string[] = [];
  for (const path of files) {
    const file = program.getSourceFile(path);
    if (!file) {
      throw new Error(`${path} isn't in the program`);
    }
    const visit = (node: ts.Node): void => {
      if (
        (ts.isTypeReferenceNode(node) &&
          isTable(checker.getSymbolAtLocation(node.typeName))) ||
        (ts.isExpressionWithTypeArguments(node) &&
          node.typeArguments &&
          isTable(checker.getSymbolAtLocation(node.expression)))
      ) {
        // A table's type, written: Map<View, X>, or a class's base.
        const key = node.typeArguments?.[0];
        if (key && kindOf(checker.getTypeFromTypeNode(key))) {
          out.push(finding(file, node));
        }
      } else if (
        ts.isNewExpression(node) &&
        isTable(checker.getSymbolAtLocation(node.expression))
      ) {
        const key = node.typeArguments?.[0];
        if (key) {
          if (kindOf(checker.getTypeFromTypeNode(key))) {
            out.push(finding(file, node));
          }
        } else if (
          // A type written elsewhere gives its key: that is where it's named.
          checker.getContextualType(node) === undefined &&
          keyedByNode(checker.getTypeAtLocation(node))
        ) {
          out.push(finding(file, node));
        }
      } else if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        KEYED.has(node.expression.name.text) &&
        node.arguments[0]
      ) {
        // A use: a node handed to a table whose key type isn't a node kind.
        const table = checker.getNonNullableType(
          checker.getTypeAtLocation(node.expression.expression),
        );
        const keys = keysOf(table);
        if (
          keys.length > 0 &&
          !keys.some((key) => kindOf(key) !== undefined) &&
          kindOf(checker.getTypeAtLocation(node.arguments[0])) !== undefined
        ) {
          out.push(finding(file, node));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return out;
}

/** Whether `file` is under src/render/ or src/webgl2/. */
function deviceFile(file: string): boolean {
  const from = slash(relative(src, file));
  // render/features/ is the render feature context, the capability a
  // registrant's code gets (rule 8), not the device: it ends what it
  // contains (its own standing queries, meshes and draws).
  return (
    (from.startsWith("render/") && !from.startsWith("render/features/")) ||
    from.startsWith("webgl2/")
  );
}

/**
 * Rule 7's device test: each call under src/render/ (but its feature
 * context) or src/webgl2/ in `files` that ends a node: `dispose` or
 * `destroy` on a receiver whose type is a node kind, or `unlink`,
 * `remove…` or `unregister…` on one, given a node (`world.removeMesh(mesh)`
 * ends no node). Files elsewhere
 * are skipped.
 */
export function deviceEndsNode(
  program: ts.Program,
  files: readonly string[],
): string[] {
  const { checker, kindOf } = reader(program);
  const out: string[] = [];
  for (const path of files.filter(deviceFile)) {
    const file = program.getSourceFile(path);
    if (!file) {
      throw new Error(`${path} isn't in the program`);
    }
    const visit = (node: ts.Node): void => {
      const isNode = (e: ts.Expression) =>
        kindOf(checker.getNonNullableType(checker.getTypeAtLocation(e))) !==
        undefined;
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        isNode(node.expression.expression) &&
        (ENDS_SELF.test(node.expression.name.text) ||
          (ENDS_ARGUMENT.test(node.expression.name.text) &&
            node.arguments.length > 0 &&
            isNode(node.arguments[0]!)))
      ) {
        out.push(finding(file, node));
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return out;
}
