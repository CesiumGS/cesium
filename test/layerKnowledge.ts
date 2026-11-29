// What each layer of the camera chain may know (the frames-5 design, section
// 7.2; the public API review, section 15.2; CS-431). The detector, and the
// table of layers, which test/layerKnowledge.test.ts checks the sources
// against. Plain TypeScript: it reads sources, it loads none of them.
import ts from "typescript";
import { listTs, resolveSpecifier } from "./packageGraph.ts";

/** One layer of section 7.2's table, as far as the sources can say what it knows. */
export interface Layer {
  /** The layer's name, as the table has it. */
  readonly name: string;
  /** What the table says it knows nothing about, for the failure message. */
  readonly knowsNothingOf: string;
  /** Source folders, from the repository root, every `.ts` under them. */
  readonly dirs: readonly string[];
  /** Source files, from the repository root, besides the folders'. */
  readonly files?: readonly string[];
  /** Files under `dirs` that belong to another layer (and are checked as that one). */
  readonly except?: readonly string[];
  /**
   * The names an exported signature, or an imported name, must not carry
   * (whole identifiers; the match is anchored).
   */
  readonly names: RegExp;
  /** The modules (the specifier as written) a file must not import at all. */
  readonly modules?: RegExp;
}

/** One name that crossed a boundary it may not: where, and what. */
export interface Leak {
  readonly layer: string;
  readonly file: string;
  readonly line: number;
  readonly name: string;
  /** How the layer came to know it: an `import`, or a `signature` it exports. */
  readonly how: "import" | "signature";
}

/** The text a failure shows: the layer, the name, and where it leaked. */
export const describeLeak = (leak: Leak, layer: Layer) =>
  `${leak.layer} knows ${leak.name} (${leak.how}, ${leak.file}:${leak.line}); it knows nothing of ${layer.knowsNothingOf}`;

/** The key a known leak is listed under. */
export const leakKey = (leak: Pick<Leak, "layer" | "file" | "name">) =>
  `${leak.layer} | ${leak.file} | ${leak.name}`;

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node)?.some((m) => m.kind === kind) ?? false);

/** A member only its class sees: `private`, or a `#name`. */
const isPrivateMember = (node: ts.Node) =>
  hasModifier(node, ts.SyntaxKind.PrivateKeyword) ||
  ((ts.isPropertyDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessor(node) ||
    ts.isSetAccessor(node)) &&
    ts.isPrivateIdentifier(node.name));

/**
 * Each identifier in the signatures of `source`'s exports (a name, a
 * parameter or member name, a type reference), with its line. Bodies,
 * initializers and parameter defaults are not signatures; `private` members
 * are not exported.
 */
export function signatureNames(
  file: string,
  text: string,
): { name: string; line: number }[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: { name: string; line: number }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isBlock(node) || isPrivateMember(node)) {
      return;
    }
    if (
      ts.isVariableDeclaration(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isParameter(node)
    ) {
      visit(node.name);
      if (node.type) {
        visit(node.type);
      }
      return;
    }
    if (ts.isIdentifier(node)) {
      out.push({
        name: node.text,
        line:
          source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      });
      return;
    }
    ts.forEachChild(node, visit);
  };
  for (const statement of source.statements) {
    if (
      hasModifier(statement, ts.SyntaxKind.ExportKeyword) &&
      !ts.isExportDeclaration(statement)
    ) {
      visit(statement);
    }
  }
  return out;
}

/** How an import or re-export takes its names. */
export type ImportKind = "module" | "named" | "star" | "namespace" | "default";

/**
 * Each module specifier `text` imports or re-exports, and each name it takes:
 * one `module` entry per declaration, one `named` per name, and a `star` for
 * `export * from`, a `namespace` for `import * as`, a `default` for a default
 * import, each with the local name it binds (`alias`, empty for a star).
 */
