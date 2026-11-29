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
// What to update when a sibling change lands: the lists below are fixed
// data, so whichever of two changes merges second updates them. A move of an
// export between entry points needs nothing (standing follows the entry
// points); a new example or bench import that reaches past the entry points
// needs its line in KNOWN_REACHES, PATH_REACH_PAIRS or BENCH_REACHES.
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
// The lists.

/** A snippet that must be in a file, so the entry fails when the code under it changes. */
interface Evidence {
  readonly file: string;
  readonly text: string;
}

/** A fact about api/surface.txt the entry relies on. */
interface SurfaceFact {
  /** An entry as api/surface.txt writes it, or `public:` and a package name for any public entry of the package. */
  readonly entry: string;
  readonly name: string;
  readonly exported: boolean;
}

/** The files among the examples, the bench and the widgets that match `pattern`: what a move breaks. */
interface Users {
  readonly pattern: RegExp;
  readonly files: readonly string[];
}

export interface Move {
  readonly id: string;
  readonly title: string;
  /** What is there today. */
  readonly today: string;
  /** The proposed move, for the owner to decide in the review. */
  readonly move: string;
  /** What the move breaks among the examples and the bench. */
  readonly breaks: string;
  readonly evidence: readonly Evidence[];
  readonly surface?: readonly SurfaceFact[];
  readonly users?: Users;
}

