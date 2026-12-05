// The request seam (CS-809): every request the engine makes goes through
// `FetchProvider` (src/io/fetchProvider.ts), so a host's origin rules,
// proxy, credentials mode, hooks and the 401 renewal apply to all of them.
// And the request path (CS-1626, src/io/requestPath.ts): a loader never
// fetches its own URL, so every content request gets its scope's
// inheritance, credentials, hook and retry. Like test/seams.test.ts, this
// scans the sources, and each detector is first shown to flag a bypass,
// naming its line.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
/** Every package's src/, the widgets' (`packages/ui`) included (CS-1626). */
const srcs = readdirSync(join(root, "packages"))
  .map((name) => join(root, "packages", name, "src"))
  .filter((dir) => existsSync(dir));

/**
 * Code that isn't a package's `src/` but runs in the engine's workers, so a
 * request it makes is the engine's: the styling runtime's job types
 * (CS-1324). They take the job's context `fetch`, which the decoder host
 * makes through the provider, and never the global one. No exception.
 */
const WORKER_MODULES = ["cesium-runtime/wasm/cesium_runtime_jobs.js"];

/** The provider itself: its default transport is the global `fetch`. */
const PROVIDER = "packages/core/src/io/fetchProvider.ts";

/**
 * Files that still fetch directly, each with why. Each is another item's
 * to move onto the provider; a new file can't join without a reason here.
 */
const PENDING: Record<string, string> = {
  // None: CS-808 moved the frames data store, PROJ and its grids and sky
  // packs onto the data-resource provider, which reads through this one.
};

/**
 * Files that touch the global `fetch` without making a request, each with
 * why: their `globalThis.fetch` lines are skipped, and any other reach of
 * the global fetch in them still fails the check.
 */
const TRAPS: Record<string, string> = {
  "packages/core/src/source/conformance.ts":
    "the resolver conformance kit (CS-269) replaces the global fetch with a trap for its run, so a resolver that reaches the network fails, and restores it",
};

/**
 * Files outside the request path on purpose, each with why
 * (`docs/design/request-path.md`, "Outside the request path, on purpose").
 */
const OUTSIDE: Record<string, string> = {
  "packages/ui/src/recorder.ts":
    "development only: posts the inspector's recordings to the local dev server, never in a build, and carries no content",
};

/** The request path itself: the one caller of the provider's transport. */
const REQUEST_PATH = "packages/core/src/io/requestPath.ts";

/**
 * The request functions a loader must not call with its own URL: a call,
 * or a reference passed as a value, anywhere but the request path.
 */
const REQUEST_FUNCTIONS = new Set([
  "engineFetch",
  "fetchTimed",
  "fetchBytes",
  "fetchResponse",
]);

/**
 * The scope-less sites (CS-1626): requests with no content, which call
 * `engineFetch` (or the scope-less `fetchResponse`) by design, each with
 * why. A new one can't join without a reason here.
 */
const SCOPELESS: Record<string, string> = {
  "packages/ion/src/ion.ts":
    "ion's endpoint requests: a resolver's own, with no content (each asset's scope holds its root), through the engine's provider when the resolver is given one",
  "packages/core/src/io/itwin.ts":
    "iTwin's endpoint request: a resolver's own, with no content",
  "packages/ion/src/ionImagery.ts":
    "Bing's metadata request: a scope-less endpoint request, its key in its URL as its endpoint gave it",
  "packages/core/src/io/dataResources.ts":
    "reference data (HttpDataProvider: the frames data store, PROJ and its grids, a sky pack), by name",
  "packages/core/src/io/decoderWasm.ts":
    "the engine's own decoder files on the page; a content worker's go through the page's relay",
  "packages/core/src/scene/ShaderBindings.ts":
    "a texture a shader names (kind asset); CS-1587 decides its trust",
  "packages/core/src/io/gltfParse.ts":
    "a parse with no job (a tool's or a test's), with no content scope",
  "packages/ui/src/Viewer.ts":
    "the bundled small Moon map (kind engine) and the dev sky pack's manifest (kind data)",
};

