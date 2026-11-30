// The suite's Vitest projects (CS-1479): `unit`, hermetic and fast, runs
// without per-file isolation; `integration` holds the files that reach
// outside the test process, the data-store tests (test/data, with
// FRAMES_DATA set) and a few long computations, each in a fresh worker.
// `npm test` runs them with `unit-isolated` (below); `npm run test:unit`
// runs `unit` and `unit-isolated`.
//
// A file is `integration` by what its imports reach, so a new test sorts
// itself: its import closure through test/, scripts/ and bench/ names a
// child process, a worker thread, the TypeScript compiler or Vite. The
// engine packages aren't followed: they are browser code, which starts
// none of these. HEAVY adds the long pure computations by hand.
//
// A `unit` file that mocks a module (`vi.mock`, `vi.doMock`) or resets the
// module graph (`vi.resetModules`) keeps a fresh module graph, in
// `unit-isolated`: in a shared graph, another file may
// already have loaded the module, and its importers keep the real one.
// So does a file whose imports read the process-wide heap
// (Node's memory-usage and heap-statistics calls): other files'
// allocations in the worker count
// against it. ISOLATED adds any other file that needs it, by hand, with its reason.
// Globals don't need it: test/unitSetup.ts puts them back after each file.
// Plain data and walks over the files: the Vitest config reads it, and
// test/projects.test.ts checks it.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

/** A test file listed by hand, from the repository root, with its reason. */
export interface Listed {
  readonly file: string;
  readonly why: string;
}

/** An import of `specifier`: static, bare or dynamic. */
const importOf = (specifier: string): RegExp =>
  new RegExp(
    String.raw`(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["']${specifier}["']`,
    "m",
  );

/** What puts a file in `integration` when its imports reach it. */
export const OUTSIDE: readonly {
  readonly reach: string;
  readonly pattern: RegExp;
}[] = [
  { reach: "starts processes", pattern: importOf("(?:node:)?child_process") },
  {
    reach: "starts worker threads",
    pattern: importOf("(?:node:)?worker_threads"),
  },
  { reach: "builds TypeScript programs", pattern: importOf("typescript") },
  { reach: "starts Vite (a server or a build)", pattern: importOf("vite") },
  { reach: "starts esbuild (a child process)", pattern: importOf("esbuild") },
];

/** Long pure computations, in `integration` by hand. */
export const HEAVY: readonly Listed[] = [
  {
    file: "test/casterLoop.test.ts",
    why: "runs the real tileset, selection, loop and request scheduler for many simulated ticks",
  },
  {
    file: "test/designGlobeLadder.test.ts",
    why: "cuts the seven portfolio sites' models into tile trees",
  },
  {
    file: "test/geometryBrep.test.ts",
    why: "checks b-rep queries against a dense tessellation of each fixture",
  },
  {
    file: "test/brepGpuTrims.test.ts",
    why: "classifies dense grids of points against each fixture's trim loops",
  },
  {
    file: "test/brepGpuPatches.test.ts",
    why: "samples each fixture's patches densely to check the error constants of its dicing (about 10 s of one core)",
  },
  {
    file: "test/designTilesCoarsen.test.ts",
    why: "coarsens a yard of small boxes and checks the result against much denser brute-force samplings (about 10 s of one core)",
  },
  {
    file: "test/routeTableCost.test.ts",
    why: "compiles routes whose tables run to 1,024 rows, to count the shader modules and pipelines they cost (about 17 s of one core)",
  },
  {
    file: "test/starCells.test.ts",
    why: "culls 200 random views over 100,000 stars and checks that no visible star is dropped (about 10 s of one core)",
  },
];

/** Other `unit` files that keep a fresh module graph, with the reason. */
export const ISOLATED: readonly Listed[] = [
  {
    file: "test/featureStrings.test.ts",
    why: "counts the engine's string-id table (stringIds), which every world shares, and which the files before it in a shared module graph have filled",
  },
  {
    file: "test/lazyIrRoutes.test.ts",
    why: "checks the world's first load of Cesium IR, which another file in a shared module graph has already done",
  },
  {
    file: "test/frameManifestShared.test.ts",
    why: "asserts the shared-load and manifest counts (sharedLoadCount, sharedManifestCount) are 0, and they're module-level, so any file before it in a shared module graph that leaves a load or a manifest behind would fail it",
  },
  {
    file: "test/strictMode.test.ts",
    why: "asserts the same global shared-load and manifest counts are 0, so it keeps a module graph of its own",
  },
];

/**
 * A module mock, which a shared module graph can't honor, or a reset of the
 * module graph (`vi.resetModules`), which would clear it for every later
 * file in the worker.
 */
