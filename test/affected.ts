// What the affected-tests gate (scripts/affectedTests.mjs, CS-1480,
// CS-1549) adds to `vitest related` for a commit. Vitest follows imports,
// so a test that reads or runs the repository's files from disk instead
// of importing them never shows as related to what it reads. The detector
// below finds those tests in their text, and three lists say what each is:
//
// - SCANS: tests that walk the repository's sources or tree (the seams,
//   the import boundary, the handbook's data, packed checks and the like).
//   The gate runs them on every change, whatever it touches.
// - INPUTS: tests that read named files they don't import (shaders as
//   text, fixtures, api/surface.txt, work items, AGENTS.md), with globs
//   for what the detector can't name. The gate runs one when a changed
//   file matches its inputs, or a path the detector found in it.
// - OWN_FILES: found tests that read only modules they also import, so
//   `vitest related` already covers them.
//
// test/affected.test.ts checks that every test the detector finds is in
// one of the lists; that an OWN_FILES entry is found, with paths the
// detector can name, all of them value imports; and that the lists name
// files and inputs that exist. To grow them: when that test names a file,
// read what the file reads and add it to the list that fits, with the
// reason, in a fragment of your own (test/registry/README.md). Plain data
// and walks over the files: the gate and its tests read it.
import { statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { type ReadFile } from "./projects.ts";
import { loadAffectedLists } from "./registry/affected/index.ts";

/** A test file listed by hand, from the repository root, with its reason. */
export interface Listed {
  readonly file: string;
  readonly why: string;
  /**
   * Set on a SCANS or INPUTS entry the detector can't find, with `why`
   * saying what it reads and why the text doesn't show it. Without it, an
   * entry the detector doesn't find is stale (`listedProblems`).
   */
  readonly hand?: true;
}

/** A test that reads files it doesn't import: globs from the root. */
export interface Inputs extends Listed {
  readonly inputs: readonly string[];
}

// The lists are fragments, one file per item in test/registry/affected/
// (CS-1602, as CS-1496 made for the registries), so a branch that adds a
// test adds a fragment of its own to `scans/`, `inputs/` or `ownFiles/`.
const lists = await loadAffectedLists();

/** The fragments, as `scans/CS-1480.ts`, that list each test file. */
export const LISTED_IN: ReadonlyMap<string, readonly string[]> =
  lists.fragmentsOf;

/** Tests that walk the repository's sources or tree: run on every change. */
export const SCANS: readonly Listed[] = lists.scans;

/** Tests that read named files they don't import: run when one changes. */
export const INPUTS: readonly Inputs[] = lists.inputs;

/** Tests the detector finds that `vitest related` already covers. */
export const OWN_FILES: readonly Listed[] = lists.ownFiles;

/** A directory walk, or a program over many files. */
const WALKS =
  /\b(?:readdirSync|readdir|opendirSync|globSync|glob)\s*\(|\bcreateProgram\s*\(|["']ls-files["']/;
/** A read of a file, or a process started on one. */
const READS =
  /\b(?:readFileSync|readFile|existsSync|statSync|lstatSync|createReadStream|readdirSync|readdir|globSync|execFileSync|execFile|execSync|spawnSync|spawn|fork)\s*\(/;
/** The repository's root, named in a module. */
const ROOT_REFERENCE =
  /new URL\(\s*["'`]\.\.?\/?["'`]\s*,\s*import\.meta\.url|import\.meta\.dirname|process\.cwd\(\)|\brepo\b|["'`]rev-parse["'`]/;

/** Imports of every kind, with their specifiers. */
const ANY_IMPORT =
  /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s+["']([^"']+)["']|\bvi\.(?:mock|doMock|importActual)\(\s*["']([^"']+)["']/g;
/** Value imports (not `import type`), static, bare or dynamic. */
const VALUE_IMPORT =
  /(?:^|\n)\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|(?:^|\n)\s*import\s+["']([^"']+)["']/g;
/**
 * A string that names a path into the repository: relative to the module
 * (`./`, `../`), or from the root by a top-level folder or file. A
 * template's static start counts, up to its first `${`.
 */
const PATH_LITERAL =
  /["'`]((?:\.{1,2}\/)+[^"'`$\s]*|(?:packages|examples|handbook|work|api|bench|scripts|docs|test|tools|cesium-runtime|parity|spikes|apps|lab|demo|standalone|\.changeset|\.human-in-the-lead|\.claude)\/[^"'`$\s]*|AGENTS\.md|README\.md|package\.json|pnpm-lock\.yaml|vite\.config\.ts)(?=["'`$])/g;

/** What a path from the root is in the repository, if anything. */
export type PathKind = (path: string) => "file" | "dir" | undefined;

/** A PathKind over the files under `root`. */
export function kindUnder(root: string): PathKind {
  return (path) => {
    try {
      return statSync(join(root, path)).isDirectory() ? "dir" : "file";
    } catch {
      return undefined;
    }
  };
}

/** How a test reads the repository from disk, found in its text. */
export interface Reads {
  /** `walks` when a module walks a folder of the repository. */
  readonly kind: "walks" | "reads";
  /** The test file itself, or the test/ helper that reads or walks. */
  readonly via: string;
  /** The repository's files and folders its modules name, from the root. */
  readonly paths: readonly string[];
  /** The modules its closure imports for their values, from the root. */
  readonly imports: readonly string[];
}

/** `specifier` from `file`, from the root, or undefined outside it. */
function resolved(file: string, specifier: string): string | undefined {
  const path = specifier.replace(/[?#].*$/, "");
  const to = path.startsWith(".")
    ? normalize(join(dirname(file), path))
    : normalize(path);
  const clean = to.replaceAll("\\", "/").replace(/\/+$/, "");
  return clean === "." || clean.startsWith("..") || clean === ""
    ? undefined
    : clean;
}

/**
 * The test files that read or run the repository's files from disk. A
 * module of a test's closure through test/ that reads, walks or starts a
 * process, and names a path of the repository or its root, makes the test
 * a candidate; `paths` lists every repository path its modules name
 * outside their imports. A heuristic over the text: it finds candidates,
 * and the lists say what each is.
 */
export function readsRepository(
  files: readonly string[],
  read: ReadFile,
  kindOf: PathKind,
): Map<string, Reads> {
  const own = new Map<
    string,
    {
      reads: boolean;
      walks: boolean;
      paths: string[];
      imports: string[];
      helpers: string[];
    }
  >();
  const moduleOf = (file: string) => {
    let known = own.get(file);
    if (!known) {
      const text = read(file) ?? "";
      const imports = [...text.matchAll(VALUE_IMPORT)]
        .map((m) => resolved(file, (m[1] ?? m[2] ?? m[3])!))
        .filter((p): p is string => p !== undefined);
      const body = text.replace(ANY_IMPORT, "");
      const paths = [
        ...new Set(
          [...body.matchAll(PATH_LITERAL)]
            .map((m) => resolved(file, m[1]!))
            .filter((p): p is string => p !== undefined && !!kindOf(p)),
        ),
      ];
      const repository = paths.length > 0 || ROOT_REFERENCE.test(body);
      known = {
        reads: repository && READS.test(body),
        walks: repository && WALKS.test(body),
        paths,
        imports,
        helpers: imports.filter(
          (p) => p.startsWith("test/") && /\.m?[jt]s$/.test(p),
        ),
      };
      own.set(file, known);
    }
    return known;
  };
  const out = new Map<string, Reads>();
  for (const file of files) {
    const seen = new Set([file]);
    const queue = [file];
    let walker: string | undefined;
    let reader: string | undefined;
    const paths = new Set<string>();
    const imports = new Set<string>();
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]!;
      const module = moduleOf(at);
      module.imports.forEach((p) => imports.add(p));
      if (module.reads || module.walks) {
        module.paths.forEach((p) => paths.add(p));
        reader ??= at;
        if (module.walks) {
          walker ??= at;
        }
      }
      for (const to of module.helpers) {
        if (!seen.has(to)) {
          seen.add(to);
          queue.push(to);
        }
      }
    }
    if (reader) {
      out.set(file, {
        kind: walker ? "walks" : "reads",
        via: walker ?? reader,
        paths: [...paths].sort(),
        imports: [...imports].sort(),
      });
    }
  }
  return out;
}

/**
 * The OWN_FILES entries that can't stand. An entry stands only when the
 * detector finds its test, finds the paths it reads, and every one of them
 * is one of its value imports (no folder walked). One the detector doesn't
 * find is stale; one whose paths it can't read (built with `join`, say)
 * belongs in SCANS or INPUTS, where the gate runs it.
 */
export function ownFilesProblems(
  found: ReadonlyMap<string, Reads>,
  own: readonly Listed[],
  kindOf: PathKind,
): string[] {
  return own.flatMap(({ file }) => {
    const reads = found.get(file);
    if (!reads) {
      return [`${file} isn't found by the detector: the entry is stale`];
    }
    if (reads.paths.length === 0) {
      return [
        `${file} reads paths the detector can't name: list it in SCANS or INPUTS`,
      ];
    }
    const imported = new Set(reads.imports);
    const extra = reads.paths.filter(
      (p) => kindOf(p) === "dir" || !imported.has(p),
    );
    return extra.length
      ? [`${file} reads ${extra.join(", ")}, which it doesn't import`]
      : [];
  });
}

/**
 * The SCANS and INPUTS entries that are stale: the detector doesn't find
 * the test, and the entry isn't marked `hand`. A hand entry the detector
 * does find is also refused: the mark is stale, the detector reads it now.
 */
export function listedProblems(
  found: ReadonlyMap<string, Reads>,
  listed: readonly Listed[],
): string[] {
  return listed.flatMap(({ file, hand }) => {
    if (!found.has(file) && !hand) {
      return [
        `${file} isn't found by the detector: the entry is stale, or mark it hand`,
      ];
    }
    return found.has(file) && hand
      ? [`${file} is found by the detector: drop its hand mark`]
      : [];
  });
}

/**
 * Inputs the detector finds for the gate, beside INPUTS: each found
 * test's repository paths, a folder as `folder/**`. A top-level folder
 * alone is a scan's, and left out.
 */
export function foundInputs(
  found: ReadonlyMap<string, Reads>,
  kindOf: PathKind,
): Inputs[] {
  return [...found].flatMap(([file, reads]) => {
    const inputs = reads.paths.flatMap((p) =>
      kindOf(p) !== "dir" ? [p] : p.includes("/") ? [`${p}/**`] : [],
    );
    return inputs.length
      ? [{ file, why: "names a file it reads or runs", inputs }]
      : [];
  });
}
