// Builds and published packages carry no Open CASCADE (CS-617; the owner,
// 2026-11-30, on CS-310: "let's assume that we can't ship open cascade (but we
// can still pull it in from setup for the example gallery)"). Open CASCADE is
// LGPL 2.1. The CSG sample and the b-rep examples load replicad's WebAssembly
// build of it on request from the setup store (scripts/occtTools.mjs), which
// the dev server serves at /occt/; nothing the engine publishes may hold a
// copy.
//
// What counts as a copy, in a bundle (`occtGuard`), a packed tarball
// (`occtFilesProblems`) or a package's dependencies (`occtDependencyProblems`):
//
// - a dependency: a package of Open CASCADE's (opencascade.js, replicad's
//   build of it, occt-import-js, replicad, @opencascade/*) in any dependency
//   field of a published package, or anywhere in the closure of what it
//   installs;
// - a WebAssembly module with Open CASCADE inside, as a file or as base64 in
//   a chunk or asset: a module that holds its source paths ("opencascade")
//   or three of its class names, whatever the file is called;
// - its JavaScript glue (an Emscripten module factory that names an Open
//   CASCADE build's file), as a file or as base64;
// - a file named for it (opencascade, replicad_single and the other builds);
// - a bare import of one of its packages in a chunk;
// - an absolute URL that fetches it: a package CDN's URL for one of its
//   packages, or any URL that ends in one of its builds' files. A page that
//   fetches it from the network ships it as surely as one that bundles it. A
//   page that only cites it (its registry entry, repository or license) is no
//   fetch.
//
// A string scan can't catch: base64 split across several strings or
// misaligned (a run the decoder doesn't see whole), a URL computed at run time
// (built from parts, or read from config), and a glue file fetched from a
// self-hosted absolute URL that names no build file. The dependency checks and
// the tarball check cover what a package declares and ships; these three are
// left to review.
//
// What passes: a load by name from the page's own origin. `OcctKernel.load`'s
// default is "/occt/replicad_single.js", which `import()` reads at run time
// (`@vite-ignore`, so the bundler never follows it). That string holds no code
// and no bytes: it names a file the host serves, as the dev server serves the
// store's build. So the guard reads what a file or chunk *is* (wasm bytes with
// Open CASCADE's markers, glue code) and not whether it mentions the name. The
// class names `occt.ts` calls (`gp_Pnt`, `BRepPrimAPI_MakeBox`) are property
// names on an object the loaded module returns, so a chunk that only uses them
// is no copy either; they count only inside WebAssembly bytes.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, parse } from "node:path";
import type { Plugin } from "vite";

/** The npm packages that hold Open CASCADE, or are a way to it (as names). */
export const OCCT_PACKAGES: readonly RegExp[] = [
  /^opencascade\.js$/i,
  /^@opencascade\//i,
  /^replicad$/i,
  /^replicad-opencascadejs$/i,
  /^replicad-threejs-helper$/i,
  /^occt-import-js$/i,
  /^opencascade$/i,
];

/** The names of its builds' files, as the setup store holds them. */
const BUILD_NAME = String.raw`(?:replicad_(?:single|with_exceptions|threaded)|opencascade(?:[._-][a-z0-9]+)*\.(?:wasm|js)|occt-import-js\.wasm)`;
const BUILD_FILE = new RegExp(BUILD_NAME, "i");

/** Class names a WebAssembly build of Open CASCADE holds, and a lookalike doesn't. */
const WASM_MARKERS = [
  "TopoDS_Shape",
  "BRepPrimAPI_MakeBox",
  "BRepAlgoAPI_Fuse",
  "BRepBuilderAPI_MakeEdge",
  "TopExp_Explorer",
  "Standard_Transient",
  "Standard_Failure",
  "BOPAlgo_PaveFiller",
] as const;
/** How many of them make a module Open CASCADE's. */
const WASM_MARKER_COUNT = 3;

/** An Emscripten module factory's own words, which a bare URL string lacks. */
const EMSCRIPTEN = /\b(?:preRun|postRun|instantiateWasm|wasmBinary(?:File)?)\b/;