/** What the examples had to build that every app will need. */
export const PROMOTE: readonly Move[] = [
  {
    id: "P1",
    title: "The accuracy types and their composition",
    today:
      "The types are public: `AccuracyStatement` and `AccuracyTerm` from measure, `FrameAccuracy`, `pointAccuracy` and `separationAccuracy` from frames. What is missing is the composition an app asks for: the accuracy of a point expressed in another reference frame. The frames explorer gets it by measuring from the point to the other reference frame's origin and keeping only the accuracy (`composed.ts`), and states each of its own edges with an `EdgeAccuracy` that adds a short note to `FrameAccuracy` (`tree.ts`).",
    move: "Add an `accuracyIn(point, reference, instant)` to `@cesium/frames` that returns an `AccuracyStatement` (the carried-forward `accuracyOf` on `pointAccuracy`, frames-5 section 16), and a `short` note on `FrameAccuracy`. Mark both experimental.",
    breaks:
      "Nothing breaks: an addition. The frames explorer's `composed.ts` can drop its measuring workaround, and its `EdgeAccuracy` becomes `FrameAccuracy`.",
    evidence: [
      {
        file: "examples/frames-explorer/composed.ts",
        text: "return measure(a, b, instant, frames).accuracy;",
      },
      {
        file: "examples/frames-explorer/tree.ts",
        text: "export interface EdgeAccuracy extends FrameAccuracy {",
      },
    ],
    surface: [
      { entry: "@cesium/measure", name: "AccuracyStatement", exported: true },
      { entry: "@cesium/frames", name: "pointAccuracy", exported: true },
      { entry: "@cesium/frames", name: "FrameAccuracy", exported: true },
      { entry: "@cesium/measure", name: "accuracyOf", exported: false },
    ],
  },
  {
    id: "P2",
    title: "`branchPath` and the tree model",
    today:
      "A `Frame` knows its parent and nothing else: no entry point lists a reference frame's children or finds two reference frames' common ancestor. The frames explorer builds its own tree (`TreeNode`, `buildTree`, `pathToRoot`, `branchPath`) to draw the tree diagram and to say which edges a route crosses. The tree diagram is the widget section 16 says the review promotes.",
    move: "Add the tree to `@cesium/frames`: a reference frame's children (or a `Frames.tree()` snapshot), and `branchPath(a, b)` returning the up and down legs through the common ancestor. Move the tree diagram (`panel/TreeDiagram.tsx`) to `@cesium/ui` once it takes that model.",
    breaks:
      "Nothing breaks: an addition. The frames explorer's `tree.ts` keeps only its own fields (edge notes, scenario flags).",
    evidence: [
      {
        file: "examples/frames-explorer/tree.ts",
        text: "export function branchPath(",
      },
      {
        file: "examples/frames-explorer/tree.ts",
        text: "export function pathToRoot(tree: TreeNode, id: string): TreeNode[] {",
      },
      {
        file: "packages/frames/src/Frame.ts",
        text: "readonly parent: Frame | undefined;",
      },
      {
        file: "examples/frames-explorer/panel/TreeDiagram.tsx",
        text: "export function diagramLayout(",
      },
    ],
    surface: [{ entry: "@cesium/frames", name: "branchPath", exported: false }],
  },
  {
    id: "P3",
    title: "App-defined reference frames with their accuracy",
    today:
      "Public: a `Frame` takes `accuracy` (a `FrameAccuracy`, or a function of the instant). The frames explorer defines its sites, the drone, the ship and the robot arm's joints through it, and states each figure with its source in `scenarios/stated.ts`. The one gap is P1's note field.",
    move: "No move beyond P1. Keep `FrameOptions.accuracy` as it is, and mark it stable in the review's tier pass.",
    breaks: "Nothing.",
    evidence: [
      { file: "packages/frames/src/Frame.ts", text: "accuracy?:" },
      {
        file: "examples/frames-explorer/scenarios/stated.ts",
        text: "export const DSN_STATION_ACCURACY: EdgeAccuracy = {",
      },
    ],
    surface: [
      { entry: "@cesium/frames", name: "FrameOptions", exported: true },
    ],
  },
  {
    id: "P4",
    title: "Point placement for labels and markers, and the widgets' occluders",
    today:
      "Eleven example files place DOM labels and markers by calling `toPixel` after each tick, and the design globe's exact snap reaches `projectToPixel`, which only `@cesium/core/internal` exports. The frames explorer hides labels under the widgets by matching their class names (`.cesium-time > *`, `.cesium-credits > *`, `.cesium-inspector > *`) in `labelPanels.ts`. That was recorded as a demotion; it is a missing export, so it is listed here.",
    move: "Add tracked points to the core (the worker façade plan's section 2.2: a point given once, its pixel position delivered each tick), and an `occluders()` on each `@cesium/ui` widget that covers the view. `projectToPixel` stays internal.",
    breaks:
      "Nothing breaks: additions. `examples/design-globe/exactSnap.ts` moves to tracked points, and `labelPanels.ts` drops its class names.",
    evidence: [
      { file: "examples/design-globe/exactSnap.ts", text: "projectToPixel" },
      {
        file: "examples/frames-explorer/labelPanels.ts",
        text: '".fx-hud, .fx-inset, .cesium-time > *, .cesium-credits > *, .cesium-inspector > *"',
      },
      {
        file: "packages/ui/src/credits.ts",
        text: 'root.className = "cesium-credits";',
      },
    ],
    surface: [
      {
        entry: "@cesium/core/internal",
        name: "projectToPixel",
        exported: true,
      },
      { entry: "@cesium/core", name: "projectToPixel", exported: false },
    ],
    users: {
      pattern: /\btoPixel\(|\bprojectToPixel\b/,
      files: [
        "examples/clipping/main.ts",
        "examples/clipping/overlay.ts",
        "examples/design-globe/cursor.ts",
        "examples/design-globe/exactSnap.ts",
        "examples/design-globe/main.ts",
        "examples/design-globe/measureLabels.ts",
        "examples/design-globe/measureTool.ts",
        "examples/transform-graph/markers.ts",
        "examples/vertical-exaggeration/main.ts",
        "examples/vertical-exaggeration/pins.ts",
        "examples/vertical-exaggeration/ruler.ts",
      ],
    },
  },
  {
    id: "P5",
    title: "Camera rigs and orbit controls",
    today:
      "Public: `Rig`, `defaultRig`, `OrbitController` and `orbitPose` from the core, `rigPreset` from frames, `planOrbit` from ui. The frames explorer still builds about 700 lines on top (`orbit.ts`, `cameraRig.ts`): a flight that hands the camera back to the globe controls or an orbit when it lands or the user takes over (`CameraFlow`), an orbit carried with a moving subject as the clock runs (`followRig`), and range limits widened by an interrupt (`rangeLimits`, `landedLimits`).",
    move: "Move the hand-over, the follow and the range limits into `@cesium/ui`'s controllers as experimental options (for example `OrbitController`'s `follow` and a flight's `onLand`), built on `CameraLayer.setRig`.",
    breaks:
      "Nothing breaks: additions. The frames explorer's `orbit.ts` and `cameraRig.ts` shrink to its own views.",
    evidence: [
      {
        file: "examples/frames-explorer/orbit.ts",
        text: "export class CameraFlow<R> {",
      },
      {
        file: "examples/frames-explorer/orbit.ts",
        text: "export function followRig(",
      },
      {
        file: "examples/frames-explorer/orbit.ts",
        text: "export function rangeLimits(",
      },
    ],
    surface: [
      { entry: "@cesium/core", name: "OrbitController", exported: true },
      { entry: "@cesium/frames", name: "rigPreset", exported: true },
      { entry: "@cesium/ui", name: "planOrbit", exported: true },
    ],
  },
  {
    id: "P6",
    title: "The stale-answer and generation patterns around async work",
    today:
      "Examples guard every async answer by hand: a generation counter compared when the answer lands (frames explorer's `scenarioHost.ts`, `orion.ts`, `lighthouseWindow.ts`; the design globe's `cursor.ts`; the transform graph's `main.ts`), a token handed out and checked (`cameraRig.ts`'s `frameIfStill`, `overlayControl.ts`, the CSG example's `swap.ts`), and an `AbortController` per request where the API takes a signal.",
    move: "Make the API do it: an `AbortSignal` on every call that starts async work (section 15.2's shape rule), and a superseding form where an app asks again before the last answer lands (a request that names what it replaces, or a `latest` handle that drops the stale answer). The review picks which.",
    breaks:
      "Nothing breaks if the signal is an optional option. The examples' counters go as each API takes one.",
    evidence: [
      {
        file: "examples/frames-explorer/scenarioHost.ts",
        text: "if (disposed || gen !== generation) {",
      },
      {
        file: "examples/frames-explorer/cameraRig.ts",
        text: "frameIfStill(token: number, zoom: () => void): void;",
      },
      { file: "examples/design-globe/cursor.ts", text: "generation++;" },
      { file: "examples/csg/swap.ts", text: "this.token++;" },
    ],
  },
  {
    id: "P7",
    title: "The B-rep kernel client and its recipes",
    today:
      "Four examples reach into `packages/core/src/brep/` for what no entry point exports: `KernelClient` and `KernelCanceled`, the recipe types (`Primitive`, `SolidRecipe`, `BooleanOperation`, `Placement`, `KernelName`, `KernelForm`, `recipeLeaves`; the kernel's `Placement`, not the scene's), `GpuPatches`, and `formBounds` with `FormBounds`. Any app that builds solids needs them.",
    move: "Export the kernel client, its recipe types and `formBounds` from an experimental entry point (`@cesium/core/brep`, or the main entry under the experimental tier). `GpuPatches` stays internal: the examples pass it through, and the client's result type can name it opaquely.",
    breaks:
      "Nothing breaks: an addition. The B-rep first look, the CSG, the clipping and the transform-graph examples import it by name.",
    evidence: [
      {
        file: "packages/core/src/brep/kernelClient.ts",
        text: "export class KernelClient",
      },
      {
        file: "packages/core/src/brep/formBounds.ts",
        text: "export function formBounds(",
      },
    ],
    surface: [
      { entry: "@cesium/core", name: "KernelClient", exported: false },
      { entry: "@cesium/core", name: "formBounds", exported: false },
      { entry: "@cesium/core", name: "BrepForm", exported: true },
    ],
  },
  {
    id: "P8",
    title:
      "Three small reaches: a compound CRS's parts, the Slang module, an exposure's text",
    today:
      "The design globe reaches `compoundParts` (a compound CRS's horizontal and vertical parts) in the CRS package. The Slang playground reaches the engine's Slang module (`cesiumModule` and `shaders/cesium.slang?raw`) for its language server. The Slang playground and the bench's Viewer reach `ev100Text` in the observer panel's module to print an exposure.",
    move: "Export `compoundParts` from `@cesium/crs`; export the Slang module's source as part of the shader contract (the principle that Slang is first-class); export `ev100Text` from `@cesium/ui`.",
    breaks: "Nothing breaks: additions.",
    evidence: [
      {
        file: "packages/crs/src/engineering/crs.ts",
        text: "export function compoundParts(",
      },
      { file: "packages/core/src/scene/slangStages.ts", text: "cesiumModule" },
      {
        file: "packages/ui/src/observerPanel.ts",
        text: "export function ev100Text(",
      },
    ],
    surface: [
      { entry: "@cesium/crs", name: "compoundParts", exported: false },
      { entry: "@cesium/ui", name: "ev100Text", exported: false },
    ],
  },
];

/** What is exported only because an example reaches into it, or exposes internals. */
export const DEMOTE: readonly Move[] = [
  {
    id: "D1",
    title: "`LEVEL_ZERO_ERROR`",
    today:
      "Done: CS-977 took it out of the core's entry point. The frames explorer's test hill keeps its own copy, which says where the value comes from.",
    move: "None left.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "examples/frames-explorer/scenarios/testHill.ts",
        text: "export const LEVEL_ZERO_ERROR =",
      },
    ],
    surface: [
      { entry: "@cesium/core", name: "LEVEL_ZERO_ERROR", exported: false },
    ],
  },
  {
    id: "D2",
    title: "`castTerrainRay` and five terrain tile types",
    today:
      "Partly done: CS-977 took `castTerrainRay`, `TerrainRayOptions` and `TerrainRayResult` out of the core's entry point, since the ray seam keeps the cast behind the query interface. `TerrainRayPatch`, `TerrainRayTarget` and `TerrainRayTile` stay public, because the globe, `Tileset3D` and `terrainQueries` name them, and the frames explorer's test hill builds a `TerrainRayTarget` of its own.",
    move: "Keep the three, marked experimental: they are how an app supplies a terrain the queries read. Nothing more to demote.",
    breaks: "Demoting them would break the frames explorer's test hill.",
    evidence: [
      { file: "packages/core/src/index.ts", text: "type TerrainRayTile," },
    ],
    surface: [
      { entry: "@cesium/core", name: "castTerrainRay", exported: false },
      { entry: "@cesium/core", name: "TerrainRayTile", exported: true },
      { entry: "@cesium/core", name: "TerrainRayTarget", exported: true },
      { entry: "@cesium/core", name: "TerrainRayPatch", exported: true },
    ],
    users: {
      pattern: /\bTerrainRay(Patch|Target|Tile)\b/,
      files: ["examples/frames-explorer/scenarios/testHill.ts"],
    },
  },
  {
    id: "D3",
    title: "Production modules exporting test-only helpers",
    today:
      "Done: the declaration build sets `stripInternal` (`scripts/build/declarations.mjs`, CS-612), so the three `@internal For tests` members of `LoadProjOptions` (`pins`, `importGlue`, `catalogPins`) are not in the published types. The module-level helpers made for tests (`sharedLoadCount`, `sharedManifestCount`, the de Boor evaluators) are in no entry point, public or internal.",
    move: "None left: nothing test-only is in the published surface. Moving the helpers out of their production modules is an internal tidy, not an API move.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "packages/crs/src/engineering/proj.ts",
        text: "@internal For tests: the SHA-256 each PROJ file must have",
      },
      { file: "scripts/build/declarations.mjs", text: "stripInternal: true," },
      {
        file: "packages/frames/src/sharedLoads.ts",
        text: "export function sharedLoadCount(): number {",
      },
      {
        file: "packages/core/src/brep/nurbs.ts",
        text: "export function evaluateNurbsSurface(",
      },
    ],
    surface: [
      { entry: "@cesium/crs", name: "LoadProjOptions", exported: true },
      { entry: "@cesium/frames", name: "sharedLoadCount", exported: false },
      {
        entry: "@cesium/frames/internal",
        name: "sharedLoadCount",
        exported: false,
      },
      {
        entry: "public:@cesium/core",
        name: "evaluateNurbsSurface",
        exported: false,
      },
    ],
    users: { pattern: /\b(importGlue|catalogPins)\b/, files: [] },
  },
  {
    id: "D4",
    title: "`Trajectory.velocitySigma`",
    today:
      "A public method beside `positionSigma`: the 1σ velocity uncertainty from the same covariance epochs. The frames explorer's one-path scenario states a speed's accuracy with it.",
    move: "Keep it: it is the trajectory's accuracy query for velocity, which every app showing a speed needs. Not a demotion.",
    breaks: "Demoting it would break the frames explorer's one-path scenario.",
    evidence: [
      {
        file: "packages/frames/src/trajectory/Trajectory.ts",
        text: "velocitySigma(instant: Instant): number | undefined {",
      },
    ],
    surface: [{ entry: "@cesium/frames", name: "Trajectory", exported: true }],
    users: {
      pattern: /\.velocitySigma\(/,
      files: ["examples/frames-explorer/scenarios/onePath.ts"],
    },
  },
  {
    id: "D5",
    title: "The stress context's getters",
    today:
      "Not an export: the stress context is the frames explorer's own (`stress/runner.ts`), and its `frames` getter is enumerable now, as the carried-forward item asked.",
    move: "None: there is nothing in a package to demote. Close it.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "examples/frames-explorer/stress/runner.ts",
        text: "export interface StressContext extends DataContext {",
      },
      {
        file: "examples/frames-explorer/stress/runner.ts",
        text: 'ctx: Object.defineProperty(ctxFor, "frames", {',
      },
    ],
    surface: [
      { entry: "@cesium/frames", name: "StressContext", exported: false },
    ],
  },
  {
    id: "D6",
    title: "`View.body`",
    today:
      "A public read-only field, set from `ViewOptions.body` (the Earth by default): the body whose sky and light the view sees. The renderer reads it (the environment, the view blocks, glare, shadows); no example, bench page or widget does.",
    move: "Keep `ViewOptions.body` and the field, documented as the view's sky and light body: a host showing a view from the Moon reads which body it shows. Section 10.3 left it to the review as a convenience; nothing argues for hiding it.",
    breaks: "Nothing either way: no example, bench page or widget reads it.",
    evidence: [
      { file: "packages/core/src/scene/View.ts", text: "readonly body: Body;" },
      {
        file: "packages/core/src/render/view/environment.ts",
        text: "view.body.atmosphere",
      },
    ],
    surface: [{ entry: "@cesium/core", name: "View", exported: true }],
    users: { pattern: /\bviews?\??\.body\b/, files: [] },
  },
];