export function importedNames(
  file: string,
  text: string,
): {
  specifier: string;
  name: string;
  line: number;
  kind: ImportKind;
  alias: string;
}[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: ReturnType<typeof importedNames> = [];
  for (const node of source.statements) {
    const specifier =
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
        ? node.moduleSpecifier.text
        : undefined;
    if (specifier === undefined) {
      continue;
    }
    const line =
      source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const add = (name: string, kind: ImportKind, alias = "") =>
      out.push({ specifier, name, line, kind, alias });
    add("*", "module");
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (clause?.name) {
        add("default", "default", clause.name.text);
      }
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) {
        add("*", "namespace", bindings.name.text);
      } else if (bindings) {
        for (const e of bindings.elements) {
          add((e.propertyName ?? e.name).text, "named", e.name.text);
        }
      }
    } else if (ts.isExportDeclaration(node)) {
      const clause = node.exportClause;
      if (!clause) {
        add("*", "star");
      } else if (ts.isNamespaceExport(clause)) {
        add("*", "namespace", clause.name.text);
      } else {
        for (const e of clause.elements) {
          add((e.propertyName ?? e.name).text, "named", e.name.text);
        }
      }
    }
  }
  return out;
}

/** The names `text` exports: declarations, `export { … }` and `export default`. */
export function exportedNames(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  for (const node of source.statements) {
    if (ts.isExportDeclaration(node)) {
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        out.push(...node.exportClause.elements.map((e) => e.name.text));
      }
    } else if (hasModifier(node, ts.SyntaxKind.ExportKeyword)) {
      if (ts.isVariableStatement(node)) {
        for (const d of node.declarationList.declarations) {
          if (ts.isIdentifier(d.name)) {
            out.push(d.name.text);
          }
        }
      } else if (
        (ts.isFunctionDeclaration(node) ||
          ts.isClassDeclaration(node) ||
          ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) ||
          ts.isEnumDeclaration(node)) &&
        node.name
      ) {
        out.push(node.name.text);
      }
    }
  }
  return out;
}

/** The declared name of `text`'s default export (`export default class X`, `export default X`). */
export function defaultExportName(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  for (const node of source.statements) {
    if (ts.isExportAssignment(node) && ts.isIdentifier(node.expression)) {
      out.push(node.expression.text);
    } else if (
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
      hasModifier(node, ts.SyntaxKind.DefaultKeyword) &&
      node.name
    ) {
      out.push(node.name.text);
    }
  }
  return out;
}

/** The text of a source the detector may follow (a star re-export's target). */
export type SourceReader = (file: string) => string | undefined;

/** The names a module's star re-exports reach, `depth` hops deep. */
function reachedNames(
  file: string,
  text: string,
  read: SourceReader,
  depth: number,
  seen = new Set<string>(),
): string[] {
  seen.add(file);
  const out = exportedNames(file, text);
  if (depth === 0) {
    return out;
  }
  for (const i of importedNames(file, text)) {
    if (i.kind !== "star") {
      continue;
    }
    const target = resolveTarget(file, i.specifier);
    const targetText = target === undefined ? undefined : read(target);
    if (target !== undefined && targetText !== undefined && !seen.has(target)) {
      out.push(...reachedNames(target, targetText, read, depth - 1, seen));
    }
  }
  return out;
}

/** The file a specifier loads, or undefined for an outside package. */
function resolveTarget(from: string, specifier: string): string | undefined {
  try {
    const path = resolveSpecifier(from, specifier);
    return path !== undefined && !/\.[cm]?[jt]sx?$/.test(path)
      ? `${path}.ts`
      : path;
  } catch {
    return undefined;
  }
}

/**
 * Every leak of `layer` in the sources `sources` (path from the root →
 * text). `read` lets a star re-export, a namespace import or a default import
 * be followed to the module it loads, whose exported names are then checked
 * as if named; without it only the specifier is checked.
 */