/**
 * Files whose scope-less site is one call: the call's line must read as
 * this, so another call in the file isn't excused by the file's entry in
 * `SCOPELESS`.
 */
const ONLY_LINES: Record<string, readonly RegExp[]> = {
  "packages/ion/src/ion.ts": [/^\s*const response = await engineFetch\($/],
  "packages/ion/src/ionImagery.ts": [
    /engineFetch\(metadata, \{ kind: "endpoint" \}\)/,
  ],
  "packages/core/src/io/gltfParse.ts": [
    /^\s*fetchResponse\(target, \{ kind: "content", signal \}\),$/,
  ],
  "packages/ui/src/Viewer.ts": [
    /engineFetch\(MOON_MAP, \{ kind: "engine", signal \}\)/,
    /engineFetch\(`\$\{url\}manifest\.json`, \{ kind: "data" \}\)/,
  ],
};

/**
 * Lines of `source` that request a URL past the request path: a call to,
 * or a reference to, one of `REQUEST_FUNCTIONS` (not its import or its
 * declaration), or a `.fetch(...)` call on a `FetchProvider`:
 * `FetchProvider.default.fetch`, a receiver named `provider` or `fetch`
 * (`init.fetch.fetch`, a resolver's provider), either side of a `??` or
 * `||` (`(options.fetch ?? FetchProvider.default).fetch`), in parentheses
 * or not.
 */
/** A receiver that holds a `FetchProvider`, by its text. */
const PROVIDER_RECEIVER =
  /(?:FetchProvider\.default|[pP]rovider(?:\(\))?|\bfetch(?:\(\))?)$/;

/** `node` without parentheses, or each side of a `??` or `||` in it. */
function receivers(node: ts.Expression): ts.Expression[] {
  if (ts.isParenthesizedExpression(node)) {
    return receivers(node.expression);
  }
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) {
    return [...receivers(node.left), ...receivers(node.right)];
  }
  return [node];
}

function loaderFetches(source: string, name = "source.ts"): number[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const flag = (node: ts.Node) =>
    lines.push(file.getLineAndCharacterOfPosition(node.getStart()).line + 1);
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node) || ts.isImportDeclaration(node)) {
      return;
    }
    if (
      ts.isIdentifier(node) &&
      REQUEST_FUNCTIONS.has(node.text) &&
      isValue(node)
    ) {
      flag(node);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "fetch" &&
      receivers(node.expression.expression).some((receiver) =>
        PROVIDER_RECEIVER.test(receiver.getText(file)),
      )
    ) {
      flag(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === "node_modules" || name === "generated" ? [] : files(path);
    }
    return /\.tsx?$/.test(name) && !name.endsWith(".d.ts") ? [path] : [];
  });
}

const GLOBALS = new Set(["globalThis", "self", "window"]);

/**
 * Lines of `source` that reach the global `fetch`: a call, a reference
 * passed as a value (`{ fetch }`, `= fetch`, an argument), or
 * `globalThis.fetch` / `self.fetch` / `window.fetch`. Property names
 * (`source.fetch(...)`, `{ fetch: ... }`, a method named `fetch`), types
 * (`typeof fetch`) and a local named `fetch` (a variable, a parameter or a
 * destructured binding in an enclosing scope, which shadows the global) are
 * not requests.
 */
