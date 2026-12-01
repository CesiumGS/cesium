// What the core entry loads at start (CS-765). A page that imports the
// main entry loads every module the entry's static value imports reach, and
// the dev server serves each as its own request (CS-706 measured that:
// the cost of the cold start's module load grows with the module count).
// So the entry lists, and a test pins, the modules it reaches:
//
// - The subsystems that load on demand stay out of it: Cesium IR and the
//   route compiler (CS-794), the Slang compiler and the WebGL 2 backend.
//   The first block names the line of any static import that brings one
//   back, and has to see each through a dynamic import, so it isn't vacuous.
// - The packages that sit beside core (time, frames, crs, measure, ui, ion)
//   aren't reached from it (CS-617).
// - The optional subsystems have entries of their own since CS-765
//   (`@cesium/core/brep`, `/caps`, `/georeference`, `/geometry`,
//   `/transforms`), so the core entry reaches none of their public
//   modules. What of them it still loads is the world's own b-rep draw
//   path (`scene/world/brep.ts`, which `World.addBrep` calls), listed in
//   `WORLD_DRAW_PATH` until CS-1709 puts it behind a seam. A new optional
//   module joining the entry fails the walk; one leaving it fails too, so
//   the list shrinks with the work.
//
// Type imports are erased (`import type`, `export type`); a dynamic
// `import()` loads when it runs. Both are left out of a walk, as
// test/lazyIr.test.ts does.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { packages, repo, resolveSpecifier } from "./packageGraph.ts";

const CORE_ENTRY = "packages/core/src/index.ts";
const SRC = "packages/core/src/";

type Read = (file: string) => string;

const readFromDisk: Read = (file) => readFileSync(join(repo, file), "utf8");

interface Walk {
  /** Every module the entry loads, from the root, and the importer's chain to it. */
  readonly via: ReadonlyMap<string, string | undefined>;
}

/** Static (and, with `dynamic`, dynamic) imports of `file`, as [to, line]. */
function importsOf(
  file: string,
  read: Read,
): { to: string; line: number; dynamic: boolean }[] {
  const text = read(file);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const out: { to: string; line: number; dynamic: boolean }[] = [];
  const add = (node: ts.Node, specifier: string, dynamic: boolean) => {
    const to = resolveSpecifier(file, specifier);
    if (to?.endsWith(".ts")) {
      out.push({
        to,
        line:
          source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        dynamic,
      });
    }
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.importClause?.isTypeOnly !== true
    ) {
      add(node, node.moduleSpecifier.text, false);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !node.isTypeOnly
    ) {
      add(node, node.moduleSpecifier.text, false);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      add(node, node.arguments[0].text, true);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** The modules `entry` loads: static imports, plus dynamic ones with `throughDynamic`. */
function walk(
  entry: string,
  throughDynamic = false,
  read: Read = readFromDisk,
): Walk {
  const via = new Map<string, string | undefined>([[entry, undefined]]);
  const queue = [entry];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const { to, line, dynamic } of importsOf(file, read)) {
      if ((dynamic && !throughDynamic) || via.has(to)) {
        continue;
      }
      via.set(to, `${file}:${line}`);
      queue.push(to);
    }
  }
  return { via };
}

/** "file:line → file:line → … → file", the chain from the entry to `file`. */
function chainTo(walked: Walk, file: string): string {
  const chain = [file];
  for (
    let at = walked.via.get(file);
    at !== undefined;
    at = walked.via.get(at.slice(0, at.lastIndexOf(":")))
  ) {
    chain.unshift(at);
  }
  return chain.join(" → ");
}

const eager = walk(CORE_ENTRY);
const withDynamic = walk(CORE_ENTRY, true);

/** The subsystems that load on demand, each a folder or a file of core's sources. */
const ON_DEMAND = [
  { name: "Cesium IR", prefix: `${SRC}ir/` },
  { name: "the Slang compiler", prefix: `${SRC}scene/slang.ts` },
  { name: "the Slang worker", prefix: `${SRC}scene/slangWorker.ts` },
  {
    name: "the route compiler's passes",
    prefix: `${SRC}transform/irPasses.ts`,
  },
  { name: "the center pass", prefix: `${SRC}transform/centerPass.ts` },
  { name: "the WebGL 2 backend", prefix: `${SRC}webgl2/` },
];

/**
 * The optional subsystems, each a folder or a file of core's sources. The
 * entry loads none of a subsystem's modules but the ones `WORLD_DRAW_PATH`
 * lists for it.
 */
const OPTIONAL = [
  "brep/",
  "georeference/",
  "geometry/",
  "transforms/",
  "scene/world/caps.ts",
  "scene/world/meshCaps.ts",
  "ir/",
  "webgl2/",
  "styling/",
];

/**
 * The optional modules the entry still loads, each because the world draws
 * b-reps (`World.addBrep`, `scene/world/brep.ts`) and the geometry backend
 * reads meshes. CS-1709 puts that path behind a seam, and these leave.
 */