/**
 * An import of one of its packages, in import syntax only: `from "x"`,
 * `import("x")`, `require("x")` and `import "x"`. A string that only names a
 * package (a registry entry, a citation in prose) is no import.
 */
const BARE_IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(["'`])(?:opencascade\.js|@opencascade\/[\w.-]+|replicad|replicad-opencascadejs|occt-import-js)(?:\/[^"'`\s]*)?\1/;

/** Any absolute URL, with a scheme or a protocol-relative one. */
const ANY_URL = /(?:https?:)?\/\/[^\s"'`)\\<>]+/gi;
/** Hosts that deliver a package's files: a page that loads from one fetches the package. */
const PACKAGE_CDN =
  /^(?:https?:)?\/\/(?:unpkg\.com|(?:cdn|fastly|gcore|testingcf)\.jsdelivr\.net|esm\.sh|esm\.run|cdnjs\.cloudflare\.com|cdn\.skypack\.dev|ga\.jspm\.io|raw\.githubusercontent\.com|registry\.npmjs\.org\/[^\s]*\/-\/)/i;
const PACKAGE_WORD = /opencascade|replicad|occt-import-js/i;
/** A URL's last path segment names one of the builds' files. */
const BUILD_AT_END = new RegExp(
  String.raw`(?:replicad_(?:single|with_exceptions|threaded)(?:\.(?:js|wasm))?|opencascade(?:[._-][a-z0-9]+)*\.wasm|occt-import-js\.wasm)$`,
  "i",
);

/**
 * The first URL in `text` that fetches Open CASCADE: a package CDN's URL for
 * one of its packages, or any URL that ends in one of its builds' files. A
 * page that only cites it (its registry entry, its repository, its license)
 * is no fetch and passes.
 */
function fetchUrl(text: string): string | undefined {
  for (const [url] of text.matchAll(ANY_URL)) {
    const path = url.split(/[?#]/, 1)[0]!;
    if (
      BUILD_AT_END.test(path) ||
      (PACKAGE_CDN.test(path) && PACKAGE_WORD.test(path))
    ) {
      return url;
    }
  }
  return undefined;
}

/** A run of base64 long enough to be a module or its glue. */
const BASE64_RUN = /[A-Za-z0-9+/]{256,}={0,2}/g;
/** The largest base64 payload decoded to look inside. */
const MAX_DECODED_BYTES = 128 << 20;
/** The largest packed file read as text; a larger one is read as bytes, 4 MB of its head. */
const MAX_PACKED_TEXT_BYTES = 64 << 20;

/** A file of a bundle or a package: its name, its bytes if binary, its text if text. */
export interface OcctFile {
  readonly name: string;
  readonly bytes?: Uint8Array;
  readonly text?: string;
}

const isWasm = (b: Uint8Array) =>
  b.length >= 8 &&
  b[0] === 0 &&
  b[1] === 0x61 &&
  b[2] === 0x73 &&
  b[3] === 0x6d;

/** Whether `bytes` is a WebAssembly module with Open CASCADE inside. */
export function isOcctWasm(bytes: Uint8Array): boolean {
  if (!isWasm(bytes)) {
    return false;
  }
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Its source paths, in the names section and the exception strings.
  if (buffer.includes("opencascade") || buffer.includes("OpenCASCADE")) {
    return true;
  }
  let found = 0;
  for (const marker of WASM_MARKERS) {
    if (buffer.includes(marker) && ++found >= WASM_MARKER_COUNT) {
      return true;
    }
  }
  return false;
}

/** Whether `text` is an Open CASCADE build's JavaScript glue: a module factory that names its file. */
export function isOcctGlue(text: string): boolean {
  return BUILD_FILE.test(text) && EMSCRIPTEN.test(text);
}

/** What in `text` is a copy, a way to one or a bare import; empty when nothing is. */
function textProblems(text: string): string[] {
  const out: string[] = [];
  if (isOcctGlue(text)) {
    out.push("Open CASCADE's JavaScript glue");
  }
  const url = fetchUrl(text);
  if (url) {
    out.push(`a URL that fetches Open CASCADE (${url.slice(0, 120)})`);
  }
  if (BARE_IMPORT.test(text)) {
    out.push("an import of one of Open CASCADE's packages");
  }
  return out;
}

/** What is inside the base64 runs of `text`: wasm or glue, decoded. */
function inlinedProblems(text: string): string[] {
  const out: string[] = [];
  for (const run of text.match(BASE64_RUN) ?? []) {
    if ((run.length * 3) / 4 > MAX_DECODED_BYTES) {
      continue;
    }
    const bytes = Buffer.from(run, "base64");
    if (isOcctWasm(bytes)) {
      out.push("Open CASCADE's WebAssembly as base64");
    } else if (!isWasm(bytes)) {
      const decoded = bytes.toString("latin1");
      if (isOcctGlue(decoded)) {
        out.push("Open CASCADE's JavaScript glue as base64");
      }
    }
  }
  return out;
}

/**
 * The problems in `files`, each as "<file>: <what>": Open CASCADE's
 * WebAssembly or glue, bare or as base64, a file named for a build, an
 * import of one of its packages, a URL for one. Empty when there is none.
 * A name `occt.ts` compiles to (`brep/occt.js`) is the adapter, not a build.
 */
export function occtFilesProblems(files: readonly OcctFile[]): string[] {
  const out: string[] = [];
  for (const { name, bytes, text } of files) {
    const found = new Set<string>();
    if (BUILD_FILE.test(name) || /(?:^|[\\/])opencascade/i.test(name)) {
      found.add("a file named for an Open CASCADE build");
    }
    if (bytes && isOcctWasm(bytes)) {
      found.add("Open CASCADE's WebAssembly");
    }
    if (text !== undefined) {
      for (const p of [...textProblems(text), ...inlinedProblems(text)]) {
        found.add(p);
      }
    } else if (bytes && !isWasm(bytes)) {
      // A binary asset that isn't a module: a data file or a glue read as bytes.
      const head = Buffer.from(
        bytes.buffer,
        bytes.byteOffset,
        Math.min(bytes.byteLength, 4 << 20),
      ).toString("latin1");
      for (const p of textProblems(head)) {
        found.add(p);
      }
    }
    for (const what of found) {
      out.push(`${name}: ${what}`);
    }
  }
  return out;
}

/** What the rule is, said in every refusal. */
export const OCCT_RULE =
  "Open CASCADE is LGPL 2.1 and isn't shipped (CS-617, the owner on CS-310, 2026-11-30): examples load it from the setup store at run time (scripts/occtTools.mjs, served at /occt/), and no published package, build or bundle holds a copy, its glue, a package of it or a URL for it";

type Emitted =
  | { type: "chunk"; fileName: string; code: string }
  | { type: "asset"; fileName: string; source: string | Uint8Array };

/** Every file of a Rollup bundle, as the guard reads it. */
function emittedFiles(bundle: Record<string, Emitted>): OcctFile[] {
  return Object.values(bundle).map((file) =>
    file.type === "chunk"
      ? { name: file.fileName, text: file.code }
      : typeof file.source === "string"
        ? { name: file.fileName, text: file.source }
        : { name: file.fileName, bytes: file.source },
  );
}

/**
 * Builds: refuse to emit Open CASCADE. A bundle holding any file that
 * `occtFilesProblems` names fails, naming each file and what is in it.
 * Library, browser, classic, site, handbook and bundle-check builds all list
 * it (test/occtGuard.test.ts pins that).
 */
export function occtGuard(): Plugin {
  return {
    name: "occt-guard",
    apply: "build",
    generateBundle(_options, bundle) {
      const problems = occtFilesProblems(
        emittedFiles(bundle as Record<string, Emitted>),
      );
      if (problems.length > 0) {
        this.error(`${problems.join("; ")}: ${OCCT_RULE}.`);
      }
    },
  };
}

/** A package.json's dependency fields, as far as the guard reads them. */
export interface OcctManifest {
  readonly name: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly bundleDependencies?: readonly string[] | boolean;
  readonly bundledDependencies?: readonly string[] | boolean;
  readonly files?: readonly string[];
}

/** Whether `name` is one of Open CASCADE's packages. */
export const isOcctPackage = (name: string) =>
  OCCT_PACKAGES.some((pattern) => pattern.test(name));

/**
 * The problems with what each published package declares: Open CASCADE's
 * packages in any field (a dev dependency counts: it is how a build copies
 * a package's files into dist/, as core copies the styling runtime's), under
 * a name or as an npm alias (`"x": "npm:opencascade.js@…"`), and a `files`
 * entry naming a build.
 */
export function occtDependencyProblems(
  manifests: readonly OcctManifest[],
): string[] {
  const out: string[] = [];
  for (const m of manifests) {
    const fields = [
      "dependencies",
      "peerDependencies",
      "optionalDependencies",
      "devDependencies",
    ] as const;
    for (const field of fields) {
      for (const [dep, range] of Object.entries(m[field] ?? {})) {
        const alias = /^npm:(@?[^@]+)/.exec(range)?.[1];
        if (
          isOcctPackage(dep) ||
          (alias !== undefined && isOcctPackage(alias))
        ) {
          out.push(`${m.name}: ${field} lists ${dep} (${range})`);
        }
      }
    }
    for (const field of [
      "bundleDependencies",
      "bundledDependencies",
    ] as const) {
      const listed = m[field];
      for (const dep of Array.isArray(listed) ? listed : []) {
        if (isOcctPackage(dep)) {
          out.push(`${m.name}: ${field} lists ${dep}`);
        }
      }
    }
    for (const entry of m.files ?? []) {
      if (BUILD_FILE.test(entry) || /opencascade/i.test(entry)) {
        out.push(`${m.name}: files lists ${entry}`);
      }
    }
  }
  return out;
}

/** The directory of `name`'s installed package, looked up from `from` as Node does. */
function installedPackage(from: string, name: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) {
      return candidate;
    }
    if (dir === parse(dir).root) {
      return undefined;
    }
  }
}

/**
 * Every package a published package installs for a user, by walking what is
 * installed: the names in `dependencies`, `peerDependencies` and
 * `optionalDependencies`, then theirs, as a chain from `dir`. Returns the
 * chains of any that is Open CASCADE's, as "a → b → c". A name that isn't
 * installed ends its chain; the manifest check above still reads it.
 */
export function occtInstalledChains(dir: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (packageDir: string, chain: string[]) => {
    const manifest = JSON.parse(
      readFileSync(join(packageDir, "package.json"), "utf8"),
    ) as OcctManifest;
    for (const [dep, range] of Object.entries({
      ...manifest.dependencies,
      ...manifest.peerDependencies,
      ...manifest.optionalDependencies,
    })) {
      const alias = /^npm:(@?[^@]+)/.exec(range)?.[1];
      if (isOcctPackage(dep) || (alias !== undefined && isOcctPackage(alias))) {
        out.push([...chain, dep].join(" → "));
        continue;
      }
      const found = installedPackage(packageDir, dep);
      if (found === undefined || seen.has(found)) {
        continue;
      }
      seen.add(found);
      walk(found, [...chain, dep]);
    }
  };
  const root = JSON.parse(
    readFileSync(join(dir, "package.json"), "utf8"),
  ) as OcctManifest;
  walk(dir, [root.name]);
  return out;
}

/** Every file under `dir` as the guard reads it, for a packed tarball's folder. */
export function readPackedFiles(dir: string): OcctFile[] {
  const out: OcctFile[] = [];
  const walk = (current: string, prefix: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      const name = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(path, name);
      } else if (entry.isFile()) {
        const bytes = readFileSync(path);
        // By content, whatever the extension: a module renamed to .png, .txt
        // or .map is still seen.
        out.push(
          isWasm(bytes) || bytes.length > MAX_PACKED_TEXT_BYTES
            ? { name, bytes }
            : { name, text: bytes.toString("utf8") },
        );
      }
    }
  };
  walk(dir, "");
  return out;
}