function directFetches(source: string, name = "source.ts"): number[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const flag = (node: ts.Node) =>
    lines.push(file.getLineAndCharacterOfPosition(node.getStart()).line + 1);
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) {
      return;
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === "fetch" &&
      ts.isIdentifier(node.expression) &&
      GLOBALS.has(node.expression.text)
    ) {
      flag(node);
      return;
    }
    if (
      ts.isIdentifier(node) &&
      node.text === "fetch" &&
      isValue(node) &&
      !shadowed(node)
    ) {
      flag(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

/** Whether `name` declares `fetch`: an identifier, or a destructuring pattern holding one. */
function bindsFetch(name: ts.BindingName): boolean {
  if (ts.isIdentifier(name)) {
    return name.text === "fetch";
  }
  return name.elements.some(
    (element) => !ts.isOmittedExpression(element) && bindsFetch(element.name),
  );
}

/** Whether a scope node declares `fetch` itself (not in a nested scope). */
function declaresFetch(scope: ts.Node): boolean {
  if (ts.isFunctionLike(scope)) {
    return scope.parameters.some((p) => bindsFetch(p.name));
  }
  if (ts.isCatchClause(scope)) {
    return (
      scope.variableDeclaration !== undefined &&
      bindsFetch(scope.variableDeclaration.name)
    );
  }
  if (
    ts.isForStatement(scope) ||
    ts.isForOfStatement(scope) ||
    ts.isForInStatement(scope)
  ) {
    const init = scope.initializer;
    return (
      init !== undefined &&
      ts.isVariableDeclarationList(init) &&
      init.declarations.some((d) => bindsFetch(d.name))
    );
  }
  if (ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isModuleBlock(scope)) {
    return scope.statements.some(
      (statement) =>
        (ts.isVariableStatement(statement) &&
          statement.declarationList.declarations.some((d) =>
            bindsFetch(d.name),
          )) ||
        (ts.isFunctionDeclaration(statement) &&
          statement.name?.text === "fetch") ||
        (ts.isImportDeclaration(statement) &&
          statement.importClause?.namedBindings !== undefined &&
          ts.isNamedImports(statement.importClause.namedBindings) &&
          statement.importClause.namedBindings.elements.some(
            (e) => e.name.text === "fetch",
          )),
    );
  }
  return false;
}

/** Whether `fetch` here names a local that an enclosing scope declares, not the global. */
function shadowed(node: ts.Identifier): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (declaresFetch(scope)) {
      return true;
    }
  }
  return false;
}

/** Whether identifier `fetch` here is a read of a value, not a name. */
function isValue(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isShorthandPropertyAssignment(parent)) {
    return true;
  }
  if (
    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    (ts.isPropertyAssignment(parent) && parent.name === node) ||
    (ts.isMethodDeclaration(parent) && parent.name === node) ||
    (ts.isPropertyDeclaration(parent) && parent.name === node) ||
    (ts.isPropertySignature(parent) && parent.name === node) ||
    (ts.isMethodSignature(parent) && parent.name === node) ||
    (ts.isGetAccessor(parent) && parent.name === node) ||
    (ts.isVariableDeclaration(parent) && parent.name === node) ||
    (ts.isParameter(parent) && parent.name === node) ||
    (ts.isBindingElement(parent) &&
      (parent.name === node || parent.propertyName === node)) ||
    (ts.isFunctionDeclaration(parent) && parent.name === node) ||
    ts.isImportSpecifier(parent) ||
    ts.isExportSpecifier(parent) ||
    ts.isTypeQueryNode(parent)
  ) {
    return false;
  }
  return true;
}