export const MOCKS_MODULES = /\bvi\.(?:mock|doMock|resetModules)\(/;

/**
 * A read of the process-wide heap, which counts every file's allocations
 * in a shared worker, not just the file's own: the file must have the
 * worker to itself.
 */
export const MEASURES_MEMORY: readonly {
  readonly reach: string;
  readonly pattern: RegExp;
}[] = [
  {
    reach: "measures the process-wide heap",
    // Built from parts, so this file, which test files import, doesn't match.
    pattern: new RegExp(
      ["\\bmemory", "Usage\\b|\\bgetHeap", "Statistics\\b"].join(""),
    ),
  },
];

/** Relative imports, dynamic imports and bare imports of a module's text. */
const IMPORT =
  /(?:^|\n)\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s+["']([^"']+)["']/g;

/** Reads a file from the root, or undefined when there is none. */
export type ReadFile = (path: string) => string | undefined;

/** Why a file is `integration`: what it reaches, and the imports on the way. */
export interface Reach {
  readonly reach: string;
  /** From the test file to the module that names it, paths from the root. */
  readonly through: readonly string[];
}

/**
 * The first OUTSIDE reach of each file's import closure, by the shortest
 * chain of relative imports of .ts, .mts, .cts, .tsx, .js, .mjs, .cjs and
 * .jsx files outside `packages/`. The walks share their reads.
 */
export function reachesOutside(
  files: readonly string[],
  read: ReadFile,
  rules: readonly {
    readonly reach: string;
    readonly pattern: RegExp;
  }[] = OUTSIDE,
): Map<string, Reach> {
  const modules = new Map<
    string,
    { own: string | undefined; imports: string[] }
  >();
  const moduleOf = (file: string) => {
    let known = modules.get(file);
    if (!known) {
      const text = read(file) ?? "";
      const imports: string[] = [];
      for (const m of text.matchAll(IMPORT)) {
        const specifier = (m[1] ?? m[2] ?? m[3])!;
        if (!specifier.startsWith(".")) {
          continue;
        }
        const to = normalize(
          join(dirname(file), specifier.replace(/\?.*$/, "")),
        ).replaceAll("\\", "/");
        if (!to.startsWith("packages/") && /\.[mc]?[jt]sx?$/.test(to)) {
          imports.push(to);
        }
      }
      known = {
        own: rules.find((o) => o.pattern.test(text))?.reach,
        imports,
      };
      modules.set(file, known);
    }
    return known;
  };
  const out = new Map<string, Reach>();
  for (const file of files) {
    const from = new Map<string, string | undefined>([[file, undefined]]);
    const queue = [file];
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]!;
      const module = moduleOf(at);
      if (module.own) {
        const through: string[] = [];
        for (let f: string | undefined = at; f; f = from.get(f)) {
          through.unshift(f);
        }
        out.set(file, { reach: module.own, through });
        break;
      }
      for (const to of module.imports) {
        if (!from.has(to)) {
          from.set(to, at);
          queue.push(to);
        }
      }
    }
  }
  return out;
}

/**
 * Every test file under test/ outside test/data (which is `integration` as
 * a whole), from the root, sorted: nested folders too, so a test put in a
 * subfolder is sorted like the rest.
 */
export function testFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(root, dir), {
      withFileTypes: true,
    })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (path !== "test/data" && entry.name !== "node_modules") {
          walk(path);
        }
      } else if (entry.name.endsWith(".test.ts")) {
        out.push(path);
      }
    }
  };
  walk("test");
  return out.sort();
}

/** A ReadFile over the files under `root`. */
export function readUnder(root: string): ReadFile {
  return (path) => {
    try {
      return readFileSync(join(root, path), "utf8");
    } catch {
      return undefined;
    }
  };
}

/**
 * The files `unit-isolated` takes, from those not in `integration`: the
 * ones that mock a module or reset the module graph, those whose imports
 * measure the process-wide heap, and ISOLATED.
 */
export function isolatedFiles(
  candidates: readonly string[],
  read: ReadFile,
): string[] {
  const mocking = candidates.filter((file) =>
    MOCKS_MODULES.test(read(file) ?? ""),
  );
  const measuring = reachesOutside(candidates, read, MEASURES_MEMORY).keys();
  return [
    ...new Set([...mocking, ...measuring, ...ISOLATED.map((i) => i.file)]),
  ].sort();
}

/** The lists the Vitest config gives the projects (test/data is not in them). */
export interface ProjectFiles {
  readonly unit: string[];
  readonly isolated: string[];
  readonly integration: string[];
}

/** The three lists for the Vitest config, from one read of the tree. */
export function testProjects(root: string): ProjectFiles {
  const read = readUnder(root);
  const tests = testFiles(root);
  const reached = reachesOutside(tests, read);
  const integration = [
    ...new Set([...reached.keys(), ...HEAVY.map((h) => h.file)]),
  ].sort();
  const inIntegration = new Set(integration);
  const rest = tests.filter((t) => !inIntegration.has(t));
  const isolated = isolatedFiles(rest, read);
  const inIsolated = new Set(isolated);
  return {
    unit: rest.filter((t) => !inIsolated.has(t)),
    isolated,
    integration,
  };
}