const WORLD_DRAW_PATH: Readonly<Record<string, readonly string[]>> = {
  "brep/": [
    "brep/analyticQueries.ts",
    "brep/bezier.ts",
    "brep/bounds.ts",
    "brep/bvh.ts",
    "brep/curveQueries.ts",
    "brep/evaluate.ts",
    "brep/faceDigest.ts",
    "brep/form.ts",
    "brep/formBounds.ts",
    "brep/gltf.ts",
    "brep/gpuPatches.ts",
    "brep/gpuTrims.ts",
    "brep/patchQueries.ts",
    "brep/tessellate.ts",
  ],
  "geometry/": ["geometry/brep.ts", "geometry/mesh.ts"],
};

/** The optional modules `walked` loads, by subsystem, from the sources' root. */
const loadedOptional = (walked: Walk): Record<string, string[]> => {
  const out: Record<string, string[]> = {};
  for (const file of walked.via.keys()) {
    const rel = file.startsWith(SRC) ? file.slice(SRC.length) : undefined;
    const subsystem = OPTIONAL.find((o) => rel?.startsWith(o));
    if (rel !== undefined && subsystem !== undefined) {
      (out[subsystem] ??= []).push(rel);
    }
  }
  for (const list of Object.values(out)) {
    list.sort();
  }
  return out;
};

describe("the core entry's start", () => {
  it.each(ON_DEMAND)(
    "loads $name only through a dynamic import",
    ({ prefix }) => {
      const hits = [...eager.via.keys()].filter((f) => f.startsWith(prefix));
      expect(hits.map((f) => chainTo(eager, f))).toEqual([]);
    },
  );

  it("is not vacuous: each on-demand subsystem is reached once dynamic imports count", () => {
    for (const { name, prefix } of ON_DEMAND) {
      const hit = [...withDynamic.via.keys()].some((f) => f.startsWith(prefix));
      expect({ name, hit }).toEqual({ name, hit: true });
    }
  });

  it("reaches no other package's modules (time, frames, crs, measure, ui, ion are beside core)", () => {
    const others = packages
      .filter((p) => p.name !== "@cesium/core")
      .map((p) => `${p.dir}/`);
    const hits = [...eager.via.keys()].filter((f) =>
      others.some((dir) => f.startsWith(dir)),
    );
    expect(hits.map((f) => chainTo(eager, f))).toEqual([]);
  });

  it("loads no module of an optional subsystem but the world's draw path", () => {
    const expected = Object.fromEntries(
      Object.entries(WORLD_DRAW_PATH).map(([k, v]) => [k, [...v].sort()]),
    );
    expect(loadedOptional(eager)).toEqual(expected);
  });

  it("names the public module of each optional subsystem as not loaded", () => {
    for (const file of [
      "brep/index.ts",
      "georeference/index.ts",
      "transforms/index.ts",
      "geometry/index.ts",
      "scene/world/caps.ts",
      "scene/world/meshCaps.ts",
    ]) {
      expect(eager.via.has(`${SRC}${file}`)).toBe(false);
      expect(withDynamic.via.has(`${SRC}${file}`)).toBe(false);
    }
  });

  it("reaches each optional subsystem from its own entry", () => {
    for (const [entry, file] of [
      ["brep", "brep/index.ts"],
      ["georeference", "georeference/index.ts"],
      ["transforms", "transforms/index.ts"],
      ["geometry", "geometry/index.ts"],
      ["caps", "scene/world/caps.ts"],
    ] as const) {
      expect(walk(`${SRC}${entry}.ts`).via.has(`${SRC}${file}`)).toBe(true);
    }
  });

  it("fails when a new optional subsystem joins the entry, naming the line", () => {
    // A static import of the styling folder planted in the world's first line.
    const planted: Read = (file) =>
      file === `${SRC}scene/World.ts`
        ? `import "../styling/viewerInputs.ts";\n${readFromDisk(file)}`
        : readFromDisk(file);
    const walked = walk(CORE_ENTRY, false, planted);
    const loaded = loadedOptional(walked);
    // It brings Cesium IR with it, which the styling inputs import.
    expect(Object.keys(loaded).sort()).toEqual(
      [...Object.keys(WORLD_DRAW_PATH), "ir/", "styling/"].sort(),
    );
    expect(chainTo(walked, `${SRC}styling/viewerInputs.ts`)).toMatch(
      /packages\/core\/src\/scene\/World\.ts:1 → packages\/core\/src\/styling\/viewerInputs\.ts$/,
    );
  });

  it("fails when the entry re-exports an optional subsystem's names again", () => {
    const planted: Read = (file) =>
      file === CORE_ENTRY
        ? `export { webMercator } from "./georeference/index.ts";\n${readFromDisk(file)}`
        : readFromDisk(file);
    const walked = walk(CORE_ENTRY, false, planted);
    expect(chainTo(walked, `${SRC}georeference/index.ts`)).toBe(
      `${CORE_ENTRY}:1 → ${SRC}georeference/index.ts`,
    );
  });
});
