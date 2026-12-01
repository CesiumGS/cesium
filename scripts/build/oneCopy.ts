// One copy of the request path, credentials and the fetch provider in a
// build (CS-1696). An ion asset's headers are a `Credential`'s, which the
// engine finds by identity (`Credential.of`) in its own copy of the code: a
// build with a second copy hands the engine headers that never renew. So a
// build holds each of these modules in exactly one main-thread file.
//
// A marker is a string literal the module throws or shows, so a minifier
// keeps its text (it renames names, never message text). Content workers are
// the one place a copy is right: a worker is another thread, with its own
// module graph, so the files only a worker loads aren't counted. A worker's
// entry is named by the release's version (`workerFile`), and its files are
// found by following imports from the entry points, which never reach a
// worker (a worker starts by URL, not by import).
import { readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";

/** The modules that must be in one file, each by a message only it holds. */
export const ONE_COPY: Readonly<Record<string, string>> = {
  "the request path (io/requestPath.ts)": "rootResource: the scope has no root",
  "credentials and the fetch provider (io/fetchProvider.ts)":
    "Credential: not a credential the engine made.",
};

/** Every `.mjs` in `dir`, as paths relative to it (`assets/x.mjs`). */
export function moduleFiles(dir: string): string[] {
  return [
    ...readdirSync(dir).filter((f) => f.endsWith(".mjs")),
    ...readdirSync(join(dir, "assets"))
      .filter((f) => f.endsWith(".mjs"))
      .map((f) => `assets/${f}`),
  ];
}

/**
 * The files the entry points reach through static or dynamic imports,
 * transitively: what a page can load on its own thread.
 */
export function reachableFrom(dir: string, entries: string[]): string[] {
  const seen = new Set<string>();
  const queue = [...entries];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    const code = readFileSync(join(dir, file), "utf8");
    // `from"./x.mjs"`, `import"./x.mjs"` and `import("./x.mjs")`, minified or not.
    for (const match of code.matchAll(
      /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+\.mjs)["']/g,
    )) {
      queue.push(posix.normalize(posix.join(posix.dirname(file), match[1]!)));
    }
  }
  return [...seen];
}

/**
 * What is wrong with a build's copies: a line for each module held by no
 * file or more than once across `files` (a path and its code).
 */
export function copyProblems(
  files: ReadonlyMap<string, string>,
  markers: Readonly<Record<string, string>> = ONE_COPY,
): string[] {
  const problems: string[] = [];
  for (const [what, marker] of Object.entries(markers)) {
    // Occurrences, not files: two copies in one chunk are two copies.
    const holding = [...files]
      .map(([file, code]) => [file, code.split(marker).length - 1] as const)
      .filter(([, count]) => count > 0);
    const total = holding.reduce((sum, [, count]) => sum + count, 0);
    if (total !== 1) {
      problems.push(
        `${what}: ${total === 0 ? "in no file" : `${total} copies in ${holding.length} files (${holding.map(([file, count]) => `${file} x${count}`).join(", ")})`}`,
      );
    }
  }
  return problems;
}

/** `copyProblems` over the files of a browser build the entry points reach. */
export function browserBuildProblems(dir: string): string[] {
  const entries = readdirSync(dir).filter((f) => f.endsWith(".mjs"));
  const files = new Map(
    reachableFrom(dir, entries).map((f) => [
      f,
      readFileSync(join(dir, f), "utf8"),
    ]),
  );
  return copyProblems(files);
}
