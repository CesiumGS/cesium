// What each layer of the camera chain may know (the frames-5 design, section
// 7.2; the public API review, section 15.2; CS-431). The detector, and the
// table of layers, which test/layerKnowledge.test.ts checks the sources
// against. Plain TypeScript: it reads sources, it loads none of them.
import ts from "typescript";
import { listTs } from "./packageGraph.ts";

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

/** Each module specifier `text` imports or re-exports, and each name it takes. */
export function importedNames(
  file: string,
  text: string,
): { specifier: string; name: string; line: number }[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out: { specifier: string; name: string; line: number }[] = [];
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
    const bindings = ts.isImportDeclaration(node)
      ? node.importClause?.namedBindings
      : ts.isExportDeclaration(node)
        ? node.exportClause
        : undefined;
    const names =
      bindings && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings))
        ? bindings.elements.map((e) => (e.propertyName ?? e.name).text)
        : [];
    out.push({ specifier, name: "*", line });
    for (const name of names) {
      out.push({ specifier, name, line });
    }
  }
  return out;
}

/** Every leak of `layer` in the sources `sources` (path from the root → text). */
export function leaksOf(
  layer: Layer,
  sources: ReadonlyMap<string, string>,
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
    for (const i of importedNames(file, text)) {
      if (i.name === "*") {
        if (layer.modules?.test(i.specifier)) {
          add({
            layer: layer.name,
            file,
            line: i.line,
            name: i.specifier,
            how: "import",
          });
        }
      } else if (layer.names.test(i.name)) {
        add({
          layer: layer.name,
          file,
          line: i.line,
          name: i.name,
          how: "import",
        });
      }
    }
    for (const s of signatureNames(file, text)) {
      if (layer.names.test(s.name)) {
        add({
          layer: layer.name,
          file,
          line: s.line,
          name: s.name,
          how: "signature",
        });
      }
    }
  }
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