export function leaksOf(
  layer: Layer,
  sources: ReadonlyMap<string, string>,
  read: SourceReader = (file) => sources.get(file),
): Leak[] {
  const out: Leak[] = [];
  const seen = new Set<string>();
  const add = (leak: Leak) => {
    const key = leakKey(leak);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(leak);
    }
  };
  for (const [file, text] of sources) {
    const flag = (line: number, name: string, how: Leak["how"] = "import") =>
      add({ layer: layer.name, file, line, name, how });
    for (const i of importedNames(file, text)) {
      if (i.kind === "module") {
        if (layer.modules?.test(i.specifier)) {
          flag(i.line, i.specifier);
        }
        continue;
      }
      if (i.kind === "named" && layer.names.test(i.name)) {
        flag(i.line, i.name);
      }
      if (i.kind === "default" && layer.names.test(i.alias)) {
        flag(i.line, i.alias);
      }
      if (i.kind === "star" || i.kind === "default") {
        // The module it loads: a star re-export republishes every name it
        // reaches; a default import is whatever the module's default is.
        const target = resolveTarget(file, i.specifier);
        const targetText = target === undefined ? undefined : read(target);
        if (target !== undefined && targetText !== undefined) {
          const names =
            i.kind === "star"
              ? reachedNames(target, targetText, read, 3)
              : defaultExportName(target, targetText);
          for (const name of names) {
            if (layer.names.test(name)) {
              flag(i.line, name);
            }
          }
        }
      }
      if (i.kind === "namespace" && i.alias !== "") {
        for (const use of namespaceUses(file, text, i.alias)) {
          if (layer.names.test(use.name)) {
            flag(use.line, use.name);
          }
        }
      }
    }
    for (const sig of signatureNames(file, text)) {
      if (layer.names.test(sig.name)) {
        flag(sig.line, sig.name, "signature");
      }
    }
  }
  return out;
}