/** Names and placement the item leaves to the review, checked as they stand today. */
export const LEFT_FOR_THE_REVIEW: readonly Move[] = [
  {
    id: "R1",
    title:
      "The transform graph's `Warp`, `Route`, `resolveRoute` and `NonRigidRouteError`",
    today:
      "CS-712 renamed two: `Warp` became the curvilinear maps (`CurvilinearMap`, public), and `NonRigidRouteError` became `NonAffineRouteError` (in `@cesium/core/internal`, for frames). Two different `Route`s remain: the camera layer's public `Route` interface (the steps to the render root) and the transform graph's unexported `Route` class (`routeBetween`). `resolveRoute` is in no entry point.",
    move: "Give the transform graph's class its own name before it is exported (for example `NodeRoute`), so `Route` means one thing. Keep `resolveRoute` and `NonAffineRouteError` internal until an app needs them.",
    breaks: "Nothing: neither is used by an example, the bench or a widget.",
    evidence: [
      {
        file: "packages/core/src/camera/route.ts",
        text: "export interface Route {",
      },
      {
        file: "packages/core/src/transform/route.ts",
        text: "export class Route {",
      },
      {
        file: "packages/core/src/camera/route.ts",
        text: "export function resolveRoute(",
      },
      {
        file: "packages/core/src/camera/route.ts",
        text: "export class NonAffineRouteError extends Error {",
      },
    ],
    surface: [
      { entry: "@cesium/core", name: "Route", exported: true },
      { entry: "@cesium/core", name: "Warp", exported: false },
      { entry: "@cesium/core", name: "resolveRoute", exported: false },
      {
        entry: "@cesium/core/internal",
        name: "NonAffineRouteError",
        exported: true,
      },
    ],
    users: {
      pattern: /\b(resolveRoute|NonAffineRouteError|routeBetween)\b/,
      files: [],
    },
  },
  {
    id: "R2",
    title: "`GpuDevice` and `World` in the public surface",
    today:
      "`World` is public from the main entry and used throughout the examples. `GpuDevice` is named only by tests, scripts and spikes. The engine-profiles plan (CS-28) takes the GPU layer out of the main entry into its own entry, `@cesium/next/gpu` (`GpuDevice`, `Capabilities`, `LimitsTier`), for hosts that share a device; the main entry names no GPU type.",
    move: "Keep `World` in the main entry and `GpuDevice` public through the GPU entry, as that plan has it; mark `GpuDevice` experimental until the façade (worker) plan settles what crosses. Nothing to move beyond CS-28.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "packages/core/src/gpu/GpuDevice.ts",
        text: "export class GpuDevice",
      },
    ],
    surface: [
      { entry: "public:@cesium/core", name: "GpuDevice", exported: true },
      { entry: "@cesium/core", name: "World", exported: true },
    ],
  },
  {
    id: "R3",
    title: 'The main entry point\'s name, and "core" in the docs',
    today:
      'The umbrella package is `@cesium/next`, whose entry points are the keys of `exports` in its `package.json` (the main entry, and one for each of time, frames, crs, measure and ui, with more as plans add them); the rendering core is `@cesium/core`. The handbook calls the umbrella\'s main entry "core".',
    move: "Settled with the package map (CS-834), which the review covers with the API.",
    breaks: "A rename breaks every example's imports; mechanical.",
    evidence: [
      { file: "packages/cesium/package.json", text: '"name": "@cesium/next"' },
    ],
  },
  {
    id: "R4",
    title: "`Tileset3D.world`, `Tileset3D.addItem` and `Globe.load`",
    today:
      "`Tileset3D.world` and `Tileset3D.addItem(world, options)` name `World` in public signatures, which fits while `World` is public (R2). `Globe.load` is gone: the globe is made by `Globe.create`, marked `@internal`, through the engine's `addTerrain`.",
    move: "Keep `Tileset3D`'s two as they are while `World` stays public; nothing to do for `Globe`.",
    breaks: "Nothing.",
    evidence: [
      {
        file: "packages/core/src/streaming/Tileset3D.ts",
        text: "get world(): World {",
      },
      {
        file: "packages/core/src/streaming/Tileset3D.ts",
        text: "addItem(world: World, options: SceneItemOptions): SceneItem {",
      },
      {
        file: "packages/core/src/globe/Globe.ts",
        text: "/** @internal Streams a terrain source as a globe (`Engine`). */",
      },
    ],
    surface: [{ entry: "@cesium/core", name: "Tileset3D", exported: true }],
  },
];