describe("the request seam", () => {
  it("the detector flags each kind of bypass, naming its line", () => {
    const planted = [
      "const a = await source.fetch(url);", // 1: a property: fine
      "const b = await fetch(url);", // 2
      "const c = await globalThis.fetch(url);", // 3
      "load(url, { fetch });", // 4
      "function f(get: typeof fetch = fetch) {}", // 5 (the default)
      "const d = { fetch: (u: string) => u };", // 6: a name: fine
      "class E { fetch() {} }", // 7: a name: fine
      "run(self.fetch);", // 8
      "function g({ fetch }: Host) { return fetch(url); }", // 9: its own: fine
      "const { pool, fetch: f } = options;", // 10: a property: fine
      "function h() { const fetch = make(); return { fetch }; }", // 11: fine
      "function k() { return fetch(url); }", // 12: the global
    ].join("\n");
    expect(directFetches(planted)).toEqual([2, 3, 4, 5, 8, 12]);
  });

  it("no source fetches directly outside the provider", () => {
    const found: string[] = [];
    for (const path of srcs.flatMap(files)) {
      const file = relative(root, path).split("\\").join("/");
      if (file === PROVIDER || file in PENDING || file in OUTSIDE) {
        continue;
      }
      const text = readFileSync(path, "utf8");
      const lines = text.split("\n");
      for (const line of directFetches(text, file)) {
        // A trap's own reads and writes of `globalThis.fetch`; any other
        // reach of the global fetch in its file still counts.
        if (file in TRAPS && /\bglobalThis\.fetch\b/.test(lines[line - 1]!)) {
          continue;
        }
        found.push(`${file}:${line}`);
      }
    }
    // Each entry is a request that skips the host's rules and credentials:
    // use `engineFetch` (or `workerFetch` in a worker) instead.
    expect(found).toEqual([]);
  });

  it("the runtime package's job types make no request of their own", () => {
    for (const file of WORKER_MODULES) {
      expect(existsSync(join(root, file)), `${file} exists`).toBe(true);
      // `context.fetch` is a property: the host's, through the provider.
      expect(
        directFetches(readFileSync(join(root, file), "utf8"), file),
        `${file} reaches the global fetch: use the job context's`,
      ).toEqual([]);
    }
  });

  it("each pending file still fetches directly (or leaves the list)", () => {
    for (const file of Object.keys(PENDING)) {
      expect(
        directFetches(readFileSync(join(root, file), "utf8"), file).length,
        `${file} no longer fetches directly: remove it from PENDING`,
      ).toBeGreaterThan(0);
    }
  });
});

