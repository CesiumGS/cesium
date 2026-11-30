// The display seam (CS-1626, `docs/design/request-path.md`, "The display
// function"): every URL in engine-made text goes through `displayUrl`
// (src/io/displayUrl.ts), which keeps the origin, the path and the query's
// names and elides every value. This scans every package's sources and
// fails, naming the line, on a URL-named value put into a message's text
// other than through `displayUrl`; the detector is first shown to flag a
// raw URL. Behind it, a canary test per fetch path proves the claim
// (test/requestPath*.test.ts).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { displayUrl } from "../packages/core/src/io/displayUrl.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const srcs = readdirSync(join(root, "packages"))
  .map((name) => join(root, "packages", name, "src"))
  .filter((dir) => existsSync(dir));

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === "node_modules" || name === "generated" ? [] : files(path);
    }
    return /\.tsx?$/.test(name) && !name.endsWith(".d.ts") ? [path] : [];
  });
}

/** A value named as a URL: `url`, `uri`, `href`, `src`, `address`, or ending so (`contentUrl`). */
const URL_NAMED = /^(?:url|uri|href|src|address)$|(?:Url|Uri|Href|Address)$/;

/** Calls whose arguments are messages: a warning, a report, a log line. */
const MESSAGE_CALLS = new Set([
  "warn",
  "error",
  "log",
  "info",
  "debug",
  "report",
  "reportMessage",
  "undrawnTile",
]);

/** The name a value is read by: an identifier's, or a property access's last part. */
function nameOf(node: ts.Expression): string | undefined {
  let e = node;
  while (ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e)) {
    e = e.expression;
  }
  if (ts.isIdentifier(e)) {
    return e.text;
  }
  if (ts.isPropertyAccessExpression(e)) {
    return e.name.text;
  }
  return undefined;
}

/** Whether `node` is where a message's text is made. */
function isMessage(node: ts.Node, file: ts.SourceFile): boolean {
  if (ts.isNewExpression(node)) {
    return /Error$/.test(node.expression.getText(file));
  }
  if (!ts.isCallExpression(node)) {
    return false;
  }
  const callee = node.expression;
  const name = ts.isPropertyAccessExpression(callee)
    ? callee.name.text
    : ts.isIdentifier(callee)
      ? callee.text
      : "";
  // A message call, or an error made by a helper (`httpError`).
  if (MESSAGE_CALLS.has(name) || /Error$/.test(name)) {
    return true;
  }
  // `tileset.warnings.add(...)`: a warning set.
  return (
    name === "add" &&
    ts.isPropertyAccessExpression(callee) &&
    /warning/i.test(callee.expression.getText(file))
  );
}

/**
 * Lines of `source` that put a URL-named value into a message's text raw:
 * a template literal's `${url}`, or `"…" + url`, inside an error's
 * construction or a message call's arguments.
 */
export function rawUrls(source: string, name = "source.ts"): number[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const lines = new Set<number>();
  const flag = (node: ts.Node) =>
    lines.add(file.getLineAndCharacterOfPosition(node.getStart()).line + 1);
  const visit = (node: ts.Node, inMessage: boolean): void => {
    const here = inMessage || isMessage(node, file);
    if (here && ts.isTemplateSpan(node)) {
      const named = nameOf(node.expression);
      if (named !== undefined && URL_NAMED.test(named)) {
        flag(node.expression);
      }
    }
    if (
      here &&
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.PlusToken
    ) {
      for (const side of [node.left, node.right]) {
        const named = nameOf(side);
        if (named !== undefined && URL_NAMED.test(named)) {
          flag(side);
        }
      }
    }
    ts.forEachChild(node, (child) => visit(child, here));
  };
  visit(file, false);
  return [...lines].sort((a, b) => a - b);
}

describe("displayUrl", () => {
  it.each([
    [
      "https://user:pw@a.test:8443/t/tileset.json?key=K&session=S#x",
      "https://a.test:8443/t/tileset.json?key=…&session=…",
    ],
    ["https://a.test/t.json?flag&v=2", "https://a.test/t.json?…&v=…"],
    ["https://a.test/t.json?secret=&v=2", "https://a.test/t.json?…&v=…"],
    [
      `https://a.test/t.json?${"n".repeat(33)}=1&v=2`,
      "https://a.test/t.json?…&v=…",
    ],
    [
      `https://a.test/t.json?${"n".repeat(32)}=1`,
      `https://a.test/t.json?${"n".repeat(32)}=…`,
    ],
    ["https://a.test/t.json?", "https://a.test/t.json"],
    ["https://a.test/t.json", "https://a.test/t.json"],
    ["https://a.test/a%20b/t.json", "https://a.test/a%20b/t.json"],
    ["data:image/png;base64,iVBORw0KGgo=", "data:image/png,…"],
    ["blob:https://a.test/0f3c-11ee", "blob:https://a.test/…"],
    ["file:///home/me/city/tileset.json", "file:///…/tileset.json"],
    ["ellipsoid:3/1/2", "ellipsoid:…"],
    ["urn:x-cesium:asset:1", "urn:…"],
    ["http://[::1", "(a URL that doesn't parse)"],
  ])("shows %s as %s", (url, shown) => {
    expect(displayUrl(url)).toBe(shown);
  });

  it("never shows a query value, user information or a fragment", () => {
    const shown = displayUrl(
      "https://u:CANARY-pw@a.test/p?k=CANARY-1&CANARY-2&x=&y=CANARY-3#CANARY-4",
    );
    expect(shown).not.toContain("CANARY");
  });
});

describe("the display seam", () => {
  it("the detector flags a URL put into a message raw, naming its line", () => {
    const planted = [
      "throw new Error(`failed: ${url}`);", // 1
      "throw new Error(`failed: ${displayUrl(url)}`);", // 2: fine
      "tileset.warnings.add(`content ${tile.contentUrl} failed`);", // 3
      'console.warn("moved to " + href);', // 4
      "const key = `${world.id}:${t.url}`;", // 5: a key, not a message
      "report(`at ${src}`);", // 6
      "const shown = new Set<string>(); shown.add(`${url}`);", // 7: not warnings
      "throw new TypeError(`${name} is not a URL`);", // 8: fine
      "throw httpError(response, `failed at ${resource.address}`);", // 9
    ].join("\n");
    expect(rawUrls(planted)).toEqual([1, 3, 4, 6, 9]);
  });

  it("no source shows a URL but through displayUrl", () => {
    const found: string[] = [];
    for (const path of srcs.flatMap(files)) {
      const file = relative(root, path).split("\\").join("/");
      for (const line of rawUrls(readFileSync(path, "utf8"), file)) {
        found.push(`${file}:${line}`);
      }
    }
    // Each entry shows a URL raw (its keys included): wrap it in
    // `displayUrl` (@cesium/core/internal for the siblings).
    expect(found).toEqual([]);
  });
});