// ---------------------------------------------------------------------------
// What the examples reach past the public API for, and the bench by module.

/**
 * Each application file's reaches to names no public entry point exports,
 * and the promotion that would mend them. Sorted names.
 */
const KNOWN_REACHES: Readonly<
  Record<string, { readonly names: readonly string[]; readonly move: string }>
> = {
  "examples/brep-first-look/kernels.ts": {
    names: [
      "BooleanOperation",
      "FormBounds",
      "GpuPatches",
      "KernelClient",
      "KernelClientOptions",
      "KernelForm",
      "KernelName",
      "Primitive",
    ],
    move: "P7",
  },
  "examples/brep-first-look/main.ts": {
    names: ["FormBounds", "formBounds"],
    move: "P7",
  },
  "examples/clipping/main.ts": { names: ["formBounds"], move: "P7" },
  "examples/csg/evaluator.ts": {
    names: [
      "FormBounds",
      "GpuPatches",
      "KernelClient",
      "KernelClientOptions",
      "KernelName",
      "SolidRecipe",
      "recipeLeaves",
    ],
    move: "P7",
  },
  "examples/csg/main.ts": {
    names: ["KernelCanceled", "KernelName"],
    move: "P7",
  },
  "examples/csg/preview.ts": { names: ["Primitive"], move: "P7" },
  "examples/csg/tree.ts": {
    names: [
      "BooleanOperation",
      "Placement",
      "Primitive",
      "SolidRecipe",
      "recipeLeaves",
    ],
    move: "P7",
  },
  "examples/design-globe/exactSnap.ts": {
    names: ["projectToPixel"],
    move: "P4",
  },
  "examples/design-globe/siteFacts.ts": {
    names: ["compoundParts"],
    move: "P8",
  },
  "examples/slang-playground/languageServer.ts": {
    names: ["cesiumModule", "default"],
    move: "P8",
  },
  "examples/slang-playground/main.ts": { names: ["ev100Text"], move: "P8" },
  "examples/transform-graph/scenes/assembly.ts": {
    names: ["FormBounds", "KernelClient"],
    move: "P7",
  },
};