describe("the request path (CS-1626)", () => {
  it("the detector flags a loader fetching its own URL, naming its line", () => {
    const planted = [
      'import { engineFetch } from "../io/requestPath.ts";', // 1: an import: fine
      "const a = await engineFetch(tile.url);", // 2: the planted bypass
      "const b = await fetchResource(resource);", // 3: the path: fine
      "const c = await FetchProvider.default.fetch(url);", // 4
      "const d = await this.provider.fetch(url, init);", // 5
      "const e = await provider.fetchTile(x, y, level);", // 6: a seam: fine
      "load(url, { get: fetchTimed });", // 7: a reference
      "const f = await host.fetch(url);", // 8: a scope's fetch: fine
      "function fetchBytes() {}", // 9: a declaration: fine
      "const g = await fetchResponse(url, init);", // 10
      "const h = await (options.fetch ?? FetchProvider.default).fetch(u);", // 11
      "const i = await init.fetch.fetch(u, { kind: 'endpoint' });", // 12
      "const j = await (provider || other).fetch(u);", // 13
      "const k = await this.options.fetch().fetch(u);", // 14
      "const l = await scoped(u);", // 15: a scope's fetch: fine
      "const m = await asset.fetch.fetch(u);", // 16: a resolved asset's provider
    ].join("\n");
    expect(loaderFetches(planted)).toEqual([
      2, 4, 5, 7, 10, 11, 12, 13, 14, 16,
    ]);
  });

  it("a resolved asset's provider (ResolvedAsset.fetch, CS-1545 A) reaches a request only by its scope", () => {
    // Where a resolved asset's `fetch` may be read: the runtime and the
    // request path hand it to the content's scope, and the Viewer's bridge
    // hands it to the scope it builds. Every request, a worker's included,
    // then takes the scope's provider (`RequestScope.provider`), so no loader
    // picks a provider of its own for content.
    const READERS: Record<string, string> = {
      "packages/core/src/source/runtime.ts": "the content's scope's provider",
      "packages/core/src/io/requestPath.ts": "a scope for a resolved asset",
      "packages/ui/src/viewerContent.ts": "carries it to the bridge",
      "packages/ui/src/viewerGlobe.ts": "the bridge's scope",
    };
    // A read is `asset.fetch`, `asset?.fetch`, `asset["fetch"]` or a
    // one-line destructuring of `fetch` from `asset` (`const { fetch } =
    // asset`). The scan knows a resolved asset by the name `asset` only, line
    // by line: one under another name, or destructured across lines, passes
    // it unseen, and is left to review.
    const READ = [
      /\basset\??\.fetch\b/,
      /\basset(\?\.)?\[\s*["'`]fetch["'`]\s*\]/,
      /\{[^}]*\bfetch\b[^}]*\}\s*=\s*asset\b/,
    ];
    const reads = (source: string) =>
      source.split("\n").filter((line) => READ.some((re) => re.test(line)));
    expect(
      reads(
        [
          "const p = asset.fetch ?? engine;",
          "const q = asset?.fetch;",
          'const r = asset["fetch"];',
          "const { fetch } = asset;",
          "const { url, fetch: own } = asset;",
          "plain();",
          "const { fetch } = other;",
          "const s = assets.fetch;",
        ].join("\n"),
      ),
    ).toHaveLength(5);
    const found: string[] = [];
    for (const path of srcs.flatMap(files)) {
      const file = relative(root, path).split("\\").join("/");
      if (file in READERS) {
        continue;
      }
      if (reads(readFileSync(path, "utf8")).length > 0) {
        found.push(file);
      }
    }
    // Each entry picks a provider for content past its scope: give the
    // provider to the content's `RequestScope` instead.
    expect(found).toEqual([]);
    for (const file of Object.keys(READERS)) {
      expect(
        reads(readFileSync(join(root, file), "utf8")).length,
        `${file} no longer reads asset.fetch: remove it from READERS`,
      ).toBeGreaterThan(0);
    }
  });

  it("no source requests a URL outside the request path but the scope-less sites", () => {
    const found: string[] = [];
    for (const path of srcs.flatMap(files)) {
      const file = relative(root, path).split("\\").join("/");
      if (
        file === REQUEST_PATH ||
        file === PROVIDER ||
        (file in SCOPELESS && !(file in ONLY_LINES)) ||
        file in OUTSIDE
      ) {
        continue;
      }
      const text = readFileSync(path, "utf8");
      const lines = text.split("\n");
      for (const line of loaderFetches(text, file)) {
        // A scope-less file excuses only its listed calls.
        if (
          ONLY_LINES[file]?.some((pattern) => pattern.test(lines[line - 1]!))
        ) {
          continue;
        }
        found.push(`${file}:${line}`);
      }
    }
    // Each entry is a request that skips its content's scope: make it a
    // `ResourceRef` and send it with `fetchResource`, or list a scope-less
    // site in SCOPELESS with its reason.
    expect(found).toEqual([]);
  });

  it("a scope-less file that lists its calls excuses nothing else", () => {
    const planted = [
      'import { engineFetch } from "../io/requestPath.ts";',
      'const a = await engineFetch(metadata, { kind: "endpoint" });', // 2: listed
      "const b = await engineFetch(tile.url);", // 3: not
    ].join("\n");
    const lines = planted.split("\n");
    const flagged = loaderFetches(planted).filter(
      (line) =>
        !ONLY_LINES["packages/ion/src/ionImagery.ts"]!.some((p) =>
          p.test(lines[line - 1]!),
        ),
    );
    expect(flagged).toEqual([3]);
  });

  it("each scope-less site still requests directly (or leaves the list)", () => {
    for (const file of Object.keys(SCOPELESS)) {
      expect(
        loaderFetches(readFileSync(join(root, file), "utf8"), file).length,
        `${file} no longer requests directly: remove it from SCOPELESS`,
      ).toBeGreaterThan(0);
    }
  });
});