/** Each `alias.Name` (a value or a type) in `text`. */
function namespaceUses(
  file: string,
  text: string,
  alias: string,
): { name: string; line: number }[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: { name: string; line: number }[] = [];
  const visit = (node: ts.Node) => {
    const line = () =>
      source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === alias
    ) {
      out.push({ name: node.name.text, line: line() });
    } else if (
      ts.isQualifiedName(node) &&
      ts.isIdentifier(node.left) &&
      node.left.text === alias
    ) {
      out.push({ name: node.right.text, line: line() });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** The files of `layer`, from the repository root. */
export function layerFiles(layer: Layer): string[] {
  const except = new Set(layer.except ?? []);
  return [...layer.dirs.flatMap((dir) => listTs(dir)), ...(layer.files ?? [])]
    .filter((file) => !except.has(file))
    .filter((file) => !file.includes("/generated/"))
    .sort();
}

const CORE = "packages/core/src";

/** An anchored match of whole identifiers. */
const words = (...lists: (readonly string[])[]) =>
  new RegExp(`^(${lists.flat().join("|")})$`);

/**
 * What names a reference frame, a rig or the render root: the frame
 * resolver's interface, the camera layer's rigs and the root itself. The
 * transform table's key (`TransformFrameKey`) is one: it is a reference
 * frame by another name.
 */
const REFERENCE_FRAME_NAMES = [
  ...["FrameKey", "FrameResolver", "FrameUnavailableError", "FrameMotion"],
  ...["TransformFrameKey", "ReferenceFrame", "referenceFrame"],
  ...["frameResolver", "renderRoot"],
  ...["CameraLayer", "Rig", "RigPosition", "RigOrientation", "defaultRig"],
  "setRig",
] as const;

/** What names a point in time as the time library does. */
const INSTANT_NAMES = ["Instant", "Clock", "LeapSeconds"] as const;

/** What names a camera or its world. */
const CAMERA_NAMES = ["Camera", "View", "World"] as const;

/** The libraries that answer questions about reference frames and time. */
const LIBRARIES = /^@cesium\/(frames|time)(\/|$)/;

/**
 * Section 7.2's table, in the chain's order. A layer names only what its
 * row lets it; `names` and `modules` are what its row says it knows nothing
 * of, in the sources' own words.
 */
export const LAYERS: readonly Layer[] = [
  {
    name: "GPU renderer",
    knowsNothingOf: "reference frames, rigs and time",
    dirs: [`${CORE}/render`, `${CORE}/gpu`, `${CORE}/webgl2`],
    names: words(REFERENCE_FRAME_NAMES, INSTANT_NAMES),
    modules: LIBRARIES,
  },
  {
    name: "Scene core",
    knowsNothingOf:
      "reference frames (it knows render space, anchors and the transform table)",
    dirs: [`${CORE}/scene`],
    names: words(REFERENCE_FRAME_NAMES),
    modules: LIBRARIES,
  },
  {
    name: "Camera layer",
    knowsNothingOf:
      "which library answers its questions about reference frames",
    dirs: [`${CORE}/camera`],
    names: words(INSTANT_NAMES),
    modules: LIBRARIES,
  },
  {
    name: "Animation core",
    knowsNothingOf: "cameras, reference frames and Instant",
    dirs: [`${CORE}/animation`],
    files: [`${CORE}/core/sceneClock.ts`],
    names: words(REFERENCE_FRAME_NAMES, INSTANT_NAMES, CAMERA_NAMES),
    modules: LIBRARIES,
  },
  {
    name: "Frame resolver",
    knowsNothingOf: "who asks (a view, a camera or a rig)",
    dirs: [],
    files: [`${CORE}/camera/frameResolver.ts`],
    names: words(CAMERA_NAMES, [
      ...["CameraLayer", "Rig", "RigPosition", "RigOrientation", "defaultRig"],
      "renderRoot",
    ]),
    modules: LIBRARIES,
  },
  {
    name: "Frames module",
    knowsNothingOf: "cameras and controllers",
    dirs: ["packages/frames/src"],
    names: words(
      CAMERA_NAMES.filter((n) => n !== "World"),
      [
        ...["CameraLayer", "Engine", "Rig", "RigPosition", "RigOrientation"],
        ...["defaultRig", "renderRoot"],
        ...["OrbitController", "GlobeController", "InspectController"],
      ],
    ),
  },
];

/**
 * The folders of `packages/core/src` that are not a layer of section 7.2's
 * table, each with why it is outside the camera chain. Every folder is in a
 * layer above or here; a new folder fails until it is placed. Being outside
 * means the table has no row for it, not that it may name anything: the
 * import-boundary test's tiers still bound it.
 */
export const OUTSIDE_THE_CHAIN: Readonly<Record<string, string>> = {
  atmosphere:
    "the sky and its light, an effect a view draws; the table has no row for it (spec section 12)",
  boundary:
    "the trust boundary: copies values a registered source hands a seam in, with fixed refusal text; no camera layer, and it imports nothing of the engine",
  brep: "boundary-representation geometry and its kernel workers: content, not a camera layer",
  core: "small shared utilities (emitter, bulk work, disposal); its scene clock interface is checked as the animation core's",
  geometry: "geometry values and builders content is made of",
  georeference:
    "placing content on a body by its coordinates: content, below the scene core",
  gltf: "the engine's own content-source kind for one glTF or GLB file and its decoder: content, with the other kinds under the scene core, and bounded as a source module by the seams test (CS-556)",
  globe: "the globe's surface and its terrain content",
  io: "loading and decoding files",
  ir: "the shader and transform intermediate representation",
  lighting: "lights and shadows as content of a world",
  math: "vectors, matrices and ellipsoids: no layer of its own",
  profile: "device and limits facts",
  query: "the query interface (picks, rays); the seams test bounds it",
  shaders:
    "Slang sources the renderer compiles: they hold no reference frame names, and the build checks them",
  source: "data sources a world's content comes from",
  streaming:
    "the budgeted streaming of tiles and uploads: content pipeline under the scene core",
  styling:
    "the declaration of the inputs a style reads from the viewer (CS-1206): plain data and its version rules over the IR's types; it holds no camera, reference frame or render root, and imports only `ir`",
  thread: "the worker facade and its protocol: a transport, not a layer",
  tiles: "tileset content and its selection",
  transform:
    "the transform graph's math (routes, curves, programs): the tier the scene core and the camera layer share",
  transforms: "the transform graph's edge kinds (bend, blend, bump, …)",
  vector: "vector content (points, lines, polygons)",
};