/**
 * The imports, per example, of names that are public through a path into a
 * package's sources: a mechanical fix, to import them by the package's
 * name. Each import is a (file, name) pair, so a name added to a file that
 * already reaches by path counts, and a second statement for a name the
 * file already takes doesn't. A count may only fall: lower it when it does.
 */
const PATH_REACH_PAIRS: Readonly<Record<string, number>> = {
  demo: 12,
  "examples/brep-first-look": 38,
  "examples/csg": 15,
  "examples/design-globe": 105,
  "examples/frames-explorer": 396,
  "examples/night-sky": 15,
  "examples/realtime-tracks": 8,
  "examples/slang-playground": 14,
  "examples/translucency": 11,
};

/**
 * The modules each bench file reaches by path that no public entry point
 * re-exports for the names it takes, by package and module. The bench
 * measures internals (the IR's emitters, the device probes, the GPU timer),
 * so these are allowed; the list shows what a move would break. A bench
 * import of a public name isn't listed, whichever entry point it goes
 * through.
 */
const BENCH_REACHES: Readonly<Record<string, readonly string[]>> = {
  "bench/irGlsl.ts": [
    "core/ir/index.ts",
    "core/ir/nagaVertex.ts",
    "core/ir/readback.ts",
    "core/ir/wgslCases.ts",
    "core/transform/routeReadback.ts",
    "core/transforms/routeCases.ts",
  ],
  "bench/irWgsl.ts": [
    "core/gpu/centerPassProbe.ts",
    "core/ir/index.ts",
    "core/ir/readback.ts",
    "core/ir/wgslCases.ts",
    "core/transform/centerPass.ts",
    "core/transform/centerPassReadback.ts",
    "core/transform/compile.ts",
    "core/transform/routeReadback.ts",
    "core/transforms/routeCases.ts",
  ],
  "bench/observerCost.ts": ["core/atmosphere/stars.ts"],
  "bench/stylingRuntime.ts": [
    "core/io/WorkerPool.ts",
    "core/io/stylingRuntime.ts",
  ],
  "bench/suite/exampleDriver.ts": [
    "core/core/disposeShim.ts",
    "core/scene/shadowTuning.ts",
    "ui/sseProbe.ts",
  ],
  "bench/suite/persona.ts": ["core/profile/personas.ts"],
  "bench/suite/suite.ts": [
    "core/scene/uploadPacing.ts",
    "core/streaming/occlusion.ts",
    "core/streaming/volumes.ts",
  ],
  "bench/suite/views/Examples.tsx": ["core/core/disposeShim.ts"],
  "bench/suite/views/Viewer.tsx": ["ui/observerPanel.ts"],
  "bench/webgl2Probe.ts": [
    "core/profile/personas.ts",
    "core/profile/webgl2Facts.ts",
    "core/scene/deviceChoice.ts",
    "core/webgl2/probe.ts",
  ],
  "bench/webgl2ProbeWorker.ts": [
    "core/scene/deviceChoice.ts",
    "core/webgl2/probe.ts",
  ],
};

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
